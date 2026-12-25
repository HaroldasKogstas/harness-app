import fsp from 'node:fs/promises';
import path from 'node:path';
import type { LinesEvent, ListedSession, LiveEvent, NeedsKind, RegistryProcess, RegistryWait, SessionRegistry, SessionState, SessionStateEvent, SessionStates, TranscriptEvent, TranscriptLine } from '@harness/extension-api';
import type { AppRecords } from '../app-data/app-records.ts';
import { callEach } from '../listeners.ts';
import { createReading, readBuffer } from '../transcript/lines.ts';
import { callsOf, createTurnStepper, isPingLine, toolUsesOf, turnStarts, type TurnStepper } from '../transcript/rules.ts';
import { wholeLines, type TranscriptWatcher } from '../transcript/watcher.ts';
import { createLineEvents, type LineEvents } from './line-events.ts';

export type WaitKind = Extract<NeedsKind, 'permission' | 'question' | 'plan'>;

export type HarnessStateInput = {
  sent(text: string, key?: string): void;
  prompt(quiet?: boolean): void;
  waiting(kind: WaitKind, detail: string | null, target?: string): void;
  answered(outcome?: string | null, next?: { kind: WaitKind; detail: string | null }, target?: string): void;
  result(outcome: 'done' | 'error' | 'limit' | 'stopped', at: number, text?: string): void;
  tasks(count: number): void;
  stopped(kind: 'error' | 'cut-off', reason?: string, told?: boolean): void;
  limitWait(resetsAt: number | null, name?: string | null): void;
  detach(): void;
};

export type CoreSessionStates = SessionStates & { ready: Promise<void>; harness(sessionId: string): HarnessStateInput; subscribeEvents(listener: (event: LiveEvent) => void): () => void; recheck(): void; close(): void };

export type SessionStatesOptions = {
  transcripts: Pick<TranscriptWatcher, 'subscribe' | 'ready'>;
  sessions: { ready: Promise<void>; list(): ReadonlyArray<Pick<ListedSession, 'sessionId' | 'file'>> };
  registry: SessionRegistry & { ready?: Promise<void> };
  appRecords?: Pick<AppRecords, 'facts' | 'subscribe'>;
  now?: () => number;
  endedAt?(sessionId: string): number | null;
};

const lateLineMs = 5000;

export const stopShownMs = 7 * 24 * 60 * 60 * 1000;

type Tail = {
  file: string;
  to: number;
  stepper: TurnStepper;
  lastLineAt: number | null;
  turnEnd: number | null;
  error: boolean;
  cutOff: boolean;
  reads: number;
  work: Promise<void>;
  waiting: LinesEvent[];
  unanswered: Map<string, string>;
  recent: Set<string>;
  events: LineEvents;
  ending: number | null;
  quiet: boolean;
};

type Harness = { running: boolean; wait: { kind: WaitKind; detail: string | null } | null; error: boolean | null; cutOff: boolean; tasks: number; turnEnd: number | null; limitWait: number | null; limitName: string | null; quiet: boolean };

const tailBytes = 256 * 1024;
const idleTailBytes = 32 * 1024;
const startLanes = 16;
const mostTailBytes = 16 * 1024 * 1024;

const idleState = (turnEnd: number | null): SessionState => ({ state: 'idle', needs: null, tasks: false, busy: false, turnEnd });

const active = (process: RegistryProcess): boolean => process.status === 'busy' || process.status === 'shell' || process.status === 'waiting';

export const toolWaitKind = (tool: string | undefined): WaitKind | null => (tool === 'AskUserQuestion' ? 'question' : tool === 'ExitPlanMode' ? 'plan' : null);

function waitKindOf(wait: RegistryWait | null, tool: string | undefined): WaitKind {
  if (wait === 'goal proposal') return 'plan';
  if (wait === 'dialog open') return 'question';
  if (wait === 'permission prompt' || wait === 'input needed') return toolWaitKind(tool) ?? (wait === 'input needed' ? 'question' : 'permission');
  return 'permission';
}

type ReadLines = { lines: Array<Omit<TranscriptLine, 'sidePath'>>; to: number };

const tellsTurn = (line: Omit<TranscriptLine, 'sidePath'>): boolean => line.isSidechain !== true && (turnStarts.has(line.kind) || line.kind === 'reply' || line.kind === 'api-error');

function holdsTurnEnd(lines: ReadLines['lines']): boolean {
  const stepper = createTurnStepper();
  const messages = new Set<string>();
  let quiet = false;
  return lines.some((line) => {
    const moves = stepper.step(line).map((step) => step.move);
    if (moves.includes('open')) quiet = isPingLine(line);
    if (tellsTurn(line)) messages.add(line.messageId ?? line.uuid);
    return moves.includes('end') && !quiet && messages.size > 1;
  });
}

async function readTail(file: string, first: number): Promise<ReadLines> {
  for (let bytes = first; ; bytes *= 8) {
    const read = await readFrom(file, bytes, true);
    if (read.whole || bytes >= mostTailBytes || (bytes < tailBytes ? holdsTurnEnd(read.lines) : read.lines.some(tellsTurn))) return read;
  }
}

async function readFrom(file: string, from: number, tail = false): Promise<ReadLines & { whole: boolean }> {
  const handle = await fsp.open(file, 'r');
  try {
    const { size } = await handle.stat();
    let start = tail ? Math.max(0, size - from) : from;
    const whole = start === 0;
    if (tail && start > 0) {
      const probe = Buffer.alloc(size - start);
      const { bytesRead } = await handle.read(probe, 0, probe.length, start);
      const newline = probe.subarray(0, bytesRead).indexOf(10);
      start = newline < 0 ? size : start + newline + 1;
    }
    const read = createReading();
    let to = start;
    while (to < size) {
      const buffer = await wholeLines(handle, to, size);
      if (buffer.length === 0) break;
      readBuffer(buffer, read);
      to += buffer.length;
    }
    return { lines: read.lines, to, whole };
  } finally {
    await handle.close();
  }
}

export function openSessionStates(options: SessionStatesOptions): CoreSessionStates {
  const tails = new Map<string, Tail>();
  const now = options.now ?? Date.now;
  const pass = setInterval(() => recheck(), 60 * 60 * 1000);
  pass.unref();
  const harnesses = new Map<string, Harness>();
  const listeners = new Set<(event: SessionStateEvent) => void>();
  const liveListeners = new Set<(event: LiveEvent) => void>();
  const shown = new Map<string, string>();
  let live = new Map<string, RegistryProcess[]>();
  let started = false;
  let closed = false;

  function emit(event: SessionStateEvent): void {
    if (!started) return;
    callEach(listeners, [event]);
  }

  function tell(event: LiveEvent | null, sessionId = event?.sessionId): void {
    if (event !== null && started && sessionId !== undefined && !harnesses.has(sessionId)) callEach(liveListeners, [event]);
  }

  const waitNames: Record<RegistryWait, string> = { 'permission prompt': 'Permission prompt', 'input needed': 'Input needed', 'sandbox request': 'Sandbox request', 'worker request': 'Worker request', 'dialog open': 'Dialog open', 'goal proposal': 'Goal proposal' };

  function tellWait(sessionId: string, before: RegistryProcess | undefined, after: RegistryProcess | undefined): void {
    if (after !== undefined && (before === undefined || before.waitingFor !== after.waitingFor)) {
      const tail = tails.get(sessionId);
      const last = [...(tail?.unanswered.entries() ?? [])].at(-1);
      const text = (last === undefined ? undefined : tail?.events.callText(last[0])) ?? (after.waitingFor === null ? 'Waiting' : waitNames[after.waitingFor]);
      tell({ type: 'wait', sessionId, at: now(), kind: waitKindOf(after.waitingFor, last?.[1]), text, ...(last === undefined ? {} : { target: last[0] }) });
    } else if (after === undefined && before !== undefined) {
      tell({ type: 'wait-end', sessionId, at: now(), outcome: null });
    }
  }

  const aged = (tail: Tail | undefined): boolean => tail?.lastLineAt != null && now() - tail.lastLineAt > stopShownMs;

  function stateOf(sessionId: string): SessionState {
    const harness = harnesses.get(sessionId);
    const tail = tails.get(sessionId);
    if (harness !== undefined) {
      const error = harness.error ?? (tail?.error === true && !aged(tail));
      const needs = harness.wait ?? (error ? { kind: 'error' as const, detail: null } : harness.cutOff ? { kind: 'cut-off' as const, detail: null } : null);
      const state = needs !== null ? 'needs-you' : harness.running ? 'running' : 'idle';
      const base: SessionState = { state, needs, tasks: harness.tasks > 0 && !harness.running, busy: (harness.running && harness.wait === null) || harness.tasks > 0, turnEnd: harness.turnEnd ?? tail?.turnEnd ?? null };
      return harness.limitWait === null ? base : { ...base, limitWait: harness.limitWait, ...(harness.limitName === null ? {} : { limitName: harness.limitName }) };
    }
    const processes = live.get(sessionId) ?? [];
    const turnEnd = tail?.turnEnd ?? null;
    const open = tail?.stepper.isOpen() === true;
    const waiting = processes.find((process) => process.status === 'waiting');
    const busy = processes.some((process) => process.status === 'busy' || process.status === 'shell');
    if (waiting !== undefined) {
      return { state: 'needs-you', needs: { kind: waitKindOf(waiting.waitingFor, [...(tail?.unanswered.values() ?? [])].at(-1)), detail: null }, tasks: false, busy, turnEnd };
    }
    const old = processes.length === 0 && aged(tail);
    const cutOff = tail !== undefined && tail.reads === 0 && open && !old && (tail.cutOff || processes.length === 0);
    const error = tail?.error === true && !old;
    if (error || cutOff) return { state: 'needs-you', needs: { kind: error ? 'error' : 'cut-off', detail: null }, tasks: false, busy, turnEnd };
    const running = processes.length > 0 && (tail === undefined ? busy : open);
    return { state: running ? 'running' : 'idle', needs: null, tasks: busy && !running, busy, turnEnd };
  }

  function recheck(): void {
    for (const sessionId of tails.keys()) changed(sessionId);
  }

  function changed(sessionId: string): void {
    if (!started) return;
    const state = stateOf(sessionId);
    const text = JSON.stringify(state);
    if (shown.get(sessionId) === text) return;
    shown.set(sessionId, text);
    emit({ type: 'session-state', sessionId, state });
  }

  function close(sessionId: string, tail: Tail, at: number): void {
    tail.stepper.close();
    tell(tail.events.end(at), sessionId);
    if (tail.quiet) return;
    tail.turnEnd = at;
    emit({ type: 'turn-finished', sessionId, at });
  }

  function settle(sessionId: string, tail: Tail | undefined): void {
    if (tail === undefined || !tail.stepper.isOpen() || harnesses.has(sessionId)) return;
    const endedAt = options.endedAt?.(sessionId) ?? null;
    if (endedAt === null || (tail.lastLineAt ?? Infinity) > endedAt + lateLineMs) return;
    tail.stepper.close();
    tail.events.end(endedAt);
    tail.unanswered.clear();
  }

  function finish(sessionId: string, tail: Tail, at: number): void {
    if (!started) {
      close(sessionId, tail, at);
      return;
    }
    const reading = tail.ending !== null;
    tail.ending = at;
    if (reading) return;
    void readMore(sessionId, tail).then(() => {
      const end = tail.ending ?? at;
      tail.ending = null;
      if (tail.stepper.isOpen()) close(sessionId, tail, end);
      changed(sessionId);
    });
  }

  function feed(sessionId: string, tail: Tail, line: Omit<TranscriptLine, 'sidePath'>): void {
    if (line.isSidechain === true) return;
    for (const event of tail.events.step(line)) tell(event);
    const time = Date.parse(line.timestamp ?? '');
    if (Number.isFinite(time)) tail.lastLineAt = time;
    if (line.kind === 'reply') for (const call of toolUsesOf(line)) tail.unanswered.set(call.id, call.name);
    if (line.kind === 'tool-result') for (const id of callsOf(line, 'tool_result')) tail.unanswered.delete(id);
    for (const step of tail.stepper.step(line)) {
      if (step.move === 'open') {
        tail.error = false;
        tail.cutOff = false;
        tail.quiet = isPingLine(line);
      }
      if (step.move !== 'end') continue;
      if (step.endedBy === 'api-error' && !tail.quiet) tail.error = true;
      tail.unanswered.clear();
      if (tail.quiet || line.forkedFrom !== undefined) continue;
      tail.turnEnd = Number.isFinite(time) ? time : Date.now();
      emit({ type: 'turn-finished', sessionId, at: tail.turnEnd });
    }
    if (started) settle(sessionId, tail);
  }

  const newTail = (file: string): Tail => ({
    file,
    to: 0,
    stepper: createTurnStepper(),
    lastLineAt: null,
    turnEnd: null,
    error: false,
    cutOff: false,
    reads: 0,
    work: Promise.resolve(),
    waiting: [],
    unanswered: new Map(),
    recent: new Set(),
    events: createLineEvents(path.basename(file, '.jsonl')),
    ending: null,
    quiet: false,
  });

  function readMore(sessionId: string, tail: Tail, first?: number): Promise<void> {
    tail.reads++;
    tail.work = tail.work.then(() => readRest(sessionId, tail, first));
    return tail.work;
  }

  async function readRest(sessionId: string, tail: Tail, first?: number): Promise<void> {
    try {
      const read = await (first === undefined ? readFrom(tail.file, tail.to) : readTail(tail.file, first));
      for (const line of read.lines) {
        tail.recent.add(line.uuid);
        feed(sessionId, tail, line);
      }
      tail.to = Math.max(tail.to, read.to);
    } catch {
      return;
    } finally {
      tail.reads--;
      if (tail.reads === 0) for (const event of tail.waiting.splice(0)) apply(sessionId, tail, event);
    }
  }

  function onTranscript(event: TranscriptEvent): void {
    if (closed || event.file.kind !== 'transcript') return;
    const sessionId = event.file.sessionId;
    if (event.type === 'gone') {
      if (tails.get(sessionId)?.file !== event.file.path) return;
      tails.delete(sessionId);
      changed(sessionId);
      return;
    }
    if (event.type !== 'lines') return;
    let tail = tails.get(sessionId);
    if (tail === undefined && !started) return;
    if (tail === undefined || event.from === 0) {
      tail = newTail(event.file.path);
      tails.set(sessionId, tail);
      if (event.from > 0) {
        tail.waiting.push(event);
        void readMore(sessionId, tail, tailBytes).then(() => changed(sessionId));
        return;
      }
    }
    if (tail.reads > 0) tail.waiting.push(event);
    else apply(sessionId, tail, event);
  }

  function apply(sessionId: string, tail: Tail, event: LinesEvent): void {
    if (event.to <= tail.to) return;
    const overlap = event.from < tail.to;
    for (const line of event.lines) if (!(overlap && tail.recent.has(line.uuid))) feed(sessionId, tail, line);
    tail.to = event.to;
    tail.recent.clear();
    changed(sessionId);
  }

  function onRegistry(processes: readonly RegistryProcess[]): void {
    if (closed) return;
    const before = live;
    live = new Map();
    for (const process of processes) live.set(process.sessionId, [...(live.get(process.sessionId) ?? []), process]);
    for (const sessionId of new Set([...before.keys(), ...live.keys()])) {
      const tail = tails.get(sessionId);
      settle(sessionId, tail);
      const was = (before.get(sessionId) ?? []).filter(active);
      const now = live.get(sessionId) ?? [];
      tellWait(sessionId, was.find((process) => process.status === 'waiting'), now.find((process) => process.status === 'waiting'));
      if (tail !== undefined && tail.stepper.isOpen() && !harnesses.has(sessionId) && was.length > 0 && !now.some(active)) {
        const idle = now.find((item) => was.some((process) => process.pid === item.pid));
        if (idle !== undefined) {
          finish(sessionId, tail, idle.statusUpdatedAt ?? Date.now());
        } else {
          void readMore(sessionId, tail).then(() => {
            if (tail.stepper.isOpen()) {
              tail.cutOff = true;
              tell(tail.events.cut(Date.now()), sessionId);
            }
            changed(sessionId);
          });
        }
      }
      changed(sessionId);
    }
  }

  function onAppRecords(sessionIds: ReadonlySet<string>): void {
    if (closed) return;
    for (const sessionId of sessionIds) {
      const tail = tails.get(sessionId);
      const edge = options.appRecords?.facts(sessionId)?.lastTurnEdgeAt ?? null;
      if (tail?.stepper.isOpen() === true && edge !== null && edge > (tail.lastLineAt ?? 0) && !harnesses.has(sessionId)) finish(sessionId, tail, edge);
      changed(sessionId);
    }
  }

  const unsubscribers = [options.transcripts.subscribe(onTranscript), options.registry.subscribe(onRegistry), options.appRecords?.subscribe(onAppRecords) ?? (() => {})];

  async function start(): Promise<void> {
    await Promise.all([options.transcripts.ready, options.sessions.ready, options.registry.ready]);
    onRegistry(options.registry.processes());
    const unread = [...options.sessions.list()];
    const readSome = async (): Promise<void> => {
      for (let next = unread.shift(); next !== undefined && !closed; next = unread.shift()) {
        const { sessionId, file } = next;
        if (tails.has(sessionId)) continue;
        const tail = newTail(file);
        tails.set(sessionId, tail);
        await readMore(sessionId, tail, live.has(sessionId) || harnesses.has(sessionId) ? tailBytes : idleTailBytes);
      }
    };
    await Promise.all(Array.from({ length: startLanes }, readSome));
    onAppRecords(new Set(tails.keys()));
    for (const [sessionId, tail] of tails) {
      settle(sessionId, tail);
      const processes = live.get(sessionId) ?? [];
      if (tail.stepper.isOpen() && processes.length > 0 && !processes.some(active)) tail.stepper.close();
    }
    started = true;
    for (const [sessionId, processes] of live) tellWait(sessionId, undefined, processes.find((process) => process.status === 'waiting'));
    for (const sessionId of new Set([...harnesses.keys(), ...tails.keys(), ...live.keys()])) changed(sessionId);
  }

  const ready = start();

  function harness(sessionId: string): HarnessStateInput {
    const update = (change: (state: Harness) => void): void => {
      let state = harnesses.get(sessionId);
      if (state === undefined) {
        state = { running: false, wait: null, error: null, cutOff: false, tasks: 0, turnEnd: tails.get(sessionId)?.turnEnd ?? null, limitWait: null, limitName: null, quiet: false };
        harnesses.set(sessionId, state);
      }
      change(state);
      changed(sessionId);
    };
    const tell = (event: LiveEvent): void => callEach(liveListeners, [event]);
    return {
      sent: (text, key) => tell({ type: 'prompt', sessionId, at: now(), text, ...(key === undefined ? {} : { key }) }),
      prompt: (quiet = false) =>
        update((state) => {
          Object.assign(state, { running: true, wait: null, error: false, cutOff: false, limitWait: null, limitName: null, quiet });
        }),
      waiting: (kind, detail, target) => {
        tell({ type: 'wait', sessionId, at: now(), kind, text: detail ?? kind, ...(target === undefined ? {} : { target }) });
        update((state) => {
          state.wait = { kind, detail };
        });
      },
      answered: (outcome = null, next, target) => {
        tell({ type: 'wait-end', sessionId, at: now(), outcome, ...(target === undefined ? {} : { target }) });
        update((state) => {
          state.wait = next ?? null;
        });
      },
      result: (end, at, text = '') => {
        const outcome = end !== 'stopped' && harnesses.get(sessionId)?.limitWait != null ? 'limit' : end;
        const quiet = harnesses.get(sessionId)?.quiet === true;
        if (outcome === 'done' && !quiet) tell({ type: 'finished', sessionId, at, text, tasks: harnesses.get(sessionId)?.tasks ?? 0, start: tails.get(sessionId)?.events.start() ?? 'unknown', ...(tails.get(sessionId)?.events.turn() == null ? {} : { target: tails.get(sessionId)?.events.turn() as string }) });
        if (outcome === 'error' && !quiet) tell({ type: 'error', sessionId, at, text: text === '' ? 'The Turn ended with an error.' : text });
        update((state) => {
          Object.assign(state, { running: false, wait: null, error: outcome === 'error' && !quiet, quiet: false });
          if (quiet) return;
          state.turnEnd = at;
          emit({ type: 'turn-finished', sessionId, at });
        });
      },
      tasks: (count) =>
        update((state) => {
          state.tasks = count;
        }),
      stopped: (kind, reason, told = false) => {
        if (!told) tell({ type: 'error', sessionId, at: now(), text: reason ?? (kind === 'cut-off' ? 'The Turn was cut off.' : 'The Session stopped.') });
        update((state) => {
          Object.assign(state, { running: false, wait: null, error: kind === 'error', cutOff: kind === 'cut-off' });
        });
      },
      limitWait: (resetsAt, name = null) =>
        update((state) => {
          state.limitWait = resetsAt;
          if (resetsAt !== null) state.error ??= false;
          state.limitName = resetsAt === null ? null : name;
        }),
      detach: () => {
        harnesses.delete(sessionId);
        settle(sessionId, tails.get(sessionId));
        changed(sessionId);
      },
    };
  }

  return {
    ready,
    state: (sessionId) => (harnesses.has(sessionId) || tails.has(sessionId) || live.has(sessionId) ? stateOf(sessionId) : idleState(null)),
    all: () => Object.fromEntries([...new Set([...harnesses.keys(), ...tails.keys(), ...live.keys()])].map((sessionId) => [sessionId, stateOf(sessionId)])),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    harness,
    subscribeEvents(listener) {
      liveListeners.add(listener);
      return () => liveListeners.delete(listener);
    },
    recheck,
    close() {
      closed = true;
      clearInterval(pass);
      for (const unsubscribe of unsubscribers) unsubscribe();
    },
  };
}
