import { expect, test } from 'vitest';
import { sharesFor, shareClasses } from './devices.ts';
import { ClientMessage } from './index.ts';
import { accessOf, allows, fromPc, givesAdmin, mayGiveAdmin, needsOf, remoteAccess, sendsTo } from './remote-access.ts';

const all = sharesFor('pc', {}, null);

const access = (message: unknown) => accessOf(ClientMessage.parse(message));

test('a never kind is refused with every share on, and no share passes without sessions', () => {
  for (const kind of Object.keys(remoteAccess) as Array<keyof typeof remoteAccess>) if (remoteAccess[kind] === 'never') expect(allows(remoteAccess[kind], all)).toBe(false);
  for (const share of shareClasses) expect(allows(share, { ...all, sessions: false })).toBe(false);
  expect(allows('window', { ...all, sessions: false })).toBe(false);
});

test('the access of a message reads its Extension action, its setting key, and its dialog', () => {
  expect(access({ type: 'ext-call', call: 1, extension: 'git', action: 'commit', input: {} })).toBe('git');
  expect(access({ type: 'ext-call', call: 1, extension: 'git', action: 'commandRun', input: {} })).toBe('terminal');
  expect(access({ type: 'ext-call', call: 1, extension: 'git', action: 'mergeToolRun', input: {} })).toBe('never');
  expect(access({ type: 'ext-call', call: 1, extension: 'search', action: 'list', input: {} })).toBe('search');
  expect(access({ type: 'ext-call', call: 1, extension: 'search', action: 'device', input: {} })).toBe('never');
  expect(access({ type: 'ext-call', call: 1, extension: 'made-up', action: 'run', input: {} })).toBe('control');
  expect(access({ type: 'ext-call', call: 1, extension: 'constructor', action: 'call', input: {} })).toBe('control');
  expect(access({ type: 'ext-watch', watch: 1, extension: 'stats', data: 'sums' })).toBe('stats');
  expect(access({ type: 'settings-change', key: 'devices', value: {} })).toBe('never');
  expect(access({ type: 'settings-change', key: 'riderPath', value: 'C:\\work\\demo\\tool.exe' })).toBe('never');
  expect(access({ type: 'settings-change', key: 'chatWrap', value: false })).toBe('settings');
  expect(access({ type: 'settings-change', key: 'promptTemplates', value: [] })).toBe('control');
  expect(access({ type: 'settings-change', key: 'harnessCommands', value: true })).toBe('control');
  expect(access({ type: 'settings-change', key: 'fileLinkPrompt', value: false })).toBe('never');
  expect(access({ type: 'ext-watch', watch: 1, extension: 'status-line', data: 'git', sessionId: 's1' })).toBe('git');
  expect(access({ type: 'ext-watch', watch: 1, extension: 'status-line', data: 'memory' })).toBe('stats');
  expect(access({ type: 'ext-watch', watch: 1, extension: 'inbox', data: 'unread' })).toBe('sessions');
  for (const data of ['alerts', 'viewing']) expect(access({ type: 'ext-watch', watch: 1, extension: 'inbox', data }), data).toBe('never');
  expect(access({ type: 'ext-watch', watch: 1, extension: 'session-rail', data: 'mcp', sessionId: 's1' })).toBe('plugins');
  expect(access({ type: 'ext-call', call: 1, extension: 'git', action: 'setRepoSettings', input: { repo: 'c:\\work\\demo', userName: 'Demo' } })).toBe('git');
  expect(access({ type: 'ext-call', call: 1, extension: 'git', action: 'setRepoSettings', input: { repo: 'c:\\work\\demo', globalEmail: 'demo@example.com' } })).toBe('control');
  for (const action of ['messageFromClaude', 'explainWithClaude', 'reviewPrompt']) expect(access({ type: 'ext-call', call: 1, extension: 'git', action, input: { repo: 'c:\\work\\demo' } }), action).toBe('control');
  expect(access({ type: 'ext-call', call: 1, extension: 'search', action: 'agentFind', input: {} })).toBe('control');
  expect(access({ type: 'device-update', id: 1, deviceId: '00000000-0000-4000-8000-000000000000', name: 'desk-pc' })).toBe('devices');
  expect(access({ type: 'device-update', id: 1, deviceId: '00000000-0000-4000-8000-000000000000', shares: { terminal: true } })).toBe('never');
  expect(access({ type: 'dialog-run', kind: 'login', sessionId: null })).toBe('never');
  expect(access({ type: 'admin-mode', sessionId: 's1', on: true })).toBe('terminal');
  expect(access({ type: 'admin-mode', sessionId: 's1', on: false })).toBe('control');
  expect(access({ type: 'admin-mode', sessionId: null, on: false })).toBe('never');
  expect(access({ type: 'admin-mode', sessionId: null, tab: 't1', on: true })).toBe('terminal');
  expect(access({ type: 'admin-log', id: 1 })).toBe('never');
  expect(access({ type: 'dialog-run', kind: 'skills', sessionId: null })).toBe('terminal');
});

test('only a PC that looks with no PC between turns on Admin mode, and only with the share Terminal; a Prompt that starts a Session with it needs that share too', () => {
  const draft = { parts: [{ kind: 'text', text: 'Fix the build' }], cursor: 13 };
  const plain = ClientMessage.parse({ type: 'send-prompt', tab: 't1', draft });
  const asks = ClientMessage.parse({ type: 'send-prompt', tab: 't1', admin: true, draft });
  expect([needsOf(plain), needsOf(asks)]).toEqual([['control'], ['control', 'terminal']]);
  expect([plain, asks, ClientMessage.parse({ type: 'admin-mode', sessionId: 's1', on: false })].map(givesAdmin)).toEqual([false, true, false]);
  expect(ClientMessage.safeParse({ type: 'send-prompt', tab: 't1', admin: 'yes', draft }).success).toBe(false);
  const phone = sharesFor('phone', {}, Object.fromEntries(shareClasses.map((share) => [share, true])));
  expect(phone.terminal).toBe(true);
  expect(mayGiveAdmin({ via: null, shares: all })).toBe(true);
  expect(mayGiveAdmin({ via: null, phone: true, shares: phone })).toBe(false);
  expect(mayGiveAdmin({ via: 'travel-laptop', shares: all })).toBe(false);
  for (const share of ['terminal', 'sessions'] as const) expect(mayGiveAdmin({ via: null, shares: { ...all, [share]: false } }), share).toBe(false);
  expect([fromPc({ via: null }), fromPc({ via: null, phone: true }), fromPc({ via: 'desk-pc' })]).toEqual([true, false, false]);
});

test('a change of the Extension settings takes the share of each changed key: a view key is settings, a program, a path, or a folder is never, and a key with no row is never', () => {
  const tool = [{ name: 'Demo', program: 'C:\\work\\demo\\tool.exe', args: '' }];
  const current = { git: { fileListMode: 'list', externalDiffTools: tool }, inbox: { soundFolder: 'C:\\work\\demo\\sounds', soundPicks: { done: 'message-1' } } };
  const change = (value: unknown) => accessOf(ClientMessage.parse({ type: 'settings-change', key: 'extensionSettings', value }), current);
  expect(change(current)).toBe('settings');
  expect(change({ ...current, git: { fileListMode: 'tree', externalDiffTools: tool, diffContext: 6 } })).toBe('settings');
  expect(change({ ...current, 'system-monitor': { rail: { cpu: { graph: true } } } })).toBe('settings');
  expect(change({ ...current, git: { fileListMode: 'tree', externalDiffTools: [] } })).toBe('never');
  expect(change({ ...current, git: { fileListMode: 'list' } })).toBe('never');
  expect(change({ ...current, git: { ...current.git, repoSourceFolders: ['C:\\work'] } })).toBe('never');
  expect(change({ ...current, inbox: { ...current.inbox, soundFolder: 'C:\\work\\other' } })).toBe('never');
  expect(change({ ...current, git: { ...current.git, madeUpKey: true } })).toBe('never');
  expect(change({ ...current, 'made-up': { look: 'dark' } })).toBe('never');
  expect(change({ ...current, git: { ...current.git, pushOnCommit: true } })).toBe('control');
  expect(change({ ...current, git: { ...current.git, avatarsFromWeb: true, autoFetch: false } })).toBe('control');
  expect(change({ ...current, inbox: { ...current.inbox, soundPicks: { done: 'message-2', ask: 'message-3' } } })).toBe('settings');
  expect(change({ ...current, inbox: { ...current.inbox, soundPicks: {} } })).toBe('settings');
  expect(change({ ...current, inbox: { ...current.inbox, soundPicks: { done: 'C:\\work\\demo\\sounds\\ding.wav' } } })).toBe('never');
  expect(change({ ...current, inbox: { ...current.inbox, soundPicks: { done: '\\\\server\\share\\ding.wav' } } })).toBe('never');
  expect(change(undefined)).toBe('never');
  expect(accessOf(ClientMessage.parse({ type: 'settings-change', key: 'extensionSettings', value: { git: { fileListMode: 'tree' } } }))).toBe('settings');
  expect(accessOf(ClientMessage.parse({ type: 'settings-change', key: 'extensionSettings', value: { git: { externalMergeTools: [] } } }))).toBe('never');
});

test('a phone gets no devices share unless its own switch gives it', () => {
  expect(sharesFor('phone', {}, null).devices).toBe(false);
  expect(sharesFor('phone', { devices: true }, null).devices).toBe(false);
  expect(sharesFor('phone', {}, { devices: true }).devices).toBe(true);
  expect(sharesFor('pc', { terminal: false }, null).terminal).toBe(false);
  expect(sharesFor('pc', { terminal: false }, { terminal: true }).terminal).toBe(true);
});

test('a phone with the default shares sees the other PCs and sends them commands, but it never approves, removes, or renames a Device, and no agent acts through it', () => {
  const phone = sharesFor('phone', {}, null);
  const may = (message: unknown): boolean => needsOf(ClientMessage.parse(message)).every((need) => allows(need, phone));
  const device = '00000000-0000-4000-8000-000000000000';
  expect([sendsTo({ type: 'devices' }, phone), sendsTo({ type: 'peer-sessions' }, phone), may({ type: 'peer-send', device, message: {} })]).toEqual([true, true, true]);
  for (const message of [{ type: 'device-approve', id: 1, deviceId: device }, { type: 'device-remove', id: 1, deviceId: device }, { type: 'device-update', id: 1, deviceId: device, name: 'desk-pc' }, { type: 'devices-refresh' }]) expect(may(message), message.type).toBe(false);
  const call = (tool: string) => ({ type: 'agent-call', id: 1, tool, input: {}, caller: { sessionId: 's1', name: null, device: 'desk-pc', mode: 'default', fromTool: false } });
  expect(may(call('find_sessions'))).toBe(false);
  expect(needsOf(ClientMessage.parse(call('send_prompt')))).toEqual(['agents', 'control']);
  expect(needsOf(ClientMessage.parse(call('run_as_admin')))).toEqual(['agents', 'terminal']);
  expect(needsOf(ClientMessage.parse(call('press_prompt')))).toEqual(['agents', 'never']);
  expect(may(call('run_as_admin'))).toBe(false);
  expect(needsOf(ClientMessage.parse(call('constructor')))).toEqual(['agents', 'never']);
});

test('server messages of a share that is off do not go to a remote window', () => {
  expect(sendsTo({ type: 'terminal-output' }, { ...all, terminal: false })).toBe(false);
  expect(sendsTo({ type: 'builds' }, all)).toBe(false);
  expect(sendsTo({ type: 'chat' }, all)).toBe(true);
  expect(sendsTo({ type: 'remote-control' }, { ...all, control: false })).toBe(false);
  expect(sendsTo({ type: 'no-such-kind' } as never, all)).toBe(false);
});

test('another Device reads the content of an export with the share Sessions, and it never writes or imports a file here', () => {
  const call = (action: string) => access({ type: 'ext-call', call: 1, extension: 'export-import', action, input: {} });
  expect(call('content')).toBe('sessions');
  expect(['write', 'save', 'place', 'defaults', 'text', 'inspect', 'run'].map(call)).toEqual(Array(7).fill('never'));
});
