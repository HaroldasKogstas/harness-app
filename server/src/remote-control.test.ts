import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { migrations } from './migrations.ts';
import { openRemoteControl } from './remote-control.ts';
import { openSideStore, type SideStore } from './side-store.ts';

let tmp: string;
let store: SideStore;
let notices: string[];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-remote-control-'));
  store = openSideStore(path.join(tmp, 'data'), migrations);
  notices = [];
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const open = () => openRemoteControl({ db: store.db, notice: (_sessionId, text) => notices.push(text), now: () => 1000 });

function engine() {
  const calls: Array<{ enabled: boolean; name: string | undefined }> = [];
  const replies: Array<{ resolve(url: string | null): void; reject(error: Error): void }> = [];
  return {
    calls,
    replies,
    remoteControl: (enabled: boolean, name?: string) => {
      calls.push({ enabled, name });
      return new Promise<string | null>((resolve, reject) => replies.push({ resolve, reject }));
    },
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const bridge = (state: string, detail?: string) => ({ type: 'system', subtype: 'bridge_state', state, ...(detail === undefined ? {} : { detail }) });

test('Remote Control connects with the name, follows the bridge states, ends with the Engine, and comes back quietly after a restart of the engine server', async () => {
  const control = open();
  const session = engine();
  control.on('s1', session, 'Fix the build');
  expect(control.views().s1?.state).toBe('connecting');
  control.message('s1', bridge('failed', 'Too early.'));
  await settle();
  session.replies[0]?.resolve('https://claude.ai/code/session_demo');
  await settle();

  expect(session.calls).toEqual([{ enabled: true, name: 'Fix the build' }]);
  expect(control.views().s1).toEqual({ state: 'connected', url: 'https://claude.ai/code/session_demo', name: 'Fix the build', detail: null });
  expect(notices).toEqual(['Remote Control is on. On your phone, find "Fix the build" in the Code tab of the Claude app, or open https://claude.ai/code/session_demo']);

  control.message('s1', bridge('failed', 'The network is down.'));
  expect(control.views().s1?.state).toBe('failed');
  control.message('s1', bridge('connected'));
  expect(control.views().s1?.state).toBe('connected');
  expect(notices.slice(1)).toEqual(['Remote Control lost the connection: The network is down. Type /rc to connect again.', 'Remote Control is connected again.']);

  const restarted = open();
  restarted.forget(new Set(['s1']));
  const attached = engine();
  restarted.reattach('s1', attached);
  await settle();
  attached.replies[0]?.resolve('https://claude.ai/code/session_demo');
  await settle();
  expect(attached.calls).toEqual([{ enabled: true, name: 'Fix the build' }]);
  expect(restarted.views().s1?.state).toBe('connected');
  expect(notices).toHaveLength(3);

  restarted.ended('s1');
  expect(restarted.views()).toEqual({});
  expect(notices.at(-1)).toBe('Remote Control ended, because the Session stopped.');
  const again = open();
  again.forget(new Set(['s1']));
  again.reattach('s1', engine());
  expect(again.views()).toEqual({});
});

test('an off while a connect waits goes to the Engine after it, and a connect that fails shows the first line of the reason', async () => {
  const control = open();
  const session = engine();
  control.on('s1', session, null);
  control.off('s1', session);
  expect(control.views()).toEqual({});
  await settle();
  session.replies[0]?.resolve('https://claude.ai/code/session_demo');
  await settle();
  session.replies[1]?.resolve(null);
  await settle();

  expect(session.calls).toEqual([
    { enabled: true, name: undefined },
    { enabled: false, name: undefined },
  ]);
  expect(control.views()).toEqual({});
  expect(notices).toEqual(['Remote Control is off.']);

  control.on('s1', session, null);
  await settle();
  session.replies[2]?.reject(new Error('Remote Control initialization failed.\nSee the debug log.'));
  await settle();
  expect(control.views()).toEqual({});
  expect(notices.at(-1)).toBe('Remote Control did not start: Remote Control initialization failed.');
});
