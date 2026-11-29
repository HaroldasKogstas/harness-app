import { showsRunning, type ListedSession, type SessionState } from '@harness/protocol/sessions';
import { trayListed, type TrayState } from '@harness/protocol/tray';

export function trayState(sessions: readonly ListedSession[], states: Readonly<Record<string, SessionState>>, since: ReadonlyMap<string, number>): TrayState {
  const of = (kind: SessionState['state']): ListedSession[] => sessions.filter((session) => states[session.sessionId]?.state === kind);
  const needing = of('needs-you');
  return {
    running: sessions.filter((session) => showsRunning(states[session.sessionId])).length,
    needs: needing.length,
    needing: [...needing]
      .sort((a, b) => (since.get(a.sessionId) ?? Infinity) - (since.get(b.sessionId) ?? Infinity))
      .slice(0, trayListed)
      .map((session) => ({ sessionId: session.sessionId, name: session.name ?? session.sessionId.slice(0, 8) })),
  };
}
