import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { GitReadResult, GitRead } from '@harness/extension-api';
import type { GitServer } from '../server.ts';
import { createCommit, parseLfsPointer } from './commit.ts';

const oid = 'a'.repeat(64);

test('the LFS pointer parser reads the object ID and the size, and refuses other text', () => {
  expect(parseLfsPointer(`version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize 12345\n`)).toEqual({ oid, size: 12345 });
  expect(parseLfsPointer(`version https://git-lfs.github.com/spec/v1\r\noid sha256:${oid}\r\nsize 7\r\n`)).toEqual({ oid, size: 7 });
  expect(parseLfsPointer(`version https://git-lfs.github.com/spec/v1\next-0-foo sha256:${'b'.repeat(64)}\noid sha256:${oid}\nsize 0\n`)).toEqual({ oid, size: 0 });
  expect(parseLfsPointer(`oid sha256:${oid}\nsize 1\n`)).toBeNull();
  expect(parseLfsPointer(`version https://git-lfs.github.com/spec/v1\noid sha256:${oid.slice(1)}\nsize 1\n`)).toBeNull();
  expect(parseLfsPointer(`version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\n`)).toBeNull();
  expect(parseLfsPointer(`version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize 1\n${'x'.repeat(1100)}`)).toBeNull();
});

const lfsText = 'Real LFS content\n';
let root: string;
let repo: string;
let marker: string;
let commit: ReturnType<typeof createCommit>;
const savedPath = process.env.PATH;
const quiet = ['-c', 'core.fsmonitor=false', '-c', 'core.quotepath=off', '-c', 'diff.autoRefreshIndex=false', '-c', 'filter.lfs.process=', '-c', 'filter.lfs.clean=', '-c', 'filter.lfs.smudge=', '-c', 'filter.lfs.required=false'];

function read(request: GitRead): Promise<GitReadResult> {
  return new Promise((resolve) => {
    const child = execFile('git', [...quiet, ...request.args], { cwd: request.folder, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) =>
      resolve(error === null ? { ok: true, stdout, cut: false } : { ok: false, reason: 'failed', code: null, stderr }),
    );
    if (request.input !== undefined) child.stdin?.end(request.input);
  });
}

function readBytes(request: GitRead): Promise<{ ok: true; bytes: Buffer } | { ok: false }> {
  return new Promise((resolve) => {
    execFile('git', [...quiet, ...request.args], { cwd: request.folder, encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (error, stdout) => resolve(error === null ? { ok: true, bytes: stdout } : { ok: false }));
  });
}

beforeAll(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-commit-')));
  repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  const config = path.join(root, 'gitconfig');
  fs.writeFileSync(config, '[user]\n\tname = Fixture\n\temail = fixture@example.com\n[core]\n\tautocrlf = false\n');
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config, GIT_TERMINAL_PROMPT: '0' };
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: repo, env: { ...env, PATH: process.env.PATH }, encoding: 'utf8', windowsHide: true });
  const lfsOid = createHash('sha256').update(lfsText).digest('hex');
  git('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(repo, '.gitattributes'), '*.png filter=lfs diff=lfs merge=lfs -text\n');
  fs.writeFileSync(path.join(repo, 'art.png'), `version https://git-lfs.github.com/spec/v1\noid sha256:${lfsOid}\nsize ${lfsText.length}\n`);
  git(...quiet, 'add', '.');
  git(...quiet, 'commit', '-q', '-m', 'Add an LFS image');
  const objects = path.join(repo, '.git', 'lfs', 'objects', lfsOid.slice(0, 2), lfsOid.slice(2, 4));
  fs.mkdirSync(objects, { recursive: true });
  fs.writeFileSync(path.join(objects, lfsOid), lfsText);
  const trap = path.join(root, 'trap');
  marker = path.join(root, 'git-lfs-ran.txt');
  fs.mkdirSync(trap);
  fs.writeFileSync(path.join(trap, 'git-lfs'), `#!/bin/sh\necho ran >> "${marker.replaceAll('\\', '/')}"\ncat\n`);
  process.env.PATH = `${trap}${path.delimiter}${savedPath ?? ''}`;
  for (const [name, value] of [['filter.lfs.smudge', 'git-lfs smudge -- %f'], ['filter.lfs.clean', 'git-lfs clean -- %f'], ['filter.lfs.required', 'true']]) git('config', name as string, value as string);
  fs.rmSync(path.join(repo, 'art.png'));
  git('checkout', '--', 'art.png');
  expect(fs.existsSync(marker)).toBe(true);
  fs.rmSync(marker);
  fs.writeFileSync(path.join(repo, 'art.png'), 'changed real bytes\0');
  const repos = { read, readBytes, blobUrl: (blob: object) => `/git-blob?${new URLSearchParams(blob as Record<string, string>).toString()}` };
  commit = createCommit({ api: { core: { repos } }, repos: { pathOf: () => repo } } as unknown as GitServer);
});

afterAll(async () => {
  process.env.PATH = savedPath;
  await fs.promises.rm(root, { recursive: true, force: true });
});

test('each read of an LFS file reads the pointer and the LFS store, and no git-lfs process starts', async () => {
  const { actions } = commit;
  const details = await actions.commitDetails({ repo, sha: 'HEAD' });
  expect(details.files.map((file) => file.path).sort()).toEqual(['.gitattributes', 'art.png']);
  const diff = await actions.fileDiff({ repo, spec: { kind: 'commit', sha: 'HEAD' }, path: 'art.png', context: 3, ignoreWhitespace: false, entire: false });
  expect([diff.kind, diff.new?.lfs?.here, diff.new?.size]).toEqual(['image', true, lfsText.length]);
  const changed = await actions.changedFiles({ repo, spec: { kind: 'worktree' }, from: 0, count: 100 });
  expect(changed.files.map((file) => file.path)).toEqual(['art.png']);
  const worktree = await actions.fileDiff({ repo, spec: { kind: 'worktree' }, path: 'art.png', context: 3, ignoreWhitespace: false, entire: false });
  expect([worktree.kind, worktree.old?.lfs?.oid !== undefined, worktree.new?.url]).toEqual(['image', true, expect.stringContaining('file=art.png')]);
  const text = await actions.fileText({ repo, rev: 'HEAD', path: 'art.png', force: false });
  expect([text.text, text.blob.lfs?.here]).toEqual([lfsText, true]);
  const tree = await actions.tree({ repo, rev: 'HEAD', path: '' });
  expect(tree.entries.find((entry) => entry.name === 'art.png')?.lfs).toBe(true);
  const target = path.join(root, 'saved.png');
  expect(await actions.saveFile({ repo, rev: 'HEAD', path: 'art.png', to: target })).toEqual({ path: target, error: null });
  expect(fs.readFileSync(target, 'utf8')).toBe(lfsText);
  expect(fs.existsSync(marker)).toBe(false);
});

test('a diff shows a last line with no line end, line ends, text that is not UTF-8, and no whole file for a change of white space; a saved version keeps its bytes', async () => {
  const work = path.join(root, 'ends');
  fs.mkdirSync(work);
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(root, 'gitconfig'), GIT_TERMINAL_PROMPT: '0' };
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: work, env, encoding: 'utf8', windowsHide: true });
  const ansi = Buffer.from('caf\xe9 one\n', 'latin1');
  git('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(work, 'end.txt'), 'one\ntwo');
  fs.writeFileSync(path.join(work, 'crlf.txt'), 'one\r\ntwo\r\n');
  fs.writeFileSync(path.join(work, 'ansi.txt'), ansi);
  fs.writeFileSync(path.join(work, 'space.txt'), 'a b\nc\n');
  git('add', '.');
  git('commit', '-q', '-m', 'Base');
  fs.writeFileSync(path.join(work, 'end.txt'), 'one\ntwo\n');
  fs.writeFileSync(path.join(work, 'crlf.txt'), 'one\ntwo\r\n');
  fs.writeFileSync(path.join(work, 'ansi.txt'), Buffer.from('caf\xe9 two\n', 'latin1'));
  fs.writeFileSync(path.join(work, 'space.txt'), 'a  b\nc\n');
  const { actions } = createCommit({ api: { core: { repos: { read, readBytes, blobUrl: () => '' } } }, repos: { pathOf: () => work } } as unknown as GitServer);
  const diff = async (file: string, ignoreWhitespace = false) => (await actions.fileDiff({ repo: work, spec: { kind: 'worktree' }, path: file, context: 3, ignoreWhitespace, entire: false })).hunks.flatMap((hunk) => hunk.lines);
  expect(await diff('end.txt')).toEqual([' one', '-two', '\\ No newline at end of file', '+two']);
  expect(await diff('crlf.txt')).toEqual(['-one\r', '+one', ' two\r']);
  expect(await diff('ansi.txt')).toEqual(['-caf\u00e9 one', '+caf\u00e9 two']);
  expect(await diff('space.txt', true)).toEqual([]);
  const target = path.join(root, 'ansi-saved.txt');
  await actions.saveFile({ repo: work, rev: 'HEAD', path: 'ansi.txt', to: target });
  expect(fs.readFileSync(target)).toEqual(ansi);
});

test('a saved version of a text file larger than the default output limit of a git read is whole', async () => {
  const big = path.join(root, 'big');
  fs.mkdirSync(big);
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(root, 'gitconfig'), GIT_TERMINAL_PROMPT: '0' };
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: big, env, encoding: 'utf8', windowsHide: true });
  const text = 'a line of a large scene file\n'.repeat(800_000);
  git('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(big, 'scene.unity'), text);
  git(...quiet, 'add', '.');
  git(...quiet, 'commit', '-q', '-m', 'Add a large scene');
  const blobLimit = 20 * 1024 * 1024;
  const cutRead = async (request: GitRead): Promise<GitReadResult> => {
    const result = await read(request);
    const at = request.cutAt ?? blobLimit;
    return result.ok && result.stdout.length > at ? { ok: true, stdout: result.stdout.slice(0, at), cut: true } : result;
  };
  const saver = createCommit({ api: { core: { repos: { read: cutRead, readBytes } } }, repos: { pathOf: () => big } } as unknown as GitServer);
  const target = path.join(root, 'scene.unity');
  expect(await saver.actions.saveFile({ repo: big, rev: 'HEAD', path: 'scene.unity', to: target })).toEqual({ path: target, error: null });
  expect(fs.statSync(target).size).toBe(text.length);
});
