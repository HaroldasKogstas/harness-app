import { expect, test } from 'vitest';
import { ClientMessage, type ServerMessage } from './index.ts';
import { askersTerminalWindow } from './devices.ts';
import { answersTo, channelFilter, comes, isChannelWindow, travels } from './peer-channel.ts';
import { remoteAccess, serverAccess } from './remote-access.ts';

const kinds = ClientMessage.options.map((option) => option.shape.type.value);

const travelling = kinds.filter((kind) => travels[kind] !== 'no');

test('each client message has a decision, travel or not, and each server message has one too', () => {
  expect(Object.keys(travels).sort()).toEqual([...kinds].sort());
  expect(Object.keys(comes).sort()).toEqual(Object.keys(serverAccess).sort());
});

test('no kind travels that needs the window of the other PC, its Tabs, or its Devices, and only the engine server sends a call of an agent', () => {
  expect(travelling.filter((kind) => remoteAccess[kind] === 'never')).toEqual([]);
  expect(travelling.filter((kind) => /^(tab|window|preset|chat|terminal|build|device|devices|phone|settings|admin|peer|restart|rail|pane)(-|$)/.test(kind))).toEqual(['admin-mode', 'terminal-end']);
  expect(travelling.filter((kind) => remoteAccess[kind] === 'window')).toEqual(['ext-unwatch']);
  expect(travelling.filter((kind) => travels[kind] === 'server')).toEqual(['agent-call']);
  expect(Object.keys(comes).filter((kind) => comes[kind as ServerMessage['type']] !== 'no' && serverAccess[kind as ServerMessage['type']] === 'never')).toEqual([]);
});

test('a channel brings the answers, and of the rest only what is about a Session that a command named', () => {
  const filter = channelFilter(2);
  const notice = (sessionId: string): ServerMessage => ({ type: 'notice', sessionId, text: 'made up' });
  expect(filter.passes(notice('s1'))).toBe(false);
  filter.sent({ type: 'stop', sessionId: 's1' });
  expect([filter.passes(notice('s1')), filter.passes(notice('s2'))]).toEqual([true, false]);
  expect(filter.passes({ type: 'draft', owner: 's1', draft: { parts: [] } } as never)).toBe(true);
  expect(filter.passes({ type: 'ext-data', watch: 1, value: 2 })).toBe(true);
  expect([{ type: 'snapshot' }, { type: 'chat' }, { type: 'terminal-output' }, { type: 'constructor' }].map((message) => filter.passes(message as never))).toEqual([false, false, false, false]);
  filter.sent({ type: 'fork', source: 's2', start: { kind: 'latest' }, tab: 'none' } as never);
  filter.sent({ type: 'stop', sessionId: 's3' });
  expect(['s1', 's2', 's3'].map((id) => filter.passes(notice(id)))).toEqual([false, true, true]);
});

test('an answer belongs to its command by the ID, or by the Session, the Project, or the folder', () => {
  expect(answersTo({ type: 'delete-plan', id: 1, sessionIds: ['s1'] }, { type: 'delete-plan', id: 2, plan: { sessions: [], count: 0, size: 0 } })).toBe(false);
  expect(answersTo({ type: 'session-rename', sessionId: 's1', name: 'New' }, { type: 'session-rename-result', sessionId: 's1', error: null })).toBe(true);
  expect(answersTo({ type: 'session-rename', sessionId: 's1', name: 'New' }, { type: 'session-rename-result', sessionId: 's2', error: null })).toBe(false);
  const refused = (kind: string, id?: number): ServerMessage => ({ type: 'remote-refused', kind, share: 'control', text: 'made up', ...(id === undefined ? {} : { id }) });
  expect(answersTo({ type: 'session-rename', sessionId: 's1', name: 'New' }, refused('session-rename'))).toBe(true);
  expect(answersTo({ type: 'delete-plan', id: 1, sessionIds: ['s1'] }, refused('delete-plan', 2))).toBe(false);
  expect(answersTo({ type: 'delete-plan', id: 1, sessionIds: ['s1'] }, refused('stop'))).toBe(false);
});

test('only a window of a channel counts as a channel', () => {
  expect(isChannelWindow('remote:aaaaaaaa-0000-4000-8000-000000000001:channel-main')).toBe(true);
  expect([isChannelWindow('remote:aaaaaaaa-0000-4000-8000-000000000001:main'), isChannelWindow('channel-main'), isChannelWindow('main')]).toEqual([false, false, false]);
});

test('the end of a Terminal reaches only a Terminal window of the Device that asks, and a local window has none', () => {
  expect(askersTerminalWindow('remote:travel-laptop:channel-main', 'a1b2c3d4e5')).toBe('remote:travel-laptop:p-terminal-a1b2c3d4e5');
  expect(askersTerminalWindow('remote:travel-laptop:p-terminal-ffffffffff', 'a1b2c3d4e5')).toBe('remote:travel-laptop:p-terminal-a1b2c3d4e5');
  expect([askersTerminalWindow('main', 'a1b2c3d4e5'), askersTerminalWindow(undefined, 'a1b2c3d4e5')]).toEqual([null, null]);
});
