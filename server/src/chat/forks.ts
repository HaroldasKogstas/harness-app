import type { ListedSession, SessionModel } from '@harness/extension-api';
import type { ChatRow } from '@harness/protocol/chat';
import type { ChatTarget } from './model.ts';

const nameOf = (session: ListedSession | undefined, sessionId: string): string => session?.name ?? sessionId.slice(0, 8);

export function withForkMarks(rows: readonly ChatRow[], targets: ReadonlyMap<string, ChatTarget>, model: SessionModel, self: ListedSession, sessions: readonly ListedSession[]): ChatRow[] {
  const after = new Map<string, ChatRow[]>();
  const first: ChatRow[] = [];
  const last: ChatRow[] = [];
  const place = (point: string | null, row: ChatRow, missing: ChatRow[]): void => {
    const at = point === null ? undefined : targets.get(point)?.row;
    if (at === undefined || !rows.some((item) => item.id === at)) missing.push(row);
    else after.set(at, [...(after.get(at) ?? []), row]);
  };
  const link = self.link;
  if (link?.kind === 'fork') {
    const source = sessions.find((session) => session.sessionId === link.source);
    const time = link.forkPoint === null ? null : (model.lines.find((line) => line.uuid === link.forkPoint)?.timestamp ?? null);
    place(link.forkPoint, { kind: 'fork-mark', id: 'fork-mark', source: link.source, name: nameOf(source, link.source), time, at: link.forkPoint }, first);
  }
  const forks = Map.groupBy(
    sessions.filter((session) => session.link?.kind === 'fork' && session.link.source === self.sessionId),
    (session) => (session.link?.kind === 'fork' ? session.link.forkPoint : null),
  );
  for (const [point, list] of forks) {
    place(point, { kind: 'forks', id: `forks-${point ?? 'end'}`, forks: list.map((session) => ({ sessionId: session.sessionId, name: nameOf(session, session.sessionId) })) }, last);
  }
  return [...first, ...rows.flatMap((row) => [row, ...(after.get(row.id) ?? [])]), ...last];
}
