import { defineServer, linesAfter, turnRuns, type LinesEvent } from '@harness/extension-api';
import { applyEvent, boardOf, readBoard, settleAll, type BoardState } from './board.ts';
import { shared } from './shared.ts';

const keptBoards = 8;
const pause = 250;

type Kept = { ready: Promise<BoardState>; state: BoardState | null; waiting: LinesEvent[]; after(event: LinesEvent): LinesEvent; timer: ReturnType<typeof setTimeout> | null };

export default defineServer(shared, (api) => {
  const { core } = api;
  const boards = new Map<string, Kept>();
  const missing = new Set<string>();

  const soon = (sessionId: string): void => {
    const kept = boards.get(sessionId);
    if (kept === undefined || kept.timer !== null) return;
    kept.timer = setTimeout(() => {
      kept.timer = null;
      api.changed('board', sessionId);
    }, pause);
  };

  const load = (sessionId: string, file: string): Kept => {
    const known = boards.get(sessionId);
    boards.delete(sessionId);
    if (known !== undefined) {
      boards.set(sessionId, known);
      return known;
    }
    const kept = { state: null, waiting: [], timer: null } as unknown as Kept;
    kept.ready = core.transcripts.readSession(file).then(
      async (model) => {
        const state = await readBoard(model);
        kept.after = linesAfter(model);
        for (const event of kept.waiting) applyEvent(state, kept.after(event));
        kept.waiting = [];
        kept.state = state;
        return state;
      },
      (error: unknown) => {
        if (boards.get(sessionId) === kept) boards.delete(sessionId);
        throw error;
      },
    );
    boards.set(sessionId, kept);
    for (const [oldest, old] of boards) {
      if (boards.size <= keptBoards) break;
      if (old.timer !== null) clearTimeout(old.timer);
      boards.delete(oldest);
    }
    return kept;
  };

  core.transcripts.subscribe((event) => {
    if (event.type !== 'lines' || (event.file.kind !== 'transcript' && event.file.kind !== 'subagent')) return;
    const kept = boards.get(event.file.sessionId);
    if (kept === undefined) return;
    if (kept.state === null) kept.waiting.push(event);
    else applyEvent(kept.state, kept.after(event));
    soon(event.file.sessionId);
  });
  core.sessions.subscribe((event) => {
    if (event.type === 'session-added' && missing.delete(event.session.sessionId)) api.changed('board', event.session.sessionId);
  });
  core.context.subscribe(soon);
  core.states.subscribe((event) => {
    if (event.type === 'session-state' && !turnRuns(event.state)) soon(event.sessionId);
  });

  return {
    data: {
      async board(sessionId) {
        const listed = core.sessions.get(sessionId);
        if (listed === undefined) {
          missing.add(sessionId);
          if (missing.size > keptBoards) missing.delete(missing.values().next().value ?? sessionId);
          return null;
        }
        const state = await load(sessionId, listed.file).ready;
        const now = core.states.state(sessionId);
        if (!turnRuns(now)) settleAll(state, now.tasks);
        const context = await core.context.get(sessionId);
        return { ...boardOf(state, context?.percent ?? null, context?.modelName ?? null), ...(context?.modelName == null ? {} : { modelName: context.modelName }), ...(context?.effort == null ? {} : { effort: context.effort }) };
      },
    },
    actions: {},
  };
});
