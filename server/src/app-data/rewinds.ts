import type { DatabaseSync } from 'node:sqlite';
import { moveSessionRows } from '../side-store.ts';
import type { AppRecords } from './app-records.ts';

export function followAppRewinds(db: DatabaseSync, appRecords: Pick<AppRecords, 'facts' | 'subscribe'>, onMoved: (moves: Array<{ from: string; to: string }>) => void = () => {}): () => void {
  return appRecords.subscribe((sessionIds) => {
    const moves = [...sessionIds].flatMap((to) => (appRecords.facts(to)?.priorCliSessionIds ?? []).map((from) => ({ from, to })));
    moveSessionRows(db, moves);
    if (moves.length > 0) onMoved(moves);
  });
}
