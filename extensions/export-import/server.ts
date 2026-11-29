import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { defineServer, type ListedSession, type SessionModel } from '@harness/extension-api';
import { planBundle, writeBundle } from './bundle.ts';
import { renderMarkdown } from './markdown.ts';
import { cliName, exportPath, fileName } from './names.ts';
import { shared } from './shared.ts';

const folderKey = 'export-import.folder';

const firstPrompt = (model: SessionModel): string => {
  const byId = new Map(model.lines.map((line) => [line.uuid, line]));
  const line = model.mainLine.map((uuid) => byId.get(uuid)).find((item) => item?.kind === 'prompt');
  const content = line?.content;
  return typeof content === 'string' ? content : (content ?? []).map((block) => (block.type === 'text' && typeof block.text === 'string' ? block.text : '')).join(' ');
};

export default defineServer(shared, (api) => {
  const { sessions, transcripts, pageStates, imports, sessionFiles } = api.core;

  const sessionOf = (sessionId: string): ListedSession => {
    const session = sessions.get(sessionId);
    if (session === undefined) throw new Error('This Session is not in the Session list.');
    return session;
  };
  const lastFolder = async (): Promise<string | null> => {
    const value = await pageStates.get(folderKey);
    return typeof value === 'string' ? value : null;
  };

  return {
    data: {},
    actions: {
      defaults: async ({ sessionId, format }) => {
        const session = sessionOf(sessionId);
        const folder = session.folder ?? os.homedir();
        const extension = format === 'markdown' ? '.md' : '.zip';
        const model = await transcripts.readSession(session.file);
        return {
          menu: path.join((await lastFolder()) ?? folder, `${fileName(session.name ?? sessionId.slice(0, 8))}${extension}`),
          cli: path.join(folder, cliName(firstPrompt(model), new Date())),
        };
      },
      inspect: ({ file }) => imports.inspect(file),
      run: (input) => imports.write(input),
      text: async ({ sessionId }) => {
        const session = sessionOf(sessionId);
        return { text: renderMarkdown(await transcripts.readSession(session.file), session) };
      },
      write: async ({ sessionId, format, file, from }) => {
        const session = sessionOf(sessionId);
        const target = from === 'slash' ? exportPath(file, session.folder ?? os.homedir()) : path.resolve(file);
        await fs.mkdir(path.dirname(target), { recursive: true });
        if (format === 'bundle') {
          const source = session.link?.kind === 'fork' ? sessions.get(session.link.source) : undefined;
          const entries = await planBundle({
            session,
            model: await transcripts.readSession(session.file),
            ...(source === undefined ? {} : { source: { session: source, copied: await sessionFiles.copiedPart(session.sessionId) } }),
            older: [session, ...(source === undefined ? [] : [source])].flatMap((listed) => sessions.links(listed.sessionId).chain.filter((id) => id !== listed.sessionId).map((id) => path.join(path.dirname(listed.file), id))),
            device: os.hostname(),
            now: new Date(),
          });
          await writeBundle(target, entries);
        } else
          await fs.writeFile(target, renderMarkdown(await transcripts.readSession(session.file), session), { flag: from === 'slash' ? 'wx' : 'w' }).catch((error: unknown) => {
            throw (error as NodeJS.ErrnoException).code === 'EEXIST' ? new Error(`${target} is already there. /export never replaces a file: give another name.`) : error;
          });
        if (from === 'menu') await pageStates.set(folderKey, path.dirname(target));
        return { path: target };
      },
    },
  };
});
