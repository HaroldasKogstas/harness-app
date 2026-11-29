import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import WebSocket from 'ws';
import type { ServerMessage } from '@harness/protocol';
import { loadConfig } from '@harness/protocol/config';
import { restart } from '../../tools/restart.ts';
import { createTestInstance, repo, type TestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const shownScreen = (page: Page) => page.locator('[data-testid="terminal"]:visible .xterm-rows');

async function run(page: Page, command: string): Promise<void> {
  await expect(shownScreen(page)).toContainText('PS ', { timeout: 20000 });
  await page.keyboard.type(command);
  await page.keyboard.press('Enter');
}

function listen(instance: TestInstance): { socket: WebSocket; messages: ServerMessage[]; opened: Promise<void> } {
  const origin = `127.0.0.1:${instance.port}`;
  const socket = new WebSocket(`ws://${origin}/ws`, { headers: { Host: origin, Origin: `http://${origin}`, Cookie: `harness_token=${instance.token()}` } });
  const messages: ServerMessage[] = [];
  socket.on('message', (data) => messages.push(JSON.parse(String(data)) as ServerMessage));
  const opened = new Promise<void>((resolve, reject) => {
    socket.once('open', () => resolve());
    socket.once('error', reject);
  });
  return { socket, messages, opened };
}

const outputOf = (messages: ServerMessage[], id: string): string =>
  messages.reduce((text, message) => (message.type === 'terminal-output' && message.id === id ? (message.replay ? message.data : text + message.data) : text), '');

test('a Terminal of the New Session page joins the Session at the first Prompt, and Add to Prompt puts its selected text into the Draft as a paste chip', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  let harness: HarnessWindow | undefined;
  try {
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await expect(page.getByTestId('new-session')).toBeVisible();

    await page.getByRole('textbox', { name: 'Prompt' }).press('Control+Backquote');
    const pane = page.getByTestId('terminal-pane');
    await run(page, "echo ('page'+'-terminal')");
    await expect(shownScreen(page)).toContainText('page-terminal');

    const row = shownScreen(page).locator('div').filter({ hasText: /^page-terminal/ }).first();
    const box = await row.boundingBox();
    if (box === null) throw new Error('The output row has no box.');
    await page.mouse.move(box.x + 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 200, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.press('Shift+F10');
    await page.getByRole('menu', { name: 'Terminal menu' }).getByRole('menuitem', { name: 'Add to Prompt' }).click();
    const prompt = page.getByRole('textbox', { name: 'Prompt' });
    await expect(prompt.locator('[data-paste]')).toHaveCount(1);
    await expect(prompt.locator('[data-paste]')).toHaveAttribute('data-text', /^page-terminal/);

    await prompt.pressSequentially(' Hello');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('chat-column').getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });
    await expect(pane.getByRole('tab')).toHaveCount(1);
    await expect(shownScreen(page)).toContainText('page-terminal');
    await page.screenshot({ path: path.join(repo, 'test-results', 'terminal-new-session.png') });
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('after a Full restart, a Terminal keeps its output under a "Harness restarted" line and starts a new shell in the same folder when its pane shows', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  let harness: HarnessWindow | undefined;
  try {
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByRole('textbox', { name: 'Prompt' }).fill('Hello');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('chat-column').getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });
    await page.getByRole('textbox', { name: 'Prompt' }).press('Control+Backquote');
    await run(page, "echo ('before'+'-restart')");
    await expect(shownScreen(page)).toContainText('before-restart');

    const config = loadConfig({ ...process.env, ...instance.env });
    const ready = (): number => fs.readFileSync(path.join(instance.dataDir, 'logs', fs.readdirSync(path.join(instance.dataDir, 'logs')).find((file) => file.startsWith('host-')) ?? ''), 'utf8').split('\n').filter((line) => line.includes('"server-ready"')).length;
    const before = ready();
    await restart(config, 'all');
    harness = undefined;
    await expect.poll(ready, { timeout: 30000 }).toBeGreaterThan(before);

    const client = listen(instance);
    await client.opened;
    await expect.poll(() => client.messages.some((message) => message.type === 'snapshot')).toBe(true);
    const snapshot = client.messages.find((message) => message.type === 'snapshot');
    const terminal = snapshot?.type === 'snapshot' ? snapshot.terminals.terminals[0] : undefined;
    if (terminal === undefined) throw new Error('No Terminal after the restart.');
    await expect.poll(() => outputOf(client.messages, terminal.id)).toMatch(/before-restart[\s\S]*Harness restarted/);

    client.socket.send(JSON.stringify({ type: 'terminal-wake', id: terminal.id, cols: 100, rows: 30 }));
    await expect.poll(() => outputOf(client.messages, terminal.id).split('Harness restarted')[1] ?? '', { timeout: 20000 }).toContain(path.basename(terminal.folder));
    client.socket.send(JSON.stringify({ type: 'terminal-input', id: terminal.id, data: "echo ('after'+'-restart')\r" }));
    await expect.poll(() => outputOf(client.messages, terminal.id), { timeout: 15000 }).toContain('after-restart');
    client.socket.close();
  } finally {
    if (harness !== undefined) await harness.close();
    else await instance.quit();
    instance.dispose();
  }
});
