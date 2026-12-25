import type { ClientMessage } from './index.ts';
import type { GuardAnswer, GuardedAction } from './sessions.ts';

export const incognitoName = 'Incognito Session';

export const incognitoLine = 'Nothing of this Session stays on this PC when it ends.\nFiles that Claude changes stay, and the messages go to Anthropic as always.';

export const incognitoFacts = `${incognitoLine}\nWhile it runs, Claude keeps temporary files in a folder of its own. The folder goes away with the Session. After a crash, the next start of the Harness removes it.\nYour hooks and MCP servers can still write what they see.`;

export const incognitoAlert = 'An incognito Session needs you';

export const incognitoOver = 'This incognito Session is over, because nothing was kept to start it again. You can read it until you close its Tab.';

export const incognitoOff = {
  terminal: 'A Terminal keeps its output on this PC, so an incognito Session has none',
  dialog: 'This opens a Terminal, and an incognito Session has none. Do it in Settings, or in another Session',
  worktree: 'A new worktree stays on this PC with a name from the Prompt',
  away: 'An incognito Session runs on this PC only: the other PC would keep the Prompts that wait for it',
  admin: 'Admin mode writes each command into a log, so an incognito Session cannot have it',
  keepGoing: 'An incognito Session cannot run on by itself',
  keepWarm: 'An incognito Session cannot run on by itself',
  remoteControl: 'Remote Control shows the Session on claude.ai, so an incognito Session cannot have it',
  fork: 'A Fork needs a transcript, and an incognito Session has none',
  rewind: 'An incognito Session keeps no copies to go back to',
  rename: 'An incognito Session has one name: nothing keeps another one',
  marks: 'An incognito Session is gone when it ends, so there is nothing to keep a mark on',
  delete: 'Nothing of an incognito Session is kept, so there is nothing to delete. End it instead',
  move: 'An incognito Session cannot move to another Project',
  open: 'Only this Harness can open an incognito Session',
  link: 'A link to an incognito Session opens nothing later',
  compact: 'The auto-compact point of an incognito Session is set before it starts',
  side: 'The Side chat of an incognito Session uses the model of the Session',
  rider: 'Open in Rider writes the old text into a file, so an incognito Session cannot use it',
  engine: 'An incognito Session ends with its Engine. Close its Tab to end it',
} as const;

export type IncognitoOff = keyof typeof incognitoOff;

const refusedKinds: Partial<Record<ClientMessage['type'], IncognitoOff>> = {
  fork: 'fork',
  'engine-stop': 'engine',
  continue: 'engine',
  'open-anyway': 'engine',
  'fallback-move': 'open',
  'fallback-back': 'open',
  'session-action': 'open',
  'rewind-targets': 'rewind',
  'up-to-edit': 'rewind',
  rewind: 'rewind',
  'session-rename': 'rename',
  'move-check': 'move',
  'move-run': 'move',
  'delete-plan': 'delete',
  'delete-run': 'delete',
  'set-mark': 'marks',
  'keep-going': 'keepGoing',
  'keep-warm': 'keepWarm',
  'admin-mode': 'admin',
  'remote-control': 'remoteControl',
  'compact-window': 'compact',
  'side-pick': 'side',
  'terminal-new': 'terminal',
  'terminal-pane': 'terminal',
  'dialog-run': 'dialog',
  'import-retry': 'open',
};

export function namedSessions(message: ClientMessage): string[] {
  const named = message as { sessionId?: unknown; source?: unknown; sessionIds?: unknown; target?: { session?: unknown } | null };
  const form = message.type === 'admin-mode' && message.tab !== undefined ? `tab:${message.tab}` : undefined;
  return [named.sessionId, named.source, named.target?.session, form, ...(Array.isArray(named.sessionIds) ? named.sessionIds : [])].filter((id): id is string => typeof id === 'string');
}

export function incognitoRefusal(message: ClientMessage, isIncognito: (owner: string) => boolean): string | null {
  const why = refusedKinds[message.type];
  return why === undefined || !namedSessions(message).some(isIncognito) ? null : `${incognitoOff[why]}.`;
}

const guardReasons: Record<Exclude<GuardedAction, 'engine'>, IncognitoOff> = { rename: 'rename', rewind: 'rewind', 'move-to-terminal': 'open', delete: 'delete' };

export function incognitoGuard(action: GuardedAction, running: boolean): GuardAnswer {
  if (action !== 'engine') return { on: false, reason: incognitoOff[guardReasons[action]] };
  return running ? { on: true } : { on: false, reason: 'This incognito Session is over' };
}

export const incognitoLogBytes = 64 * 1024 * 1024;

type Raw = Record<string, unknown>;

const object = (value: unknown): Raw | null => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : null);

function parsed(line: string): Raw | null {
  try {
    return object(JSON.parse(line));
  } catch {
    return null;
  }
}

const keptSystem: ReadonlySet<unknown> = new Set(['init', 'compact_boundary', 'task_started', 'task_updated', 'task_notification']);

const longText = 2000;
const shortText = 200;
const cutNote = ' [An incognito Session keeps a limited size in memory, so the rest of this text is gone.]';
const onePixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

function shorter(value: unknown): unknown {
  if (typeof value === 'string') return value.length > longText ? `${value.slice(0, shortText)}${cutNote}` : value;
  if (Array.isArray(value)) return value.map(shorter);
  const raw = object(value);
  if (raw === null) return value;
  if (raw.type === 'base64' && typeof raw.data === 'string' && raw.data.length > longText) return { ...raw, media_type: 'image/png', data: onePixel };
  return Object.fromEntries(Object.entries(raw).map(([key, item]) => [key, shorter(item)]));
}

export function shortenedLine(line: string): string {
  if (line.length <= longText) return line;
  const raw = parsed(line);
  return raw === null ? '' : JSON.stringify(shorter(raw));
}

export function outputLogLine(line: string): string | null {
  if (line.startsWith('{"type":"stream_event"') && !line.includes('"message_delta"')) return null;
  const raw = parsed(line);
  if (raw === null) return null;
  if (raw.type === 'stream_event') return object(raw.event)?.type === 'message_delta' ? line : null;
  if (raw.type === 'system') return keptSystem.has(raw.subtype) ? line : null;
  if (raw.type === 'result') return JSON.stringify({ type: 'result', subtype: raw.subtype, uuid: raw.uuid, duration_ms: raw.duration_ms, stop_reason: raw.stop_reason });
  return raw.type === 'assistant' || raw.type === 'user' ? line : null;
}

const keptPrompt = 256 * 1024;

export function inputLogLine(line: string): string | null {
  if (!line.startsWith('{"type":"user"')) return null;
  const raw = parsed(line);
  if (raw === null || typeof raw.uuid !== 'string') return null;
  return JSON.stringify({ type: 'prompt-facts', uuid: raw.uuid, timestamp: new Date().toISOString(), ...(line.length > keptPrompt ? {} : { message: raw.message }), ...(Array.isArray(raw.inline_pastes) && raw.inline_pastes.length > 0 ? { inline_pastes: raw.inline_pastes } : {}), ...(object(raw.origin) === null ? {} : { origin: raw.origin }) });
}

export type LineLog = { add(line: string): void; lines(): readonly string[]; bytes(): number };

export function createLineLog(limit = incognitoLogBytes): LineLog {
  const lines: string[] = [];
  let bytes = 0;
  let from = 0;
  return {
    add(line) {
      const kept = line.length > limit / 4 ? shortenedLine(line) : line;
      lines.push(kept);
      bytes += kept.length;
      while (bytes > limit && from < lines.length) {
        const old = lines[from] ?? '';
        const short = shortenedLine(old);
        lines[from++] = short;
        bytes += short.length - old.length;
      }
    },
    lines: () => lines,
    bytes: () => bytes,
  };
}
