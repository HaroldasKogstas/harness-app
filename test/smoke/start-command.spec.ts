import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { loadConfig } from '@harness/protocol/config';
import { restart } from '../../tools/restart.ts';
import { createTestInstance, repo, type TestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const script = path.join(repo, 'test', 'fixtures', 'start-command.mjs');

function fixtureRepo(instance: TestInstance): { main: string; one: string; two: string } {
  const root = path.dirname(instance.dataDir);
  const main = path.join(root, 'motor');
  const one = path.join(root, 'motor-worktree-01');
  const two = path.join(root, 'motor-worktree-02');
  fs.mkdirSync(main);
  const git = (...args: string[]): void => void execFileSync('git', args, { cwd: main, env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_'))), windowsHide: true });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'made-up@example.invalid');
  git('config', 'user.name', 'Made Up');
  fs.writeFileSync(path.join(main, 'a.txt'), 'made up');
  git('add', '-A');
  git('commit', '-q', '-m', 'Add a.txt');
  git('worktree', 'add', '-q', '-b', 'feature/bell', one);
  git('worktree', 'add', '-q', '--detach', two);
  const project = path.join(instance.claudeDir, 'projects', main.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(project, { recursive: true });
  const sessionId = '5e55a0f1-0000-4000-8000-0000000000d1';
  const line = { type: 'user', uuid: `${sessionId}-p1`, parentUuid: null, sessionId, entrypoint: 'cli', cwd: main, timestamp: '2026-10-04T10:00:00.000Z', message: { role: 'user', content: 'The made-up start.' }, origin: { kind: 'human' } };
  fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), `${JSON.stringify(line)}\n`);
  return { main, one, two };
}

const options = (page: Page) => page.getByRole('region', { name: 'Launch options' });

async function send(page: Page, text: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Prompt' }).fill(text);
  await page.getByRole('button', { name: 'Send' }).click();
}

async function setStartCommand(page: Page, command: string): Promise<void> {
  await page.getByRole('region', { name: 'motor' }).getByRole('button', { expanded: true }).click({ button: 'right' });
  await page.getByRole('menu', { name: 'Project menu' }).getByRole('menuitem', { name: 'Project settings...' }).click();
  const dialog = page.getByRole('dialog', { name: 'Project settings' });
  await dialog.getByRole('textbox', { name: 'Start command' }).fill(command);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test('the Worktree list shows the main folder and the linked worktrees of the repo, and a pick starts the Session in that worktree under the same Project', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const { one } = fixtureRepo(instance);
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByRole('button', { name: 'New Tab' }).click();
    await expect(options(page).getByRole('combobox', { name: 'Folder' })).toHaveAttribute('data-value', /motor$/);
    const picker = options(page).getByRole('combobox', { name: 'Worktree' });
    await expect(picker).toHaveText(/Main folder\s*main/);
    await picker.click();
    const list = page.getByRole('listbox', { name: 'Worktrees' });
    await expect(list.getByRole('option')).toHaveText([/Main folder\s*main/, /motor-worktree-01\s*feature\/bell/, /motor-worktree-02\s*detached at [0-9a-f]{7}/, /New worktree and branch/]);
    await list.getByRole('option', { name: /motor-worktree-01/ }).click();
    await expect(picker).toHaveText(/motor-worktree-01\s*feature\/bell/);

    await send(page, 'Ring the bell');
    const chat = page.getByTestId('chat-column');
    await expect(chat.getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });
    await expect(chat.getByTestId('chat-header')).toContainText('motor');
    expect(fs.readdirSync(path.join(instance.claudeDir, 'projects'))).toContain(one.replace(/[^a-zA-Z0-9]/g, '-'));
    await expect(page.getByRole('region', { name: 'motor' }).getByRole('option')).toHaveText([/motor-worktree-01/, /./]);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('a Start command that fails asks, one that runs too long asks again, and one that passes starts the Session; its program outlives an engine server restart and a Quit', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  let program: number | null = null;
  try {
    instance.seedFakeEngine();
    fixtureRepo(instance);
    const pidFile = path.join(path.dirname(instance.dataDir), 'editor.pid');
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts'), HARNESS_TEST_START_LIMIT_MS: '3000' });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await setStartCommand(page, `node ${script} fail`);
    await page.getByRole('button', { name: 'New Tab' }).click();
    const row = options(page).getByRole('switch', { name: 'Start command' });
    await expect(row).toBeChecked();
    await expect(options(page)).toContainText(`node ${script} fail`);

    await send(page, 'Hello');
    const failed = page.getByRole('region', { name: 'The Start command failed' });
    await expect(failed).toContainText(/ended with code [1-9]/, { timeout: 20000 });
    await expect(failed.getByTestId('start-output')).toContainText('No editor here.');
    await failed.getByRole('button', { name: 'Cancel' }).click();
    await expect(failed).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Prompt' })).toHaveText('Hello');

    await setStartCommand(page, `node ${script} slow`);
    await expect(options(page)).toContainText(`node ${script} slow`);
    await page.getByRole('button', { name: 'Send' }).click();
    const running = page.getByRole('region', { name: 'Running the Start command...' });
    await expect(running.getByTestId('start-output')).toContainText('Waiting for the editor...', { timeout: 20000 });
    const slow = page.getByRole('region', { name: 'The Start command still runs' });
    await expect(slow).toBeVisible({ timeout: 10000 });
    await slow.getByRole('button', { name: 'Keep waiting' }).click();
    await expect(running).toBeVisible();
    await expect(slow).toBeVisible({ timeout: 10000 });
    await slow.getByRole('button', { name: 'Cancel' }).click();
    await expect(slow).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Prompt' })).toHaveText('Hello');

    await setStartCommand(page, `node ${script} pass ${pidFile}`);
    await expect(options(page)).toContainText(`node ${script} pass`);
    await page.getByRole('button', { name: 'Send' }).click();
    const chat = page.getByTestId('chat-column');
    await expect(chat.getByTestId('reply')).toHaveText('mpor', { timeout: 20000 });
    program = Number(fs.readFileSync(pidFile, 'utf8'));
    expect(alive(program)).toBe(true);

    expect(await restart(loadConfig({ ...process.env, ...instance.env }), 'server')).toBe('The engine server restarts. The Engines keep running.');
    await expect(page.getByTestId('reconnecting')).toHaveCount(0, { timeout: 15000 });
    await expect(options(page)).toHaveCount(0);
    expect(alive(program)).toBe(true);
    await instance.quit();
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(alive(program)).toBe(true);
  } finally {
    if (program !== null && alive(program)) process.kill(program);
    await harness?.close();
    instance.dispose();
  }
});
