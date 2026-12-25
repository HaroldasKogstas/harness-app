import fs from 'node:fs/promises';
import { compareText, defineServer, linesAfter, type LinesEvent, type ListedSession, type SessionState } from '@harness/extension-api';
import { applyEvent, buildTrack, describe, isLive, viewOf, workedAt, type Look, type Meta, type SessionTrack } from './tracker.ts';
import { modelName, shared, type Blip } from './shared.ts';

const pause = 300;
const radarPause = 1000;
const closedAfter = 30_000;
const radarSpan = 2 * 60 * 60_000;

type Kept = { ready: Promise<SessionTrack>; track: SessionTrack | null; waiting: LinesEvent[]; after(event: LinesEvent): LinesEvent };

const nameOf = (listed: ListedSession): string => listed.name ?? listed.sessionId.slice(0, 8);

async function metaOf(file: string): Promise<Meta> {
  const text = await fs.readFile(file.replace(/\.jsonl$/, '.meta.json'), 'utf8').catch(() => '');
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null ? (value as Meta) : {};
  } catch {
    return {};
  }
}

function blipState(state: SessionState): Blip['state'] {
  if (state.state === 'running') return 'running';
  if (state.state === 'needs-you') return 'needs-you';
  return state.unread === true ? 'unread' : 'idle';
}

export default defineServer(shared, (api) => {
  const { core } = api;
  const tracks = new Map<string, Kept>();
  const keys = new Map<string, number | null>();
  const dirty = new Set<string>();
  const lively = new Set<string>();
  let counted = false;
  let everything = false;
  let open = false;
  let askedAt: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let radarTimer: ReturnType<typeof setTimeout> | undefined;

  const active = (): boolean => open || keys.size > 0;

  const close = (): void => {
    const now = Date.now();
    if (askedAt !== null && now - askedAt >= closedAfter) {
      open = false;
      askedAt = null;
    }
    for (const [id, at] of keys) if (at !== null && now - at >= closedAfter) keys.delete(id);
    if (!open) for (const id of tracks.keys()) if (!keys.has(id)) tracks.delete(id);
  };
  setInterval(close, closedAfter).unref();

  const soon = (sessionId?: string): void => {
    if (sessionId === undefined) everything = true;
    else dirty.add(sessionId);
    if (!active() || timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      const now = Date.now();
      if (open) {
        askedAt ??= now;
        api.changed('flow');
      }
      for (const [id, at] of keys) {
        if (!everything && !dirty.has(id)) continue;
        if (at === null) keys.set(id, now);
        api.changed('session', id);
      }
      dirty.clear();
      everything = false;
    }, pause);
  };
  const radarSoon = (): void => {
    if (radarTimer !== undefined) return;
    radarTimer = setTimeout(() => {
      radarTimer = undefined;
      api.changed('radar');
    }, radarPause);
  };

  const lookOf = async (sessionId: string): Promise<Look | null> => {
    const context = await core.context.get(sessionId).catch(() => null);
    return context === null ? null : { model: context.model, effort: context.effort };
  };

  const processes = (): Set<string> => new Set(core.registry.processes().map((process) => process.sessionId));

  const liveSessions = (): ListedSession[] => {
    const running = processes();
    const ids = new Set([...running, ...(counted ? lively : Object.keys(core.states.all()))]);
    return [...ids]
      .filter((id) => isLive(core.states.state(id), running.has(id)))
      .flatMap((id) => core.sessions.get(id) ?? [])
      .sort((a, b) => (a.created ?? 0) - (b.created ?? 0) || compareText(a.sessionId, b.sessionId));
  };

  const load = (listed: ListedSession): Kept => {
    const known = tracks.get(listed.sessionId);
    if (known !== undefined) return known;
    const kept = { track: null, waiting: [] } as unknown as Kept;
    kept.ready = core.transcripts.readSession(listed.file).then(
      (model) => {
        const track = buildTrack(listed.sessionId, model);
        kept.after = linesAfter(model);
        for (const event of kept.waiting) applyEvent(track, kept.after(event));
        kept.waiting = [];
        kept.track = track;
        return track;
      },
      (error: unknown) => {
        if (tracks.get(listed.sessionId) === kept) tracks.delete(listed.sessionId);
        throw error;
      },
    );
    tracks.set(listed.sessionId, kept);
    return kept;
  };

  core.transcripts.subscribe((event) => {
    if (!active() || event.type !== 'lines' || (event.file.kind !== 'transcript' && event.file.kind !== 'subagent')) return;
    const id = event.file.sessionId;
    const kept = tracks.get(id);
    if (kept === undefined) {
      if (open) soon(id);
      return;
    }
    if (kept.track === null) kept.waiting.push(event);
    else {
      const agentId = event.file.agentId;
      const fresh = event.file.kind === 'subagent' && agentId !== undefined && kept.track.agents.get(agentId)?.described !== true;
      applyEvent(kept.track, kept.after(event));
      if (fresh) {
        const track = kept.track;
        void metaOf(event.file.path).then((meta) => {
          describe(track, agentId, meta);
          soon(id);
        });
      }
    }
    soon(id);
  });
  const note = (sessionId: string, state: SessionState): void => void (isLive(state, false) ? lively.add(sessionId) : lively.delete(sessionId));
  core.states.ready?.then(
    () => {
      for (const [sessionId, state] of Object.entries(core.states.all())) note(sessionId, state);
      counted = true;
    },
    () => {},
  );
  core.states.subscribe((event) => {
    if (event.type === 'session-state') note(event.sessionId, event.state);
    soon(event.sessionId);
    radarSoon();
  });
  core.context.subscribe((sessionId) => {
    if (tracks.has(sessionId)) soon(sessionId);
    api.changed('look', sessionId);
  });
  core.registry.subscribe(() => {
    soon();
    radarSoon();
  });
  core.sessions.subscribe(() => {
    soon();
    radarSoon();
  });

  return {
    data: {
      async flow() {
        open = true;
        askedAt = null;
        const live = liveSessions();
        const ids = new Set(live.map((listed) => listed.sessionId));
        for (const id of tracks.keys()) if (!ids.has(id) && !keys.has(id)) tracks.delete(id);
        const now = Date.now();
        const sessions = await Promise.all(
          live.map(async (listed) => viewOf(await load(listed).ready, core.states.state(listed.sessionId), nameOf(listed), listed.project?.name ?? null, now, await lookOf(listed.sessionId))),
        );
        return { sessions };
      },
      async session(sessionId) {
        keys.set(sessionId, null);
        const listed = core.sessions.get(sessionId);
        if (listed === undefined) return null;
        return viewOf(await load(listed).ready, core.states.state(sessionId), nameOf(listed), listed.project?.name ?? null, Date.now(), await lookOf(sessionId));
      },
      async look(sessionId) {
        const look = await lookOf(sessionId);
        return look === null ? null : { model: modelName(look.model), effort: look.effort };
      },
      radar() {
        const now = Date.now();
        const running = processes();
        const blips: Blip[] = [];
        for (const listed of core.sessions.list()) {
          const state = core.states.state(listed.sessionId);
          const recent = (listed.lastActivity ?? 0) > now - radarSpan;
          if (!recent && !isLive(state, running.has(listed.sessionId))) continue;
          blips.push({ sessionId: listed.sessionId, name: nameOf(listed), state: blipState(state), since: workedAt(state, listed.lastActivity, now) });
        }
        return { blips };
      },
    },
    actions: {},
  };
});
