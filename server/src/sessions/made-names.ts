import fsp from 'node:fs/promises';
import type { DatabaseSync } from 'node:sqlite';
import type { ListedSession, TranscriptLine } from '@harness/extension-api';
import type { Log } from '@harness/protocol/log';
import type { Chats } from '../chat/chats.ts';
import { createReading, readBuffer } from '../transcript/lines.ts';
import { wholeLines } from '../transcript/watcher.ts';
import { commandOf } from './facts.ts';

export type NameAsk = (request: { prompt: string; system: string; model: string }) => Promise<{ text: string } | { error: string }>;

export type MadeNamesOptions = {
  db: DatabaseSync;
  sessions: { get(sessionId: string): ListedSession | undefined; nameless(sessionId: string): boolean; relist(sessionId: string): void };
  sentPrompts(sessionId: string): Iterable<string>;
  ask: NameAsk;
  settings(): { on: boolean; model: string };
  onMade?(sessionId: string, name: string): void;
  log?: Log;
  waitMs?: number;
  now?: () => number;
};

export type NameMoment = 'open' | 'reply' | 'turn-end';

export type MadeNames = { want(sessionId: string, moment?: NameMoment): void };

export const maxTries = 3;
export const retryMs = 10 * 60_000;
const turnWaitMs = 5000;
const headBytes = 2 * 1024 * 1024;
const partLength = 300;
const promptCount = 3;
const nameLength = 80;

export const nameSystemPrompt =
  'You name coding Sessions for a list of Sessions. Answer with the name only: one line of 3 to 8 words in sentence case, with no quotes, no prefix, and no final period. Keep the case of names such as files, classes, and branches. Say what the Session works on, as the titles of the Claude app do, for example "Keyboard light tool showing wrong colors", "PhotoSorter style, icon, and video support", or "Fix crash when saving settings". A skill tells the kind of work: then start with the verb of that work, such as Prepare, Review, Plan, or Explain. The git branch, the Prompts, and the reply tell its subject. The Project name is only context: never put it in the name. Name a branch without its prefix, such as "feature/". Never answer with the skill command itself.';

const skillBase = /^\s*Base directory for this skill:[^\n]*\n/;

const textOf = (content: TranscriptLine['content']): string =>
  (typeof content === 'string' ? [content] : (content ?? []).flatMap((block) => (block.type === 'text' && typeof block.text === 'string' ? [block.text] : [])))
    .join('\n')
    .replace(skillBase, '')
    .replace(/\s+/g, ' ')
    .trim();

const part = (text: string): string => {
  const chars = Array.from(text);
  return chars.length <= partLength ? text : `${chars.slice(0, partLength).join('')}…`;
};

export function nameInput(lines: readonly Omit<TranscriptLine, 'sidePath'>[], project: string | null, needReply = false): string | null {
  const commands = new Map<string, string>();
  const prompts: string[] = [];
  let skill: { command: string; text: string } | null = null;
  let reply: string | null = null;
  let branch: string | null = null;
  for (const line of lines) {
    if (line.isSidechain === true) continue;
    if (line.gitBranch !== undefined && line.gitBranch !== '' && line.gitBranch !== 'HEAD') branch ??= line.gitBranch;
    const command = commandOf(line);
    if (command !== null) commands.set(line.uuid, command);
    const parentCommand = commands.get(line.parent ?? '');
    if (line.kind === 'meta' && parentCommand !== undefined) {
      if (skill === null && prompts.length === 0) skill = { command: part(parentCommand), text: part(textOf(line.content)) };
      else if (prompts.length < promptCount) prompts.push(part(parentCommand));
      commands.delete(line.parent ?? '');
    }
    if (line.kind === 'prompt' && prompts.length < promptCount) {
      const text = textOf(line.content);
      if (text !== '') prompts.push(part(text));
    }
    if (line.kind === 'reply' && reply === null) {
      const text = textOf(line.content);
      if (text !== '') reply = part(text);
    }
    if (reply !== null && prompts.length >= promptCount) break;
  }
  if ((skill === null && prompts.length === 0) || (needReply && reply === null)) return null;
  return [
    ...(project === null ? [] : [`Project: ${project}`]),
    ...(branch === null ? [] : [`Git branch: ${branch}`]),
    ...(skill === null ? [] : [`Skill: ${skill.command}`, `Start of the skill text: ${skill.text}`]),
    ...prompts.map((prompt) => `Prompt: ${prompt}`),
    ...(reply === null ? [] : [`Start of the first reply: ${reply}`]),
  ].join('\n');
}

export function cleanName(text: string): string | null {
  const line = text.split('\n').map((item) => item.trim()).find((item) => item !== '') ?? '';
  const name = line
    .replace(/^(?:session\s+)?(?:name|title)\s*:\s*/i, '')
    .replace(/^["'`*“‘]+|["'`*”’]+$/g, '')
    .replace(/\.$/, '')
    .trim();
  if (name === '' || name.startsWith('/')) return null;
  const chars = Array.from(/^[a-z]+(?:\s|$)/.test(name) ? `${name.charAt(0).toUpperCase()}${name.slice(1)}` : name);
  return chars.slice(0, nameLength).join('').trim();
}

async function readHead(file: string, sentPrompts: ReadonlySet<string>): Promise<Omit<TranscriptLine, 'sidePath'>[]> {
  const handle = await fsp.open(file, 'r');
  try {
    const { size } = await handle.stat();
    const read = createReading();
    readBuffer(await wholeLines(handle, 0, Math.min(size, headBytes)), read, sentPrompts);
    return read.lines;
  } finally {
    await handle.close();
  }
}

export function openMadeNames(options: MadeNamesOptions): MadeNames {
  const { db, sessions } = options;
  const now = options.now ?? Date.now;
  const select = db.prepare('SELECT name, tries, tried_at FROM made_names WHERE session_id = ?');
  const save = db.prepare(
    'INSERT INTO made_names (session_id, name, tries, tried_at) VALUES (?, ?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET name = excluded.name, tries = excluded.tries, tried_at = excluded.tried_at',
  );
  const busy = new Set<string>();
  let queue = Promise.resolve();

  function due(sessionId: string): boolean {
    if (!options.settings().on || !sessions.nameless(sessionId)) return false;
    const row = select.get(sessionId);
    if (row === undefined) return true;
    return row.name === null && Number(row.tries) < maxTries && now() - Number(row.tried_at ?? 0) >= retryMs;
  }

  async function make(sessionId: string, needReply: boolean): Promise<void> {
    if (!due(sessionId)) return;
    const session = sessions.get(sessionId);
    if (session === undefined) return;
    let input: string | null;
    try {
      input = nameInput(await readHead(session.file, new Set(options.sentPrompts(sessionId))), session.project?.name ?? null, needReply);
    } catch (error) {
      options.log?.('made-name-read-failed', { session: sessionId, error: String(error) });
      return;
    }
    if (input === null) return;
    const answer = await options.ask({ prompt: `Name this Session.\n\n${input}`, system: nameSystemPrompt, model: options.settings().model });
    const name = 'text' in answer ? cleanName(answer.text) : null;
    const tries = Number(select.get(sessionId)?.tries ?? 0) + 1;
    save.run(sessionId, name, tries, now());
    options.log?.(name === null ? 'made-name-failed' : 'made-name', { session: sessionId, tries, ...('error' in answer ? { error: answer.error } : name === null ? { answer: answer.text } : { name }) });
    if (name === null) return;
    sessions.relist(sessionId);
    options.onMade?.(sessionId, name);
  }

  return {
    want(sessionId, moment = 'open') {
      if (busy.has(sessionId) || !due(sessionId)) return;
      busy.add(sessionId);
      const wait = moment !== 'open' ? new Promise<void>((resolve) => setTimeout(resolve, options.waitMs ?? turnWaitMs).unref()) : Promise.resolve();
      void wait.then(() => {
        queue = queue
          .then(() => make(sessionId, moment === 'reply'))
          .catch((error: unknown) => options.log?.('made-name-failed', { session: sessionId, error: String(error) }))
          .finally(() => busy.delete(sessionId));
      });
    },
  };
}

export const madeNameList = (db: DatabaseSync): Record<string, string> =>
  Object.fromEntries(db.prepare('SELECT session_id, name FROM made_names WHERE name IS NOT NULL').all().map((row) => [String(row.session_id), String(row.name)]));

export const namingChats = (chats: Chats, names: MadeNames): Chats => ({
  ...chats,
  open(sessionId, listener, own, ahead, newSteps) {
    if (ahead !== true) names.want(sessionId);
    return chats.open(sessionId, listener, own, ahead, newSteps);
  },
});
