import fs from 'node:fs/promises';
import path from 'node:path';
import type { ContentBlock, ListedSession, RunningTask, SessionList, SessionModel, SessionState, TranscriptReader } from '@harness/extension-api';
import { endTarget, type ChatBackgroundTask, type ChatFocus, type ChatHeader, type ChatLive, type ChatRow, type ChatTask, type ChatToolCall, type ChatUpdate, type FindHit, type SendingPrompt, type ToolDetail } from '@harness/protocol/chat';
import { draftText, type DraftPart } from '@harness/protocol/draft';
import type { WarmSwitch } from '@harness/protocol/keep-warm';
import type { Log } from '@harness/protocol/log';
import type { Settings, TranscriptView } from '@harness/protocol/settings';
import { findInChat, type FindSearch } from './find.ts';
import { openQuestionOf } from './for-you.ts';
import { withForkMarks } from './forks.ts';
import { chatBuilder, type ChatTarget } from './model.ts';
import { headText } from '../git/head.ts';
import { promptMedia, toolDetail, toolFile, toolMedia, toolResultOf } from './tool-detail.ts';
import { isRemotePath, sessionFilesOf } from './turn-files.ts';
import { withWarmSwitches } from './warm-switches.ts';
import { withSideQuestions, type SideRecord } from './side-rows.ts';
import { stillSending } from './sending.ts';

export type ChatScroll = { row: string; offset: number };

export type ChatScrolls = { get(sessionId: string): ChatScroll | null; set(sessionId: string, scroll: ChatScroll | null): void };

export type ChatViews = { get(sessionId: string): TranscriptView | null; set(sessionId: string, view: TranscriptView): void };

export type ChatAsks = { closed(sessionId: string): string | null; close(sessionId: string, target: string): void };

export type ChatSettings = { current(): Pick<Settings, 'defaultTranscriptView' | 'proseWidth'>; subscribe(listener: () => void): () => void };

export type ChatsOptions = {
  sessions: SessionList;
  transcripts: Pick<TranscriptReader, 'readSession' | 'subscribe'>;
  live: LiveTurns;
  states: ChatStates;
  starting: (sessionId: string) => boolean;
  listed?: Promise<void>;
  scrolls: ChatScrolls;
  views: ChatViews;
  asks: ChatAsks;
  prompts: { parts(sessionId: string, uuid: string): DraftPart[] | null };
  settings: ChatSettings;
  search: FindSearch;
  log: Log;
  extraFolders?: (sessionId: string) => readonly string[];
  warm?: { switches(sessionId: string): WarmSwitch[]; onSwitch(listener: (sessionId: string) => void): () => void };
  sending?: (sessionId: string) => readonly SendingPrompt[];
  side?: { record(sessionId: string): SideRecord; subscribe(listener: (sessionId: string) => void): () => void };
};

export type ChatStates = { running(sessionId: string): boolean; background?(sessionId: string): readonly RunningTask[] | null; subscribe(listener: (sessionId: string) => void): () => void };

export const chatRuns = (state: SessionState): boolean => state.state === 'running' || state.tasks || (state.needs !== null && state.needs.kind !== 'error' && state.needs.kind !== 'cut-off');

export type LiveTurns = { get(sessionId: string): ChatLive | null; subscribe(listener: (sessionId: string) => void): () => void };

export type ChatHandle = { sessionId: string; view(view: TranscriptView): void; close(): void; load(part: number): void; jump(target: string): void; find(query: string): Promise<FindHit[]> };

export type Chats = {
  open(sessionId: string, listener: (update: ChatUpdate) => void, own?: { view: TranscriptView | undefined }, ahead?: boolean): ChatHandle;
  output(sessionId: string, toolUseId: string): Promise<string | null>;
  detail(sessionId: string, toolUseId: string): Promise<ToolDetail | null>;
  media(sessionId: string, toolUseId: string, index: number): Promise<{ mime: string; body: Buffer } | null>;
  promptMedia(sessionId: string, uuid: string, index: number): Promise<{ mime: string; body: Buffer } | null>;
  file(sessionId: string, toolUseId: string, index: number): Promise<string | null>;
  localFile(sessionId: string, file: string): Promise<string | null>;
  scroll(sessionId: string, scroll: ChatScroll | null): void;
  view(sessionId: string, view: TranscriptView): void;
  closeAsk(sessionId: string, target: string): void;
  reread(sessionId: string): void;
  close(): void;
};

type Full = { header: ChatHeader | null; rows: ChatRow[]; tasks: ChatTask[]; targets: ReadonlyMap<string, ChatTarget> };

type Chat = {
  sessionId: string;
  listener: (update: ChatUpdate) => void;
  full: Full | undefined;
  window: { lo: number; hi: number } | null;
  lastPart: number;
  focus: ChatFocus | null;
  restore: ChatScroll | null;
  view: TranscriptView | null;
  pending: string | null;
  waiting: Array<() => void>;
  jumps: number;
  rows: Map<string, string>;
  header: string | undefined;
  order: string;
  live: string;
  liveTimer: NodeJS.Timeout | undefined;
  reading: boolean;
  again: boolean;
  timer: NodeJS.Timeout | undefined;
  due: number;
  running: boolean;
  build: ReturnType<typeof chatBuilder>;
};

const settleMs = 50;
const subagentMs = 500;
const liveMs = 100;
const tailMs = 2000;
const tailBytes = 4096;
const outputBytes = 1024 * 1024;
const turnsPerPart = 30;
const partsInPage = 3;
const notFound: Full = { header: null, rows: [], tasks: [], targets: new Map() };

function partsOf(rows: readonly ChatRow[]): number[] {
  let turns = 0;
  return rows.map((row) => {
    const part = Math.floor(turns / turnsPerPart);
    if (row.kind === 'turn') turns++;
    return part;
  });
}

const gapWords: Array<[ChatRow['kind'], string]> = [
  ['turn', 'Turn'],
  ['report', 'Subagent report'],
  ['command', 'slash command'],
  ['compaction', 'compaction'],
];

function gapText(rows: readonly ChatRow[]): string {
  const counts = gapWords.flatMap(([kind, word]) => {
    const count = rows.filter((row) => row.kind === kind).length;
    return count === 0 ? [] : [String(count) + ' ' + word + (count === 1 ? '' : 's')];
  });
  const what = counts.length <= 1 ? (counts[0] ?? String(rows.length) + ' rows') : counts.slice(0, -1).join(', ') + ' and ' + counts.at(-1);
  return what + ' · not loaded yet · loads as you scroll';
}

const textOf = (block: ContentBlock): string =>
  typeof block.content === 'string' ? block.content : Array.isArray(block.content) ? block.content.map((item: { text?: unknown }) => (typeof item.text === 'string' ? item.text : '')).join('\n') : '';

async function readTail(file: string): Promise<string[] | null> {
  try {
    const handle = await fs.open(file);
    try {
      const { size } = await handle.stat();
      const start = Math.max(0, size - tailBytes);
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(size - start), 0, size - start, start);
      return buffer.toString('utf8', 0, bytesRead).replace(/\r?\n$/, '').split(/\r?\n/).slice(-5);
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}

function finalReplyPlace(rows: readonly ChatRow[], step: 1 | -1, from: string): ChatTarget | undefined {
  const start = rows.findIndex((row) => row.id === from);
  if (start < 0) return undefined;
  for (let index = start + step; index >= 0 && index < rows.length; index += step) {
    const row = rows[index];
    if (row?.kind === 'turn' && (row.replyKind === 'final' || row.replyKind === 'only')) return { row: row.id, open: false };
  }
  return undefined;
}

function backgroundCalls(rows: readonly ChatRow[]): ChatToolCall[] {
  return rows.flatMap((row) => (row.kind === 'turn' ? row.work.flatMap((item) => (item.kind === 'tool' && item.outputFile !== null ? [item] : [])) : []));
}

const newestLine = (tail: readonly string[] | null): string | null => tail?.findLast((line) => line.trim() !== '')?.trim() ?? null;

const startOf = (call: ChatToolCall): number | null => {
  const time = call.time === null ? NaN : Date.parse(call.time);
  return Number.isFinite(time) ? time : null;
};

export function transcriptTasks(rows: readonly ChatRow[]): ChatBackgroundTask[] {
  return rows.flatMap((row) =>
    row.kind !== 'turn'
      ? []
      : row.work.flatMap((item): ChatBackgroundTask[] => {
          if (item.kind !== 'tool') return [];
          if (item.outputFile !== null) return [{ id: item.id, kind: 'shell', title: item.description ?? (item.argument || item.label), startedAt: startOf(item), line: newestLine(item.tail), toolUseId: item.id, stoppable: false }];
          if (row.end !== null && item.subagent?.running === true) return [{ id: item.id, kind: 'agent', title: item.subagent.name, startedAt: startOf(item), line: item.subagent.now, toolUseId: item.id, stoppable: false }];
          return [];
        }),
  );
}

export function engineTasks(running: readonly RunningTask[], rows: readonly ChatRow[]): ChatBackgroundTask[] {
  const calls = new Map(rows.flatMap((row) => (row.kind === 'turn' ? row.work.flatMap((item) => (item.kind === 'tool' ? [[item.id, item] as const] : [])) : [])));
  return running.map((task) => {
    const call = task.toolUseId === undefined ? undefined : calls.get(task.toolUseId);
    const line = newestLine(call?.tail ?? null) ?? call?.subagent?.now ?? task.summary ?? task.lastTool;
    return { id: task.id, kind: task.kind, title: task.name, startedAt: task.startedAt, line, toolUseId: call?.id ?? null, stoppable: true };
  });
}

async function readStart(file: string): Promise<string | null> {
  try {
    const handle = await fs.open(file);
    try {
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(outputBytes), 0, outputBytes, 0);
      return buffer.toString('utf8', 0, bytesRead);
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}

export function openChats(options: ChatsOptions): Chats {
  const chats = new Set<Chat>();
  let complete = options.listed === undefined;
  const onListed = (): void => {
    complete = true;
    for (const chat of chats) if (chat.full === undefined) schedule(chat);
  };
  void options.listed?.then(onListed, onListed);

  function sourcesOf(listed: ListedSession): ListedSession[] {
    const sources: ListedSession[] = [];
    let link = listed.link;
    while (link?.kind === 'fork') {
      const source = options.sessions.get(link.source);
      if (source === undefined || source === listed || sources.includes(source)) break;
      sources.push(source);
      link = source.link;
    }
    return sources;
  }

  function readModel(listed: ListedSession): Promise<SessionModel> {
    const sources = sourcesOf(listed);
    return options.transcripts.readSession(listed.file, sources.length === 0 ? {} : { subagentFolders: sources.map((source) => path.join(path.dirname(source.file), source.sessionId, 'subagents')) });
  }

  async function read(chat: Chat): Promise<Full | null> {
    const listed = options.sessions.get(chat.sessionId);
    if (listed === undefined) return options.starting(chat.sessionId) ? { ...notFound, header: { project: null, branch: null, origin: 'harness', start: null, version: null } } : complete ? notFound : null;
    const children = options.sessions
      .list()
      .flatMap((session) => (session.link?.kind === 'child' && session.link.parent === chat.sessionId ? [{ sessionId: session.sessionId, name: session.name ?? session.sessionId, created: session.created }] : []));
    const session = await readModel(listed);
    chat.running = options.states.running(chat.sessionId);
    const model = chat.build(session, children, chat.running, listed.folder, options.extraFolders?.(chat.sessionId) ?? []);
    const rows = withSideQuestions(withWarmSwitches(withForkMarks(model.rows, model.targets, session, listed, options.sessions.list()), options.warm?.switches(chat.sessionId) ?? []), options.side?.record(chat.sessionId) ?? { entries: [], running: null });
    return {
      header: { project: listed.project, branch: model.branch !== 'HEAD' ? model.branch : listed.folder === null ? null : await headText(listed.folder), origin: listed.origin, start: model.start, version: model.version },
      rows: await withTails(chat, withPastes(chat.sessionId, rows)),
      tasks: model.tasks,
      targets: model.targets,
    };
  }

  function withPastes(sessionId: string, rows: ChatRow[]): ChatRow[] {
    const prompts = options.prompts;
    return rows.map((row) => {
      if (row.kind !== 'prompt') return row;
      const parts = prompts.parts(sessionId, row.id) ?? [];
      const files = parts.flatMap((part) => (part.kind === 'file' ? [part] : []));
      const pastes = row.pastes.length > 0 ? row.pastes : parts.flatMap((part) => (part.kind === 'paste' ? [part.text] : []));
      if (files.length === 0) return pastes === row.pastes ? row : { ...row, pastes };
      const { images: _images, ...rest } = row;
      return { ...rest, pastes, files, text: draftText(parts) };
    });
  }

  async function withTails(chat: Chat, rows: ChatRow[]): Promise<ChatRow[]> {
    const calls = backgroundCalls(rows);
    for (const call of calls) call.tail = await readTail(call.outputFile ?? '');
    if (calls.length > 0) setTimeout(() => chats.has(chat) && schedule(chat), tailMs).unref();
    return rows;
  }

  function windowOf(chat: Chat, rows: readonly ChatRow[], parts: readonly number[]): { lo: number; hi: number } {
    const last = parts.at(-1) ?? 0;
    const lastTurns = rows.filter((row, index) => row.kind === 'turn' && parts[index] === last).length;
    if (chat.window === null && chat.restore !== null) {
      const restore = chat.restore;
      const index = rows.findIndex((row) => row.id === restore.row);
      if (index >= 0) {
        const part = parts[index] ?? last;
        chat.focus = { id: 0, row: restore.row, offset: restore.offset, open: false };
        return { lo: Math.max(0, part - 1), hi: part };
      }
    }
    if (chat.window === null) return { lo: lastTurns < turnsPerPart ? Math.max(0, last - 1) : last, hi: last };
    let { lo, hi } = chat.window;
    if (hi >= chat.lastPart && last > chat.lastPart) hi = last;
    hi = Math.min(hi, last);
    lo = Math.min(Math.max(lo, hi - partsInPage + 1), hi);
    return { lo, hi };
  }

  const viewOf = (sessionId: string): TranscriptView => options.views.get(sessionId) ?? options.settings.current().defaultTranscriptView;

  function publish(chat: Chat): void {
    const full = chat.full;
    if (full === undefined) return;
    const parts = partsOf(full.rows);
    const window = windowOf(chat, full.rows, parts);
    chat.window = window;
    chat.lastPart = parts.at(-1) ?? 0;
    const partAt = (index: number): number => parts[index] ?? 0;
    const above = full.rows.filter((_, index) => partAt(index) < window.lo);
    const below = full.rows.filter((_, index) => partAt(index) > window.hi);
    const rows: ChatRow[] = [
      ...(above.length === 0 ? [] : [{ kind: 'gap' as const, id: 'gap-above', part: window.lo - 1, text: gapText(above) }]),
      ...full.rows.filter((_, index) => partAt(index) >= window.lo && partAt(index) <= window.hi),
      ...(below.length > 0 ? [{ kind: 'gap' as const, id: 'gap-below', part: window.hi + 1, text: gapText(below) }] : stillSending(full.rows, options.sending?.(chat.sessionId) ?? [])),
    ];
    const settings = options.settings.current();
    const view = chat.view ?? viewOf(chat.sessionId);
    const engine = options.states.background?.(chat.sessionId) ?? null;
    const background = engine === null ? transcriptTasks(full.rows) : engineTasks(engine, full.rows);
    const asked = openQuestionOf(full.rows, options.asks.closed(chat.sessionId));
    send(chat, { header: full.header, tasks: full.tasks, background, rows, order: rows.map((row) => row.id), live: options.live.get(chat.sessionId), focus: chat.focus, view, width: settings.proseWidth, ...(asked === null ? {} : { asked }) });
    chat.focus = null;
  }

  function send(chat: Chat, update: ChatUpdate): void {
    const header = JSON.stringify(update.header);
    const order = JSON.stringify(update.order);
    const rows = new Map(update.rows.map((row) => [row.id, JSON.stringify(row)]));
    const live = JSON.stringify([update.live, update.view, update.width, update.tasks, update.background, update.asked]);
    const changed = update.rows.filter((row) => chat.rows.get(row.id) !== rows.get(row.id));
    if (chat.header === header && chat.order === order && chat.live === live && changed.length === 0 && update.focus === null) return;
    chat.header = header;
    chat.order = order;
    chat.live = live;
    chat.rows = rows;
    chat.listener({ ...update, rows: changed });
  }

  async function refresh(chat: Chat): Promise<void> {
    if (chat.reading) {
      chat.again = true;
      return;
    }
    chat.reading = true;
    do {
      chat.again = false;
      let full: Full | null;
      try {
        full = await read(chat);
      } catch (error) {
        options.log('chat-read-failed', { sessionId: chat.sessionId, error: String(error) });
        full = chat.full === undefined ? notFound : null;
      }
      if (full !== null && chats.has(chat)) {
        chat.full = full;
        if (chat.pending !== null) focusOn(chat, chat.pending);
        chat.pending = null;
        publish(chat);
        for (const wake of chat.waiting.splice(0)) wake();
      }
    } while (chat.again && chats.has(chat));
    chat.reading = false;
  }

  function focusOn(chat: Chat, target: string): void {
    const full = chat.full;
    if (full === undefined) return;
    const turn = target.startsWith('turn:') ? target.slice('turn:'.length) : null;
    const finalReply = /^:(next|previous)-final-reply:/.exec(target);
    const reply = target.startsWith('reply:') ? target.slice('reply:'.length) : null;
    const place: ChatTarget | undefined =
      reply !== null
        ? { row: reply, open: false, mark: `reply-${reply}` }
        : finalReply !== null
        ? finalReplyPlace(full.rows, finalReply[1] === 'next' ? 1 : -1, target.slice(finalReply[0].length))
        : turn !== null
          ? full.rows.some((row) => row.id === `turn-${turn}`)
            ? { row: `turn-${turn}`, open: false }
            : full.targets.get(turn)
          : (full.targets.get(target) ?? (full.rows.some((row) => row.id === target) ? { row: target, open: false } : undefined));
    const index = place === undefined ? -1 : full.rows.findIndex((row) => row.id === place.row);
    if (place === undefined || index < 0) return;
    const part = partsOf(full.rows)[index] ?? 0;
    if (chat.window === null || part < chat.window.lo || part > chat.window.hi) chat.window = { lo: part, hi: part };
    chat.restore = null;
    chat.focus = { id: ++chat.jumps, row: place.row, offset: null, open: place.open, folds: place.folds ?? [], ...((target.startsWith('item:') || reply !== null) && place.mark !== undefined ? { mark: place.mark } : {}) };
  }

  function schedule(chat: Chat, ms = settleMs): void {
    const due = Date.now() + ms;
    if (chat.timer !== undefined && chat.due <= due) return;
    clearTimeout(chat.timer);
    chat.due = due;
    chat.timer = setTimeout(() => {
      chat.timer = undefined;
      void refresh(chat);
    }, ms);
  }

  function changed(sessionId: string, ms = settleMs): void {
    for (const chat of chats) if (chat.sessionId === sessionId) schedule(chat, ms);
  }

  function modelOf(sessionId: string): Promise<SessionModel> | null {
    const listed = options.sessions.get(sessionId);
    return listed === undefined ? null : readModel(listed);
  }

  function liveChanged(sessionId: string): void {
    for (const chat of chats) {
      if (chat.sessionId !== sessionId || chat.liveTimer !== undefined) continue;
      chat.liveTimer = setTimeout(() => {
        chat.liveTimer = undefined;
        if (chats.has(chat)) publish(chat);
      }, liveMs);
    }
  }

  const unsubscribers = [
    options.live.subscribe(liveChanged),
    options.states.subscribe((sessionId) => {
      for (const chat of chats) if (chat.sessionId === sessionId && chat.full !== undefined && chat.running !== options.states.running(sessionId)) schedule(chat);
      liveChanged(sessionId);
    }),
    options.settings.subscribe(() => chats.forEach(publish)),
    options.transcripts.subscribe((event) => {
      if (event.file.kind === 'transcript') changed(event.file.sessionId);
      if (event.file.kind === 'subagent') changed(event.file.sessionId, subagentMs);
    }),
    options.sessions.subscribe((event) => {
      if (event.type === 'session-removed') {
        changed(event.sessionId);
        return;
      }
      changed(event.session.sessionId);
      if (event.session.link?.kind === 'child') changed(event.session.link.parent);
      if (event.session.link?.kind === 'fork') changed(event.session.link.source);
    }),
    options.warm?.onSwitch((sessionId) => changed(sessionId)) ?? (() => {}),
    options.side?.subscribe((sessionId) => changed(sessionId)) ?? (() => {}),
  ];

  return {
    open(sessionId, listener, own) {
      const chat: Chat = {
        sessionId,
        listener,
        full: undefined,
        window: null,
        lastPart: 0,
        focus: null,
        restore: options.scrolls.get(sessionId),
        view: own === undefined ? null : (own.view ?? viewOf(sessionId)),
        pending: null,
        waiting: [],
        jumps: 0,
        rows: new Map(),
        header: undefined,
        order: '',
        live: '',
        liveTimer: undefined,
        reading: false,
        again: false,
        timer: undefined,
        due: 0,
        running: false,
        build: chatBuilder(),
      };
      chats.add(chat);
      void refresh(chat);
      return {
        sessionId,
        view(view) {
          chat.view = view;
          publish(chat);
        },
        close() {
          chats.delete(chat);
          clearTimeout(chat.timer);
          clearTimeout(chat.liveTimer);
          for (const wake of chat.waiting.splice(0)) wake();
        },
        load(part) {
          if (chat.window === null) return;
          const { lo, hi } = chat.window;
          if (part < lo) chat.window = { lo: part, hi: Math.min(hi, part + partsInPage - 1) };
          else if (part > hi) chat.window = { lo: Math.max(lo, part - partsInPage + 1), hi: part };
          publish(chat);
        },
        jump(target) {
          if (target === endTarget) {
            chat.window = null;
            chat.restore = null;
            publish(chat);
            return;
          }
          if (chat.full === undefined) {
            chat.pending = target;
            return;
          }
          focusOn(chat, target);
          publish(chat);
        },
        async find(query) {
          if (chat.full === undefined) await new Promise<void>((resolve) => chat.waiting.push(resolve));
          const full = chat.full;
          return full === undefined ? [] : findInChat(options.search, chat.sessionId, full.rows, full.targets, query);
        },
      };
    },
    scroll(sessionId, scroll) {
      options.scrolls.set(sessionId, scroll);
    },
    reread(sessionId) {
      for (const chat of chats) if (chat.sessionId === sessionId) void refresh(chat);
    },
    closeAsk(sessionId, target) {
      options.asks.close(sessionId, target);
      for (const chat of chats) if (chat.sessionId === sessionId) publish(chat);
    },
    view(sessionId, view) {
      options.views.set(sessionId, view);
      for (const chat of chats) if (chat.sessionId === sessionId) publish(chat);
    },
    async detail(sessionId, toolUseId) {
      const model = modelOf(sessionId);
      return model === null ? null : toolDetail(await model, sessionId, toolUseId);
    },
    async media(sessionId, toolUseId, index) {
      const model = modelOf(sessionId);
      return model === null ? null : toolMedia(await model, toolUseId, index);
    },
    async promptMedia(sessionId, uuid, index) {
      const model = modelOf(sessionId);
      return model === null ? null : promptMedia(await model, uuid, index);
    },
    async file(sessionId, toolUseId, index) {
      const model = modelOf(sessionId);
      return model === null ? null : toolFile(await model, toolUseId, index);
    },
    async localFile(sessionId, file) {
      const model = modelOf(sessionId);
      if (model === null || isRemotePath(file)) return null;
      return sessionFilesOf((await model).lines, options.sessions.get(sessionId)?.folder ?? null, options.extraFolders?.(sessionId) ?? []).has(file.toLowerCase()) ? file : null;
    },
    async output(sessionId, toolUseId) {
      const listed = options.sessions.get(sessionId);
      if (listed === undefined) return null;
      const model = await readModel(listed);
      const block = toolResultOf(model, toolUseId);
      if (block === undefined) return null;
      const text = textOf(block);
      const saved = /<persisted-output>[\s\S]*?saved to:\s*(.+?)\s*$/m.exec(text)?.[1];
      if (saved === undefined) return text;
      for (const file of outputFiles(saved, listed, options.sessions)) {
        const full = await readStart(file);
        if (full !== null) return full;
      }
      return text;
    },
    close() {
      for (const unsubscribe of unsubscribers) unsubscribe();
      for (const chat of chats) clearTimeout(chat.timer);
      chats.clear();
    },
  };
}

function outputFiles(saved: string, listed: ListedSession, sessions: SessionList): string[] {
  const name = path.win32.basename(saved);
  if (['', '.', '..'].includes(name)) return [];
  const source = listed.link?.kind === 'fork' ? sessions.get(listed.link.source) : undefined;
  return [listed, ...(source === undefined ? [] : [source])].flatMap((session) => sessions.links(session.sessionId).chain.map((id) => path.join(path.dirname(session.file), id, 'tool-results', name)));
}
