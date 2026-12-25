import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { forkSession } from '@anthropic-ai/claude-agent-sdk';
import type { SessionModel, TranscriptLine } from '@harness/extension-api';
import { defaultClaudeFolder } from '@harness/protocol/config';
import type { ForkStart } from '@harness/protocol/launch';
import type { ListedSession } from '@harness/protocol/sessions';
import type { CompactWindows } from './compact-windows.ts';
import type { Grants } from './grants.ts';
import { sessionLaunch, type LaunchStore } from './launch-store.ts';
import type { NewSessions } from './new-sessions.ts';
import { withoutReminders } from './prompts/merge.ts';
import type { SentPrompts } from './sent-prompts.ts';
import type { DraftPart } from '@harness/protocol/draft';


export type ForkResult = { kind: 'fork'; sessionId: string; draft: DraftPart[] | null; title: string | undefined } | { kind: 'first-prompt'; folder: string; draft: DraftPart[] };

export type ForkLink = { source: string; forkPoint: string | null; lastCopied: string | null };

export type Forks = {
  fork(source: string, start: ForkStart, title?: string): Promise<ForkResult>;
  linkOf(sessionId: string): ForkLink | null;
};

const textOf = (line: TranscriptLine | undefined): string =>
  typeof line?.content === 'string' ? line.content : (line?.content ?? []).flatMap((block) => (block.type === 'text' && typeof block.text === 'string' ? [block.text] : [])).join('');

let claudeFolderTurn: Promise<unknown> = Promise.resolve();

export function withClaudeFolder<T>(claudeFolder: string, run: () => Promise<T>): Promise<T> {
  if (path.relative(claudeFolder, process.env.CLAUDE_CONFIG_DIR ?? defaultClaudeFolder()) === '') return run();
  const turn = claudeFolderTurn.then(async () => {
    const previous = process.env.CLAUDE_CONFIG_DIR;
    process.env.CLAUDE_CONFIG_DIR = claudeFolder;
    try {
      return await run();
    } finally {
      if (previous === undefined) delete process.env.CLAUDE_CONFIG_DIR;
      else process.env.CLAUDE_CONFIG_DIR = previous;
    }
  });
  claudeFolderTurn = turn.catch(() => {});
  return turn;
}

export function createForks(options: {
  claudeFolder: string;
  db: DatabaseSync;
  sessions: { list(): readonly ListedSession[]; get(sessionId: string): ListedSession | undefined };
  readSession(file: string): Promise<SessionModel>;
  launches: LaunchStore;
  grants: Pick<Grants, 'add' | 'of'>;
  newSessions: Pick<NewSessions, 'resumeLaunch' | 'lastReply'>;
  sentPrompts?: Pick<SentPrompts, 'parts' | 'of' | 'copied'>;
  compactWindows?: Pick<CompactWindows, 'own' | 'set'>;
  sessionFolders?: { record(sessionId: string, folder: string): void };
}): Forks {
  const upsert = options.db.prepare('INSERT INTO fork_links (session_id, source, fork_point, last_copied) VALUES (?, ?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET source = excluded.source, fork_point = excluded.fork_point, last_copied = excluded.last_copied');
  const select = options.db.prepare('SELECT source, fork_point, last_copied FROM fork_links WHERE session_id = ?');

  async function copy(listed: ListedSession, upTo: string | undefined, title: string | undefined): Promise<string> {
    const dir = listed.folder ?? listed.project?.path;
    return withClaudeFolder(options.claudeFolder, async () => (await forkSession(listed.sessionId, { ...(dir == null ? {} : { dir }), ...(upTo === undefined ? {} : { upToMessageId: upTo }), ...(title === undefined ? {} : { title }) })).sessionId);
  }

  function copiedIn(file: string): Array<{ uuid: string; from: string; prompt: string }> {
    return fs.readFileSync(file, 'utf8').split('\n').flatMap((text) => {
      try {
        const { uuid, forkedFrom, attachment } = JSON.parse(text) as { uuid?: string; forkedFrom?: { messageUuid?: string }; attachment?: { source_uuid?: string } };
        return uuid === undefined || forkedFrom === undefined ? [] : [{ uuid, from: forkedFrom.messageUuid ?? '', prompt: attachment?.source_uuid ?? '' }];
      } catch {
        return [];
      }
    });
  }

  return {
    async fork(source, start, title) {
      const listed = options.sessions.get(source);
      if (listed === undefined) throw new Error(`The Session ${source} is not in the Session list.`);
      const model = await options.readSession(listed.file);
      const byId = new Map(model.lines.map((line) => [line.uuid, line]));
      let upTo: string | undefined;
      let draft: DraftPart[] | null = null;
      if (start.kind === 'prompt') {
        const prompt = byId.get(start.uuid);
        draft = options.sentPrompts?.parts(source, start.uuid) ?? [{ kind: 'text', text: withoutReminders(textOf(prompt)) }];
        if (prompt?.parent == null) return { kind: 'first-prompt', folder: listed.folder ?? listed.project?.path ?? model.cwd ?? '', draft };
        upTo = prompt.parent;
      } else if (start.kind === 'latest' || start.kind === 'end') {
        upTo = model.turns.findLast((turn) => !turn.sidePath && turn.end !== null)?.end ?? undefined;
        if (upTo === undefined) throw new Error('The Session has no finished Turn yet. Fork it when the Turn ends.');
      } else {
        upTo = start.uuid;
      }
      const name = title ?? (listed.name === null ? undefined : `${listed.name} (fork)`);
      const sessionId = await copy(listed, upTo, name);
      const file = listed.file.replace(/[^\\/]+\.jsonl$/, `${sessionId}.jsonl`);
      const copies = fs.existsSync(file) ? copiedIn(file) : [];
      upsert.run(sessionId, source, upTo ?? null, copies.at(-1)?.uuid ?? null);
      const sent = options.sentPrompts?.of(source) ?? new Set();
      options.sentPrompts?.copied(sessionId, copies.flatMap(({ uuid, from, prompt }) => (sent.has(from) ? [uuid] : sent.has(prompt) ? [prompt] : [])));
      const launch = sessionLaunch(options.launches, options.newSessions, source);
      const home = listed.project?.path;
      const cwd = home !== undefined && !fs.existsSync(launch.cwd) && fs.existsSync(home) ? home : launch.cwd;
      if (cwd !== launch.cwd) options.sessionFolders?.record(sessionId, cwd);
      options.launches.save(sessionId, { ...launch, cwd });
      options.grants.add(sessionId, options.grants.of(source));
      const compact = options.compactWindows?.own(source) ?? null;
      if (compact !== null) options.compactWindows?.set(sessionId, compact);
      return { kind: 'fork', sessionId, draft, title: name };
    },
    linkOf(sessionId) {
      const row = select.get(sessionId) as { source: string; fork_point: string | null; last_copied: string | null } | undefined;
      return row === undefined ? null : { source: row.source, forkPoint: row.fork_point, lastCopied: row.last_copied };
    },
  };
}

export function forkLinkReader(db: DatabaseSync): (sessionId: string) => { source: string; forkPoint: string | null } | null {
  const select = db.prepare('SELECT source, fork_point FROM fork_links WHERE session_id = ?');
  return (sessionId) => {
    const row = select.get(sessionId) as { source: string; fork_point: string | null } | undefined;
    return row === undefined ? null : { source: row.source, forkPoint: row.fork_point };
  };
}
