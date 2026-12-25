import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import type { DatabaseSync } from 'node:sqlite';
import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk/core';
import { z } from 'zod';
import { isPingContent } from '@harness/protocol/keep-warm';
import type { ListedSession, StartedBy } from '@harness/protocol/sessions';
import { effortLevels, permissionModes } from '@harness/protocol/launch';
import { formSpans, queryTerms, type QueryTerm, type SearchKind, type SearchQuery } from '@harness/protocol/search';
import { adminToolNames, adminTools, type AdminToolDeps } from './admin-tools.ts';
import { promptLimits, readLimits, type AgentAnswer } from './agent-desk.ts';
import type { AgentReach } from './agent-reach.ts';
import { queuedPrompt } from './transcript/lines.ts';

export const harnessServerName = 'harness';

export const toolSessionLimit = 10;

export const findLimit = { standard: 20, most: 50 };

const scanMost = 200;

type Mode = (typeof permissionModes)[number];

export type NewSessionInput = { prompt: string; folder?: string; name?: string; model?: string; effort?: (typeof effortLevels)[number]; permissionMode?: Mode; worktree?: boolean; openTab?: boolean };

export type FindInput = { query?: string; role?: 'user' | 'assistant' | 'both'; project?: string; sessionId?: string; limit?: number };

export type StartCaller = string | { sessionId: string; mode: string; fromTool: boolean; device?: string; name?: string | null };

export type Started = { sessionId: string; name: string | null; folder: string; worktree: string | null; notes: string[] };

export type AgentToolDeps = {
  reach: Omit<AgentReach, 'tick' | 'hit' | 'nameOf'>;
  keepWarm(input: { action: 'on' | 'off' | 'status'; sessionId: string; hours?: number; minutes?: number }): Promise<{ ok: boolean; text: string }>;
  keepGoing(input: { action: 'on' | 'off' | 'status'; session: string }): Promise<{ ok: boolean; text: string }>;
  move(sessionId: string, target: string): { folder: string; name: string } | { error: string };
  budget(input: { action: 'status' | 'done'; sessionId: string }): string;
  admin: AdminToolDeps;
};

export function moveAnswer(found: { folder: string; name: string } | { error: string }, self: boolean): string {
  if ('error' in found) return found.error;
  return self ? `This Session moves to ${found.name} (${found.folder}) when this Turn ends.` : `The Session moves to ${found.name} (${found.folder}) when it is idle: at once if it is idle now.`;
}

const width: Record<Mode, number> = { plan: 0, dontAsk: 1, default: 2, acceptEdits: 3, auto: 4, bypassPermissions: 5 };

const modeOf = (value: string | null | undefined): Mode => (permissionModes as readonly string[]).includes(value ?? '') ? (value as Mode) : 'default';

export function cappedMode(caller: string | null | undefined, wanted: string | null | undefined): Mode {
  const own = modeOf(caller);
  const asked = modeOf(wanted);
  return width[asked] > width[own] ? own : asked;
}

export const isWider = (mode: string | null | undefined, than: string | null | undefined): boolean => width[modeOf(mode)] > width[modeOf(than)];

export type ToolSessions = { mark(sessionId: string, parentId: string, from?: { device?: string | undefined; name?: string | null | undefined }): void; fromTool(sessionId: string): boolean; parent(sessionId: string): string | null; startedBy(sessionId: string): StartedBy | null; all(): string[] };

export function openToolSessions(db: DatabaseSync, now: () => number = Date.now): ToolSessions {
  const insert = db.prepare(
    'INSERT INTO tool_sessions (session_id, parent_id, started_at, parent_device, parent_name) VALUES (?, ?, ?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET parent_id = excluded.parent_id, started_at = excluded.started_at, parent_device = excluded.parent_device, parent_name = excluded.parent_name',
  );
  const one = db.prepare('SELECT parent_id, parent_device, parent_name FROM tool_sessions WHERE session_id = ?');
  const every = db.prepare('SELECT session_id FROM tool_sessions');
  return {
    mark: (sessionId, parentId, from = {}) => void insert.run(sessionId, parentId, now(), from.device ?? null, from.name ?? null),
    fromTool: (sessionId) => one.get(sessionId) !== undefined,
    parent: (sessionId) => {
      const row = one.get(sessionId);
      return row === undefined ? null : String(row.parent_id);
    },
    startedBy: (sessionId) => {
      const row = one.get(sessionId);
      return row === undefined ? null : { sessionId: String(row.parent_id), ...(row.parent_device === null ? {} : { device: String(row.parent_device) }), ...(row.parent_name === null ? {} : { name: String(row.parent_name) }) };
    },
    all: () => every.all().map((row) => String(row.session_id)),
  };
}

export function startRefusal(input: { fromTool: boolean; working: number }): string | null {
  if (input.fromTool) return 'This Session was started by the new_session tool, and such a Session cannot start a Session. Do the work in this Session, or ask the user to start the Session.';
  if (input.working >= toolSessionLimit) return `${input.working} Sessions that the new_session tool started work now, and the limit is ${toolSessionLimit} at one time. Wait until one of them is idle, then call new_session again.`;
  return null;
}

export function trustRefusal(project: string): string {
  return `The folder ${project} is not trusted yet. Ask the user to open it one time in the Harness (New Session form) and to trust it. Then call new_session again.`;
}

export function startedText(started: Started, transcript: string, on?: string): string {
  return [
    `Started the Session ${started.sessionId}.`,
    `Name: ${started.name ?? 'none yet (the Engine names it from the Prompt)'}`,
    ...(on === undefined ? [] : [`Device: ${on}`]),
    `Folder: ${started.folder}${started.worktree === null ? '' : ` (a new worktree on the branch ${started.worktree})`}`,
    `Transcript: ${transcript}`,
    `Link: harness://session/${started.sessionId}`,
    ...started.notes,
    'It works on its first Prompt now. This tool does not wait for its reply.',
  ].join('\n');
}

export type Hit = { time: string; project: string; sessionId: string; name: string; role: 'user' | 'assistant'; uuid: string; text: string };

const nearWidth = 400;

type Terms = ReturnType<typeof queryTerms>;

const placeOf = (lower: string, term: QueryTerm): number => {
  const typed = lower.indexOf(term.text.toLowerCase());
  return typed >= 0 || term.stem === null ? typed : (formSpans(lower, [term])[0]?.[0] ?? -1);
};

export function nearText(text: string, terms: Terms): string {
  const lower = text.toLowerCase();
  const at = terms.include.map((term) => placeOf(lower, term)).find((index) => index >= 0) ?? -1;
  const start = at < 0 ? 0 : Math.min(Math.max(0, at - 150), Math.max(0, text.length - nearWidth));
  return text.slice(start, start + nearWidth).split(/\s+/).filter((word) => word !== '').join(' ');
}

export function matches(text: string, terms: Terms): boolean {
  const lower = text.toLowerCase();
  return terms.include.every((term) => placeOf(lower, term) >= 0) && !terms.exclude.some((term) => lower.includes(term.toLowerCase()));
}

const pad = (value: number): string => String(value).padStart(2, '0');

export function timeText(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso.slice(0, 16);
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

export function hitsText(hits: readonly Hit[], total: number, note: string | null, on?: string): string {
  const head = `${total} hits${total > hits.length ? `, the first ${hits.length}` : ''}`;
  const rows = hits.map((hit) => `\n${timeText(hit.time)}  ${hit.project}  ${hit.sessionId}  "${hit.name}"${on === undefined ? '' : `  on ${on}`}\n  ${hit.role} ${hit.uuid}: ${hit.text}`);
  return [head, ...(note === null ? [] : [note]), ...rows].join('\n');
}

const record = (value: unknown): Record<string, unknown> => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

export function messageOf(line: string, pings?: Set<string>, sent?: ReadonlySet<string>, queued?: Set<string>): { role: 'user' | 'assistant'; uuid: string; time: string; text: string } | null {
  if (!line.includes('"type":"user"') && !line.includes('"type":"assistant"') && !line.includes('"queued_command"')) return null;
  let row: Record<string, unknown>;
  try {
    row = record(JSON.parse(line));
  } catch {
    return null;
  }
  const prompt = row.type === 'attachment' && row.isSidechain !== true ? queuedPrompt(row, sent) : undefined;
  const role = prompt === undefined ? row.type : 'user';
  if ((role !== 'user' && role !== 'assistant') || row.isMeta === true || row.isSidechain === true || row.isCompactSummary === true || typeof row.uuid !== 'string') return null;
  if (prompt !== undefined && typeof prompt.source_uuid === 'string') queued?.add(prompt.source_uuid);
  if (prompt === undefined && queued?.has(row.uuid) === true) return null;
  const content = prompt === undefined ? record(row.message).content : prompt.prompt;
  if (pings !== undefined && (role === 'user' ? isPingContent(content) : typeof row.parentUuid === 'string' && pings.has(row.parentUuid))) {
    pings.add(row.uuid);
    return null;
  }
  const texts = typeof content === 'string' ? [content] : Array.isArray(content) ? content.flatMap((block) => (record(block).type === 'text' && typeof record(block).text === 'string' ? [String(record(block).text)] : [])) : [];
  const text = texts.join('\n').trim();
  return text === '' ? null : { role, uuid: row.uuid, time: typeof row.timestamp === 'string' ? row.timestamp : '', text };
}

export async function scan(file: string, sent: ReadonlySet<string>, keep: (message: NonNullable<ReturnType<typeof messageOf>>) => void): Promise<void> {
  const stream = fs.createReadStream(file, { encoding: 'utf8' });
  stream.on('error', () => {});
  const pings = new Set<string>();
  const queued = new Set<string>();
  try {
    for await (const line of readline.createInterface({ input: stream, crlfDelay: Infinity })) {
      const message = messageOf(line, pings, sent, queued);
      if (message !== null) keep(message);
    }
  } catch {}
}

export type FindDeps = {
  search(query: SearchQuery): Promise<ReadonlyArray<{ session: string }>>;
  sessions: { get(sessionId: string): ListedSession | undefined };
  sentPrompts?(sessionId: string): ReadonlySet<string>;
  building(): string | null;
};

const timeOf = (iso: string): number => Date.parse(iso) || 0;

const roleKinds: Record<'user' | 'assistant', SearchKind> = { user: 'prompt', assistant: 'reply' };

export async function findSessions(input: FindInput, deps: FindDeps, on?: string): Promise<string> {
  const limit = Math.max(1, Math.min(findLimit.most, Math.floor(input.limit ?? findLimit.standard)));
  const roles: Array<'user' | 'assistant'> = input.role === 'user' || input.role === 'assistant' ? [input.role] : ['user', 'assistant'];
  const terms = queryTerms(input.query ?? '');
  const projectOf = (session: ListedSession): string => session.project?.name ?? session.folder ?? '-';
  const hitOf = (session: ListedSession, message: NonNullable<ReturnType<typeof messageOf>>): Hit => ({ time: message.time, project: projectOf(session), sessionId: session.sessionId, name: session.name ?? '', role: message.role, uuid: message.uuid, text: nearText(message.text, terms) });
  const fits = (message: NonNullable<ReturnType<typeof messageOf>>): boolean => roles.includes(message.role) && matches(message.text, terms);
  if (input.sessionId !== undefined && input.sessionId !== '') {
    const session = deps.sessions.get(input.sessionId);
    if (session === undefined) return `No Session has the ID ${input.sessionId}. Search without sessionId to find its ID.`;
    const hits: Hit[] = [];
    await scan(session.file, deps.sentPrompts?.(session.sessionId) ?? new Set(), (message) => {
      if (fits(message)) hits.push(hitOf(session, message));
    });
    return hitsText(hits.slice(0, limit), hits.length, null, on);
  }
  if (terms.include.length === 0) return 'Give a query with at least one word, or a sessionId to read one Session.';
  const wantedProject = input.project?.trim().toLowerCase() ?? '';
  const inProject = (session: ListedSession): boolean =>
    wantedProject === '' || session.project?.name.toLowerCase() === wantedProject || [session.project?.path, session.folder].some((folder) => folder != null && path.resolve(folder).toLowerCase() === path.resolve(input.project ?? '').toLowerCase());
  const found = await deps.search({ main: input.query ?? '', name: '', scope: roles.map((role) => roleKinds[role]) });
  const sessions = found.flatMap((match) => {
    const session = deps.sessions.get(match.session);
    return session !== undefined && inProject(session) ? [session] : [];
  });
  const perSession = Math.max(1, Math.ceil(limit / 4));
  const hits: Hit[] = [];
  let total = 0;
  let scanned = 0;
  for (const session of sessions) {
    if (hits.length >= limit || scanned >= scanMost) break;
    scanned += 1;
    const own: Hit[] = [];
    await scan(session.file, deps.sentPrompts?.(session.sessionId) ?? new Set(), (message) => {
      if (fits(message)) own.push(hitOf(session, message));
    });
    own.sort((a, b) => timeOf(b.time) - timeOf(a.time));
    total += own.length;
    hits.push(...own.slice(0, perSession));
  }
  const notes = [deps.building(), scanned >= scanMost && scanned < sessions.length ? `The search read the best ${scanMost} of ${sessions.length} Sessions that hold the words. Add words or a project to narrow it.` : null].filter((note) => note !== null);
  return hitsText(hits.slice(0, limit), total, notes.length === 0 ? null : notes.join('\n'), on);
}

const reply = (value: string) => ({ content: [{ type: 'text' as const, text: value }] });

async function answered(run: () => Promise<string | AgentAnswer>) {
  try {
    const answer = await run();
    if (typeof answer === 'string') return reply(answer);
    return answer.error ? { ...reply(answer.text), isError: true } : reply(answer.text);
  } catch (error) {
    return { ...reply(`The tool failed: ${error instanceof Error ? error.message : String(error)}`), isError: true };
  }
}

export const sendPromptTool = `mcp__${harnessServerName}__send_prompt`;

export const quietTools = ['list_devices', 'find_sessions', 'read_session', 'keep_warm', 'keep_going', 'budget', ...adminToolNames].map((name) => `mcp__${harnessServerName}__${name}`);

const deviceText = 'The name of a PC of the user, its ID, or this. list_devices shows the names.';

export function findTool(find: (input: FindInput & { device?: string }) => Promise<string | AgentAnswer>) {
  return tool(
    'find_sessions',
    'Search the Sessions (conversations) on each PC of the user through the search index of the Harness. It only reads. A hit on another PC names it, and the first line names each PC that did not answer. The query holds words that must all be in one message, in any case, and a plain word also matches its other forms (renaming finds rename); a phrase in "double quotes"; and -word to exclude a word. Each hit gives the time, the Project, the Session ID, the Session name, the role, the uuid of the message, and the text near the match. The Sessions that match the words best come first, with at most a quarter of the hits from one Session; in a Session, the newest hit comes first. Build a link to a message as harness://session/<Session ID>?at=<uuid>. With sessionId and no query, it gives the messages of that Session in order.',
    {
      query: z.string().optional().describe('Words, "a phrase", -excluded. Needed unless sessionId is given.'),
      role: z.enum(['user', 'assistant', 'both']).optional().describe('user: the messages of the user only; assistant: the replies only. Default: both.'),
      project: z.string().optional().describe('A Project name or folder path, to search one Project.'),
      sessionId: z.string().optional().describe('Search inside one Session, oldest first. With no query: each message of the Session in order.'),
      device: z.string().optional().describe(`Search one PC only. ${deviceText} Default: all PCs.`),
      limit: z.number().int().optional().describe(`The most hits to show for each PC. Default ${findLimit.standard}, at most ${findLimit.most}.`),
    },
    (input) => answered(() => find(input)),
    { annotations: { readOnlyHint: true } },
  );
}

export function agentTools(deps: AgentToolDeps, caller: string) {
  return [
    tool(
      'new_session',
      'Start a new Session of the Harness with a first Prompt, on this PC or on another PC of the user. The new Session shows in the Sidebar and, by default, gets a Tab next to this Session that does not take the focus. It returns when the Session starts, with its ID, name, folder, transcript path, and link harness://session/<id>; it does not wait for the reply. The new Session knows nothing of this conversation, so the Prompt must stand alone. Its permission mode is never wider than the mode of this Session.',
      {
        prompt: z.string().min(1).describe('The first Prompt. It stands alone: the goal, the context, the files, and what "done" is.'),
        folder: z.string().optional().describe('A folder path, or the name of a Project of the Sidebar. Default: the folder of this Session. On another PC: a Project or a folder there. Default there: the same Project.'),
        device: z.string().optional().describe(`${deviceText} Default: this PC. When only one other PC has the Project, or when folder is on a drive of another PC, the Session starts there.`),
        notify: z.boolean().optional().describe('true: when the first Turn of the new Session ends, the Harness sends you its last reply by itself. Default: false.'),
        name: z.string().optional().describe('The name of the Session. Default: the Engine names it from the Prompt.'),
        model: z.string().optional().describe('A model, such as opus, sonnet, or haiku: the newest model of that family. Or a full model ID. Default: the default of the New Session form.'),
        effort: z.enum(effortLevels).optional().describe('The effort. Default: the default of the New Session form.'),
        permissionMode: z.enum(permissionModes).optional().describe('The permission mode. Default: the default of the New Session form. A mode wider than the mode of this Session becomes the mode of this Session.'),
        worktree: z.boolean().optional().describe('true: start in a new git worktree of the folder, on a new branch.'),
        openTab: z.boolean().optional().describe('false: no Tab. Default: true.'),
      },
      (input) => answered(() => deps.reach.start(input, caller)),
    ),
    tool(
      'list_devices',
      'List each PC of the user that runs the Harness: its name, if it is on, if its Sessions can be reached and why not, its newest Projects with their folders, and the Sessions that work there now. The Sessions of all these PCs work together: find_sessions, read_session, send_prompt, and new_session reach each of them, and a Session ID is enough to name a Session on any PC.',
      {},
      () => answered(async () => deps.reach.devices()),
      { annotations: { readOnlyHint: true }, searchHint: 'the PCs of the user, laptop, other computer, devices' },
    ),
    findTool((input) => deps.reach.find(input, caller)),
    tool(
      'read_session',
      `Read one Session on any PC of the user: its state (it works, it is idle, or it waits for the user and for what), its PC, Project, model, and permission mode, and its last messages in full text. It only reads. For a search in a Session, use find_sessions with sessionId.`,
      {
        sessionId: z.string().min(1).describe('The Session ID, from find_sessions or list_devices.'),
        messages: z.number().int().min(1).max(readLimits.most).optional().describe(`How many of the last messages to show. Default ${readLimits.standard}, at most ${readLimits.most}, and at most ${readLimits.characters} characters in all.`),
      },
      (input) => answered(() => deps.reach.read(input, caller)),
      { annotations: { readOnlyHint: true }, searchHint: 'state and last messages of another Session, also on another PC' },
    ),
    tool(
      'send_prompt',
      'Send a Prompt to another Session on any PC of the user, to give its agent an instruction or to ask it something. The Session keeps its own context, so name what it needs to know from this conversation. It sees that an agent wrote the Prompt and not the user. The tool returns at once. When the Turn of that Session ends, the Harness sends you its last reply by itself: do not wait, and do not ask for it. It refuses when that Session has more rights than this one, when only one of the two runs in bypassPermissions, when Admin mode is on there and not here, and when it waits for the user. Such a step is for the user: tell him. A Prompt never carries the approval of the user, so the other agent often cannot do an administrator step for you: run it yourself with run_as_admin and its sessionId.',
      {
        sessionId: z.string().min(1).describe('The Session ID, from find_sessions or list_devices.'),
        prompt: z.string().min(1).max(promptLimits.characters).describe('The instruction or the question: what to do, what you know already, and what to report back.'),
        notify: z.boolean().optional().describe('false: send you no reply. Default: true.'),
      },
      (input) => answered(() => deps.reach.send(input, caller)),
      { searchHint: 'message or instruct the agent of another Session, also on another PC' },
    ),
    tool(
      'keep_warm',
      'Keep warm: while a Session is idle, the Harness pings it before its prompt cache ends, so that the next Prompt does not read the whole context again. Each ping costs a read of the whole context from the cache. Default: on for the time of the setting. With action status, it shows the state.',
      {
        action: z.enum(['on', 'off', 'status']).optional().describe('Default: on.'),
        hours: z.number().optional().describe('How long to keep the Session warm. Default: the setting.'),
        minutes: z.number().int().optional().describe('How often to ping, 1 to 59 minutes. Default: the setting.'),
        sessionId: z.string().optional().describe('A Session on any PC of the user. Default: this Session.'),
      },
      (input) =>
        answered(async () => {
          const given = { action: input.action ?? ('on' as const), sessionId: input.sessionId ?? caller, ...(input.hours === undefined ? {} : { hours: input.hours }), ...(input.minutes === undefined ? {} : { minutes: input.minutes }) };
          return (await deps.reach.there('keep_warm', given, caller)) ?? (await deps.keepWarm(given)).text;
        }),
    ),
    tool(
      'keep_going',
      'Keep going: while it is on, the Harness sends a Prompt to the Session after it stands idle for some minutes, so that long work with nobody at the PC goes on. Turn it on at the start of such work, and off at the end.',
      {
        action: z.enum(['on', 'off', 'status']).describe('on, off, or status.'),
        sessionId: z.string().optional().describe('A Session on any PC of the user. Default: this Session.'),
      },
      (input) => answered(async () => (await deps.reach.there('keep_going', { action: input.action, sessionId: input.sessionId ?? caller }, caller)) ?? (await deps.keepGoing({ action: input.action, session: input.sessionId ?? caller })).text),
    ),
    tool(
      'move_session',
      'Move a Session to another Project: its transcript and Session folder go to the project folder of the target, and the Session ID stays. The move runs when the Session is idle, so this Session moves when this Turn ends.',
      {
        target: z.string().min(1).describe('The name of a Project of the Sidebar, or a folder path.'),
        sessionId: z.string().optional().describe('A Session on any PC of the user. Default: this Session.'),
      },
      (input) => answered(async () => (await deps.reach.there('move_session', { target: input.target, sessionId: input.sessionId ?? caller }, caller)) ?? moveAnswer(deps.move(input.sessionId ?? caller, input.target), (input.sessionId ?? caller) === caller)),
    ),
    tool(
      'budget',
      'Budget: the usage budget that the user gave a Session with the directive lines /weekly, /weekly-fable, and /by. It shows each limit with its start, aim, cap, and spend, the time, and the budget lines for the Prompt of a new overseer in a handoff. Call it with action done when the task is done, so that the Harness sends no more budget messages.',
      {
        action: z.enum(['status', 'done']).optional().describe('Default: status.'),
        sessionId: z.string().optional().describe('A Session on any PC of the user. Default: this Session.'),
      },
      (input) =>
        answered(async () => {
          const given = { action: input.action ?? ('status' as const), sessionId: input.sessionId ?? caller };
          if (given.action === 'status') return (await deps.reach.there('budget', { action: 'status', sessionId: given.sessionId }, caller)) ?? deps.budget(given);
          return deps.reach.deviceOf(given.sessionId) === null ? deps.budget(given) : 'The budget did not end. For a Session on another PC, this tool only shows the budget: that Session or the user ends it.';
        }),
    ),
    ...adminTools(deps.admin, caller),
  ];
}

export const harnessInstructions =
  'The user can run the Harness on more than one PC, and the Sessions of all his PCs work together. When he speaks of another PC, of his laptop, or of another Session or agent, use these tools: list_devices shows his PCs and what works there, find_sessions and read_session find and read a Session on each PC, send_prompt gives the agent of another Session an instruction and brings its last reply back by itself, and new_session starts a Session on a PC. run_as_admin with a sessionId runs a command with administrator rights on another PC, while the user has Admin mode on in both Sessions. A Session ID is enough to name a Session on any PC.';

export function harnessServer(deps: AgentToolDeps, caller: string): McpSdkServerConfigWithInstance {
  return createSdkMcpServer({ name: harnessServerName, version: '1.0.0', instructions: harnessInstructions, tools: agentTools(deps, caller) });
}
