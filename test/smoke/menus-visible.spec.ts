import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { expectItemsVisible } from '../helpers/popups.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const demoId = 'c4a7e000-0000-4000-8000-000000000001';

test('each menu, popup, and panel shows all its items inside the window, with nothing that clips or covers them', async () => {
  test.setTimeout(240_000);
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const demo = path.join(instance.claudeDir, 'projects', 'C--work-demo', `${demoId}.jsonl`);
    fs.mkdirSync(path.dirname(demo), { recursive: true });
    fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'transcripts', 'chat', 'cli.jsonl'), demo);
    fs.writeFileSync(path.join(instance.claudeDir, 'fake-mcp-status.json'), JSON.stringify({ mcpServers: [{ name: 'docs', status: 'connected', tools: [{ name: 'search' }] }] }));
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const size = (width: number, height: number) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]?.setContentSize(w ?? 0, h ?? 0), [width, height]);
    await size(1400, 800);
    const sidebar = page.getByTestId('sidebar-list');
    const rowOf = (id: string) => sidebar.locator(`[data-session="${id}"]`);
    await expect(rowOf(demoId)).toBeVisible({ timeout: 15000 });
    const sessionMenu = page.getByRole('menu', { name: 'Session menu' });
    const models = page.getByRole('listbox', { name: 'Models' });
    const modelMenuIn = async (place: string): Promise<void> => {
      for (const [width, height] of [
        [1400, 800],
        [900, 600],
      ] as const) {
        await size(width, height);
        await page.getByRole('button', { name: /^Model:/ }).click();
        await expect(models).toBeVisible();
        if ((await models.getByRole('option', { name: 'Fable 5.1' }).count()) === 0) await models.getByRole('option', { name: /^More models/ }).click();
        await expect(models.getByRole('option', { name: 'Fable 5.1' })).toHaveCount(1);
        await expectItemsVisible(models.locator('xpath=..'), `Model menu with More models in the ${place} at ${width}x${height}`);
        await page.keyboard.press('Escape');
        await expect(models).toBeHidden();
      }
      await size(1400, 800);
    };

    const viewMenu = page.getByRole('dialog', { name: 'View menu' });
    await page.getByRole('button', { name: 'View menu' }).click();
    await expectItemsVisible(viewMenu, 'View menu');
    await page.screenshot({ path: path.join(repo, 'test-results', 'ux2-view-menu.png') });
    await page.keyboard.press('Escape');
    await expect(viewMenu).toBeHidden();

    await page.getByRole('button', { name: 'Tab list' }).click();
    await expectItemsVisible(page.getByRole('menu', { name: 'Tab list' }), 'Tab list');
    await page.keyboard.press('Escape');

    await page.getByRole('tab').first().click({ button: 'right' });
    await expectItemsVisible(sessionMenu, 'Tab menu');
    await page.keyboard.press('Escape');

    await sidebar.getByRole('region').filter({ has: page.locator(`[data-session="${demoId}"]`) }).getByRole('button').first().click({ button: 'right' });
    await expectItemsVisible(page.getByRole('menu', { name: 'Project menu' }), 'Project menu');
    await page.keyboard.press('Escape');

    await rowOf(demoId).click({ button: 'right' });
    await sessionMenu.getByRole('menuitem', { name: /^Export/ }).click();
    await expect(sessionMenu.getByRole('menuitem', { name: 'Export as Markdown' })).toBeVisible();
    await expectItemsVisible(sessionMenu, 'Session menu with the Export submenu');
    await page.keyboard.press('Escape');
    await expect(sessionMenu.getByRole('menuitem', { name: 'Export as Markdown' })).toBeHidden();
    await expect(sessionMenu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sessionMenu).toBeHidden();

    await rowOf(demoId).click();
    const chat = page.getByTestId('chat-column');
    const prompt = chat.getByTestId('prompt').first();
    await prompt.hover();
    await prompt.getByRole('button', { name: 'Rewind' }).click();
    const rewind = page.getByRole('dialog', { name: 'Rewind' });
    await expect(rewind.getByRole('menuitem').first()).toBeVisible({ timeout: 15000 });
    await expectItemsVisible(rewind, 'Rewind menu');
    await rewind.getByRole('menuitem', { name: 'Never mind' }).click();
    await expect(rewind).toBeHidden();

    await page.getByTestId('page-buttons').getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('button', { name: 'All Projects' }).click();
    await expectItemsVisible(page.getByRole('dialog', { name: 'Projects' }), 'Project filter of the Search page');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'New Session', exact: true }).click();
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Hello');
    await box.press('Enter');
    await expect(chat.getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });
    await expect(page.getByTestId('prompt-row')).toBeVisible();

    for (const [chip, list] of [
      [/^Permission mode:/, 'Permission modes'],
      [/^Model:/, 'Models'],
      [/^Effort:/, 'Effort levels'],
    ] as const) {
      await page.getByRole('button', { name: chip }).click();
      await expectItemsVisible(page.getByRole('listbox', { name: list }).locator('xpath=..'), list);
      await page.waitForTimeout(350);
      await page.getByRole('button', { name: chip }).click();
      await expect(page.getByRole('listbox', { name: list })).toBeHidden();
    }
    await modelMenuIn('chat view');

    await box.pressSequentially('/');
    await expectItemsVisible(page.getByRole('listbox', { name: 'Commands' }), 'Slash menu');
    await box.press('Escape');
    await box.fill('');

    const scratch = path.join(instance.env.TEMP ?? '', 'harness-scratch');
    fs.mkdirSync(path.join(scratch, 'src'), { recursive: true });
    fs.writeFileSync(path.join(scratch, 'src', 'hello.ts'), 'export {};\n');
    await box.pressSequentially('Read @hel');
    await expectItemsVisible(page.getByRole('listbox', { name: 'Files and folders' }), '@ mention menu');
    await box.press('Escape');
    await box.fill('');

    await box.press('Control+r');
    await expectItemsVisible(page.getByRole('listbox', { name: 'Prompt history' }), 'History search');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Path menu of the Session folder' }).click();
    await expectItemsVisible(sessionMenu, 'Path menu of the status line');
    await page.keyboard.press('Escape');
    await page.getByTestId('rail').getByRole('region', { name: 'Environment' }).getByRole('button', { name: /^No folder/ }).click();
    await expectItemsVisible(sessionMenu, 'Path menu of the rail');
    await page.keyboard.press('Escape');

    await page.locator('[data-module="status-line.model"]').click({ button: 'right' });
    const moduleMenu = page.getByRole('menu', { name: 'Module menu' });
    await expectItemsVisible(moduleMenu, 'Module menu of the status line');
    await moduleMenu.getByRole('menuitem', { name: 'Remove', exact: true }).click();
    await page.getByTestId('status-line').getByRole('button', { name: 'Add a module' }).last().click();
    await expectItemsVisible(moduleMenu, 'Add a module menu of the status line');
    await page.keyboard.press('Escape');

    const rail = page.getByTestId('rail');
    await rail.getByRole('region', { name: 'Environment' }).click({ button: 'right' });
    await expectItemsVisible(moduleMenu, 'Module menu of the rail');
    await moduleMenu.getByRole('menuitem', { name: 'Remove' }).click();
    await rail.getByRole('button', { name: 'Add module' }).last().click();
    await expectItemsVisible(page.getByRole('menu', { name: 'Add module' }), 'Add module menu of the rail');
    await page.keyboard.press('Escape');

    await box.fill('/mcp');
    await box.press('Enter');
    const mcp = rail.getByRole('region', { name: 'MCP servers' });
    await expect(mcp).toContainText('1 on', { timeout: 15000 });
    await mcp.getByRole('button', { name: /^docs/ }).click();
    await expectItemsVisible(page.getByRole('menu', { name: 'docs menu' }), 'MCP server menu');
    await page.keyboard.press('Escape');

    await box.press('Control+Backquote');
    const pane = page.getByTestId('terminal-pane');
    await expect(pane).toBeVisible();
    await pane.getByRole('button', { name: 'New Terminal with a shell' }).click();
    await expectItemsVisible(page.getByRole('menu', { name: 'Shells' }), 'Shell menu of the terminal pane');
    await page.keyboard.press('Escape');
    await page.getByTestId('terminal').click({ button: 'right' });
    await expectItemsVisible(page.getByRole('menu', { name: 'Terminal menu' }), 'Terminal menu', '[role^="menuitem"]');
    await page.keyboard.press('Escape');

    await page.getByTestId('page-buttons').getByRole('button', { name: /^Inbox/ }).click();
    const events = page.getByRole('list', { name: 'Events' }).getByTestId('inbox-row');
    await expect(events.first()).toBeVisible({ timeout: 15000 });
    await events.first().click({ button: 'right' });
    await expectItemsVisible(sessionMenu, 'Session menu of an Inbox row');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'All Projects' }).click();
    await expectItemsVisible(page.getByRole('dialog', { name: 'Projects' }), 'Project filter of the Inbox');
    await page.keyboard.press('Escape');

    await size(1000, 520);
    const last = sidebar.locator('[data-session]').last();
    const lastBox = await last.boundingBox();
    if (lastBox === null) throw new Error('The last row has no box.');
    await last.click({ button: 'right', position: { x: lastBox.width - 4, y: lastBox.height - 4 } });
    await expectItemsVisible(sessionMenu, 'Session menu near the bottom edge');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'View menu' }).click();
    await expectItemsVisible(viewMenu, 'View menu in a short window');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Tab list' }).click();
    await expectItemsVisible(page.getByRole('menu', { name: 'Tab list' }), 'Tab list in a narrow window');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'New Session', exact: true }).click();
    await modelMenuIn('New Session page');
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
