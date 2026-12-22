import { expect, test } from 'vitest';
import type { FrameState } from '@harness/protocol/remote-frame';
import type { SessionState } from '@harness/protocol/sessions';
import { isLive } from '../StateDot.tsx';
import { remoteTabState } from './tabFace.ts';

const running: FrameState = { state: 'running', needs: null, unread: false, busy: true };

const idle: SessionState = { state: 'idle', needs: null, tasks: false, busy: false, turnEnd: 5, unread: false };

test('the dot of a remote Tab follows the device link, and the last word of the frame counts only for what the link does not know', () => {
  expect(isLive(remoteTabState({ online: true, state: idle }, running))).toBe(false);
  expect(isLive(remoteTabState({ online: true, state: { ...idle, unread: true } }, running))).toBe(true);
  expect(remoteTabState({ online: false, state: idle }, running)).toBeUndefined();
  expect(remoteTabState({ online: false, state: undefined }, running)).toBeUndefined();
  expect(remoteTabState({ online: true, state: undefined }, running)).toMatchObject({ state: 'running' });
  expect(remoteTabState({ online: true, state: undefined }, null)).toBeUndefined();
});
