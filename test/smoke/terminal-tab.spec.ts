import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import WebSocket from 'ws';
import type { ServerMessage } from '@harness/protocol';
import { buildFolder, processHelper, readCurrent } from '@harness/protocol/builds';
import { loadConfig } from '@harness/protocol/config';
import { terminalPageOf } from '@harness/protocol/tabs';
import { restart } from '../../tools/restart.ts';
import { createTestInstance, repo, type TestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const engineEnv = { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') };
const tabScreen = (page: Page) => page.locator('[data-testid="terminal-tab"] .xterm-rows');
const focusScreen = (page: Page) => page.locator('[data-testid="terminal-tab"] .xterm-helper-textarea').focus();

function seedProject(instance: TestInstance, name: string, sessionId: string, entrypoint = 'claude-desktop'): string {
  const folder = path.join(path.dirname(instance.dataDir), name);
  fs.mkdirSync(folder, { recursive: true });
  const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(project, { recursive: true });
  const base = { isSidechain: false, entrypoint, cwd: folder, sessionId, timestamp: '2026-11-12T10:00:00.000Z' };
  const lines = [
    { ...base, type: 'user', uuid: `${sessionId}-1`, parentUuid: null, message: { role: 'user', content: 'The made-up work.' }, origin: { kind: 'human' } },
    { ...base, type: 'assistant', uuid: `${sessionId}-2`, parentUuid: `${sessionId}-1`, message: { id: `msg_${sessionId}`, role: 'assistant', content: [{ type: 'text', text: 'The made-up answer.' }], stop_reason: 'end_turn' } },
    { type: 'custom-title', customTitle: `Work in ${name}`, sessionId },
  ];
  fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
  return folder;
}

async function terminalMode(page: Page): Promise<void> {
  await page.getByRole('group', { name: 'New Session kind' }).getByRole('button', { name: 'Terminal' }).click();
  await expect(page.getByRole('textbox', { name: 'Command line' })).toBeFocused();
}

test('Terminal mode runs a command line in a Terminal Tab that keeps its output after a reload, keeps it as a recent command, routes the Tab keys, and asks before a close ends a running program', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  const folder = seedProject(instance, 'terminal-project', '7e57ab00-0000-4000-8000-000000000001');
  instance.build();
  let harness: HarnessWindow | undefined;
  try {
    harness = await launchWindow(instance, engineEnv);
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await expect(page.getByTestId('new-session')).toBeVisible();
    await terminalMode(page);
    for (const name of ['Name', 'Extra folder']) await expect(page.getByLabel(name, { exact: true })).toHaveCount(0);
    await expect(page.getByTestId('prompt-box')).toHaveCount(0);
    await expect(page.getByTestId('command-shell')).toHaveText('Windows PowerShell');

    await page.getByRole('textbox', { name: 'Command line' }).fill("echo ('mark'+'-one')");
    await page.keyboard.press('Enter');
    const tab = page.getByRole('tab').first();
    await expect(tab).toContainText('terminal-project');
    await expect(tab).toContainText("echo ('mark'+'-one')");
    await expect(tab.getByTestId('tab-terminal')).toBeVisible();
    await expect(tabScreen(page)).toContainText('mark-one', { timeout: 20000 });
    await expect(tabScreen(page)).toContainText(path.basename(folder));
    await expect(page.getByTestId('run-again')).toHaveCount(0);

    await page.reload();
    await expect(tabScreen(page)).toContainText('mark-one', { timeout: 15000 });
    await expect(page.getByTestId('run-again')).toHaveCount(0);

    await focusScreen(page);
    await page.getByRole('button', { name: 'New Tab', exact: true }).click();
    await expect(page.getByRole('tab')).toHaveCount(2);
    await expect(page.getByTestId('new-session')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Prompt' })).toBeVisible();
    await terminalMode(page);
    const chips = page.getByRole('list', { name: 'Recent commands' });
    await expect(chips.getByRole('button', { name: "echo ('mark'+'-one')", exact: true })).toBeVisible();
    await page.getByRole('textbox', { name: 'Command line' }).fill("echo ('mark'+'-two')");
    await page.keyboard.press('Enter');
    await expect(tabScreen(page)).toContainText('mark-two', { timeout: 20000 });

    await page.getByRole('button', { name: 'New Tab' }).click();
    await terminalMode(page);
    await expect(chips.getByRole('listitem')).toHaveCount(2);
    await expect(chips.getByRole('listitem').first()).toHaveText(/mark'\+'-two/);
    await chips.getByRole('button', { name: "Remove echo ('mark'+'-two')" }).click();
    await expect(chips.getByRole('listitem')).toHaveCount(1);
    await chips.getByRole('button', { name: "echo ('mark'+'-one')", exact: true }).click();
    await expect(tabScreen(page)).toContainText('mark-one', { timeout: 20000 });
    await expect(page.getByRole('tab')).toHaveCount(3);

    await page.keyboard.press('Control+1');
    await expect(tabScreen(page)).toContainText('mark-one');
    await page.getByRole('tab').first().click();
    await page.keyboard.type('ping -n 120 127.0.0.1 > $null');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1500);
    await page.keyboard.press('Control+F4');
    const question = page.getByRole('dialog', { name: 'Close the Terminal Tab' });
    await expect(question).toContainText('A program runs in this Terminal.');
    await question.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('tab')).toHaveCount(3);
    await page.getByRole('tab').first().hover();
    await page.getByRole('tab').first().getByRole('button', { name: 'Close Tab' }).click();
    await question.getByRole('button', { name: 'Close the Tab' }).click();
    await expect(page.getByRole('tab')).toHaveCount(2);

    await page.keyboard.press('Control+1');
    await expect(tabScreen(page)).toContainText('mark-two');
    await focusScreen(page);
    await page.keyboard.type('exit');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('tab')).toHaveCount(1);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('after a new start of the Harness, a Terminal Tab comes back with its folder, its command line, and its old output under the "Harness restarted" line, in a new shell; Run again runs the command line', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  seedProject(instance, 'terminal-project', '7e57ab00-0000-4000-8000-000000000002');
  instance.build();
  let harness: HarnessWindow | undefined;
  try {
    harness = await launchWindow(instance, engineEnv);
    let page = harness.page;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await terminalMode(page);
    await page.getByRole('textbox', { name: 'Command line' }).fill("echo ('mark'+'-old')");
    await page.keyboard.press('Enter');
    await expect(tabScreen(page)).toContainText('mark-old', { timeout: 20000 });

    await harness.close();
    harness = await launchWindow(instance, engineEnv);
    page = harness.page;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const tab = page.getByRole('tab').first();
    await expect(tab).toContainText("echo ('mark'+'-old')");
    await expect(tabScreen(page)).toContainText('terminal-project>', { timeout: 20000 });
    const bar = page.getByTestId('run-again');
    await expect(bar).toContainText("echo ('mark'+'-old')");
    await page.waitForTimeout(1500);
    await expect(tabScreen(page)).not.toContainText('mark-old');
    const box = await page.getByTestId('terminal-tab').boundingBox();
    await page.mouse.move((box?.x ?? 0) + 200, (box?.y ?? 0) + 200);
    for (let step = 0; step < 6; step++) await page.mouse.wheel(0, -400);
    await expect(tabScreen(page)).toContainText('Harness restarted');
    await expect(tabScreen(page)).toContainText('mark-old');
    for (let step = 0; step < 12; step++) await page.mouse.wheel(0, 400);
    await expect(tabScreen(page)).not.toContainText('Harness restarted');

    await bar.getByRole('button', { name: 'Run again' }).click();
    await expect(tabScreen(page)).toContainText('mark-old', { timeout: 20000 });
    await expect(bar).toHaveCount(0);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('after a Full restart, the shell of a Terminal Tab starts again in its folder, does not run the command line by itself, and runs it on Run again', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  seedProject(instance, 'terminal-project', '7e57ab00-0000-4000-8000-000000000003');
  instance.build();
  let harness: HarnessWindow | undefined;
  try {
    harness = await launchWindow(instance, engineEnv);
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await terminalMode(page);
    await page.getByRole('textbox', { name: 'Command line' }).fill("echo ('full'+'-restart')");
    await page.keyboard.press('Enter');
    await expect(tabScreen(page)).toContainText('full-restart', { timeout: 20000 });

    const config = loadConfig({ ...process.env, ...instance.env });
    const ready = (): number => fs.readFileSync(path.join(instance.dataDir, 'logs', fs.readdirSync(path.join(instance.dataDir, 'logs')).find((file) => file.startsWith('host-')) ?? ''), 'utf8').split('\n').filter((line) => line.includes('"server-ready"')).length;
    const before = ready();
    await restart(config, 'all');
    harness = undefined;
    await expect.poll(ready, { timeout: 30000 }).toBeGreaterThan(before);

    const origin = `127.0.0.1:${instance.port}`;
    const socket = new WebSocket(`ws://${origin}/ws`, { headers: { Host: origin, Origin: `http://${origin}`, Cookie: `harness_token=${instance.token()}` } });
    const messages: ServerMessage[] = [];
    socket.on('message', (data) => messages.push(JSON.parse(String(data)) as ServerMessage));
    await new Promise<void>((resolve, reject) => {
      socket.once('open', () => resolve());
      socket.once('error', reject);
    });
    await expect.poll(() => messages.some((message) => message.type === 'snapshot')).toBe(true);
    const snapshot = messages.find((message) => message.type === 'snapshot');
    if (snapshot?.type !== 'snapshot') throw new Error('No snapshot.');
    const tab = snapshot.tabs.tabs.find((item) => terminalPageOf(item.page) !== null);
    const run = terminalPageOf(tab?.page);
    const terminal = snapshot.terminals.terminals.find((item) => item.sessionId === run?.owner);
    if (tab === undefined || run === null || terminal === undefined) throw new Error('No Terminal Tab after the Full restart.');
    expect(run.command).toBe("echo ('full'+'-restart')");
    expect(terminal.line).toBeUndefined();
    const outputOf = (id: string): string => messages.reduce((text, message) => (message.type === 'terminal-output' && message.id === id ? (message.replay ? message.data : text + message.data) : text), '');
    const output = (): string => outputOf(terminal.id);
    await expect.poll(output).toMatch(/full-restart[\s\S]*Harness restarted/);

    await expect.poll(() => output().split('Harness restarted')[1] ?? '', { timeout: 20000 }).toContain('terminal-project>');
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(output().split('Harness restarted')[1]).not.toContain('full-restart');
    socket.send(JSON.stringify({ type: 'terminal-tab', tab: tab.id, run: true }));
    const again = async (): Promise<string> => {
      const latest = messages.filter((message) => message.type === 'terminals').at(-1);
      const id = latest?.type === 'terminals' ? latest.terminals.terminals.find((item) => item.sessionId === run.owner && item.id !== terminal.id)?.id : undefined;
      return id === undefined ? '' : (outputOf(id).split('Harness restarted')[1] ?? '');
    };
    await expect.poll(again, { timeout: 20000 }).toContain('full-restart');
    socket.close();
  } finally {
    if (harness !== undefined) await harness.close();
    else await instance.quit();
    instance.dispose();
  }
});

test('a CLI that a Terminal Tab starts counts as open elsewhere: its Session shows in the Sidebar, and its Tab is read-only', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  const sessionId = '7e57ab00-0000-4000-8000-0000000000c1';
  seedProject(instance, 'terminal-project', '7e57ab00-0000-4000-8000-000000000004');
  const folder = seedProject(instance, 'cli-project', sessionId, 'cli');
  const registry = path.join(instance.claudeDir, 'sessions');
  fs.mkdirSync(registry, { recursive: true });
  instance.build();
  let harness: HarnessWindow | undefined;
  try {
    harness = await launchWindow(instance, engineEnv);
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await terminalMode(page);
    await page.getByRole('textbox', { name: 'Command line' }).fill(`& '${process.execPath}' -e "console.log('cli-pid=' + process.pid); setTimeout(() => {}, 600000)"`);
    await page.keyboard.press('Enter');
    await expect(tabScreen(page)).toContainText(/cli-pid=\d+/, { timeout: 20000 });
    const pid = Number(/cli-pid=(\d+)/.exec((await tabScreen(page).textContent()) ?? '')?.[1]);
    const table = execFileSync(processHelper(buildFolder(instance.dataDir, readCurrent(instance.dataDir)?.current ?? 0)), { encoding: 'utf8', windowsHide: true });
    const procStart = table
      .split('\n')
      .filter((row) => row !== '')
      .map((row) => JSON.parse(row) as { pid: number; start: string | null })
      .find((row) => row.pid === pid)?.start;
    fs.writeFileSync(path.join(registry, `${pid}.json`), JSON.stringify({ pid, sessionId, procStart, cwd: folder, kind: 'interactive', entrypoint: 'cli', status: 'idle', statusUpdatedAt: Date.now() }));

    const row = page.getByTestId('sidebar-list').locator(`[data-session="${sessionId}"]`);
    await expect(row).toBeVisible({ timeout: 15000 });
    await row.click();
    await expect(page.getByTestId('elsewhere-banner')).toContainText('CLI', { timeout: 15000 });
    await expect(page.getByRole('tab').first().getByTestId('tab-lock')).toBeVisible();
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('a program that the command of a Terminal Tab starts with its own window keeps running after the Tab closes', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  seedProject(instance, 'terminal-project', '7e57ab00-0000-4000-8000-000000000005');
  instance.build();
  let harness: HarnessWindow | undefined;
  let windowed = 0;
  const alive = (pid: number): boolean => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  try {
    harness = await launchWindow(instance, engineEnv);
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await terminalMode(page);
    await page.getByRole('textbox', { name: 'Command line' }).fill(`'window-pid=' + (Start-Process -WindowStyle Hidden -PassThru -FilePath '${process.execPath}' -ArgumentList '-e','setInterval(()=>{},1e9)').Id`);
    await page.keyboard.press('Enter');
    await expect(tabScreen(page)).toContainText(/window-pid=\d+/, { timeout: 20000 });
    windowed = Number(/window-pid=(\d+)/.exec((await tabScreen(page).textContent()) ?? '')?.[1]);
    expect(alive(windowed)).toBe(true);

    await page.waitForTimeout(1500);
    await page.keyboard.press('Control+F4');
    const question = page.getByRole('dialog', { name: 'Close the Terminal Tab' });
    await expect(question).toContainText('Programs with their own window keep running.');
    await question.getByRole('button', { name: 'Close the Tab' }).click();
    await expect(page.getByTestId('terminal-tab')).toHaveCount(0);
    await page.waitForTimeout(3000);
    expect(alive(windowed)).toBe(true);
  } finally {
    await harness?.close();
    if (windowed > 0 && alive(windowed)) process.kill(windowed);
    instance.dispose();
  }
});

for (const [shell, name, prompt] of [
  ['cmd', 'Command Prompt', '>'],
  ['git-bash', 'Git Bash', '$'],
] as const) {
  test(`with ${name} as the Default shell, a Terminal Tab runs its command line after the start of the shell, and the shell stays open`, async () => {
    const instance = await createTestInstance();
    instance.seedFakeEngine();
    seedProject(instance, 'terminal-project', `7e57ab00-0000-4000-8000-00000000000${shell === 'cmd' ? '6' : '7'}`);
    const settingsFile = path.join(instance.dataDir, 'settings.json');
    fs.writeFileSync(settingsFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')), defaultShell: shell }));
    instance.build();
    let harness: HarnessWindow | undefined;
    try {
      harness = await launchWindow(instance, engineEnv);
      const { page } = harness;
      await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
      await terminalMode(page);
      await expect(page.getByTestId('command-shell')).toHaveText(name);
      await page.getByRole('textbox', { name: 'Command line' }).fill('echo mark-%s-"quoted"'.replace('%s', shell));
      await page.keyboard.press('Enter');
      await expect(tabScreen(page)).toContainText(shell === 'cmd' ? `mark-${shell}-"quoted"` : `mark-${shell}-quoted`, { timeout: 20000 });
      await expect(tabScreen(page)).toContainText(prompt);
      await focusScreen(page);
      await page.keyboard.type('echo still-open');
      await page.keyboard.press('Enter');
      await expect(tabScreen(page)).toContainText('still-open', { timeout: 15000 });
    } finally {
      await harness?.close();
      instance.dispose();
    }
  });
}
