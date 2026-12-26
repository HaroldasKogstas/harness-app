import { expect, test, vi } from 'vitest';
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import { sharesFor, type Shares } from '@harness/protocol/devices';
import { openChannels, openWindowPeers, type Channel, type Channels, type ChannelsOptions } from './channel.ts';
import type { RemoteSocket } from './gate.ts';

const laptop = 'bbbbbbbb-0000-4000-8000-000000000002';

const phone = 'cccccccc-0000-4000-8000-000000000003';

function setup(remote?: { viewer: string; via: string | null }, older = false, own: Shares | null = null, sees = true) {
  const opened: Array<[string, string, string | null]> = [];
  const passed: ClientMessage[] = [];
  const sent: ServerMessage[] = [];
  let released = 0;
  let deliver: (message: ServerMessage) => void = () => {};
  let tell: (state: 'on' | 'failed', error: string | null) => void = () => {};
  const channel: Channel = {
    send: (message) => void passed.push(message),
    subscribe: (listener) => ((deliver = listener), () => {}),
    onState: (listener) => ((tell = listener), () => {}),
    state: () => 'on',
    error: () => null,
    release: () => void (released += 1),
  };
  const channels: Channels = { open: (device, name, viewer) => (opened.push([device, name, viewer]), channel), window: () => Promise.reject(new Error('no window')), file: () => Promise.reject(new Error('no file')), closeAll: () => {} };
  const socket = remote === undefined ? undefined : ({ windowId: '', via: remote.via, view: () => ({ viewer: remote.viewer }), homeName: () => 'desk-pc', shares: () => sharesFor('phone', {}, own) } as unknown as RemoteSocket);
  const peers = openWindowPeers({ channels, window: remote === undefined ? 'main' : `remote:${remote.viewer}:window`, remote: socket, nameOf: () => 'travel-laptop', older: () => older, sees: () => sees, send: (message) => void sent.push(message) });
  const send = (message: unknown) => peers.handle({ type: 'peer-send', device: laptop, message });
  return { peers, opened, passed, sent, send, released: () => released, deliver: (message: ServerMessage) => deliver(message), tell: (state: 'on' | 'failed', error: string | null) => tell(state, error) };
}

test('a window sends only a command with the right form and of a kind that travels, and each refusal comes back as an answer', () => {
  const window = setup();
  window.send({ type: 'session-rename', sessionId: 's1', name: 'New name' });
  window.send({ type: 'stop', sessionId: 's1' });
  expect(window.opened).toEqual([[laptop, 'main', null]]);
  expect(window.passed.map((message) => message.type)).toEqual(['session-rename', 'stop']);
  window.send({ type: 'session-rename', sessionId: 's1' });
  window.send('stop');
  window.send({ type: 'peer-send', device: laptop, message: { type: 'stop', sessionId: 's1' } });
  window.send({ type: 'agent-call', id: 4, tool: 'send_prompt', input: {}, caller: { sessionId: 's1', name: null, device: 'desk-pc', mode: 'default', fromTool: false } });
  window.send({ type: 'settings-change', key: 'devices', value: {} });
  expect(window.passed).toHaveLength(2);
  const refused = window.sent.flatMap((message) => (message.type === 'peer-message' && message.message.type === 'remote-refused' ? [[message.device, message.message.kind, message.message.text]] : []));
  expect(refused).toEqual([
    [laptop, 'unknown', 'The command has a wrong form.'],
    [laptop, 'unknown', 'The command has a wrong form.'],
    [laptop, 'peer-send', 'This works only on travel-laptop itself.'],
    [laptop, 'agent-call', 'This works only on travel-laptop itself.'],
    [laptop, 'settings-change', 'This works only on travel-laptop itself.'],
  ]);
});

test('an answer and the end of the channel reach the window with the Device, and the end of the window releases the channel', () => {
  const window = setup();
  window.send({ type: 'stop', sessionId: 's1' });
  window.deliver({ type: 'notice', sessionId: 's1', text: 'made up' });
  window.tell('failed', 'travel-laptop does not answer.');
  expect(window.sent).toEqual([
    { type: 'peer-message', device: laptop, message: { type: 'notice', sessionId: 's1', text: 'made up' } },
    { type: 'peer-channel', device: laptop, state: 'failed', error: 'travel-laptop does not answer.' },
  ]);
  window.peers.close();
  expect(window.released()).toBe(1);
});

test('a command that gets no answer from an older Harness is refused here with that reason, and the other commands still go', () => {
  const window = setup(undefined, true);
  window.send({ type: 'move-run', id: 5, sessionId: 's1', folder: 'C:\\work\\demo' });
  window.send({ type: 'fork', id: 6, source: 's1', start: { kind: 'latest' }, tab: 'none' });
  window.send({ type: 'session-rename', sessionId: 's1', name: 'New name' });
  window.send({ type: 'terminal-end', id: 7, terminal: 'a1b2c3d4e5', force: false });
  window.send({ type: 'ext-call', call: 8, extension: 'export-import', action: 'content', input: {} });
  expect(window.sent.map((message) => (message.type === 'peer-message' ? message.message : message))).toEqual([
    { type: 'remote-refused', kind: 'move-run', share: 'never', text: 'travel-laptop runs an older Harness. Update it there.', id: 5 },
    { type: 'remote-refused', kind: 'fork', share: 'never', text: 'travel-laptop runs an older Harness. Update it there.', id: 6 },
    { type: 'remote-refused', kind: 'terminal-end', share: 'never', text: 'travel-laptop runs an older Harness. Update it there.', id: 7 },
    { type: 'remote-refused', kind: 'ext-call', share: 'never', text: 'travel-laptop runs an older Harness. Update it there.' },
    { type: 'ext-result', call: 8, error: 'travel-laptop runs an older Harness. Update it there.' },
  ]);
  expect(window.passed.map((message) => message.type)).toEqual(['session-rename']);
});

test('a phone asks for itself, and a remote window behind another PC gets no channel', () => {
  const direct = setup({ viewer: phone, via: null });
  direct.send({ type: 'stop', sessionId: 's1' });
  expect(direct.opened).toEqual([[laptop, 'window', phone]]);
  const behind = setup({ viewer: phone, via: laptop });
  behind.send({ type: 'stop', sessionId: 's1' });
  expect([behind.opened, behind.passed]).toEqual([[], []]);
  expect(behind.sent).toEqual([{ type: 'peer-message', device: laptop, message: { type: 'remote-refused', kind: 'stop', share: 'never', text: 'Open it from the first window.' } }]);
});

test('a command of a phone needs its own share here too, and a PC that the phone may not see gets no channel', () => {
  const refusals = (window: ReturnType<typeof setup>) => window.sent.flatMap((message) => (message.type === 'peer-message' && message.message.type === 'remote-refused' ? [message.message.text] : []));
  const bound = setup({ viewer: phone, via: null }, false, { control: false });
  bound.send({ type: 'stop', sessionId: 's1' });
  bound.send({ type: 'session-words', sessionId: 's1' });
  expect(refusals(bound)).toEqual(['desk-pc does not share Control with this Device.']);
  expect(bound.passed.map((message) => message.type)).toEqual(['session-words']);
  const blind = setup({ viewer: phone, via: null }, false, null, false);
  blind.send({ type: 'stop', sessionId: 's1' });
  expect([refusals(blind), blind.opened]).toEqual([['The other PC is off, or it does not share its Sessions with this Device.'], []]);
});

test('a command waits while the Device link of this PC starts, and a link that cannot start ends it with that reason', async () => {
  let link: { state: string; error: string | null } = { state: 'starting', error: null };
  const listeners = new Set<() => void>();
  const asked: string[] = [];
  const turn = (state: string, error: string | null = null): void => {
    link = { state, error };
    for (const listener of [...listeners]) listener();
  };
  const other = { deviceId: laptop, name: 'travel-laptop', kind: 'pc', publicKey: 'made-up', origin: 'https://travel-laptop.demo-net.ts.net' };
  const devices = {
    link: () => link,
    subscribe: (listener: () => void) => (listeners.add(listener), () => listeners.delete(listener)),
    trust: { get: () => other, trusted: () => other },
    signer: () => ({ signedFetch: (_device: unknown, _method: string, route: string) => (asked.push(route), Promise.reject(new Error('made up'))) }),
  } as unknown as ChannelsOptions['devices'];
  const channels = openChannels({ devices });
  const states: Array<[string, string | null]> = [];
  const channel = channels.open(laptop, 'main', null);
  channel.onState((state, error) => states.push([state, error]));
  const command: ClientMessage = { type: 'session-rename', sessionId: 's1', name: 'New name' };
  channel.send(command);
  turn('starting');
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect([states, asked]).toEqual([[], []]);
  turn('on');
  await vi.waitFor(() => expect(asked).toEqual(['/device/ticket']));
  await vi.waitFor(() => expect(states).toHaveLength(1));
  turn('starting');
  channel.send(command);
  turn('error', 'Tailscale does not run.');
  expect(states.at(-1)).toEqual(['failed', 'Tailscale does not run.']);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect([states.length, asked.length]).toEqual([2, 1]);
  channels.closeAll();
});
