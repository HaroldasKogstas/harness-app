import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test, type Page } from '@playwright/test';
import { createTestInstance, repo, type TestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const alphaId = '5ea4c000-0000-4000-8000-0000000000a1';

const betaId = '5ea4c000-0000-4000-8000-0000000000b1';

const goneId = '5ea4c000-0000-4000-8000-0000000000c1';

function writeSession(instance: TestInstance, sessionId: string, folder: string, prompts: Array<[string, string]>): void {
  const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(project, { recursive: true });
  const base = { sessionId, entrypoint: 'cli', cwd: folder, isSidechain: false };
  const lines = prompts.flatMap(([text, time], index) => [
    { ...base, type: 'user', uuid: `${sessionId}-p${index}`, parentUuid: index === 0 ? null : `${sessionId}-r${index - 1}`, timestamp: time, message: { role: 'user', content: text }, origin: { kind: 'human' } },
    { ...base, type: 'assistant', uuid: `${sessionId}-r${index}`, parentUuid: `${sessionId}-p${index}`, timestamp: time, message: { id: `msg-${sessionId}-${index}`, role: 'assistant', model: 'claude-haiku-4-5', content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn' } },
  ]);
  fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
}

function tabDraft(dataDir: string): string | undefined {
  const db = new DatabaseSync(path.join(dataDir, 'side-store.db'), { readOnly: true });
  try {
    const text = db.prepare("SELECT text FROM drafts WHERE owner LIKE 'tab:%' AND trim(text) != ''").get()?.text;
    return typeof text === 'string' ? text : undefined;
  } finally {
    db.close();
  }
}

const texts = (page: Page): Promise<string[]> => page.getByTestId('prompt-row').getByTestId('prompt-text').allTextContents();

const rowOf = (page: Page, text: string) => page.getByTestId('prompt-row').filter({ has: page.getByTestId('prompt-text').getByText(text, { exact: true }) });

async function shot(harness: HarnessWindow, name: string): Promise<void> {
  const png = await harness.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]?.webContents.capturePage())?.toPNG().toString('base64') ?? '');
  fs.mkdirSync(path.join(repo, 'test-results'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'test-results', `prompts-page-${name}.png`), Buffer.from(png, 'base64'));
}

test('the Prompts page lists the sent Prompts and the Drafts of all Projects, the newest first, and its filters, sorts, and actions work', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    const root = path.dirname(instance.dataDir);
    const alpha = path.join(root, 'demo-alpha');
    const beta = path.join(root, 'demo-beta');
    for (const folder of [alpha, beta]) fs.mkdirSync(folder);
    writeSession(instance, alphaId, alpha, [
      ['Fix the made-up build', '2026-10-03T10:00:00.000Z'],
      ['Run the made-up tests', '2026-10-03T11:00:00.000Z'],
    ]);
    writeSession(instance, betaId, beta, [['Draw the made-up map', '2026-10-05T09:00:00.000Z']]);
    const history = [
      { display: 'Plan the made-up release', timestamp: Date.parse('2026-10-01T08:00:00.000Z'), project: path.join(root, 'demo-gamma'), sessionId: goneId },
      { display: 'Fix the made-up build', timestamp: Date.parse('2026-10-03T10:00:00.000Z'), project: alpha, sessionId: alphaId },
      { display: '/compact', timestamp: Date.parse('2026-10-03T12:00:00.000Z'), project: alpha, sessionId: alphaId },
    ];
    fs.writeFileSync(path.join(instance.claudeDir, 'history.jsonl'), history.map((line) => `${JSON.stringify(line)}\n`).join(''));
    instance.build();
    harness = await launchWindow(instance);
    await harness.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1400, 900));
    const page = harness.page;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByRole('textbox', { name: 'Prompt' }).click({ timeout: 15000 });
    await page.keyboard.type('Write the made-up notes');
    await expect.poll(() => tabDraft(instance.dataDir)).toBe('Write the made-up notes');

    const opened = Date.now();
    await page.getByTestId('top-module').getByRole('button', { name: 'Prompts', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Prompts' })).toBeVisible();
    await expect(page.getByTestId('prompt-row').first()).toBeVisible({ timeout: 15000 });
    process.stdout.write(`Prompts page: first rows ${Date.now() - opened} ms after the click\n`);
    const all = ['Write the made-up notes', 'Draw the made-up map', 'Run the made-up tests', 'Fix the made-up build', 'Plan the made-up release'];
    await expect.poll(() => texts(page), { timeout: 20000 }).toEqual(all);
    await expect(page.getByTestId('count-line')).toHaveText('4 Prompts · 1 Draft');
    await expect(page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('combobox', { name: 'Sort' })).toContainText('Sort: Date');
    const draft = rowOf(page, 'Write the made-up notes');
    await expect(draft).toContainText('Draft');
    await expect(draft).toContainText('in an open Tab');
    await expect(draft.getByTestId('prompt-session')).toHaveText('New Session');
    const fix = rowOf(page, 'Fix the made-up build');
    await expect(fix).toContainText('first Prompt');
    await expect(fix.getByTestId('prompt-project')).toHaveText('demo-alpha');
    const plan = rowOf(page, 'Plan the made-up release');
    await expect(plan.getByTestId('prompt-project')).toHaveText('demo-gamma');
    await expect(plan.getByTestId('prompt-session')).toHaveText('Deleted Session');
    await shot(harness, 'all');

    const show = page.getByRole('group', { name: 'Show' });
    await show.getByRole('button', { name: 'Sent' }).click();
    await expect.poll(() => texts(page)).toEqual(all.slice(1));
    await show.getByRole('button', { name: 'Drafts' }).click();
    await expect.poll(() => texts(page)).toEqual(['Write the made-up notes']);
    await expect(page.getByTestId('count-line')).toHaveText('1 Draft');
    await shot(harness, 'drafts');
    await show.getByRole('button', { name: 'All' }).click();

    const filters = page.getByRole('button', { name: 'Filters' });
    await filters.click();
    await page.getByText('First Prompts only').click();
    await expect.poll(() => texts(page)).toEqual(['Fix the made-up build', 'Plan the made-up release', 'Draw the made-up map'].sort((a, b) => all.indexOf(a) - all.indexOf(b)));
    await page.getByText('First Prompts only').click();
    await page.getByText('Bare commands').click();
    await expect.poll(() => texts(page)).toEqual([all[0], all[1], '/compact', ...all.slice(2)]);
    await page.getByText('Bare commands').click();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'All Projects' }).click();
    await page.getByRole('dialog', { name: 'Projects' }).getByText('demo-alpha').click();
    await expect.poll(() => texts(page)).not.toContain('Fix the made-up build');
    expect(await texts(page)).toContain('Draw the made-up map');
    await page.getByRole('dialog', { name: 'Projects' }).getByRole('button', { name: 'Select all' }).click();
    await page.getByRole('button', { name: 'All Projects' }).click();
    await expect(page.getByRole('dialog', { name: 'Projects' })).toBeHidden();
    await expect.poll(() => texts(page)).toHaveLength(all.length);

    await page.getByRole('combobox', { name: 'Sort' }).click();
    await page.getByRole('option', { name: 'Project' }).click();
    await expect(page.getByTestId('prompt-group').first()).toBeVisible();
    const groups = async (): Promise<string[]> => (await page.getByTestId('prompt-group').locator('span:first-child').allTextContents()).filter((group) => group.startsWith('demo-'));
    expect(await groups()).toEqual(['demo-alpha', 'demo-beta', 'demo-gamma']);
    await shot(harness, 'project-sort');
    await page.getByRole('button', { name: 'Ascending, click to invert' }).click();
    await expect.poll(groups).toEqual(['demo-gamma', 'demo-beta', 'demo-alpha']);
    await page.getByRole('combobox', { name: 'Sort' }).click();
    await page.getByRole('option', { name: 'Length' }).click();
    await expect.poll(() => texts(page)).toEqual([...all].sort((a, b) => b.length - a.length || all.indexOf(a) - all.indexOf(b)));
    await page.getByRole('combobox', { name: 'Sort' }).click();
    await page.getByRole('option', { name: 'Date' }).click();
    await expect.poll(() => texts(page)).toEqual(all);

    await page.getByRole('searchbox', { name: 'Filter box' }).fill('map');
    await expect.poll(() => texts(page)).toEqual(['Draw the made-up map']);
    await expect(page.getByRole('tab').filter({ hasText: 'map' }).first()).toBeVisible();

    const tabs = await page.getByRole('tab').count();
    await page.getByTestId('prompt-row').getByRole('button', { name: 'Use again' }).click();
    await expect(page.getByRole('tab')).toHaveCount(tabs + 1);
    await expect(page.getByRole('textbox', { name: 'Prompt' })).toHaveText('Draw the made-up map');
    await expect(page.getByRole('region', { name: 'Launch options' }).getByRole('combobox', { name: 'Folder' })).toHaveAttribute('data-value', beta);

    await page.keyboard.press('Control+Alt+KeyP');
    await expect(page.getByRole('heading', { name: 'Prompts' })).toBeVisible();
    await page.getByRole('searchbox', { name: 'Filter box' }).fill('tests');
    await expect.poll(() => texts(page)).toEqual(['Run the made-up tests']);
    await page.getByTestId('prompt-row').getByRole('button', { name: 'Open' }).click();
    await expect(page.getByTestId('chat-column').getByTestId('chat-header')).toContainText('demo-alpha');
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
