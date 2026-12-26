import { expect, test } from 'vitest';
import { keyMap } from './keys.ts';
import { accessOf } from './remote-access.ts';
import { checkEnds, firstOpenOf, followOf, FrameMessage, frameOpenOf, hostGives, hostKeyOf, hostKeys, pageCommandOf, pageIdOf, pageNameOf, remoteParams, remotePath, remoteSocketClose, remoteTabStateOf, remoteWindowName, socketUrl } from './remote-frame.ts';

test('the remote parameters of a page give the view, and a bad view or ID falls back to the whole window', () => {
  expect(remoteParams('')).toBeNull();
  expect(remoteParams('?window=extra-1')).toBeNull();
  expect(remoteParams('?remote=1&window=remote:desk-pc:s-abc&view=session&session=abc')).toEqual({ view: 'session', session: 'abc' });
  expect(remoteParams('?remote=1&window=remote:desk-pc:p-git&view=page&page=git')).toEqual({ view: 'page', page: 'git' });
  expect(remoteParams('?remote=1&view=page&page=git.main')).toEqual({ view: 'window' });
  expect(remoteParams('?window=remote:desk-pc:main')).toEqual({ view: 'window' });
  expect(remoteParams('?remote=1&window=remote:pocket-phone:main&view=window&session=abc')).toEqual({ view: 'window', session: 'abc' });
  expect(remoteParams('?remote=1&window=remote:pocket-phone:main&view=window&page=inbox')).toEqual({ view: 'window', page: 'inbox' });
  expect(remoteParams('?remote=1&view=session')).toEqual({ view: 'window' });
  expect(remoteParams('?remote=1&view=session&session=..%2Fx')).toEqual({ view: 'window' });
  expect(remoteParams('?remote=1&view=page&page=%3Cscript%3E')).toEqual({ view: 'window' });
});

test('the socket URL follows the page: wss on https, ws on http, with the window when it is not main', () => {
  expect(socketUrl({ protocol: 'http:', host: '127.0.0.1:47800' }, 'main')).toBe('ws://127.0.0.1:47800/ws');
  expect(socketUrl({ protocol: 'https:', host: 'desk-pc.demo-net.ts.net:47811' }, 'remote:a:s-b')).toBe('wss://desk-pc.demo-net.ts.net:47811/ws/s-b');
  expect(socketUrl({ protocol: 'http:', host: '127.0.0.1:47800' }, 'second')).toBe('ws://127.0.0.1:47800/ws?window=second');
});

test('only the close code of an ended window, or a 401 or 403 answer, ends a remote window, and a change of the shares connects it again at once', () => {
  expect([4403, 4409, 1006, 1000].map(remoteSocketClose)).toEqual(['ended', 'now', 'later', 'later']);
  expect([checkEnds(401), checkEnds(403)]).toEqual([true, true]);
  expect([checkEnds(200), checkEnds(404), checkEnds(502), checkEnds(null)]).toEqual([false, false, false, false]);
});

test('the window name, the page names, and the path of a remote window follow the view', () => {
  expect(remoteWindowName({ view: 'session', session: 's1' })).toBe('s-s1');
  expect(remoteWindowName({ view: 'page', page: 'git' })).toBe('p-git');
  expect(remoteWindowName({ view: 'window' })).toBe('main');
  expect([pageIdOf('git'), pageIdOf('settings'), pageIdOf('new-session')]).toEqual(['git.main', 'settings', 'new-session']);
  expect([pageNameOf('search.main'), pageNameOf('settings'), pageNameOf('export-import.import')]).toEqual(['search', 'settings', null]);
  const path = remotePath('remote:laptop-id:s-s1', { view: 'session', session: 's1' });
  expect(remoteParams(path.slice(1))).toEqual({ view: 'session', session: 's1' });
});

test('the host takes the Tab, window, zoom, and panel keys of a frame, and in a Terminal only the kept ones', () => {
  const keys = hostKeys(keyMap);
  const press = (code: string, held: { ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean } = {}) => ({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...held });
  expect(hostKeyOf(keys, press('KeyW', { ctrlKey: true }), false)).toBe('Ctrl+W');
  expect(hostKeyOf(keys, press('KeyW', { ctrlKey: true }), true)).toBeNull();
  expect(hostKeyOf(keys, press('Tab', { ctrlKey: true }), true)).toBe('Ctrl+Tab');
  expect(hostKeyOf(keys, press('Digit3', { ctrlKey: true }), false)).toBe('Ctrl+3');
  expect(hostKeyOf(keys, press('KeyS', { ctrlKey: true, altKey: true }), false)).toBe('Ctrl+Alt+S');
  expect(hostKeyOf(keys, press('Enter'), false)).toBeNull();
  expect(hostKeyOf(keys, press('KeyF', { ctrlKey: true }), false)).toBeNull();
  expect(hostKeyOf(keys, press('Backquote', { ctrlKey: true }), false)).toBeNull();
  expect(hostKeyOf(keys, press('F2'), false)).toBeNull();
  expect([hostKeyOf(hostKeys(keyMap, true), press('F2'), false), hostKeyOf(hostKeys(keyMap, true), press('F2'), true)]).toEqual(['F2', null]);
  expect(keys.combos.some((key) => key.includes('Wheel') || key.includes('Mouse'))).toBe(false);
});

test('a frame of one Session or one page gives an open of another Session or page to the host, and keeps its own', () => {
  const session = { view: 'session', session: 's1' } as const;
  expect(frameOpenOf(session, { type: 'open-session', sessionId: 's2' })).toEqual({ type: 'harness-remote-open', view: 'session', session: 's2' });
  expect(frameOpenOf(session, { type: 'open-session', sessionId: 's1', at: 'u1' })).toBeNull();
  expect(frameOpenOf(session, { type: 'tab-page', page: { id: 'git.main', state: { view: 'commits' } } })).toEqual({ type: 'harness-remote-open', view: 'page', page: 'git', session: 's1' });
  expect(frameOpenOf(session, { type: 'tab-page', page: { id: 'git.main', state: { view: 'changes' } }, newTab: true })).toEqual({ type: 'harness-remote-open', view: 'page', page: 'git', session: 's1', at: 'changes', newTab: true });
  expect(frameOpenOf(session, { type: 'tab-page', page: { id: 'devices' } })).toEqual({ type: 'harness-remote-open', view: 'page', page: 'devices' });
  expect(frameOpenOf({ view: 'page', page: 'git' }, { type: 'terminal-open', folder: 'C:/work/demo', newTab: true })).toEqual({ type: 'harness-remote-open', view: 'page', page: 'new-session', folder: 'C:/work/demo', terminal: true });
  expect(frameOpenOf({ view: 'page', page: 'new-session', terminal: 'f6e5d4c3b2' }, { type: 'terminal-open', folder: 'C:/work/demo' })).toBeNull();
  expect(frameOpenOf(session, { type: 'tab-page', page: { id: 'export-import.import' } })).toBeNull();
  expect(frameOpenOf({ view: 'page', page: 'git' }, { type: 'tab-new-session', folder: 'C:/work/demo', text: 'Review the commit' })).toEqual({ type: 'harness-remote-open', view: 'page', page: 'new-session', folder: 'C:/work/demo', text: 'Review the commit' });
  expect(frameOpenOf(session, { type: 'tab-new-session', mode: 'terminal' })).toBeNull();
  expect(frameOpenOf(session, { type: 'stop', sessionId: 's1' })).toBeNull();
  expect(frameOpenOf({ view: 'page', page: 'git' }, { type: 'tab-page', page: { id: 'git.main' } })).toBeNull();
  expect(frameOpenOf({ view: 'page', page: 'new-session' }, { type: 'tab-new' })).toBeNull();
  expect(frameOpenOf({ view: 'window' }, { type: 'open-session', sessionId: 's2' })).toBeNull();
});

test('a remote window opens its Session or page once when the active Tab does not show it yet', () => {
  expect(firstOpenOf({ view: 'session', session: 's1' }, { sessionId: null, page: null })).toEqual({ type: 'open-session', sessionId: 's1' });
  expect(firstOpenOf({ view: 'session', session: 's1' }, { sessionId: 's1', page: null })).toBeNull();
  expect(firstOpenOf({ view: 'page', page: 'git' }, { sessionId: null, page: null })).toEqual({ type: 'tab-page', page: { id: 'git.main' } });
  expect(firstOpenOf({ view: 'page', page: 'new-session' }, { sessionId: null, page: null })).toBeNull();
  expect(firstOpenOf({ view: 'page', page: 'new-session' }, { sessionId: 's1', page: null })).toEqual({ type: 'tab-new-session' });
  expect(firstOpenOf({ view: 'window' }, undefined)).toBeNull();
  expect(firstOpenOf({ view: 'window', session: 's1' }, { sessionId: 's2', page: null })).toEqual({ type: 'open-session', sessionId: 's1' });
  expect(firstOpenOf({ view: 'window', session: 's1' }, { sessionId: 's1', page: null })).toBeNull();
  expect(firstOpenOf({ view: 'window', page: 'inbox' }, { sessionId: 's1', page: null })).toEqual({ type: 'tab-page', page: { id: 'inbox.main' } });
  expect(firstOpenOf({ view: 'window', page: 'inbox' }, { sessionId: 's1', page: { id: 'inbox.main' } })).toBeNull();
});

test('a Terminal that the frame of a page opens starts its shell at once, one time', () => {
  const target = { view: 'page', page: 'new-session', folder: 'D:\\code\\demo', terminal: 'f6e5d4c3b2', fresh: true } as const;
  expect(remoteParams(remotePath('remote:laptop-id:p-terminal-f6e5d4c3b2', target).slice(1))).toEqual(target);
  expect(firstOpenOf(target, { sessionId: null, page: null })).toEqual({ type: 'terminal-open', folder: target.folder });
  expect(firstOpenOf(target, { sessionId: null, page: { id: 'terminal', state: { owner: 'run:a1', folder: target.folder, project: null } } })).toBeNull();
});

test('a form of another PC has its own window, opens its worktree once, and keeps the folder that he picks in it later', () => {
  const folder = 'D:\\code\\demo';
  const target = { view: 'page', page: 'new-session', folder, place: 'D:\\code\\demo-menu', form: 'a1b2c3d4e5' } as const;
  expect(remoteWindowName(target)).toBe('p-new-session-a1b2c3d4e5');
  expect(remoteParams(remotePath('remote:laptop-id:p-new-session-a1b2c3d4e5', target).slice(1))).toEqual(target);
  expect(remoteParams(remotePath('remote:laptop-id:p-new-session', { view: 'page', page: 'new-session', folder, fresh: true }).slice(1))).toEqual({ view: 'page', page: 'new-session', folder, fresh: true });
  expect(remoteParams('?remote=1&view=page&page=new-session&folder=D%3A%5Cdemo&form=..%2Fx')).toEqual({ view: 'page', page: 'new-session', folder: 'D:\\demo' });
  expect(firstOpenOf(target, { sessionId: null, page: null })).toEqual({ type: 'tab-new-session', folder, worktreeFolder: 'D:\\code\\demo-menu' });
  expect(firstOpenOf({ ...target, fresh: true }, { sessionId: null, page: null })).toEqual({ type: 'tab-new-session', folder, worktree: true });
  expect(firstOpenOf(target, { sessionId: null, page: { id: 'new-session', state: { folder: 'D:\\code\\other' } } })).toBeNull();
});

test('the New Session page of a remote window takes a folder of at most 1000 characters from its address, opens it once, and follows the Session that starts in it', () => {
  const folder = 'C:\\work\\demo';
  const target = { view: 'page', page: 'new-session', folder } as const;
  expect(remoteParams(remotePath('remote:laptop-id:p-new-session', target).slice(1))).toEqual(target);
  expect(remoteParams(`?remote=1&view=page&page=new-session&folder=${'a'.repeat(1001)}`)).toEqual({ view: 'page', page: 'new-session' });
  expect(remoteParams('?remote=1&view=page&page=new-session&folder=')).toEqual({ view: 'page', page: 'new-session' });
  expect(remoteParams('?remote=1&view=page&page=stats&folder=C%3A%5Cwork')).toEqual({ view: 'page', page: 'stats' });
  const draft = (shown: string) => ({ sessionId: null, page: { id: 'new-session', state: { folder: shown } } });
  expect(firstOpenOf(target, draft(folder))).toBeNull();
  expect(firstOpenOf(target, draft('C:\\work\\other'))).toEqual({ type: 'tab-new-session', folder });
  expect(firstOpenOf(target, { sessionId: 's1', page: null })).toEqual({ type: 'tab-new-session', folder });
  expect(followOf(target, { sessionId: 's1', page: null }, false)).toEqual({ armed: false, session: null });
  expect(followOf(target, draft(folder), false)).toEqual({ armed: true, session: null });
  expect(followOf(target, { sessionId: 's2', page: null }, true)).toEqual({ armed: false, session: 's2' });
  expect(followOf({ view: 'page', page: 'git' }, { sessionId: 's2', page: null }, true)).toEqual({ armed: true, session: null });
});

test('a frame gets only the numbers of the PC and the Pulse from the window, each of them of the share class Stats', () => {
  const asks = [
    { type: 'ext-watch', watch: 1, extension: 'system-monitor', data: 'state', sessionId: 'live' },
    { type: 'ext-call', call: 2, extension: 'system-monitor', action: 'history', input: { keys: ['cpu'], range: 60_000, points: 300 } },
    { type: 'ext-watch', watch: 3, extension: 'pulse-line', data: 'all' },
  ] as const;
  for (const ask of asks) {
    expect(hostGives(ask), JSON.stringify(ask)).toBe(true);
    expect(accessOf(ask)).toBe('stats');
    expect(FrameMessage.safeParse({ type: 'harness-remote-numbers', ask }).success).toBe(true);
  }
  for (const ask of [
    { type: 'ext-watch', watch: 1, extension: 'system-monitor', data: 'state', sessionId: 'peer:0b000000-0000-4000-8000-0000000000aa:live' },
    { type: 'ext-watch', watch: 1, extension: 'pulse-line', data: 'pulse', sessionId: 's1' },
    { type: 'ext-watch', watch: 1, extension: 'stats', data: 'state' },
    { type: 'ext-watch', watch: 1, extension: 'constructor', data: 'name' },
    { type: 'ext-watch', watch: 1, extension: 'system-monitor', data: 'constructor' },
    { type: 'ext-call', call: 1, extension: 'git', action: 'commit', input: {} },
    { type: 'ext-call', call: 1, extension: 'pulse-line', action: 'history', input: {} },
  ] as const)
    expect(hostGives(ask), JSON.stringify(ask)).toBe(false);
  expect(FrameMessage.safeParse({ type: 'harness-remote-numbers', ask: { type: 'open-session', sessionId: 's1' } }).success).toBe(false);
});

test('a click on the Git Module of a Session of another PC opens the Local Changes view there, and another place opens the commits', () => {
  const target = { view: 'page', page: 'git', session: 's1', at: 'changes' } as const;
  expect(remoteParams(remotePath('remote:laptop-id:p-git', target).slice(1))).toEqual(target);
  expect(pageCommandOf(target)).toEqual({ name: 'git.local-changes', sessionId: 's1' });
  expect(pageCommandOf(remoteParams('?remote=1&view=page&page=git&session=s1&at=other') ?? { view: 'window' })).toEqual({ name: 'git.open-session', sessionId: 's1' });
  expect(remoteTabStateOf({ device: 'laptop-id', view: 'page', page: 'git', session: 's1', at: 'changes' })).toEqual({ device: 'laptop-id', view: 'page', page: 'git', sessionId: 's1', at: 'changes' });
});
