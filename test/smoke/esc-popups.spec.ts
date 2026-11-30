import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator } from '@playwright/test';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const fixtureId = '4e3d0000-0000-4000-8000-0000000000e5';

test('while a Turn runs, Esc closes each open popup and leaves the Turn alone; with no popup open, Esc asks to stop the Turn and Enter stops it', async () => {
  test.setTimeout(240_000);
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'running.jsonl'), path.join(instance.claudeDir, 'fake-engine-run.jsonl'));
    fs.writeFileSync(path.join(instance.claudeDir, 'fake-mcp-status.json'), JSON.stringify({ mcpServers: [{ name: 'docs', status: 'connected', tools: [{ name: 'search' }] }] }));
    const folder = path.join(path.dirname(instance.dataDir), 'esc-project');
    fs.mkdirSync(path.join(folder, 'src'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'src', 'hello.ts'), 'export {};\n');
    const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const line = (uuid: string, parentUuid: string | null, second: number, extra: Record<string, unknown>) => ({ uuid, parentUuid, sessionId: fixtureId, entrypoint: 'cli', cwd: folder, isSidechain: false, timestamp: new Date(Date.UTC(2026, 9, 3, 10, 0, second)).toISOString(), ...extra });
    const lines = [
      line('x-p1', null, 0, { type: 'user', message: { role: 'user', content: 'The first made-up Prompt.' }, origin: { kind: 'human' } }),
      line('x-r1', 'x-p1', 1, { type: 'assistant', message: { id: 'msg-x-r1', role: 'assistant', model: 'claude-haiku-4-5', content: [{ type: 'text', text: 'The first reply.' }], stop_reason: 'end_turn' } }),
    ];
    fs.writeFileSync(path.join(project, `${fixtureId}.jsonl`), lines.map((item) => `${JSON.stringify(item)}\n`).join(''));
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    const sidebar = page.getByTestId('sidebar-list');
    const row = sidebar.locator(`[data-session="${fixtureId}"]`);
    await row.click();
    const chat = page.getByTestId('chat-column');
    await expect(chat.getByTestId('chat-header')).toContainText('esc-project');
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Build it.');
    await page.getByRole('button', { name: 'Send' }).click();
    const working = chat.getByRole('button', { name: /^Working/ });
    const stopped = chat.getByRole('button', { name: /^Stopped by you/ });
    await expect(working).toBeVisible({ timeout: 15000 });
    const sessionMenu = page.getByRole('menu', { name: 'Session menu' });
    const moduleMenu = page.getByRole('menu', { name: 'Module menu' });

    const escCloses = async (name: string, open: () => Promise<unknown>, popup: Locator): Promise<void> => {
      await open();
      await expect(popup, name).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(popup, name).toBeHidden();
      await expect(working, name).toBeVisible();
      await expect(stopped, name).toHaveCount(0);
    };
    const chip = (name: RegExp) => () => page.getByRole('button', { name }).click();

    await escCloses('Model menu', chip(/^Model:/), page.getByRole('listbox', { name: 'Models' }));
    await escCloses(
      'Model menu with More models and the model ID field',
      async () => {
        await page.getByRole('button', { name: /^Model:/ }).click();
        await page.getByRole('option', { name: /^More models/ }).click();
        await page.getByRole('option', { name: 'Other…' }).click();
        await expect(page.getByRole('textbox', { name: 'Model ID' })).toBeFocused();
      },
      page.getByRole('listbox', { name: 'Models' }),
    );
    await escCloses('Permission mode menu', chip(/^Permission mode:/), page.getByRole('listbox', { name: 'Permission modes' }));
    await escCloses('Effort menu', chip(/^Effort:/), page.getByRole('listbox', { name: 'Effort levels' }));
    await escCloses('Slash menu', () => box.pressSequentially('/'), page.getByRole('listbox', { name: 'Commands' }));
    await box.fill('');
    await escCloses('@ mention list', () => box.pressSequentially('Read @hel'), page.getByRole('listbox', { name: 'Files and folders' }));
    await box.fill('');
    await escCloses('History search', () => box.press('Control+r'), page.getByRole('listbox', { name: 'Prompt history' }));
    await escCloses('Session menu', () => row.click({ button: 'right' }), sessionMenu);
    await escCloses('Tab menu', () => page.getByRole('tab').first().click({ button: 'right' }), sessionMenu);
    await escCloses('Tab list', () => page.getByRole('button', { name: 'Tab list' }).click(), page.getByRole('menu', { name: 'Tab list' }));
    await escCloses('View menu', () => page.getByRole('button', { name: 'View menu' }).click(), page.getByRole('dialog', { name: 'View menu' }));
    await escCloses('Project menu', () => sidebar.getByRole('region').filter({ has: page.locator(`[data-session="${fixtureId}"]`) }).getByRole('button').first().click({ button: 'right' }), page.getByRole('menu', { name: 'Project menu' }));
    await escCloses('Path menu of the status line', () => page.getByRole('button', { name: 'Path menu of the Session folder' }).click(), sessionMenu);
    await escCloses('Module menu of the status line', () => page.locator('[data-module="status-line.model"]').click({ button: 'right' }), moduleMenu);
    await escCloses('Module menu of the rail', () => page.getByTestId('rail').getByRole('region', { name: 'Environment' }).click({ button: 'right' }), moduleMenu);
    await box.fill('/mcp');
    await box.press('Enter');
    const mcp = page.getByTestId('rail').getByRole('region', { name: 'MCP servers' });
    await expect(mcp).toContainText('1 on', { timeout: 15000 });
    await escCloses('MCP server menu', () => mcp.getByRole('button', { name: /^docs/ }).click(), page.getByRole('menu', { name: 'docs menu' }));
    await escCloses(
      'Session info',
      async () => {
        await row.click({ button: 'right' });
        await sessionMenu.getByRole('menuitem', { name: 'Info' }).click();
      },
      page.getByRole('dialog', { name: 'Session info' }),
    );
    await escCloses(
      'Shell menu of the terminal pane',
      async () => {
        await box.press('Control+Backquote');
        await page.getByTestId('terminal-pane').getByRole('button', { name: 'New Terminal with a shell' }).click();
      },
      page.getByRole('menu', { name: 'Shells' }),
    );

    await page.waitForTimeout(500);
    await expect(working).toBeVisible();
    await box.click();
    await page.keyboard.press('Escape');
    const ask = page.getByRole('dialog', { name: 'Stop Claude?' });
    await expect(ask).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(ask).toBeHidden();
    await expect(working).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(ask).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(stopped).toBeVisible({ timeout: 15000 });
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
