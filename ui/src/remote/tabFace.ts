import type { FrameState } from '@harness/protocol/remote-frame';
import type { SessionState } from '@harness/protocol/sessions';

export type LinkState = { online: boolean; state: SessionState | undefined };

const stateOf = (face: FrameState): SessionState => ({ state: face.state, needs: face.needs === null ? null : { kind: face.needs, detail: null }, tasks: false, busy: face.busy, turnEnd: null, unread: face.unread });

export function remoteTabState(link: LinkState, face: FrameState | null): SessionState | undefined {
  if (!link.online) return undefined;
  return link.state ?? (face === null ? undefined : stateOf(face));
}
