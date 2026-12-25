import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { contentStamp, parseStatus, readInProgress, rewritten } from './state.ts';

const sha1 = 'f719efd430d52bcfc8566a43b2eb655688d38871';
const sha2 = '5626abf0f72e58d7a153368ba57db4c673c0e171';
const head = '1735e0091b86d465db6fc1f7b9e82f8ebe5132d2';

const lines = (...parts: string[]): string => `${parts.join('\0')}\0`;

test('a staged rename keeps its old path, a change of the working tree stays unstaged, and an untracked path with spaces and non-ASCII letters is read whole', () => {
  const parsed = parseStatus(
    lines(`# branch.oid ${head}`, '# branch.head main', '# branch.upstream origin/main', '# branch.ab +2 -1', `1 .M N... 100644 100644 100755 ${sha1} ${sha1} keep.txt`, `2 RM N... 100644 100644 100644 ${sha2} ${sha2} R100 new name.txt`, 'old name.txt', '? ünï cödé.txt'),
  );
  expect(parsed).toMatchObject({ branch: 'main', sha: head, detached: false, unborn: false, upstream: { ref: 'origin/main', ahead: 2, behind: 1, gone: false }, untracked: 1 });
  expect(parsed.staged).toEqual([{ path: 'new name.txt', oldPath: 'old name.txt', status: 'R', submodule: false, mode: null }]);
  expect(parsed.unstaged).toEqual([
    { path: 'keep.txt', oldPath: null, status: 'M', submodule: false, mode: ['100644', '100755'] },
    { path: 'new name.txt', oldPath: null, status: 'M', submodule: false, mode: null },
    { path: 'ünï cödé.txt', oldPath: null, status: '?', submodule: false, mode: null },
  ]);
});

test('a conflict goes only to the conflicted list', () => {
  const parsed = parseStatus(lines(`# branch.oid ${head}`, '# branch.head main', `u UU N... 100644 100644 100644 100644 ${sha1} ${sha2} ${head} a b.txt`));
  expect(parsed.conflicted).toEqual([{ path: 'a b.txt', oldPath: null, status: 'U', submodule: false, mode: null }]);
  expect(parsed.staged).toEqual([]);
  expect(parsed.unstaged).toEqual([]);
});

test('a changed submodule is a submodule row, and an added file shows no mode change', () => {
  const parsed = parseStatus(lines(`# branch.oid ${head}`, '# branch.head main', `1 .M S..U 160000 160000 160000 ${head} ${head} sub`, `1 A. N... 000000 100644 100644 0000000000000000000000000000000000000000 ${sha1} added.txt`));
  expect(parsed.unstaged).toEqual([{ path: 'sub', oldPath: null, status: 'M', submodule: true, mode: null }]);
  expect(parsed.staged).toEqual([{ path: 'added.txt', oldPath: null, status: 'A', submodule: false, mode: null }]);
});

test('an unborn branch has a name and no commit', () => {
  expect(parseStatus(lines('# branch.oid (initial)', '# branch.head main', '? new file.txt'))).toMatchObject({ branch: 'main', sha: null, unborn: true, detached: false, untracked: 1 });
});

test('a detached HEAD has a commit and no branch', () => {
  expect(parseStatus(lines(`# branch.oid ${head}`, '# branch.head (detached)'))).toMatchObject({ branch: null, sha: head, detached: true, unborn: false, upstream: null });
});

test('an upstream with no ahead and behind line is gone', () => {
  expect(parseStatus(lines(`# branch.oid ${head}`, '# branch.head feat', '# branch.upstream origin/feat')).upstream).toEqual({ ref: 'origin/feat', ahead: 0, behind: 0, gone: true });
});

const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) fs.rmSync(folder, { recursive: true, force: true });
});

function gitDir(files: Record<string, string>): string {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-git-state-'));
  folders.push(folder);
  for (const name of ['HEAD', 'index', 'ORIG_HEAD']) fs.writeFileSync(path.join(folder, name), `${head}\n`);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), text);
  }
  return folder;
}

test('each in-progress state comes from the state files that git writes for it', () => {
  expect(readInProgress(gitDir({}))).toBeNull();
  expect(readInProgress(gitDir({ MERGE_HEAD: `${sha1}\n`, MERGE_MSG: 'Merge\n', MERGE_MODE: '' }))).toEqual({ kind: 'merge', step: null, total: null, onto: null, commit: sha1 });
  expect(readInProgress(gitDir({ 'rebase-merge/msgnum': '3\n', 'rebase-merge/end': '7\n', 'rebase-merge/onto': `${sha1}\n`, 'rebase-merge/stopped-sha': `${sha2}\n`, 'rebase-merge/head-name': 'refs/heads/main\n', MERGE_MSG: 'x\n' }))).toEqual({ kind: 'rebase', step: 3, total: 7, onto: sha1, commit: sha2 });
  expect(readInProgress(gitDir({ 'rebase-apply/next': '2\n', 'rebase-apply/last': '4\n', 'rebase-apply/onto': `${sha1}\n`, 'rebase-apply/original-commit': `${sha2}\n` }))).toEqual({ kind: 'rebase', step: 2, total: 4, onto: sha1, commit: sha2 });
  expect(readInProgress(gitDir({ 'rebase-apply/next': '1\n', 'rebase-apply/last': '1\n', 'rebase-apply/applying': '' }))).toEqual({ kind: 'am', step: 1, total: 1, onto: null, commit: null });
  expect(readInProgress(gitDir({ CHERRY_PICK_HEAD: `${sha1}\n`, MERGE_MSG: 'x\n' }))).toEqual({ kind: 'cherry-pick', step: null, total: null, onto: null, commit: sha1 });
  expect(readInProgress(gitDir({ REVERT_HEAD: `${sha2}\n`, MERGE_MSG: 'x\n' }))).toEqual({ kind: 'revert', step: null, total: null, onto: null, commit: sha2 });
  expect(readInProgress(gitDir({ BISECT_LOG: 'git bisect start\n', BISECT_START: 'main\n', BISECT_TERMS: 'bad\ngood\n' }))).toEqual({ kind: 'bisect', step: null, total: null, onto: null, commit: null });
});

test('the content stamp changes when a file that already has changes gets a new text', async () => {
  const folder = gitDir({ 'a.txt': 'one\n' });
  const files = [{ path: 'a.txt' }, { path: 'gone.txt' }];
  const before = await contentStamp(folder, files);
  expect(await contentStamp(folder, files)).toBe(before);
  fs.writeFileSync(path.join(folder, 'a.txt'), 'one two\n');
  expect(await contentStamp(folder, files)).not.toBe(before);
});

test('a branch is rewritten when the tip of its upstream was the tip of the branch before, and not when the upstream only has new commits', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-git-state-'));
  folders.push(folder);
  fs.mkdirSync(path.join(folder, 'logs', 'refs', 'heads', 'feature'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'logs', 'refs', 'heads', 'feature', 'map'), `${'0'.repeat(40)} ${sha1} Demo <demo@example.com> 1 +0000\tcommit: Draw the map\n${sha1} ${sha2} Demo <demo@example.com> 2 +0000\tcommit (amend): Draw the map\n`);
  const at = (tip: string): string => `${sha2}\n-\n-\n${sha2} refs/heads/feature/map\n${tip} refs/remotes/origin/feature/map\n`;
  const upstream = { ref: 'origin/feature/map', ahead: 1, behind: 1, gone: false };
  expect(rewritten({ branch: 'feature/map', upstream }, at(sha1), folder)).toBe(true);
  expect(rewritten({ branch: 'feature/map', upstream }, at(head), folder)).toBe(false);
  expect(rewritten({ branch: 'feature/map', upstream: { ...upstream, ahead: 0 } }, at(sha1), folder)).toBe(false);
  expect(rewritten({ branch: 'other', upstream }, at(sha1), folder)).toBe(false);
});
