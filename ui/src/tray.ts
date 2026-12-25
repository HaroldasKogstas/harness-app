import { showsRunning, type ListedSession, type SessionMarks, type SessionState } from '@harness/protocol/sessions';
import { trayListed, type TrayState } from '@harness/protocol/tray';

type States = Readonly<Record<string, SessionState>>;
type Marks = Readonly<Record<string, SessionMarks>>;
type Waiting = Pick<ListedSession, 'sessionId' | 'lastActivity'>;

export function waitingSessions<T extends Waiting>(sessions: readonly T[], states: States, since: ReadonlyMap<string, number>, marks: Marks = {}): T[] {
  const start = ({ sessionId, lastActivity }: T): number => Math.min(since.get(sessionId) ?? Infinity, lastActivity ?? Infinity);
  return sessions.filter((session) => states[session.sessionId]?.state === 'needs-you' && marks[session.sessionId]?.muted !== true).sort((a, b) => start(a) - start(b) || 0);
}

export const nextWaiting = (waiting: readonly Waiting[], front: string | null): string | undefined => waiting[(waiting.findIndex((session) => session.sessionId === front) + 1) % waiting.length]?.sessionId;

export function trayState(sessions: readonly ListedSession[], states: States, since: ReadonlyMap<string, number>, marks: Marks = {}): TrayState {
  const needing = waitingSessions(sessions, states, since, marks);
  return {
    running: sessions.filter((session) => showsRunning(states[session.sessionId])).length,
    needs: needing.length,
    needing: needing.slice(0, trayListed).map((session) => ({ sessionId: session.sessionId, name: session.name ?? session.sessionId.slice(0, 8) })),
  };
}
