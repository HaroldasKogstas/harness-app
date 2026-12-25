import type { ListedSession, SessionModel } from '@harness/extension-api';
import type { ChatRow } from '@harness/protocol/chat';
import { shownBefore, type ChatTargets } from './model.ts';

const nameOf = (session: ListedSession | undefined, sessionId: string): string => session?.name ?? sessionId.slice(0, 8);

export function withForkMarks(rows: readonly ChatRow[], targets: ChatTargets, model: SessionModel, self: ListedSession, sessions: readonly ListedSession[]): ChatRow[] {
  const link = self.link;
  const forks = sessions.filter((session) => session.link?.kind === 'fork' && session.link.source === self.sessionId);
  if (link?.kind !== 'fork' && forks.length === 0) return [...rows];
  const byUuid = new Map(model.lines.map((line) => [line.uuid, line]));
  const ids = new Set(rows.map((row) => row.id));
  const rowOf = (uuid: string | null): string | null => {
    const at = targets.get(shownBefore(targets, uuid, byUuid) ?? '')?.row;
    return at !== undefined && ids.has(at) ? at : null;
  };
  const after = new Map<string | null, ChatRow[]>();
  const first: ChatRow[] = [];
  if (link?.kind === 'fork') {
    const source = sessions.find((session) => session.sessionId === link.source);
    const copied = model.lines.findLast((line) => line.forkedFrom !== undefined);
    const point = copied?.uuid ?? link.forkPoint;
    const at = byUuid.get(shownBefore(targets, copied?.uuid ?? null, byUuid) ?? '')?.forkedFrom?.messageUuid ?? link.forkPoint;
    const mark: ChatRow = { kind: 'fork-mark', id: 'fork-mark', source: link.source, name: nameOf(source, link.source), time: byUuid.get(point ?? '')?.timestamp ?? null, at };
    const row = rowOf(point);
    if (row === null) first.push(mark);
    else after.set(row, [mark]);
  }
  for (const [row, list] of Map.groupBy(forks, (session) => rowOf(session.link?.kind === 'fork' ? session.link.forkPoint : null))) {
    after.set(row, [...(after.get(row) ?? []), { kind: 'forks', id: `forks-${row ?? 'end'}`, forks: list.map((session) => ({ sessionId: session.sessionId, name: nameOf(session, session.sessionId) })) }]);
  }
  return [...first, ...rows.flatMap((row) => [row, ...(after.get(row.id) ?? [])]), ...(after.get(null) ?? [])];
}
