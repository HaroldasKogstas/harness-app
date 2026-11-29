import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest';
import type { GitPrompt } from '@harness/extension-api';
import { compileHelper } from '@harness/protocol/builds';
import { makeRepo, type FixtureRepo } from '../../../test/helpers/git-repo.ts';
import { migrations } from '../migrations.ts';
import { openSideStore } from '../side-store.ts';
import { createGitHelper, type GitHelper } from './helper.ts';
import { createOperations } from './operations.ts';

let tmp: string;
let exe: string;
let askScript: string;
let server: http.Server;
let port: number;
let helper: GitHelper;
let repo: FixtureRepo | undefined;

const slash = (file: string): string => file.split(path.sep).join('/');

beforeAll(async () => {
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-git-helper-')));
  exe = path.join(tmp, 'git-helper.exe');
  compileHelper(path.join(import.meta.dirname, 'git-helper.cs'), exe);
  askScript = path.join(tmp, 'ask.mjs');
  fs.writeFileSync(
    askScript,
    [
      "import fs from 'node:fs';",
      "import { spawnSync } from 'node:child_process';",
      "const result = spawnSync(process.env.GIT_ASKPASS, [process.argv[3]], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });",
      'fs.writeFileSync(process.argv[2], JSON.stringify({ code: result.status, answer: result.stdout }));',
      "console.log('git got an answer');",
      'process.exit(result.status ?? 1);',
    ].join('\n'),
  );
  helper = createGitHelper({ exe, port: () => port });
  server = http.createServer((req, res) => helper.serve(req, res, port));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as { port: number }).port;
});

afterEach(() => {
  repo?.dispose();
  repo = undefined;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const ask = (answerFile: string, question: string): string[] => ['-c', `alias.ask=!'${slash(process.execPath)}' '${slash(askScript)}' '${slash(answerFile)}' "${question}"`, 'ask'];

const fixtureConfig = ['-c', 'user.name=Fixture Author', '-c', 'user.email=fixture@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=nothing'];

async function nextPrompt(): Promise<GitPrompt> {
  const end = Date.now() + 15_000;
  for (;;) {
    const prompt = helper.prompts()[0];
    if (prompt !== undefined) return prompt;
    if (Date.now() > end) throw new Error('No prompt came.');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

test('a password that you type reaches git, and never the output, the record of operations, or the prompt list', async () => {
  const storeDir = path.join(tmp, 'store');
  const store = openSideStore(storeDir, migrations);
  try {
    const operations = createOperations({ db: store.db, helper });
    const folder = fs.mkdtempSync(path.join(tmp, 'folder-'));
    const answerFile = path.join(tmp, 'answer.json');
    const secret = 'hunter2-Ž-secret';
    const running = operations.run({ folder, kind: 'fetch', title: 'Fetch', steps: [{ args: ask(answerFile, "Password for 'https://user@example.test': ") }], network: false });
    const prompt = await nextPrompt();
    expect(prompt).toMatchObject({ kind: 'askpass', text: "Password for 'https://user@example.test': ", secret: true });
    expect(operations.prompts()).toEqual([prompt]);
    await operations.answer(prompt.id, { text: secret });
    const view = await running;
    expect(view.state).toBe('done');
    expect(JSON.parse(fs.readFileSync(answerFile, 'utf8'))).toEqual({ code: 0, answer: `${secret}\n` });
    expect(operations.prompts()).toEqual([]);
    const seen = JSON.stringify([view, operations.operations(), store.db.prepare('SELECT * FROM git_operations').all()]);
    expect(seen).toContain('git got an answer');
    expect(seen).not.toContain('hunter2');
  } finally {
    store.close();
  }
});

test('a request with no live token gets 403, and an automatic operation fails at once with no prompt', async () => {
  const stale = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) =>
    execFile(exe, ['Password:'], { encoding: 'utf8', windowsHide: true, env: { ...process.env, HARNESS_GIT_HELPER_URL: `http://127.0.0.1:${port}/git-helper`, HARNESS_GIT_HELPER_TOKEN: 'not-a-token' } }, (error, stdout, stderr) =>
      resolve({ code: error === null ? 0 : (error.code as number), stdout, stderr }),
    ),
  );
  expect(stale).toMatchObject({ code: 1, stdout: '', stderr: expect.stringContaining('refused the git helper') });
  const shown: number[] = [];
  const stop = helper.subscribePrompts((prompts) => shown.push(prompts.length));
  try {
    const answerFile = path.join(tmp, 'automatic.json');
    const view = await createOperations({ helper }).run({ folder: fs.mkdtempSync(path.join(tmp, 'folder-')), kind: 'fetch', title: 'Fetch', steps: [{ args: ask(answerFile, "Username for 'https://example.test': ") }], network: false, automatic: true });
    expect(view.state).toBe('failed');
    expect(view.output).toContain('automatic operation');
    expect(JSON.parse(fs.readFileSync(answerFile, 'utf8'))).toMatchObject({ code: 1, answer: '' });
    expect(shown).toEqual([]);
  } finally {
    stop();
  }
});

test('a commit with no message asks for it: Cancel stops the commit, an answer becomes the message, and a planned message asks nothing', async () => {
  repo = makeRepo({ commits: 1 });
  const operations = createOperations({ helper });
  const head = repo.git('rev-parse', 'HEAD').trim();
  const commit = { folder: repo.path, kind: 'commit', title: 'Commit', steps: [{ args: [...fixtureConfig, 'commit', '--allow-empty'] }], network: false };

  const canceled = operations.run(commit);
  const first = await nextPrompt();
  expect(first).toMatchObject({ kind: 'editor', secret: false, text: expect.stringContaining('Please enter the commit message') });
  await operations.answer(first.id, { cancel: true });
  expect(await canceled).toMatchObject({ state: 'failed' });
  expect(repo.git('rev-parse', 'HEAD').trim()).toBe(head);

  const answered = operations.run(commit);
  await operations.answer((await nextPrompt()).id, { text: 'Message from the dialog\n\n# a comment line\n' });
  expect(await answered).toMatchObject({ state: 'done' });
  expect(repo.git('log', '-1', '--format=%B').trim()).toBe('Message from the dialog');

  expect(await operations.run({ ...commit, plan: { messages: ['Planned message\n'] } })).toMatchObject({ state: 'done' });
  expect(repo.git('log', '-1', '--format=%B').trim()).toBe('Planned message');
  expect(helper.prompts()).toEqual([]);
});
