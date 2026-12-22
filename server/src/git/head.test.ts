import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { headText } from './head.ts';

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-head-'));
});

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const write = (file: string, text: string): void => {
  fs.mkdirSync(path.dirname(path.join(tmp, file)), { recursive: true });
  fs.writeFileSync(path.join(tmp, file), text);
};

const sha = '1a2b3c4d5e6f1a2b3c4d5e6f1a2b3c4d5e6f1a2b';

test('a HEAD says what it is: a branch, a branch with no commits, or a commit', async () => {
  write('demo/.git/HEAD', 'ref: refs/heads/main\n');
  fs.mkdirSync(path.join(tmp, 'demo', 'src'));
  expect(await headText(path.join(tmp, 'demo', 'src'))).toBe('no commits yet');

  write('demo/.git/packed-refs', `# pack-refs with: peeled\n${sha} refs/heads/main\n`);
  expect(await headText(path.join(tmp, 'demo'))).toBe('main');

  write('demo/.git/HEAD', `${sha}\n`);
  expect(await headText(path.join(tmp, 'demo'))).toBe('detached at 1a2b3c4');
});

test('a worktree reads its own HEAD and the refs of its Repo, and a folder with no Repo has no text', async () => {
  write('demo/.git/refs/heads/feature/one', `${sha}\n`);
  write('demo/.git/worktrees/one/HEAD', 'ref: refs/heads/feature/one\n');
  write('demo/.git/worktrees/one/commondir', '../..\n');
  write('one/.git', `gitdir: ${path.join(tmp, 'demo', '.git', 'worktrees', 'one')}\n`);

  expect(await headText(path.join(tmp, 'one'))).toBe('feature/one');
  expect(await headText(path.join(tmp, 'gone'))).toBeNull();
});
