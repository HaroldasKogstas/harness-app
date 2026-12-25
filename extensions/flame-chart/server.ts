import fs from 'node:fs/promises';
import { defineServer, linesAfter, turnRuns, type LinesEvent } from '@harness/extension-api';
import { applyEvent, linkAgent, nextDoing, notePrompt, noteWork, readFlame, turnCount, turnView, type Doing, type FlameState } from './flame.ts';
import { parseKey, shared, turnKey } from './shared.ts';

const keptSessions = 8;
const pause = 400;

export const tables = ['CREATE TABLE ext_flame_chart_first_tokens (session_id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (session_id, at))'];

type Kept = { ready: Promise<FlameState>; state: FlameState | null; firsts: number[]; waiting: LinesEvent[]; after(event: LinesEvent): LinesEvent; touched: Set<number>; timer: ReturnType<typeof setTimeout> | null };

async function spawnCallOf(file: string): Promise<string | null> {
  try {
    const meta = JSON.parse(await fs.readFile(file.replace(/\.jsonl$/, '.meta.json'), 'utf8')) as { toolUseId?: unknown } | null;
    return typeof meta?.toolUseId === 'string' ? meta.toolUseId : null;
  } catch {
    return null;
  }
}

export default defineServer(shared, (api) => {
  const { core } = api;
  const doing = new Map<string, Doing>();
  const kept = new Map<string, Kept>();
  const missing = new Set<string>();
  const streams = new Set<string>();
  const asking = new Set<string>();
  const phases = new Map<string, 'live' | 'tasks' | 'idle'>();

  const flush = (sessionId: string, entry: Kept): void => {
    entry.timer = null;
    const last = entry.state?.turns.length ?? 0;
    api.changed('turn', turnKey(sessionId, null));
    for (const index of new Set([...entry.touched, last])) if (index > 0) api.changed('turn', turnKey(sessionId, index));
    entry.touched.clear();
  };

  const soon = (sessionId: string): void => {
    const entry = kept.get(sessionId);
    if (entry === undefined || entry.timer !== null) return;
    entry.timer = setTimeout(() => flush(sessionId, entry), pause);
  };

  const addFirst = (firsts: number[], at: number): void => {
    if (firsts.includes(at)) return;
    firsts.push(at);
    firsts.sort((a, b) => a - b);
  };

  const load = (sessionId: string, file: string): Kept => {
    const known = kept.get(sessionId);
    kept.delete(sessionId);
    if (known !== undefined) {
      kept.set(sessionId, known);
      return known;
    }
    const entry = { state: null, firsts: [], waiting: [], touched: new Set(), timer: null } as unknown as Kept;
    const stored = api.store.all<{ at: number }>('SELECT at FROM ext_flame_chart_first_tokens WHERE session_id = ?', [sessionId]);
    entry.ready = Promise.all([core.transcripts.readSession(file), stored]).then(
      async ([model, rows]) => {
        const state = await readFlame(model);
        entry.after = linesAfter(model);
        for (const event of entry.waiting) applyEvent(state, entry.after(event));
        for (const row of rows) addFirst(entry.firsts, Number(row.at));
        entry.waiting = [];
        entry.state = state;
        return state;
      },
      (error: unknown) => {
        if (kept.get(sessionId) === entry) kept.delete(sessionId);
        throw error;
      },
    );
    kept.set(sessionId, entry);
    for (const [oldest, old] of kept) {
      if (kept.size <= keptSessions) break;
      if (old.timer !== null) clearTimeout(old.timer);
      kept.delete(oldest);
    }
    return entry;
  };

  core.transcripts.subscribe((event) => {
    if (event.type !== 'lines' || (event.file.kind !== 'transcript' && event.file.kind !== 'subagent')) return;
    const entry = kept.get(event.file.sessionId);
    if (entry === undefined) return;
    if (entry.state === null) entry.waiting.push(event);
    else {
      const { state } = entry;
      const agentId = event.file.kind === 'subagent' ? event.file.agentId : undefined;
      for (const index of applyEvent(state, entry.after(event))) entry.touched.add(index);
      if (agentId !== undefined && !state.known.has(agentId)) {
        void spawnCallOf(event.file.path).then((callId) => {
          if (callId === null) return;
          linkAgent(state, agentId, callId);
          soon(event.file.sessionId);
        });
      }
    }
    soon(event.file.sessionId);
  });
  core.output.subscribe((event) => {
    streams.add(event.sessionId);
    const before = doing.get(event.sessionId) ?? { thinking: false, label: null };
    const now = nextDoing(before, event);
    if (event.kind === 'end') doing.delete(event.sessionId);
    else doing.set(event.sessionId, now);
    if (now.label !== before.label) soon(event.sessionId);
    const first = noteWork(asking, event);
    if (first === null) return;
    void api.store.run('INSERT INTO ext_flame_chart_first_tokens (session_id, at) VALUES (?, ?) ON CONFLICT (session_id, at) DO NOTHING', [event.sessionId, first]);
    const entry = kept.get(event.sessionId);
    if (entry === undefined) return;
    addFirst(entry.firsts, first);
    soon(event.sessionId);
  });
  core.liveEvents.subscribe((event) => {
    if (event.type !== 'prompt') return;
    streams.add(event.sessionId);
    const state = kept.get(event.sessionId)?.state;
    if (state != null && !event.text.trimStart().startsWith('/') && notePrompt(state, event.at)) soon(event.sessionId);
  });
  core.sessions.subscribe((event) => {
    if (event.type === 'session-added' && missing.delete(event.session.sessionId)) api.changed('turn', turnKey(event.session.sessionId, null));
  });
  core.states.subscribe((event) => {
    if (event.type !== 'session-state') return;
    const phase = turnRuns(event.state) ? 'live' : event.state.tasks ? 'tasks' : 'idle';
    if (phases.get(event.sessionId) === phase) return;
    phases.set(event.sessionId, phase);
    const state = kept.get(event.sessionId)?.state;
    if (phase !== 'live' && state != null) state.early = null;
    soon(event.sessionId);
  });

  return {
    data: {
      async turn(key) {
        const { sessionId, index } = parseKey(key);
        const listed = core.sessions.get(sessionId);
        if (listed === undefined) {
          missing.add(sessionId);
          if (missing.size > keptSessions) missing.delete(missing.values().next().value ?? sessionId);
          return null;
        }
        const entry = load(sessionId, listed.file);
        const state = await entry.ready;
        const now = core.states.state(sessionId);
        const live = turnRuns(now) || now.tasks;
        return { count: turnCount(state, live), turn: turnView(state, index, live, entry.firsts, streams.has(sessionId), doing.get(sessionId)?.label ?? null) };
      },
    },
    actions: {},
  };
}, { tables, sessionTables: [{ table: 'ext_flame_chart_first_tokens', column: 'session_id' }] });
