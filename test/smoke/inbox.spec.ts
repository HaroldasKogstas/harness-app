import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

type RunRecord = { dir: string; line: Record<string, unknown> };

test('a permission prompt makes an open Permission row that Needs you shows alone and a click opens at its card, Allow once closes it with Allowed, the turn end adds an unread Finished row, a look at the Session reads them, and Mark as unread makes the newest one unread', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    const records = fs
      .readFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), 'utf8')
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line) as RunRecord);
    const at = records.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
    const request: RunRecord[] = [
      { dir: 'out', line: { type: 'control_request', request_id: 'p1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'git push' }, tool_use_id: 'toolu_p1' } } },
      { dir: 'in', line: { type: 'control_response' } },
    ];
    fs.writeFileSync(path.join(instance.claudeDir, 'fake-engine-run.jsonl'), [...records.slice(0, at), ...request, ...records.slice(at)].map((record) => JSON.stringify(record)).join('\n') + '\n');
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page, app } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.send('away', false));
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    const inboxButton = page.getByTestId('page-buttons').getByRole('button', { name: /^Inbox/ });
    const count = inboxButton.locator('.count');
    await expect(count).toHaveCount(0);
    await page.getByTestId('top-module').screenshot({ path: path.join(repo, 'test-results', 'a2-inbox.png') });

    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Push the branch.');
    await box.press('Enter');
    await expect(page.getByRole('region', { name: 'Permission prompt' })).toContainText('git push');

    await inboxButton.click();
    await expect(page.getByTestId('tab').first()).toContainText('Inbox');
    const block = page.getByRole('region', { name: 'Waiting for you' });
    await expect(block.getByTestId('inbox-row')).toHaveCount(1);
    await expect(block.getByTestId('inbox-row')).toContainText('Bash: git push');
    await expect(page.getByRole('list', { name: 'Events' }).getByTestId('inbox-row')).toContainText('Push the branch.');
    await expect(count).toHaveText('1');
    const events = page.getByRole('list', { name: 'Events' });
    await events.evaluate((list) => (list.style.minHeight = '5000px'));
    const heightOf = async (part: Locator): Promise<number> => (await part.boundingBox())?.height ?? 0;
    expect(await heightOf(block), 'a long list keeps the full height of the block').toBeGreaterThan(await heightOf(block.getByTestId('inbox-row')));
    await events.evaluate((list) => (list.style.minHeight = ''));

    await page.getByRole('group', { name: 'Filters' }).getByRole('button', { name: 'Needs you' }).click();
    await expect(page.getByTestId('tab').first()).toContainText('Needs you');
    await expect(page.getByRole('list', { name: 'Events' })).toHaveCount(0);
    await block.getByTestId('inbox-row').click();
    await expect(page.getByRole('region', { name: 'Permission prompt' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Prompt' }).press('1');
    await expect(page.getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });
    await expect(count).toHaveText('1');

    await inboxButton.click();
    await page.getByRole('group', { name: 'Filters' }).getByRole('button', { name: 'All' }).click();
    const rows = page.getByRole('list', { name: 'Events' }).getByTestId('inbox-row');
    await expect(block).toHaveCount(0);
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText('mpor');
    await expect(rows.nth(0)).toHaveAttribute('data-unread', 'true');
    await expect(rows.nth(1)).toContainText('Allowed');
    await page.screenshot({ path: path.join(repo, 'test-results', 'inbox.png') });

    await page.getByTestId('sidebar-list').locator('[data-session]').first().click();
    await expect(page.getByTestId('chat-column')).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(count).toHaveCount(0);

    await inboxButton.click();
    await expect(rows.nth(0)).toHaveAttribute('data-unread', 'false');
    await rows.nth(0).hover();
    await rows.nth(0).getByRole('button', { name: 'Mark as unread' }).click();
    await expect(rows.nth(0)).toHaveAttribute('data-unread', 'true');
    await expect(rows.nth(1)).toHaveAttribute('data-unread', 'false');
    await expect(count).toHaveText('1');
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('a bad edit of settings.json makes a Harness row under Other, and its click opens the Settings page', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const settingsFile = path.join(instance.dataDir, 'settings.json');
    const good = fs.readFileSync(settingsFile, 'utf8');
    fs.writeFileSync(settingsFile, '{ "port": ');

    await page.getByTestId('page-buttons').getByRole('button', { name: /^Inbox/ }).click();
    await page.getByRole('group', { name: 'Filters' }).getByRole('button', { name: 'Other' }).click();
    const row = page.getByRole('list', { name: 'Events' }).getByTestId('inbox-row');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Harness');
    await expect(row).toContainText('settings.json has an error');
    await row.click();
    await expect(page.getByRole('tab').first()).toContainText('Settings');
    fs.writeFileSync(settingsFile, good);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('a turn that ends while the window has no focus plays one file of the General Sound set through the hidden player', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const sounds = path.join(instance.claudeDir, 'sounds');
    fs.mkdirSync(sounds, { recursive: true });
    fs.writeFileSync(path.join(sounds, '00 General_Message1.wav'), 'RIFF');
    fs.writeFileSync(path.join(sounds, 'notes.txt'), 'not a sound');
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Say hello.');
    await box.press('Enter');
    await expect(page.getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });

    const played = path.join(instance.dataDir, 'dev-sounds.txt');
    await expect.poll(() => (fs.existsSync(played) ? fs.readFileSync(played, 'utf8') : '')).toBe(`${path.join(sounds, '00 General_Message1.wav')}\n`);
    await page.waitForTimeout(1000);
    expect(fs.readFileSync(played, 'utf8').split('\n').filter(Boolean)).toHaveLength(1);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('with the window not focused a turn end shows one Windows notification, and Mute from the Inbox page puts the mute mark in the tray state and stops the sounds', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const sounds = path.join(instance.claudeDir, 'sounds');
    fs.mkdirSync(sounds, { recursive: true });
    fs.writeFileSync(path.join(sounds, 'a.wav'), 'RIFF');
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByTestId('page-buttons').getByRole('button', { name: /^Inbox/ }).click();
    const inboxMute = page.getByTestId('page').getByRole('button', { name: 'Mute sounds' });
    await inboxMute.click();
    await expect(inboxMute).toHaveAttribute('aria-pressed', 'true');
    const trayLog = (): string => fs.readdirSync(path.join(instance.dataDir, 'logs')).filter((name) => name.startsWith('window')).map((name) => fs.readFileSync(path.join(instance.dataDir, 'logs', name), 'utf8')).join('');
    await expect.poll(() => /"muted":true/.test(trayLog())).toBe(true);
    await page.keyboard.press('Alt+Shift+ArrowLeft');

    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Say hello.');
    await box.press('Enter');
    await expect(page.getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });

    const notices = path.join(instance.dataDir, 'dev-notifications.txt');
    const shows = (): Array<{ action: string; id: string; body?: string }> => (fs.existsSync(notices) ? fs.readFileSync(notices, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []).filter((line: { action: string }) => line.action === 'show');
    await expect.poll(() => shows().length).toBe(1);
    expect(shows()[0]?.body).toBe('mpor');
    await page.waitForTimeout(500);
    expect(fs.existsSync(path.join(instance.dataDir, 'dev-sounds.txt'))).toBe(false);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
