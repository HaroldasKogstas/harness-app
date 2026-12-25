import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { defineServer, type ListedSession, type SessionModel } from '@harness/extension-api';
import { planBundle, writeBundle } from './bundle.ts';
import { renderMarkdown } from './markdown.ts';
import { cliName, exportPath, fileName } from './names.ts';
import { contentLimit, shared, type Format } from './shared.ts';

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

  const extensionOf = (format: Format): string => (format === 'markdown' ? '.md' : '.zip');
  const writeZip = async (session: ListedSession, target: string): Promise<void> => {
    if (session.incognito === true) throw new Error('A bundle holds the transcript file, and an incognito Session has none. Export it as Markdown.');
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
  };
  const zipOf = async (session: ListedSession): Promise<Buffer> => {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'harness-export-'));
    try {
      const file = path.join(folder, 'session.zip');
      await writeZip(session, file);
      if ((await fs.stat(file)).size > contentLimit) throw new Error('The bundle is larger than 20 MB. Export it on the PC of the Session.');
      return await fs.readFile(file);
    } finally {
      await fs.rm(folder, { recursive: true, force: true });
    }
  };

  return {
    data: {},
    actions: {
      defaults: async ({ sessionId, format }) => {
        const session = sessionOf(sessionId);
        const folder = session.folder ?? os.homedir();
        const model = await transcripts.readSession(session.file);
        return {
          menu: path.join((await lastFolder()) ?? folder, `${fileName(session.name ?? sessionId.slice(0, 8))}${extensionOf(format)}`),
          cli: path.join(folder, cliName(firstPrompt(model), new Date())),
        };
      },
      inspect: ({ file }) => imports.inspect(file),
      run: (input) => imports.write(input),
      content: async ({ sessionId, format }) => {
        const session = sessionOf(sessionId);
        const data = format === 'bundle' ? await zipOf(session) : Buffer.from(renderMarkdown(await transcripts.readSession(session.file), session), 'utf8');
        if (data.length > contentLimit) throw new Error('The export is larger than 20 MB. Export it on the PC of the Session.');
        return { name: fileName(session.name ?? sessionId.slice(0, 8)), data: data.toString('base64') };
      },
      place: async ({ name, format }) => ({ file: path.join((await lastFolder()) ?? os.homedir(), `${fileName(name)}${extensionOf(format)}`) }),
      save: async ({ file, data }) => {
        const target = path.resolve(file);
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, Buffer.from(data, 'base64'));
        await pageStates.set(folderKey, path.dirname(target));
        return { path: target };
      },
      text: async ({ sessionId }) => {
        const session = sessionOf(sessionId);
        return { text: renderMarkdown(await transcripts.readSession(session.file), session) };
      },
      write: async ({ sessionId, format, file, from }) => {
        const session = sessionOf(sessionId);
        const target = from === 'slash' ? exportPath(file, session.folder ?? os.homedir()) : path.resolve(file);
        await fs.mkdir(path.dirname(target), { recursive: true });
        if (format === 'bundle') {
          await writeZip(session, target);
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
