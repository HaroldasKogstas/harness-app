import type { DatabaseSync } from 'node:sqlite';

export type ToolState = 'waits' | 'runs';

export type OpenTurn = { sessionId: string; tools: Record<string, ToolState>; updatedAt: number; cutAt: number | null };

export type TurnRecords = {
  start(sessionId: string): void;
  tool(sessionId: string, toolUseId: string, state: ToolState | null): void;
  end(sessionId: string): void;
  cut(sessionId: string): void;
  open(): OpenTurn[];
  endedAt(sessionId: string): number | null;
};

export const maxCutAgeMs = 60 * 60 * 1000;

export function createTurnRecords(db: DatabaseSync, now: () => number = Date.now): TurnRecords {
  const upsert = db.prepare("INSERT INTO turn_records (session_id, running, tools, updated_at, cut_at) VALUES (?, 1, '{}', ?, NULL) ON CONFLICT (session_id) DO UPDATE SET running = 1, tools = '{}', updated_at = excluded.updated_at, cut_at = NULL");
  const selectTools = db.prepare('SELECT tools FROM turn_records WHERE session_id = ? AND running = 1');
  const updateTools = db.prepare('UPDATE turn_records SET tools = ?, updated_at = ? WHERE session_id = ?');
  const finish = db.prepare("UPDATE turn_records SET running = 0, tools = '{}', updated_at = ?, cut_at = NULL WHERE session_id = ?");
  const markCut = db.prepare('UPDATE turn_records SET cut_at = updated_at WHERE session_id = ? AND running = 1');
  const selectOpen = db.prepare('SELECT session_id, tools, updated_at, cut_at FROM turn_records WHERE running = 1 ORDER BY session_id');
  const selectEnd = db.prepare('SELECT updated_at FROM turn_records WHERE session_id = ? AND running = 0');
  return {
    endedAt(sessionId) {
      const row = selectEnd.get(sessionId);
      return row === undefined ? null : Number(row.updated_at);
    },
    start: (sessionId) => void upsert.run(sessionId, now()),
    tool(sessionId, toolUseId, state) {
      const row = selectTools.get(sessionId);
      if (row === undefined) return;
      const tools = JSON.parse(String(row.tools)) as Record<string, ToolState>;
      if (state === null) delete tools[toolUseId];
      else tools[toolUseId] = state;
      updateTools.run(JSON.stringify(tools), now(), sessionId);
    },
    end: (sessionId) => void finish.run(now(), sessionId),
    cut: (sessionId) => void markCut.run(sessionId),
    open: () =>
      selectOpen.all().map((row) => ({
        sessionId: String(row.session_id),
        tools: JSON.parse(String(row.tools)) as Record<string, ToolState>,
        updatedAt: Number(row.updated_at),
        cutAt: row.cut_at === null ? null : Number(row.cut_at),
      })),
  };
}

export function cutOffRule(open: readonly OpenTurn[], attached: ReadonlySet<string>, now: number): { continue: string[]; banner: Array<{ sessionId: string; cutAt: number; told: boolean }> } {
  const cuts = open.filter((turn) => !attached.has(turn.sessionId));
  const safe = (turn: OpenTurn): boolean => turn.cutAt === null && now - turn.updatedAt < maxCutAgeMs && !Object.values(turn.tools).includes('runs');
  return {
    continue: cuts.filter(safe).map((turn) => turn.sessionId),
    banner: cuts.filter((turn) => !safe(turn)).map((turn) => ({ sessionId: turn.sessionId, cutAt: turn.cutAt ?? turn.updatedAt, told: turn.cutAt !== null })),
  };
}
