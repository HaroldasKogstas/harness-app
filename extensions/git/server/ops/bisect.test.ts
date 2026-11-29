import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import type { GitOperationStart } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { createBisect } from './bisect.ts';

type FixtureRepo = { path: string; git(...args: string[]): string; dispose(): void };

let fixture: FixtureRepo | null = null;

afterEach(() => fixture?.dispose());

function makeRepo(commits: number): FixtureRepo {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-bisect-'));
  const folder = path.join(root, 'repo');
  fs.mkdirSync(folder);
  const config = path.join(root, 'gitconfig');
  fs.writeFileSync(config, '[user]\n\tname = Fixture Author\n\temail = fixture@example.com\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n');
  const kept = Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && !entry[0].toUpperCase().startsWith('GIT_'));
  const env = { ...Object.fromEntries(kept), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', LC_ALL: 'C' };
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: folder, env, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  git('init', '-q');
  for (let index = 0; index < commits; index++) {
    fs.writeFileSync(path.join(folder, `file-${index}.txt`), `Line ${index}\n`);
    git('add', '--', `file-${index}.txt`);
    git('commit', '-q', '-m', `Commit ${index}`);
  }
  return { path: folder, git, dispose: () => fs.rmSync(root, { recursive: true, force: true }) };
}

function serverOn(repo: FixtureRepo): GitServer {
  const run = (args: string[]): { ok: true; stdout: string; cut: false } | { ok: false; reason: 'failed'; code: number; stderr: string } => {
    try {
      return { ok: true, stdout: repo.git(...args), cut: false };
    } catch (error) {
      return { ok: false, reason: 'failed', code: 1, stderr: String(error) };
    }
  };
  return {
    api: { core: { repos: { read: async ({ args }: { args: string[] }) => run(args) } }, changed: vi.fn() },
    repos: { pathOf: () => repo.path },
    state: { data: { repo: async () => ({ state: fs.existsSync(path.join(repo.path, '.git', 'BISECT_START')) ? { kind: 'bisect' } : null }) } },
    queue: {
      runOperation: async (_repo: string, start: Omit<GitOperationStart, 'folder'>) => {
        for (const step of start.steps) run(step.args);
        return { operation: { state: 'done' } };
      },
    },
  } as unknown as GitServer;
}

test('a bisect finds the first bad commit, and End bisect drops the marks and goes back to the branch', async () => {
  fixture = makeRepo(9);
  const repo = fixture;
  const bisect = createBisect(serverOn(repo));
  const shas = repo.git('rev-list', '--reverse', 'HEAD').trim().split('\n');
  const target = shas[5] ?? '';
  await bisect.actions.bisect({ repo: 'r', step: 'bad' });
  await bisect.actions.bisect({ repo: 'r', step: 'good', sha: shas[0] ?? '' });
  for (let turn = 0; turn < 10; turn++) {
    const state = await bisect.data.bisectState('r');
    if (state === null || state.left === 0) break;
    const current = state.current ?? '';
    const bad = current === target || repo.git('merge-base', current, target).trim() === target;
    await bisect.actions.bisect({ repo: 'r', step: bad ? 'bad' : 'good' });
  }
  const found = await bisect.data.bisectState('r');
  expect(found?.left).toBe(0);
  expect(found?.bad).toEqual([target]);
  await bisect.actions.bisect({ repo: 'r', step: 'end' });
  expect(await bisect.data.bisectState('r')).toBeNull();
  expect(repo.git('rev-parse', '--abbrev-ref', 'HEAD').trim()).toBe('main');
  expect(repo.git('for-each-ref', 'refs/bisect').trim()).toBe('');
});
