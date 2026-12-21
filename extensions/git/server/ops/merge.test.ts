import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { GitOperationView, GitRead, GitReadResult } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { messageFileOf } from './commit.ts';
import { createMerge, mergeArgs, parseMergeTree } from './merge.ts';
import { createProgress, mergeSource, progressSteps, withoutConflicts } from './progress.ts';
import { createReset } from './reset.ts';
import type { OperationStart } from './queue.ts';

const tree = 'a'.repeat(40);

test('the merge-tree parser reads the status, the tree, and the conflicted files, and refuses other text', () => {
  expect(parseMergeTree(`1\0${tree}\0\0`)).toEqual({ clean: true, tree, files: [] });
  expect(parseMergeTree(`0\0${tree}\0a.txt\0dir/b c.txt\0a.txt\0\0`)).toEqual({ clean: false, tree, files: ['a.txt', 'dir/b c.txt'] });
  expect(parseMergeTree('fatal: no such ref')).toBeNull();
  expect(parseMergeTree(`2\0${tree}\0\0`)).toBeNull();
});

test('the merge arguments follow the merge type, and Do not commit never fast-forwards', () => {
  expect(mergeArgs('topic', 'default', false, false)).toEqual(['merge', '--no-edit', '--end-of-options', 'topic']);
  expect(mergeArgs('topic', 'default', true, false)).toEqual(['merge', '--no-ff', '--no-commit', '--no-edit', '--end-of-options', 'topic']);
  expect(mergeArgs('topic', 'squash', true, true)).toEqual(['merge', '--squash', '--allow-unrelated-histories', '--no-edit', '--end-of-options', 'topic']);
  expect(mergeArgs('v1', 'ff-only', false, false)).toEqual(['merge', '--ff-only', '--no-edit', '--end-of-options', 'v1']);
});

test('Continue commits with no editor, keeps the author of a rebase, and refuses Skip for a merge', () => {
  const state = (kind: 'merge' | 'rebase' | 'cherry-pick' | 'revert' | 'am') => ({ kind, step: 1, total: 2, onto: null, commit: 'abc' });
  const facts = { gitDir: path.join(os.tmpdir(), 'harness-no-such-git-dir'), staged: true, sequencer: false };
  const args = (steps: ReturnType<typeof progressSteps>): string[][] => steps.map((item) => item.args);
  expect(args(progressSteps('continue', { ...facts, state: state('merge') }))).toEqual([['commit', '--no-edit']]);
  expect(progressSteps('continue', { ...facts, state: state('merge'), message: "Merge branch 'topic'\n\n# Conflicts:\n#\ta.txt\n#\tb c.txt" })).toEqual([{ args: ['commit', '--cleanup=whitespace', '--file=-'], input: "Merge branch 'topic'\n\n# Conflicts:\n#\ta.txt\n#\tb c.txt" }]);
  expect(progressSteps('continue', { ...facts, state: state('cherry-pick'), message: "Pick\n\n# Conflicts:\n#\ta.txt" })).toEqual([{ args: ['commit', '--cleanup=whitespace', '--file=-'], input: 'Pick' }]);
  expect(args(progressSteps('abort', { ...facts, state: state('merge') }))).toEqual([['merge', '--abort']]);
  expect(() => progressSteps('skip', { ...facts, state: state('merge') })).toThrow(/no Skip/);
  expect(args(progressSteps('continue', { ...facts, state: state('cherry-pick') }))).toEqual([['commit', '--no-edit']]);
  expect(args(progressSteps('continue', { ...facts, sequencer: true, state: state('revert') }))).toEqual([['commit', '--no-edit'], ['revert', '--continue']]);
  expect(args(progressSteps('continue', { ...facts, staged: false, state: state('cherry-pick') }))).toEqual([['cherry-pick', '--continue']]);
  expect(args(progressSteps('skip', { ...facts, state: state('am') }))).toEqual([['am', '--skip']]);
  expect(withoutConflicts('Fix it\n\n# Notes\nkept\n\n; Conflicts:\n;\tx.txt\n')).toBe('Fix it\n\n# Notes\nkept');
  expect(withoutConflicts('Fix it\n\n# Conflicts:\nnot a list')).toBe('Fix it\n\n# Conflicts:\nnot a list');
  expect(mergeSource("Merge branch 'feature/x' into main\n\n# Conflicts:")).toBe('feature/x');
  expect(mergeSource("Merge remote-tracking branch 'origin/main'")).toBe('origin/main');
  expect(mergeSource('Something else')).toBeNull();
  expect(mergeSource("Merge branch 'main' of C:\\Temp\\remote")).toBeNull();
});

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

function fixture() {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-merge-')));
  roots.push(root);
  const folder = path.join(root, 'repo');
  fs.mkdirSync(folder);
  const config = path.join(root, 'gitconfig');
  fs.writeFileSync(config, '[user]\n\tname = Fixture\n\temail = fixture@example.com\n[core]\n\tautocrlf = false\n');
  const kept = Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && !entry[0].toUpperCase().startsWith('GIT_'));
  const env = { ...Object.fromEntries(kept), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', LC_ALL: 'C' };
  const git = (args: string[], extra: Record<string, string> = {}): string => execFileSync('git', args, { cwd: folder, env: { ...env, ...extra }, encoding: 'utf8', windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const commit = (file: string, text: string, message: string, author = 'Fixture'): void => {
    fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    fs.writeFileSync(path.join(folder, file), text);
    git(['add', '--', file]);
    git(['commit', '-q', '-m', message], { GIT_AUTHOR_NAME: author, GIT_AUTHOR_EMAIL: `${author.toLowerCase()}@example.com` });
  };
  git(['init', '-q', '-b', 'main']);
  commit('shared.txt', 'base\n', 'Base');

  const read = (request: GitRead): Promise<GitReadResult> =>
    new Promise((resolve) => {
      const child = execFile('git', ['-c', 'core.fsmonitor=false', ...request.args], { cwd: request.folder, env: { ...env, GIT_OPTIONAL_LOCKS: '0' }, encoding: 'utf8', windowsHide: true }, (error, stdout, stderr) =>
        resolve(error === null ? { ok: true, stdout, cut: false } : { ok: false, reason: 'failed', code: typeof error.code === 'number' ? error.code : null, stderr }),
      );
      child.stdin?.end(request.input ?? '');
    });
  const runs: OperationStart[] = [];
  const runOperation = async (_repo: string, start: OperationStart): Promise<{ operation: GitOperationView }> => {
    runs.push(start);
    let output = '';
    let code = 0;
    for (const step of start.steps) {
      try {
        output += execFileSync('git', step.args, { cwd: folder, env: { ...env, GIT_EDITOR: 'false', GIT_SEQUENCE_EDITOR: 'false' }, input: step.input ?? '', encoding: 'utf8', windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      } catch (error) {
        code = (error as { status?: number }).status ?? 1;
        output += String((error as { stderr?: string }).stderr ?? '');
        break;
      }
    }
    return { operation: { id: String(runs.length), folder, kind: start.kind, title: start.title, command: '', state: code === 0 ? 'done' : 'failed', waitsFor: null, failure: null, startedAt: 0, endedAt: 1, code, progress: null, output, automatic: false, survives: false } };
  };
  const server = {
    api: { core: { repos: { read } } },
    repos: { pathOf: () => folder },
    queue: { runOperation },
    interactive: { continuePlan: async () => undefined },
    state: { meta: async () => ({ top: folder, gitDir: path.join(folder, '.git'), commonDir: path.join(folder, '.git'), bare: false }) },
  } as unknown as GitServer;
  return { folder, git, commit, runs, server };
}

test('Continue after a merge conflict commits the merge message with its Conflicts lines, as the Fork app does, and a cherry-pick keeps its author', async () => {
  const { git, commit, server } = fixture();
  git(['checkout', '-q', '-b', 'topic']);
  commit('shared.txt', 'topic\n', '# Heading of topic\n\nBody', 'Other');
  git(['checkout', '-q', 'main']);
  commit('shared.txt', 'main\n', 'Main change');
  const progress = createProgress(server).actions;
  expect(() => git(['merge', '--no-edit', 'topic'])).toThrow();
  expect((await progress.resolveWith({ repo: 'r', paths: ['shared.txt'], side: 'theirs' })).operation.state).toBe('done');
  expect((await progress.progress({ repo: 'r', step: 'continue' })).operation.state).toBe('done');
  expect(git(['log', '-1', '--format=%B']).trim()).toBe("Merge branch 'topic'\n\n# Conflicts:\n#\tshared.txt");
  git(['reset', '-q', '--hard', 'HEAD~1']);
  expect(() => git(['cherry-pick', 'topic'])).toThrow();
  expect((await progress.resolveWith({ repo: 'r', paths: ['shared.txt'], side: 'theirs' })).operation.state).toBe('done');
  expect((await progress.progress({ repo: 'r', step: 'continue' })).operation.state).toBe('done');
  expect(git(['log', '-1', '--format=%an|%B']).trim()).toBe('Other|# Heading of topic\n\nBody');
});

test('a hard reset names the changed files and the commits that leave the branch, and it discards exactly those', async () => {
  const { folder, git, commit, server } = fixture();
  commit('kept.txt', 'kept\n', 'Kept commit');
  const target = git(['rev-parse', 'HEAD']).trim();
  commit('a.txt', 'a\n', 'Leaves one');
  commit('b.txt', 'b\n', 'Leaves two');
  fs.writeFileSync(path.join(folder, 'shared.txt'), 'changed\n');
  fs.writeFileSync(path.join(folder, 'new.txt'), 'staged new\n');
  git(['add', 'new.txt']);
  fs.writeFileSync(path.join(folder, 'untracked.txt'), 'untracked\n');
  const reset = createReset(server).actions;

  const plan = await reset.resetPlan({ repo: 'r', to: target });
  expect(plan).toMatchObject({ files: 2, more: 0, pushed: false, remote: null });
  expect(plan.commits.map((item) => item.subject)).toEqual(['Leaves two', 'Leaves one']);

  const { operation } = await reset.reset({ repo: 'r', to: target, mode: 'hard', expect: {} });
  expect(operation.state).toBe('done');
  expect(git(['rev-parse', 'HEAD']).trim()).toBe(target);
  expect(fs.readFileSync(path.join(folder, 'shared.txt'), 'utf8')).toBe('base\n');
  expect(fs.existsSync(path.join(folder, 'new.txt'))).toBe(false);
  expect(fs.readFileSync(path.join(folder, 'untracked.txt'), 'utf8')).toBe('untracked\n');
});

test('the forecast says a rebase conflicts, Continue after a resolve keeps the author, and Abort of a second rebase restores the branch', async () => {
  const { git, commit, runs, server } = fixture();
  git(['checkout', '-q', '-b', 'topic']);
  commit('shared.txt', 'topic\n', 'Topic change', 'Other');
  commit('topic.txt', 'more\n', 'Topic more', 'Other');
  git(['checkout', '-q', 'main']);
  commit('shared.txt', 'main\n', 'Main change');
  git(['checkout', '-q', 'topic']);
  const merge = createMerge(server).actions;
  const progress = createProgress(server).actions;

  expect(await merge.forecast({ repo: 'r', kind: 'rebase', refs: ['main'] })).toEqual({ conflicts: ['shared.txt'], upToDate: false, fastForward: false });
  expect(await merge.forecast({ repo: 'r', kind: 'merge', refs: ['main'] })).toEqual({ conflicts: ['shared.txt'], upToDate: false, fastForward: false });
  expect(await merge.forecast({ repo: 'r', kind: 'cherry-pick', refs: ['main'] })).toMatchObject({ conflicts: ['shared.txt'] });
  expect(await merge.forecast({ repo: 'r', kind: 'merge', refs: ['main~1'] })).toEqual({ conflicts: [], upToDate: true, fastForward: false });

  const before = git(['rev-parse', 'topic']).trim();
  expect(() => git(['rebase', 'main'])).toThrow();
  expect(await progress.stateNames({ repo: 'r' })).toMatchObject({ ours: 'main', theirs: 'topic', done: 0, commit: { subject: 'Topic change' } });
  await expect(progress.progress({ repo: 'r', step: 'continue' })).rejects.toThrow(/Resolve the conflicts first/);
  expect((await progress.resolveWith({ repo: 'r', paths: ['shared.txt'], side: 'theirs' })).operation.state).toBe('done');
  expect((await progress.progress({ repo: 'r', step: 'continue' })).operation.state).toBe('done');
  expect(git(['log', '--format=%an %s', '-3']).trim().split('\n')).toEqual(['Other Topic more', 'Other Topic change', 'Fixture Main change']);

  git(['reset', '-q', '--hard', before]);
  expect(() => git(['rebase', 'main'])).toThrow();
  expect((await progress.progress({ repo: 'r', step: 'abort' })).operation.state).toBe('done');
  expect(git(['rev-parse', 'HEAD']).trim()).toBe(before);
  expect(runs.at(-1)?.steps).toEqual([{ args: ['rebase', '--abort'] }]);
});

test('each merge of the Git page makes the message of the Fork app, which runs git merge with the ref name and no message: a local branch, a remote-tracking branch, a tag, and a squash that leaves SQUASH_MSG for the commit box', async () => {
  const { folder, git, commit, server } = fixture();
  git(['checkout', '-q', '-b', 'feature/demo']);
  commit('demo.txt', 'demo\n', 'Demo work');
  git(['checkout', '-q', '-b', 'remote-work', 'main']);
  commit('remote.txt', 'remote\n', 'Remote work');
  git(['update-ref', 'refs/remotes/origin/feature/remote', 'HEAD']);
  git(['checkout', '-q', '-b', 'tagged', 'main']);
  commit('tag.txt', 'tag\n', 'Tagged work');
  git(['tag', 'v1']);
  git(['checkout', '-q', '-b', 'work', 'main']);
  commit('work.txt', 'work\n', 'Work');
  const merge = createMerge(server).actions;
  const subjectAfter = async (run: () => unknown): Promise<string> => {
    await run();
    const subject = git(['log', '-1', '--format=%s']).trim();
    git(['reset', '-q', '--hard', 'HEAD~1']);
    return subject;
  };
  for (const [ref, fork] of [
    ['feature/demo', "Merge branch 'feature/demo' into work"],
    ['origin/feature/remote', "Merge remote-tracking branch 'origin/feature/remote' into work"],
    ['v1', "Merge tag 'v1' into work"],
  ] as const) {
    expect(await subjectAfter(() => merge.merge({ repo: 'r', ref, type: 'default', noCommit: false, unrelated: false, expect: {} }))).toBe(fork);
    expect(await subjectAfter(() => git(['merge', ref]))).toBe(fork);
  }
  expect((await merge.merge({ repo: 'r', ref: 'feature/demo', type: 'squash', noCommit: false, unrelated: false, expect: {} })).operation.state).toBe('done');
  const squash = messageFileOf(path.join(folder, '.git'));
  expect(squash).toBe(path.join(folder, '.git', 'SQUASH_MSG'));
  expect(fs.readFileSync(squash ?? '', 'utf8')).toMatch(/^Squashed commit of the following:\n\ncommit [0-9a-f]{40}\n/);
  git(['commit', '-q', '--file', squash ?? '']);
  expect(messageFileOf(path.join(folder, '.git'))).toBeNull();
});
