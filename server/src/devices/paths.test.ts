import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createPathRule, innerForm, inside, networkUrl, pathForm, pathsOf, pathsOfUrl, previewPaths, realOf, type FileLinks, type MessagePaths } from './paths.ts';

let tmp: string;

const paths = (part: Partial<MessagePaths>): MessagePaths => ({ read: [], named: [], place: [], repos: [], urls: [], inner: [], ...part });

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-paths-'));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

function places() {
  const project = path.join(tmp, 'work', 'demo');
  const data = path.join(tmp, 'data');
  const claude = path.join(tmp, 'claude-home');
  const temp = path.join(tmp, 'temp', 'claude');
  const outside = path.join(tmp, 'outside');
  for (const folder of [project, path.join(data, 'attachments', 's1'), claude, temp, outside, path.join(project, '.ssh')]) fs.mkdirSync(folder, { recursive: true });
  for (const file of [path.join(project, 'notes.txt'), path.join(outside, 'secret.txt'), path.join(data, 'device-key'), path.join(data, 'attachments', 's1', 'shot.png')]) fs.writeFileSync(file, 'made up');
  fs.symlinkSync(outside, path.join(project, 'link'), 'junction');
  const rule = createPathRule({ dataDir: data, claudeFolder: claude, folders: () => [project, data, claude, null], temp, home: path.join(tmp, 'home') });
  return { project, data, claude, temp, outside, rule };
}

test('the path form refuses network, device, stream, short, relative, and wildcard forms', () => {
  for (const text of ['\\\\server\\share\\x', '\\\\?\\C:\\work', '\\\\.\\C:\\work', 'work\\demo', 'C:work', 'C:\\work\\demo\\notes.txt:secret', 'C:\\PROGRA~1\\x', 'C:\\work\\*.txt', 'C:\\work\\demo.\\x', 'C:\\work\\NUL', 'C:\\work\\con.txt', '']) expect(pathForm(text), text).toBeNull();
  expect(pathForm('C:/work/demo/../demo/notes.txt')).toBe('C:\\work\\demo\\notes.txt');
  expect([inside('C:\\work\\demo', 'c:\\WORK\\demo\\x'), inside('C:\\work\\demo', 'C:\\work\\demo2')]).toEqual([true, false]);
});

test('a remote path must be inside a Project, the attachments folder, or the claude temp folder, and never in a closed place', async () => {
  const { project, data, claude, temp, outside, rule } = places();
  expect(await rule.allowed(path.join(project, 'notes.txt'))).toBe(true);
  expect(await rule.allowed(path.join(project, 'new-folder', 'new.txt'))).toBe(true);
  expect(await rule.allowed(path.join(data, 'attachments', 's1', 'shot.png'))).toBe(true);
  expect(await rule.allowed(path.join(temp, 'shot.png'))).toBe(true);
  expect(await rule.allowed(path.join(outside, 'secret.txt'))).toBe(false);
  expect(await rule.allowed(`${project}\\..\\..\\outside\\secret.txt`)).toBe(false);
  expect(await rule.allowed(path.join(project, 'link', 'secret.txt'))).toBe(false);
  expect(await rule.allowed(path.join(project, '.ssh', 'id_ed25519'))).toBe(false);
  expect(await rule.allowed(path.join(data, 'device-key'))).toBe(false);
  expect(await rule.allowed(path.join(claude, 'settings.json'))).toBe(false);
  expect(await rule.check(paths({ read: [path.join(project, 'notes.txt'), path.join(outside, 'secret.txt')] }), false)).toBe(false);
  for (const name of ['.git', '.GIT', '.Git']) {
    expect(await rule.allowed(path.join(project, name, 'config')), name).toBe(false);
    expect(await rule.allowed(path.join(project, name, 'hooks', 'reference-transaction')), name).toBe(false);
  }
  expect(await rule.allowed(path.join(project, '.gitignore'))).toBe(true);
});

test('the home folder and a drive root never count as a Project folder', async () => {
  const home = path.join(tmp, 'home');
  fs.mkdirSync(path.join(home, 'docs'), { recursive: true });
  const rule = createPathRule({ dataDir: path.join(tmp, 'data'), claudeFolder: path.join(tmp, 'claude'), folders: () => [home, tmp.slice(0, 3)], temp: path.join(tmp, 'temp'), home });
  expect(await rule.allowed(path.join(home, 'docs'))).toBe(false);
});

test('the path table names the path fields of the messages, the Extension actions, the watches, and the routes', () => {
  expect(pathsOf({ type: 'path-kind', id: 1, path: 'C:\\x' })).toEqual(paths({ read: ['C:\\x'] }));
  expect(pathsOf({ type: 'attach-mention', sessionId: 's1', path: 'C:\\x' })).toEqual(paths({ named: ['C:\\x'] }));
  expect(pathsOf({ type: 'mentions', sessionId: 's1', folder: null })).toEqual(paths({}));
  const call = (tool: string, input: unknown) => pathsOf({ type: 'agent-call', id: 1, tool, input, caller: { sessionId: 's1', name: null, device: 'desk-pc', mode: 'default', fromTool: false } });
  expect(call('new_session', { prompt: 'x', folder: 'demo-game' })).toEqual(paths({}));
  expect(call('new_session', { prompt: 'x', folder: '\\\\server\\share' })).toEqual(paths({ place: ['\\\\server\\share'] }));
  expect(call('move_session', { sessionId: 's1', target: ' "C:\\work"' })).toEqual(paths({ place: [' "C:\\work"'] }));
  expect(call('find_sessions', { query: 'x', project: '//server/share' })).toEqual(paths({ place: ['//server/share'] }));
  expect(pathsOf({ type: 'folder-facts', folder: 'C:\\work\\new' })).toEqual(paths({ place: ['C:\\work\\new'] }));
  expect(pathsOf({ type: 'ext-call', call: 1, extension: 'git', action: 'saveFile', input: { repo: 'c:\\work\\demo', rev: 'HEAD', path: 'a.txt', to: 'C:\\x' } })).toEqual(paths({ read: ['C:\\x'], repos: ['c:\\work\\demo'], inner: ['a.txt'] }));
  expect(pathsOf({ type: 'ext-call', call: 1, extension: 'git', action: 'workspaceSave', input: { name: 'w', repos: ['C:\\a', 'C:\\b'], was: null } }).repos).toEqual(['C:\\a', 'C:\\b']);
  expect(pathsOf({ type: 'ext-call', call: 1, extension: 'git', action: 'patchSave', input: { repo: 'c:\\work\\demo', to: 'C:\\x.patch' } })).toEqual(paths({ read: ['C:\\x.patch'], repos: ['c:\\work\\demo'] }));
  expect(pathsOf({ type: 'ext-call', call: 1, extension: 'git', action: 'patchApply', input: { repo: 'c:\\work\\demo', file: 'C:\\x.patch' } }).read).toEqual(['C:\\x.patch']);
  expect(pathsOf({ type: 'ext-call', call: 1, extension: 'git', action: 'patchCheck', input: { repo: 'c:\\work\\demo', file: 'C:\\x.patch' } }).read).toEqual(['C:\\x.patch']);
  expect(pathsOf({ type: 'ext-call', call: 1, extension: 'git', action: 'clone', input: { url: 'C:\\other', folder: 'C:\\work\\copy' } })).toEqual(paths({ read: ['C:\\work\\copy'], urls: ['C:\\other'] }));
  expect(pathsOf({ type: 'ext-watch', watch: 1, extension: 'git', data: 'status', sessionId: 'c:\\work\\demo' }).repos).toEqual(['c:\\work\\demo']);
  expect(pathsOf({ type: 'ext-watch', watch: 1, extension: 'git', data: 'blameLines', sessionId: 'job-7' }).repos).toEqual([]);
  expect(pathsOf({ type: 'ext-call', call: 1, extension: 'inbox', action: 'soundFiles', input: { folder: null, kind: 'done', pick: '\\\\100.64.0.2\\x.wav' } }).read).toEqual(['\\\\100.64.0.2\\x.wav']);
  expect(pathsOf({ type: 'ext-call', call: 1, extension: 'inbox', action: 'soundFiles', input: { folder: null, kind: 'done', pick: 'soft bell' } }).read).toEqual([]);
  expect(pathsOf({ type: 'ext-call', call: 1, extension: 'git', action: 'ignore', input: { repo: 'c:\\work\\demo', pattern: '*.log', file: 'gitignore', untrack: ['.git/config'] } }).inner).toEqual(['.git/config']);
  const top = (action: string, input: object) => pathsOf({ type: 'ext-call', call: 1, extension: 'git', action, input: { repo: 'c:\\work\\demo', path: '', ...input } }).inner;
  expect(top('tree', { rev: 'HEAD' })).toEqual([]);
  expect(top('history', { kind: 'folder' })).toEqual([]);
  expect(top('submoduleRun', { step: 'update', all: true })).toEqual([]);
  expect(top('submoduleRun', { step: 'move', path: 'lib', to: '../lib' })).toEqual(['lib', '../lib']);
  expect(top('saveFile', { rev: 'HEAD', to: 'C:\\x' })).toEqual(['']);
  expect(pathsOf({ type: 'tab-page-state', tab: 't1', state: { folder: 'C:\\a', worktreeFolder: null, extraFolders: ['C:\\b'] } }).place).toEqual(['C:\\a', 'C:\\b']);
  expect(pathsOfUrl('/path-preview?path=C%3A%5Cx.png')).toEqual(paths({ named: ['C:\\x.png'] }));
  expect(pathsOfUrl('/git-blob?folder=C%3A%5Cwork&file=a.png')).toEqual(paths({ repos: ['C:\\work'], inner: ['a.png'] }));
  expect(pathsOfUrl('/assets/index.js')).toEqual(paths({}));
});

test('a remote window shows a picture of its own PC through its network path, a network path of this PC counts as its local path, and each other path keeps the rule', () => {
  const network = {
    home: (text: string) => (text.startsWith('\\\\desk-pc\\C\\') ? text.replace('\\\\desk-pc\\C\\', 'C:\\') : null),
    peer: (text: string) => (text.startsWith('\\\\travel-laptop\\') ? { device: 'laptop-id' } : text.startsWith('\\\\third-pc\\') ? { device: 'third-id' } : null),
    there: (device: string, file: string) => (file.startsWith('C:\\') ? `\\\\${device === 'laptop-id' ? 'travel-laptop' : 'third-pc'}\\C\\${file.slice(3)}` : null),
  };
  const read = (file: string, viewer: string | null, route = '/path-preview') => previewPaths(`${route}?path=${encodeURIComponent(file)}`, network, viewer).named;
  expect(read('\\\\travel-laptop\\C\\shot.png', 'laptop-id')).toEqual([]);
  expect(read('\\\\travel-laptop\\C\\shot.png', null)).toEqual(['\\\\travel-laptop\\C\\shot.png']);
  expect(read('\\\\third-pc\\C\\shot.png', 'laptop-id')).toEqual(['\\\\third-pc\\C\\shot.png']);
  expect(read('\\\\nas\\C\\shot.png', 'laptop-id')).toEqual(['\\\\nas\\C\\shot.png']);
  expect(read('\\\\desk-pc\\C\\work\\shot.png', 'laptop-id')).toEqual(['C:\\work\\shot.png']);
  expect(read('\\\\travel-laptop\\C\\shot.png', 'laptop-id', '/chat-file')).toEqual(['\\\\travel-laptop\\C\\shot.png']);
  expect(previewPaths('/path-preview?path=%5C%5Ctravel-laptop%5CC%5Ca.png&path=C%3A%5Csecret.png', network, 'laptop-id').named).toEqual(['C:\\secret.png']);
  const there = (device: string, file: string) => previewPaths(`/path-preview?${new URLSearchParams({ path: file, device }).toString()}`, network, 'laptop-id').named;
  expect(there('laptop-id', 'C:\\shot.png')).toEqual([]);
  expect(there('third-id', 'C:\\shot.png')).toEqual(['\\\\third-pc\\C\\shot.png']);
  expect(there('laptop-id', 'E:\\shot.png')).toEqual(['']);
});

test('with Control, a file that a Session names is readable from anywhere on the PC, but never from a place with keys, also not through a link', async () => {
  const { project, data, claude, temp, outside, rule } = places();
  const home = path.join(tmp, 'home');
  fs.symlinkSync(data, path.join(outside, 'to-data'), 'junction');
  const open = [path.join(outside, 'secret.txt'), path.join(project, 'link', 'secret.txt'), path.join(home, 'Desktop', 'plan.md'), path.join(path.dirname(temp), 'shot.png'), path.join(claude, 'projects', 'demo', 'memory', 'list.md'), path.join(claude, 'CLAUDE.md')];
  const closed = [path.join(data, 'device-key'), path.join(outside, 'to-data', 'device-key'), path.join(claude, '.credentials.json'), path.join(claude, 'settings.json'), path.join(home, '.npmrc'), path.join(home, '.ssh', 'id_ed25519'), path.join(home, 'AppData', 'Local', 'notes.txt'), path.join(project, '.git', 'config'), '\\\\100.64.0.2\\x.md'];
  for (const file of open) expect([file, await rule.check(paths({ named: [file] }), true), await rule.check(paths({ named: [file] }), false)]).toEqual([file, true, false]);
  for (const file of closed) expect([file, await rule.check(paths({ named: [file] }), true)]).toEqual([file, false]);
});

test('a network path from a remote window reaches no file system call, and control widens only the place of a new Session', async () => {
  const { project, outside, data, claude, temp } = places();
  const calls: string[] = [];
  const links: FileLinks = { lstat: (file) => (calls.push(file), fs.promises.lstat(file)), readlink: (file) => (calls.push(file), fs.promises.readlink(file)) };
  const rule = createPathRule({ dataDir: data, claudeFolder: claude, folders: () => [project], temp, home: path.join(tmp, 'home'), links, repoTop: async (folder) => (calls.push(folder), null) });
  for (const text of ['\\\\100.64.0.2\\x', '//100.64.0.2/x', '\\\\?\\UNC\\100.64.0.2\\x']) {
    expect(await rule.check(paths({ read: [text] }), true)).toBe(false);
    expect(await rule.check(paths({ named: [text] }), true)).toBe(false);
    expect(await rule.check(paths({ place: [text] }), true)).toBe(false);
    expect(await rule.check(paths({ repos: [text] }), true)).toBe(false);
  }
  expect(calls.filter((file) => file.includes('100.64.0.2'))).toEqual([]);
  expect(await rule.check(paths({ place: [outside] }), true)).toBe(true);
  for (const closed of [data, path.join(claude, 'projects'), path.join(project, '.git')]) expect(await rule.check(paths({ place: [closed] }), true), closed).toBe(false);
  expect(await rule.check(paths({ place: [outside] }), false)).toBe(false);
  expect(await rule.check(paths({ read: [outside] }), true)).toBe(false);
});

test('the walk reads each link from its known root and stops at a link to a network place, so no call goes below it', async () => {
  const { project, data, claude, temp } = places();
  fs.mkdirSync(path.join(project, 'sub'));
  fs.writeFileSync(path.join(project, 'sub', 'notes.txt'), 'made up');
  fs.symlinkSync(path.join(project, 'sub'), path.join(project, 'inner'), 'junction');
  const rule = createPathRule({ dataDir: data, claudeFolder: claude, folders: () => [project], temp, home: path.join(tmp, 'home') });
  expect(await rule.allowed(path.join(project, 'inner', 'notes.txt'))).toBe(true);
  const calls: string[] = [];
  const evil = 'C:\\work\\demo\\evil';
  const links: FileLinks = {
    lstat: async (file) => (calls.push(file), { isSymbolicLink: () => file.toLowerCase() === evil.toLowerCase() }),
    readlink: async (file) => (calls.push(file), '\\\\made-up-host.invalid\\share'),
  };
  expect(await realOf(`${evil}\\x.txt`, links)).toBeNull();
  const stub = createPathRule({ dataDir: 'C:\\data', claudeFolder: 'C:\\claude-home', folders: () => ['C:\\work\\demo'], temp: 'C:\\temp\\claude', home: 'C:\\Users\\demo', links });
  expect(await stub.allowed(`${evil}\\x.txt`)).toBe(false);
  expect(await stub.check(paths({ place: [`${evil}\\new`] }), true)).toBe(false);
  expect(calls.filter((file) => file.startsWith('\\\\') || file.toLowerCase().startsWith(`${evil.toLowerCase()}\\`))).toEqual([]);
});

test('the Project of a new Session counts at once, a path outside stays refused, and the roots are read again only once for each change of the Project list', async () => {
  const project = path.join(tmp, 'work', 'demo');
  const later = path.join(tmp, 'work', 'tools');
  const outside = path.join(tmp, 'outside');
  const temp = path.join(tmp, 'temp', 'claude');
  for (const folder of [project, later, outside, temp]) fs.mkdirSync(folder, { recursive: true });
  let reads = 0;
  const links: FileLinks = { lstat: (file) => ((reads += file === temp ? 1 : 0), fs.promises.lstat(file)), readlink: (file) => fs.promises.readlink(file) };
  const folders = [project];
  const rule = createPathRule({ dataDir: path.join(tmp, 'data'), claudeFolder: path.join(tmp, 'claude-home'), folders: () => folders, temp, home: path.join(tmp, 'home'), links, now: () => 0 });
  expect(await rule.allowed(path.join(project, 'notes.txt'))).toBe(true);
  expect(await rule.allowed(path.join(later, 'notes.txt'))).toBe(false);
  expect(await rule.allowed(path.join(outside, 'secret.txt'))).toBe(false);
  expect(reads).toBe(1);
  folders.push(later);
  expect(await Promise.all([rule.allowed(path.join(later, 'notes.txt')), rule.allowed(later)])).toEqual([true, true]);
  expect(await rule.allowed(path.join(outside, 'secret.txt'))).toBe(false);
  expect(reads).toBe(2);
});

test('the AppData folder of the home folder is closed, but the attachments folder and the claude temp folder in it stay open', async () => {
  const home = path.join(tmp, 'home');
  const data = path.join(home, 'AppData', 'Local', 'Harness');
  const temp = path.join(home, 'AppData', 'Local', 'Temp', 'claude');
  const appProject = path.join(home, 'AppData', 'Roaming', 'demo-game');
  const project = path.join(tmp, 'work', 'demo');
  for (const folder of [path.join(data, 'attachments', 's1'), temp, appProject, project]) fs.mkdirSync(folder, { recursive: true });
  const rule = createPathRule({ dataDir: data, claudeFolder: path.join(home, '.claude'), folders: () => [project, appProject], temp, home });
  expect(await rule.allowed(path.join(appProject, 'notes.txt'))).toBe(false);
  expect(await rule.allowed(path.join(data, 'attachments', 's1', 'shot.png'))).toBe(true);
  expect(await rule.allowed(path.join(temp, 'shot.png'))).toBe(true);
  expect(await rule.allowed(path.join(project, 'notes.txt'))).toBe(true);
});

test('a Git URL from a remote window is a network URL, never a local path, a file URL, a UNC path, or a transport', () => {
  for (const url of ['https://github.com/demo/demo-game.git', 'http://100.64.0.1/demo.git', 'ssh://git@desk-pc.demo-net.ts.net:22/srv/demo.git', 'git://desk-pc/demo.git', 'git@github.com:demo/demo-game.git']) expect(networkUrl(url), url).toBe(true);
  for (const url of ['C:\\work\\demo', 'C:/work/demo', '/c/work/demo', 'file:///C:/work/demo', '\\\\desk-pc\\share\\demo', '//desk-pc/share/demo', 'ext::sh -c touch% x', 'fd::17', 'git@desk-pc::demo', 'ssh://-oProxyCommand=calc/x', 'ssh://-oProxyCommand=calc@host/x', '-u', '../demo', '']) expect(networkUrl(url), url).toBe(false);
});

test('the Repo of a remote git field is never the home folder, a parent of it, or a drive root, but a bigger Repo that holds a Project counts', async () => {
  const home = path.join(tmp, 'home');
  const work = path.join(tmp, 'work');
  const project = path.join(work, 'demo');
  const homeProject = path.join(home, 'projects', 'demo-game');
  for (const folder of [project, homeProject]) fs.mkdirSync(folder, { recursive: true });
  const tops: Record<string, string> = { [project]: work, [work]: work, [homeProject]: home };
  const base = { dataDir: path.join(tmp, 'data'), claudeFolder: path.join(tmp, 'claude'), temp: path.join(tmp, 'temp') };
  const rule = createPathRule({ ...base, folders: () => [project, homeProject], home, repoTop: async (folder) => tops[folder] ?? null });
  expect(await rule.repoAllowed(project)).toBe(true);
  expect(await rule.repoAllowed(work)).toBe(true);
  expect(await rule.repoAllowed(homeProject)).toBe(false);
  expect(await rule.repoAllowed(path.join(tmp, 'other'))).toBe(false);
  const rooted = createPathRule({ ...base, folders: () => [project], home, repoTop: async () => tmp.slice(0, 3) });
  expect(await rooted.repoAllowed(project)).toBe(false);
  const parent = createPathRule({ ...base, folders: () => [homeProject], home: homeProject, repoTop: async () => home });
  expect(await parent.repoAllowed(homeProject)).toBe(false);
});

test('a commit template from a remote window passes the path rule, and a cleared template passes', () => {
  expect(pathsOf({ type: 'ext-call', call: 1, extension: 'git', action: 'setRepoSettings', input: { repo: 'c:\\work\\demo', template: 'C:\\Users\\demo\\.ssh\\id_ed25519' } }).read).toEqual(['C:\\Users\\demo\\.ssh\\id_ed25519']);
  expect(pathsOf({ type: 'ext-call', call: 1, extension: 'git', action: 'setRepoSettings', input: { repo: 'c:\\work\\demo', template: null, userName: 'Demo' } }).read).toEqual([]);
});

test('a path inside the Repo from a remote window is relative, never climbs out, and never names .git, also by its short name', () => {
  for (const text of ['src/main.ts', 'docs\\notes.md', '.gitignore', 'a/./b', 'folder/']) expect(innerForm(text), text).toBe(true);
  for (const text of ['../secret.txt', 'src/../../x', '.git/hooks/pre-commit', '.GIT\\config', 'GIT~1/hooks/x', '.git./config', '.git /config', 'C:\\x', 'C:x', '/etc/x', '\\\\host\\share', 'a/.ssh/id', 'nul', 'a/con.txt', '.git::$INDEX_ALLOCATION/x', '']) expect(innerForm(text), text).toBe(false);
});
