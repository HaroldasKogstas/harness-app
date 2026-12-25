import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import type { GitOperationStart, GitOperationView, GitRead, GitReadResult } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { createLfs, lfsPatterns, parseLocks, parsePointers, parsePruneItems, trackedPatterns } from './lfs.ts';
import { createSubmodule } from './submodule.ts';

const hasLfs = spawnSync('git', ['lfs', 'version'], { encoding: 'utf8', windowsHide: true }).status === 0;
const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await fs.promises.rm(root, { recursive: true, force: true });
});

function fixtureEnv(root: string): Record<string, string> {
  const config = path.join(root, 'gitconfig');
  if (!fs.existsSync(config)) fs.writeFileSync(config, '[user]\n\tname = Fixture Author\n\temail = fixture@example.com\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n[protocol "file"]\n\tallow = always\n');
  const kept = Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && !entry[0].toUpperCase().startsWith('GIT_'));
  return { ...Object.fromEntries(kept), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', LC_ALL: 'C' };
}

function tempRoot(): string {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-git-g44-')));
  roots.push(root);
  return root;
}

const readConfig = ['-c', 'core.quotepath=off', '-c', 'filter.lfs.process=', '-c', 'filter.lfs.clean=', '-c', 'filter.lfs.smudge=', '-c', 'filter.lfs.required=false'];

function fakeGit(folder: string, env: Record<string, string>) {
  const starts: GitOperationStart[] = [];
  const read = async (request: GitRead): Promise<GitReadResult> => {
    const result = spawnSync('git', [...readConfig, ...request.args], { cwd: request.folder, env: { ...env, GIT_OPTIONAL_LOCKS: '0' }, input: request.input, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
    return result.status === 0 ? { ok: true, stdout: result.stdout, cut: false } : { ok: false, reason: 'failed', code: result.status, stderr: result.stderr };
  };
  const runOperation = async (_repo: string, start: Omit<GitOperationStart, 'folder'>): Promise<{ operation: GitOperationView }> => {
    starts.push({ ...start, folder });
    let output = '';
    let ok = true;
    for (const step of start.steps) {
      const result = spawnSync('git', step.args, { cwd: folder, env, input: step.input, encoding: 'utf8', windowsHide: true });
      output += `${result.stdout}${result.stderr}`;
      if (result.status !== 0) {
        ok = false;
        break;
      }
    }
    return { operation: { id: `op-${starts.length}`, folder, kind: start.kind, title: start.title, command: '', state: ok ? 'done' : 'failed', waitsFor: null, failure: ok ? null : 'other', startedAt: 1, endedAt: 2, code: ok ? 0 : 1, progress: null, output, automatic: false, survives: false } };
  };
  const changed = vi.fn();
  const git = { api: { core: { repos: { read } }, changed }, repos: { pathOf: () => folder }, queue: { runOperation } } as unknown as GitServer;
  return { git, starts, changed };
}

test('the tracked patterns come from the filter=lfs lines of .gitattributes', () => {
  expect(trackedPatterns('# art\n*.psd filter=lfs diff=lfs merge=lfs -text\n*.txt text\n"My File.wav" filter=lfs\r\nAssets/**/*.fbx   filter=lfs -text\n*.psd filter=lfs\n')).toEqual(['*.psd', 'My File.wav', 'Assets/**/*.fbx']);
  expect(trackedPatterns('[attr]lfs  filter=lfs diff=lfs merge=lfs -text\n[attr]unity-yaml merge=unityyamlmerge eol=lf\n*.png   lfs\n*.prefab unity-yaml\n*.psd -lfs\n*.fbx filter=lfs\n')).toEqual(['*.png', '*.fbx']);
  expect(lfsPatterns('[attr]lfs filter=lfs -text\n*.png lfs\n*.fbx filter=lfs\n*.wav lfs\n*.wav filter=lfs\n').macro).toEqual(['*.png']);
});

test('the pointer parser reads the Git LFS pointers of a cat-file batch and skips other blobs', () => {
  const pointer = 'version https://git-lfs.github.com/spec/v1\noid sha256:' + 'a'.repeat(64) + '\nsize 1234\n';
  const other = 'not a pointer\n';
  const batch = `${'1'.repeat(40)} blob ${pointer.length}\n${pointer}\n${'2'.repeat(40)} blob ${other.length}\n${other}\n${'3'.repeat(40)} missing\n`;
  expect([...parsePointers(batch)]).toEqual([['1'.repeat(40), { oid: 'a'.repeat(64), size: 1234 }]]);
});

test('the prune plan lists the summary first and then each object of the dry run, in each order that git-lfs prints them, and the lock list comes from the JSON of git lfs locks', () => {
  const oid = 'b'.repeat(64);
  expect(parsePruneItems(`2 files would be pruned (9 B)\n${oid.slice(0, 12)} (4 B)\r\n${'c'.repeat(12)} (5 B)\n${'c'.repeat(12)} (5 B)\nhint: x\n`)).toEqual(['2 files would be pruned (9 B)', `${'b'.repeat(12)} (4 B)`, `${'c'.repeat(12)} (5 B)`]);
  expect(parsePruneItems(`${'d'.repeat(12)} (6 B)\n${'e'.repeat(12)} (2 B)\r\n2 files would be pruned (8 B)\n`)).toEqual(['2 files would be pruned (8 B)', `${'d'.repeat(12)} (6 B)`, `${'e'.repeat(12)} (2 B)`]);
  const json = JSON.stringify([{ id: '7', path: 'Assets/Hero.psd', owner: { name: 'Ana' }, locked_at: '2026-11-14T10:00:00Z' }]);
  expect(parseLocks(`hint: something\n${json}\n`)).toEqual([{ id: '7', path: 'Assets/Hero.psd', owner: 'Ana', time: Date.parse('2026-11-14T10:00:00Z') }]);
  expect(parseLocks('Locking failed\n')).toBeNull();
});

function lfsRepo(): { repo: string; env: Record<string, string>; git: (...args: string[]) => string; objects: () => string[] } {
  const root = tempRoot();
  const env = fixtureEnv(root);
  const repo = path.join(root, 'repo');
  const remote = path.join(root, 'remote.git');
  const run = (cwd: string, args: string[]): string => execFileSync('git', args, { cwd, env, encoding: 'utf8', windowsHide: true });
  fs.mkdirSync(repo);
  run(root, ['init', '-q', '--bare', '-b', 'main', remote]);
  run(repo, ['init', '-q', '-b', 'main']);
  run(repo, ['lfs', 'install', '--local']);
  run(repo, ['lfs', 'track', '*.bin']);
  run(repo, ['remote', 'add', 'origin', remote]);
  for (const text of ['one', 'two', 'three']) {
    fs.writeFileSync(path.join(repo, 'asset.bin'), `${text}\n`);
    run(repo, ['add', '.']);
    run(repo, ['commit', '-q', '-m', text]);
  }
  run(repo, ['push', '-q', 'origin', 'main']);
  const objects = (): string[] => {
    const base = path.join(repo, '.git', 'lfs', 'objects');
    return fs.existsSync(base) ? fs.readdirSync(base, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name).sort() : [];
  };
  return { repo, env, git: (...args) => run(repo, args), objects };
}

test.skipIf(!hasLfs)('Git LFS prune removes exactly the local objects that its plan lists, and the checked out object stays', async () => {
  const { repo, env, objects } = lfsRepo();
  const { git } = fakeGit(repo, env);
  const lfs = createLfs(git);
  const before = objects();
  const { items } = await lfs.actions.lfsPlan({ repo: 'r', step: 'prune' });
  expect(items.length).toBeGreaterThan(0);
  const { operation } = await lfs.actions.lfsRun({ repo: 'r', step: 'prune' });
  expect(operation.state).toBe('done');
  const after = objects();
  const gone = before.filter((oid) => !after.includes(oid));
  expect(gone.map((oid) => oid.slice(0, 12)).sort()).toEqual(items.filter((item) => /^[0-9a-f]{12} /.test(item)).map((item) => item.slice(0, 12)).sort());
  expect(items[0]).toBe(`${gone.length} files would be pruned (8 B)`);
  expect(fs.readFileSync(path.join(repo, 'asset.bin'), 'utf8')).toBe('three\n');
});

test.skipIf(!hasLfs)('Remove Git LFS takes away the hooks and the local filters that its plan lists, and the files and .gitattributes stay', async () => {
  const { repo, env } = lfsRepo();
  const { git, changed } = fakeGit(repo, env);
  const lfs = createLfs(git);
  expect((await lfs.data.lfsState('r'))?.on).toBe(true);
  const { items } = await lfs.actions.lfsPlan({ repo: 'r', step: 'remove' });
  expect(items).toEqual(expect.arrayContaining(['hooks/pre-push', 'filter.lfs.clean', 'filter.lfs.smudge', 'filter.lfs.process']));
  const { operation } = await lfs.actions.lfsRun({ repo: 'r', step: 'remove' });
  expect(operation.state).toBe('done');
  expect(fs.existsSync(path.join(repo, '.git', 'hooks', 'pre-push'))).toBe(false);
  expect(spawnSync('git', ['config', '--local', '--get-regexp', '^filter\\.lfs\\.'], { cwd: repo, env, encoding: 'utf8', windowsHide: true }).stdout).toBe('');
  expect(fs.readFileSync(path.join(repo, '.gitattributes'), 'utf8')).toContain('*.bin filter=lfs');
  expect(fs.readFileSync(path.join(repo, 'asset.bin'), 'utf8')).toBe('three\n');
  expect(changed).toHaveBeenCalledWith('lfsState', 'r');
  expect((await lfs.data.lfsState('r'))?.on).toBe(false);
});

test.skipIf(!hasLfs)('the LFS files of the status read the pointers with no git-lfs: the files to push and the files that are not downloaded', async () => {
  const { repo, env, git: run } = lfsRepo();
  fs.writeFileSync(path.join(repo, 'new.bin'), 'four\n');
  run('add', '.');
  run('commit', '-q', '-m', 'four');
  const { git, starts } = fakeGit(repo, env);
  const lfs = createLfs(git);
  const files = await lfs.actions.lfsFiles({ repo: 'r' });
  expect(files.toPush.map((file) => file.path)).toEqual(['new.bin']);
  expect(files.missing).toEqual([]);
  fs.rmSync(path.join(repo, '.git', 'lfs', 'objects'), { recursive: true, force: true });
  expect((await lfs.actions.lfsFiles({ repo: 'r' })).missing.map((file) => file.path).sort()).toEqual(['asset.bin', 'new.bin']);
  expect(starts).toEqual([]);
});

function submoduleRepo(): { repo: string; env: Record<string, string>; run: (cwd: string, ...args: string[]) => string; sub: string; shas: string[] } {
  const root = tempRoot();
  const env = fixtureEnv(root);
  const run = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, env, encoding: 'utf8', windowsHide: true });
  const library = path.join(root, 'library');
  const repo = path.join(root, 'repo');
  fs.mkdirSync(library);
  fs.mkdirSync(repo);
  run(library, 'init', '-q', '-b', 'main');
  const shas: string[] = [];
  for (const text of ['one', 'two', 'three']) {
    fs.writeFileSync(path.join(library, 'lib.txt'), `${text}\n`);
    run(library, 'add', '.');
    run(library, 'commit', '-q', '-m', `Library ${text}`);
    shas.push(run(library, 'rev-parse', 'HEAD').trim());
  }
  run(repo, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(repo, 'README.md'), '# Parent\n');
  run(repo, 'add', '.');
  run(repo, 'commit', '-q', '-m', 'First');
  run(repo, 'submodule', 'add', '-q', '--', library, 'libs/library');
  run(repo, 'commit', '-q', '-m', 'Add the library');
  return { repo, env, run, sub: path.join(repo, 'libs', 'library'), shas };
}

test('Discard the changes of a submodule names the changed files and the commits on no branch, and the run puts back the files of the recorded commit and keeps the untracked files', async () => {
  const { repo, env, sub, run } = submoduleRepo();
  run(sub, 'checkout', '-q', '--detach');
  run(sub, 'commit', '-q', '--allow-empty', '-m', 'Only here');
  fs.writeFileSync(path.join(sub, 'lib.txt'), 'changed\n');
  fs.writeFileSync(path.join(sub, 'loose.txt'), 'loose\n');
  const { git, starts } = fakeGit(repo, env);
  const submodule = createSubmodule(git);
  expect(await submodule.actions.submodulePlan({ repo: 'r', path: 'libs/library', step: 'discard' })).toMatchObject({ lost: { files: [{ path: 'lib.txt', what: 'changed' }], total: 1 }, commits: [{ subject: 'Only here' }] });
  const { operation } = await submodule.actions.submoduleRun({ repo: 'r', step: 'discard', path: 'libs/library' });
  expect(operation.state).toBe('done');
  expect(starts[0]?.steps).toEqual([{ args: ['submodule', 'update', '--init', '--force', '--', 'libs/library'] }]);
  expect(fs.readFileSync(path.join(sub, 'lib.txt'), 'utf8')).toBe('three\n');
  expect(run(sub, 'status', '--porcelain').trim()).toBe('?? loose.txt');
});

test('Delete a submodule names the changed and the new files, and the run removes its folder, its index entry, and its .gitmodules entry', async () => {
  const { repo, env, sub, run } = submoduleRepo();
  fs.writeFileSync(path.join(sub, 'lib.txt'), 'changed\n');
  fs.writeFileSync(path.join(sub, 'new.txt'), 'new\n');
  const { git } = fakeGit(repo, env);
  const submodule = createSubmodule(git);
  expect((await submodule.actions.submodulePlan({ repo: 'r', path: 'libs/library', step: 'delete' })).lost).toEqual({ files: [{ path: 'lib.txt', what: 'changed' }, { path: 'new.txt', what: 'new' }], total: 2 });
  const { operation } = await submodule.actions.submoduleRun({ repo: 'r', step: 'delete', path: 'libs/library' });
  expect(operation.state).toBe('done');
  expect(fs.existsSync(path.join(sub, 'lib.txt'))).toBe(false);
  expect(run(repo, 'ls-files', '--stage', '--', 'libs/library')).toBe('');
  expect(fs.readFileSync(path.join(repo, '.gitmodules'), 'utf8')).not.toContain('libs/library');
  expect(fs.readFileSync(path.join(repo, 'README.md'), 'utf8')).toBe('# Parent\n');
});

test('the commits of a submodule diff are the commits between the two IDs, in both directions', async () => {
  const { repo, env, shas } = submoduleRepo();
  const { git } = fakeGit(repo, env);
  const submodule = createSubmodule(git);
  const forward = await submodule.actions.submoduleCommits({ repo: 'r', path: 'libs/library', from: shas[0] ?? '', to: shas[2] ?? '' });
  expect(forward.rows.map((row) => row.subject)).toEqual(['Library three', 'Library two']);
  const back = await submodule.actions.submoduleCommits({ repo: 'r', path: 'libs/library', from: shas[2] ?? '', to: shas[0] ?? '' });
  expect(back.rows.map((row) => row.subject)).toEqual(['Library three', 'Library two']);
});
