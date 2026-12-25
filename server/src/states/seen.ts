import type { DatabaseSync } from 'node:sqlite';
import type { TranscriptEvent } from '@harness/extension-api';
import type { SeenAction, SessionState, SessionStateEvent } from '@harness/protocol/sessions';
import { mainWindow, type TabsState } from '@harness/protocol/tabs';
import { groupsOf, layoutOf } from '@harness/protocol/tab-groups';
import type { AppRecords } from '../app-data/app-records.ts';
import { callEach } from '../listeners.ts';
import type { CoreSessionStates } from './session-states.ts';

export type WindowView = { focused: boolean; away: boolean; window?: string; input?: number };

export type Seen = CoreSessionStates & {
  view(window: object, view: WindowView | null): void;
  reload(): void;
  away(): boolean;
  focused(): boolean;
  lastInput(): number;
  subscribeAway(listener: (away: boolean) => void): () => void;
  mark(sessionId: string, action: SeenAction): () => void;
  lookedAt(sessionId: string): number;
  viewers(sessionId: string): string[];
};

export type SeenOptions = {
  db: DatabaseSync;
  states: CoreSessionStates;
  transcripts: { subscribe(listener: (event: TranscriptEvent) => void): () => void };
  sessions: { ready: Promise<void>; list(): ReadonlyArray<{ sessionId: string }> };
  appRecords?: Pick<AppRecords, 'facts' | 'subscribe'>;
  tabs: { state(window?: string): TabsState; subscribe(listener: (state: TabsState) => void): () => void };
  phoneWindow?: (window: string) => boolean;
  now?: () => number;
};

type Row = { viewed_at: number | null; read_at: number | null; unread_at: number | null; completed: number };

const noRow: Row = { viewed_at: null, read_at: null, unread_at: null, completed: 0 };

export function openSeen(options: SeenOptions): Seen {
  const { db, states } = options;
  const now = options.now ?? Date.now;
  const select = db.prepare('SELECT session_id, viewed_at, read_at, unread_at, completed FROM session_seen');
  const upsert = db.prepare(
    'INSERT INTO session_seen (session_id, viewed_at, read_at, unread_at, completed) VALUES (?, ?, ?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET viewed_at = excluded.viewed_at, read_at = excluded.read_at, unread_at = excluded.unread_at, completed = excluded.completed',
  );
  const listeners = new Set<(event: SessionStateEvent) => void>();
  const awayListeners = new Set<(away: boolean) => void>();
  const windows = new Map<object, WindowView>();
  const lookTimes = new Map<string, number>();
  const shown = new Map<string, string>();
  let viewing: ReadonlySet<string> = new Set();
  let away = false;
  let started = false;
  let firstStart = 0;
  let input = 0;

  const rows = new Map<string, Row>();

  function load(): void {
    rows.clear();
    for (const { session_id, ...row } of select.all() as Array<Row & { session_id: string }>) rows.set(session_id, row);
  }

  const rowOf = (sessionId: string): Row => rows.get(sessionId) ?? noRow;

  function write(sessionId: string, change: Partial<Row>): void {
    const row = { ...rowOf(sessionId), ...change };
    upsert.run(sessionId, row.viewed_at, row.read_at, row.unread_at, row.completed);
    rows.set(sessionId, row);
  }

  load();

  function compose(sessionId: string, state: SessionState): SessionState {
    const row = rowOf(sessionId);
    const completed = row.completed === 1 && state.state === 'needs-you';
    const looks = [row.viewed_at, row.read_at, options.appRecords?.facts(sessionId)?.lastFocusedAt ?? null].filter((time) => time !== null);
    const lastLook = looks.length === 0 ? null : Math.max(...looks);
    const ended = state.turnEnd !== null && (lastLook === null ? state.turnEnd >= firstStart : state.turnEnd > lastLook);
    const unread = row.unread_at !== null || (!viewing.has(sessionId) && ended);
    const base = completed ? { ...state, state: 'idle' as const, needs: null } : state;
    return { ...base, unread, completed, lastViewed: row.viewed_at, seenAt: lastLook, viewing: viewing.has(sessionId) };
  }

  const stateOf = (sessionId: string): SessionState => compose(sessionId, states.state(sessionId));

  const stopped = (sessionId: string): boolean => {
    const kind = states.state(sessionId).needs?.kind;
    return kind === 'error' || kind === 'cut-off';
  };

  function changed(sessionId: string): void {
    if (!started) return;
    const state = stateOf(sessionId);
    const text = JSON.stringify(state);
    if (shown.get(sessionId) === text) return;
    shown.set(sessionId, text);
    callEach(listeners, [{ type: 'session-state', sessionId, state }]);
  }

  function inView(): Array<{ window: string; input: number; sessions: string[] }> {
    return [...windows.values()].flatMap(({ focused, away: gone, window, input }) => {
      if (!focused || gone) return [];
      const tabsState = options.tabs.state(window);
      const shownTabs = new Set(groupsOf(layoutOf(tabsState)).map((group) => group.active));
      return [{ window: window ?? mainWindow, input: input ?? 0, sessions: tabsState.tabs.flatMap((tab) => (shownTabs.has(tab.id) && tab.page === null && tab.sessionId !== null ? [tab.sessionId] : [])) }];
    });
  }

  function lookedAt(sessionId: string): number {
    const row = rowOf(sessionId);
    return Math.max(lookTimes.get(sessionId) ?? row.viewed_at ?? 0, row.read_at ?? 0, options.appRecords?.facts(sessionId)?.lastFocusedAt ?? 0);
  }

  function look(): void {
    const nextAway = [...windows.values()].some((view) => view.away);
    const views = inView();
    for (const { window, input, sessions } of views) {
      const at = options.phoneWindow?.(window) === true ? now() : input;
      for (const id of sessions) lookTimes.set(id, Math.max(lookedAt(id), at));
    }
    const next = new Set(views.flatMap((view) => view.sessions));
    if (nextAway !== away) {
      away = nextAway;
      callEach(awayListeners, [away]);
    }
    const before = viewing;
    if (next.size === before.size && [...next].every((id) => before.has(id))) return;
    viewing = next;
    const time = now();
    for (const id of before) {
      if (next.has(id)) continue;
      write(id, { viewed_at: time, ...(!nextAway && stopped(id) ? { completed: 1 } : {}) });
      changed(id);
    }
    for (const id of next) {
      if (before.has(id)) continue;
      write(id, { viewed_at: time, unread_at: null });
      changed(id);
    }
  }

  function onRaw(event: SessionStateEvent): void {
    if (event.type === 'turn-finished') {
      if (viewing.has(event.sessionId)) write(event.sessionId, { viewed_at: Math.max(now(), event.at) });
      callEach(listeners, [event]);
    } else if (event.state.state !== 'needs-you' && rowOf(event.sessionId).completed === 1) {
      write(event.sessionId, { completed: 0 });
    }
    changed(event.sessionId);
  }

  function onLines(event: TranscriptEvent): void {
    if (event.type !== 'lines' || event.file.kind !== 'transcript') return;
    const times = event.lines.filter((line) => line.kind === 'prompt' && line.isSidechain !== true).map((line) => Date.parse(line.timestamp ?? ''));
    const time = Math.max(...times.filter(Number.isFinite));
    if (!Number.isFinite(time)) return;
    const sessionId = event.file.sessionId;
    const row = rowOf(sessionId);
    if (!stateOf(sessionId).unread || (row.read_at !== null && row.read_at >= time)) return;
    write(sessionId, { read_at: time, unread_at: row.unread_at !== null && row.unread_at < time ? null : row.unread_at });
    changed(sessionId);
  }

  const unsubscribers = [
    states.subscribe(onRaw),
    options.transcripts.subscribe(onLines),
    options.tabs.subscribe(() => look()),
    options.appRecords?.subscribe((sessionIds) => {
      for (const sessionId of sessionIds) changed(sessionId);
    }) ?? (() => {}),
  ];

  async function start(): Promise<void> {
    await Promise.all([states.ready, options.sessions.ready]);
    if (db.prepare('SELECT at FROM seen_start').get() === undefined) {
      const time = now();
      const firstSeen = db.prepare('INSERT INTO session_seen (session_id, read_at) VALUES (?, ?) ON CONFLICT (session_id) DO UPDATE SET read_at = excluded.read_at');
      db.exec('BEGIN');
      try {
        for (const { sessionId } of options.sessions.list()) firstSeen.run(sessionId, time);
        db.prepare('INSERT INTO seen_start (at) VALUES (?)').run(time);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      load();
    }
    firstStart = Number(db.prepare('SELECT at FROM seen_start').get()?.at ?? 0);
    started = true;
    for (const [sessionId, state] of Object.entries(states.all())) shown.set(sessionId, JSON.stringify(compose(sessionId, state)));
  }

  return {
    ready: start(),
    state: stateOf,
    all: () => Object.fromEntries(Object.entries(states.all()).map(([sessionId, state]) => [sessionId, compose(sessionId, state)])),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    harness: states.harness,
    subscribeEvents: states.subscribeEvents,
    recheck: states.recheck,
    view(window, view) {
      if (view === null) windows.delete(window);
      else windows.set(window, view);
      input = Math.max(input, view?.input ?? 0);
      look();
    },
    reload: load,
    away: () => away,
    focused: () => [...windows.values()].some((view) => view.focused),
    lastInput: () => input,
    lookedAt,
    viewers: (sessionId) => inView().flatMap(({ window, sessions }) => (sessions.includes(sessionId) ? [window] : [])),
    subscribeAway(listener) {
      awayListeners.add(listener);
      return () => awayListeners.delete(listener);
    },
    mark(sessionId, action) {
      const time = now();
      const before = rowOf(sessionId);
      if (action === 'read') write(sessionId, { read_at: time, unread_at: null, ...(stopped(sessionId) ? { completed: 1 } : {}) });
      else if (action === 'unread') write(sessionId, { unread_at: time });
      else if (states.state(sessionId).state === 'needs-you') write(sessionId, { completed: 1, read_at: time, unread_at: null });
      const after = rowOf(sessionId);
      changed(sessionId);
      return () => {
        const row = rowOf(sessionId);
        if (row.viewed_at !== after.viewed_at || row.read_at !== after.read_at || row.unread_at !== after.unread_at) return;
        write(sessionId, { ...before, completed: row.completed === after.completed ? before.completed : row.completed });
        changed(sessionId);
      };
    },
    close() {
      for (const unsubscribe of unsubscribers) unsubscribe();
      states.close();
    },
  };
}
