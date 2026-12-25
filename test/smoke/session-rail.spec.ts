import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessionId = '5e551011-0000-4000-8000-000000000142';

test('Ctrl+Shift+] hides and shows the Session rail, a narrow window hides it, and an Outputs row has the Path menu', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const folder = path.join(path.dirname(instance.dataDir), 'rail-project');
    fs.mkdirSync(folder);
    const written = path.join(folder, 'report.md');
    fs.writeFileSync(written, '# Made-up report\n');
    const base = { sessionId, cwd: folder, entrypoint: 'cli', timestamp: '2026-11-08T10:00:00.000Z' };
    const lines = [
      { ...base, type: 'user', uuid: 'r-p1', parentUuid: null, message: { role: 'user', content: 'Write the report.' }, origin: { kind: 'human' } },
      { ...base, type: 'assistant', uuid: 'r-a1', parentUuid: 'r-p1', message: { role: 'assistant', model: 'claude-haiku-4-5', content: [{ type: 'tool_use', id: 'toolu_r1', name: 'Write', input: { file_path: written, content: '# Made-up report' } }], stop_reason: 'tool_use' } },
      { ...base, type: 'assistant', uuid: 'r-a2', parentUuid: 'r-a1', message: { role: 'assistant', model: 'claude-haiku-4-5', content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn' } },
    ];
    const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    instance.build();
    harness = await launchWindow(instance);
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    await sendToServer(instance, { type: 'open-session', sessionId });

    const rail = page.getByTestId('rail');
    const outputs = rail.getByRole('region', { name: 'Outputs' });
    await expect(outputs.getByRole('button', { name: 'report.md' })).toBeVisible({ timeout: 15000 });
    await expect(outputs.getByRole('button', { name: /Outputs(?! menu)/ })).toContainText('1');
    await expect(rail.getByRole('region', { name: 'Environment' })).toContainText('PC');
    await outputs.getByRole('button', { name: 'report.md' }).click({ button: 'right' });
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByRole('textbox', { name: 'Prompt' }).press('Control+Shift+BracketRight');
    await expect(rail).toHaveCount(0);
    await page.getByRole('textbox', { name: 'Prompt' }).press('Control+Shift+BracketRight');
    await expect(rail).toBeVisible();

    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1024, 700));
    await expect(rail).toHaveCount(0);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    await expect(rail).toBeVisible();
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('/context shows the hidden rail and opens the collapsed Context Module', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Hello');
    await box.press('Enter');
    await expect(page.getByTestId('chat-column').getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });

    const rail = page.getByTestId('rail');
    const title = rail.getByRole('region', { name: 'Context' }).getByRole('button').first();
    await title.click();
    await expect(title).toHaveAttribute('aria-expanded', 'false');
    await box.press('Control+Shift+BracketRight');
    await expect(rail).toHaveCount(0);

    await box.fill('/context');
    await box.press('Enter');
    await expect(rail.getByRole('region', { name: 'Context' }).getByRole('button').first()).toHaveAttribute('aria-expanded', 'true');
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('after a Prompt on the fake Engine, the Context Module shows the context detail, and no Module shows an Extension error', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Hello');
    await box.press('Enter');
    await expect(page.getByTestId('chat-column').getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });

    await expect(page.getByTestId('rail').getByRole('region', { name: 'Context' })).toContainText('Messages', { timeout: 15000 });
    await expect(page.getByRole('alert').filter({ hasText: /The Extension .+ has an error/ })).toHaveCount(0);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('/mcp opens the MCP servers Module, and Reconnect of a chip reaches the Engine', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    fs.writeFileSync(path.join(instance.claudeDir, 'fake-mcp-status.json'), JSON.stringify({ mcpServers: [{ name: 'docs', status: 'connected', tools: [{ name: 'search' }] }] }));
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Hello');
    await box.press('Enter');
    await expect(page.getByTestId('chat-column').getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });

    await box.fill('/mcp');
    await box.press('Enter');
    const module = page.getByTestId('rail').getByRole('region', { name: 'MCP servers' });
    await expect(module.getByRole('button').first()).toHaveAttribute('aria-expanded', 'true');
    await expect(module).toContainText('1 on');
    await module.getByRole('button', { name: /^docs/ }).click();
    await page.getByRole('menuitem', { name: 'Reconnect' }).click();
    const input = path.join(instance.claudeDir, 'fake-engine-input.jsonl');
    await expect.poll(() => fs.readFileSync(input, 'utf8').includes('"subtype":"mcp_reconnect","serverName":"docs"')).toBe(true);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('/tasks opens the Background tasks Module, and Stop of a running task reaches the Engine', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const run = path.join(instance.claudeDir, 'fake-engine-run.jsonl');
    const records = fs
      .readFileSync(run, 'utf8')
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line) as { dir: string; line: Record<string, unknown> })
      .map((record) => (record.line.subtype === 'session_state_changed' ? { ...record, line: { ...record.line, state: 'idle' } } : record));
    records.push(
      { dir: 'out', line: { type: 'system', subtype: 'task_started', task_id: 'sh1', description: 'npm run dev', task_type: 'local_bash' } },
      { dir: 'out', line: { type: 'system', subtype: 'background_tasks_changed', tasks: [{ task_id: 'sh1', task_type: 'local_bash', description: 'npm run dev' }] } },
    );
    fs.writeFileSync(run, records.map((record) => JSON.stringify(record)).join('\n') + '\n');
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Hello');
    await box.press('Enter');
    await expect(page.getByTestId('chat-column').getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });

    const module = page.getByTestId('rail').getByRole('region', { name: 'Background tasks' });
    await module.getByRole('button').first().click();
    await expect(module.getByRole('button').first()).toHaveAttribute('aria-expanded', 'false');
    await box.fill('/tasks');
    await box.press('Enter');
    await expect(module.getByRole('button').first()).toHaveAttribute('aria-expanded', 'true');
    await expect(module).toContainText('1 running');
    await module.getByRole('button', { name: 'Stop' }).click();
    const input = path.join(instance.claudeDir, 'fake-engine-input.jsonl');
    await expect.poll(() => fs.readFileSync(input, 'utf8').includes('"subtype":"stop_task","task_id":"sh1"')).toBe(true);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
