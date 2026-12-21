import type { DatabaseSync } from 'node:sqlite';
import { searchKinds, type SearchKind } from '@harness/protocol/search';

export type RowTable = {
  fill(db: DatabaseSync): void;
  put(row: number, session: string, kind: SearchKind): void;
  reset(): void;
  ensure(db: DatabaseSync, rows: Iterable<number>): void;
  session(row: number): number;
  kind(row: number): number;
  turn(row: number): number;
  sessionId(session: number): string;
  prompts(session: number): number;
};

export const noTurn = 0;

export function createRowTable(): RowTable {
  let filled = false;
  let sessionOf = new Int32Array(0);
  let kindOf = new Int8Array(0);
  let turnOf = new Int32Array(0);
  let ids: string[] = [];
  let idOf = new Map<string, number>();
  let lastPrompt = new Map<number, number>();
  let promptCount: number[] = [];

  function grow(row: number): void {
    if (row < sessionOf.length) return;
    const size = Math.max(1024, row * 2);
    const sessions = new Int32Array(size).fill(-1);
    sessions.set(sessionOf);
    const kinds = new Int8Array(size);
    kinds.set(kindOf);
    const turns = new Int32Array(size);
    turns.set(turnOf);
    sessionOf = sessions;
    kindOf = kinds;
    turnOf = turns;
  }

  function store(row: number, session: string, kind: SearchKind): void {
    grow(row);
    let id = idOf.get(session);
    if (id === undefined) {
      id = ids.length;
      ids.push(session);
      idOf.set(session, id);
    }
    sessionOf[row] = id;
    kindOf[row] = searchKinds.indexOf(kind);
    if (kind === 'prompt') {
      lastPrompt.set(id, row);
      promptCount[id] = (promptCount[id] ?? 0) + 1;
    }
    turnOf[row] = kind === 'name' || kind === 'subagent' ? noTurn : (lastPrompt.get(id) ?? -(id + 1));
  }

  return {
    fill(db) {
      if (filled) return;
      for (const row of db.prepare('SELECT rowid AS row, session, kind FROM search ORDER BY rowid').iterate()) store(Number(row.row), String(row.session), row.kind as SearchKind);
      filled = true;
    },
    put(row, session, kind) {
      if (filled) store(row, session, kind);
    },
    reset() {
      filled = false;
      sessionOf = new Int32Array(0);
      kindOf = new Int8Array(0);
      turnOf = new Int32Array(0);
      ids = [];
      idOf = new Map();
      lastPrompt = new Map();
      promptCount = [];
    },
    ensure(db, rows) {
      const lookup = db.prepare('SELECT session, kind FROM search WHERE rowid = ?');
      for (const row of rows) {
        if (row < sessionOf.length && (sessionOf[row] ?? -1) >= 0) continue;
        const found = lookup.get(row);
        if (found !== undefined) store(row, String(found.session), found.kind as SearchKind);
      }
    },
    session: (row) => (row < sessionOf.length ? (sessionOf[row] ?? -1) : -1),
    kind: (row) => kindOf[row] ?? 0,
    turn: (row) => turnOf[row] ?? noTurn,
    sessionId: (session) => ids[session] ?? '',
    prompts: (session) => promptCount[session] ?? 0,
  };
}
