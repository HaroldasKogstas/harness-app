import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test, type Page } from '@playwright/test';
import { loadConfig } from '@harness/protocol/config';
import { restart } from '../../tools/restart.ts';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { reconnects } from '../helpers/reconnect.ts';
import { launchWindow } from '../helpers/window.ts';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const longPaste = Array.from({ length: 42 }, (_, index) => `made-up line ${index + 1}`).join('\n');

function savedDraft(dataDir: string): unknown {
  const db = new DatabaseSync(path.join(dataDir, 'side-store.db'), { readOnly: true });
  try {
    const data = db.prepare("SELECT data FROM drafts WHERE owner LIKE 'tab:%'").get()?.data;
    return typeof data === 'string' ? JSON.parse(data) : undefined;
  } finally {
    db.close();
  }
}

async function paste(page: Page, text: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Prompt' }).evaluate((box, value) => {
    const data = new DataTransfer();
    data.setData('text/plain', value);
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}

test('a Draft with a paste chip survives a window reload and a new start of the Harness with its cursor, its sent Prompt shows the chip, and a bad settings.json edit shows a notice', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  const env = { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') };
  const origin = `http://127.0.0.1:${instance.port}`;
  const settingsFile = path.join(instance.dataDir, 'settings.json');
  const goodSettings = fs.readFileSync(settingsFile, 'utf8');
  const box = (): ReturnType<Page['getByRole']> => harness.page.getByRole('textbox', { name: 'Prompt' });
  let harness = await launchWindow(instance, env);
  try {
    await harness.page.waitForURL(`${origin}/`);
    await box().click();
    await harness.page.keyboard.type('Look: ');
    await paste(harness.page, longPaste);
    await harness.page.keyboard.type(' and fix it.');
    for (let index = 0; index < 4; index++) await harness.page.keyboard.press('ArrowLeft');
    await harness.page.keyboard.type('X');
    const parts = (fix: string) => [
      { kind: 'text', text: 'Look: ' },
      { kind: 'paste', id: 1, text: longPaste },
      { kind: 'text', text: ` and ${fix} it.` },
    ];
    await expect.poll(() => savedDraft(instance.dataDir)).toEqual({ parts: parts('fixX'), cursor: 16 });

    await harness.page.reload();
    await expect(box()).toHaveText('Look: Pasted text #1 · 42 lines and fixX it.');
    await harness.page.keyboard.type('Y');
    await expect.poll(() => savedDraft(instance.dataDir)).toEqual({ parts: parts('fixXY'), cursor: 17 });

    await harness.close();
    harness = await launchWindow(instance, env);
    await harness.page.waitForURL(`${origin}/`);
    await expect(box()).toHaveText('Look: Pasted text #1 · 42 lines and fixXY it.');
    await harness.page.keyboard.type('Z');
    await expect(box()).toHaveText('Look: Pasted text #1 · 42 lines and fixXYZ it.');
    await harness.page.screenshot({ path: path.join(repo, 'test-results', 'draft-chip.png') });

    await harness.page.keyboard.press('Enter');
    await expect(box()).toHaveText('');
    const projects = path.join(instance.claudeDir, 'projects');
    const newTranscript = (): string | undefined =>
      fs
        .readdirSync(projects, { recursive: true, encoding: 'utf8' })
        .find((file) => file.endsWith('.jsonl') && !file.includes('00000000-0000-4000-8000-000000000000'));
    await expect.poll(newTranscript).toBeDefined();
    const prompt = harness.page.getByTestId('chat-column').getByTestId('prompt-text');
    await expect(prompt).toHaveText('Look: Pasted text #1 · 42 lines and fixXYZ it.');
    await prompt.getByRole('button', { name: 'Pasted text #1 · 42 lines' }).click();
    await expect(prompt).toContainText('made-up line 42 and fixXYZ it.');

    fs.writeFileSync(settingsFile, '{ "port": ');
    const notice = harness.page.getByRole('status').filter({ hasText: 'settings.json has an error, so the Harness keeps the last good settings.' });
    await expect(notice).toBeVisible();
    await harness.page.screenshot({ path: path.join(repo, 'test-results', 'draft-notice.png') });
    fs.writeFileSync(settingsFile, goodSettings);
    await expect(notice).toHaveCount(0);
  } finally {
    fs.writeFileSync(settingsFile, goodSettings);
    await harness.close();
    instance.dispose();
  }
});

test('text typed in a Session right before a Tab switch stays in its Draft, also when the engine server restarts while the Tab is away', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
  try {
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Start.');
    await box.press('Enter');
    await expect(page.getByTestId('chat-column').getByTestId('prompt-text')).toHaveText('Start.');
    await expect(box).toHaveText('');

    const tab = (index: number): ReturnType<Page['getByTestId']> => page.getByTestId('tab').nth(index);
    await page.keyboard.type('Kept over the switch');
    await page.keyboard.press('Control+t');
    await expect(tab(1)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Control+Tab');
    await page.keyboard.type(' and the restart');
    await expect(box).toHaveText('Kept over the switch and the restart');
    await page.keyboard.press('Control+t');
    await expect(tab(2)).toHaveAttribute('aria-selected', 'true');
    await reconnects(page, () => restart(loadConfig({ ...process.env, ...instance.env }), 'server'));
    await expect(page.getByTestId('reconnecting')).toHaveCount(0, { timeout: 15000 });
    await page.keyboard.press('Control+Tab');
    await expect(box).toHaveText('Kept over the switch and the restart');
  } finally {
    await harness.close();
    instance.dispose();
  }
});

test('a Draft belongs to its Session over a switch in the Tab, a closed Tab, and a full quit and start with its chip and file, and a New Session Draft stays on the page of its Tab', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  const env = { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') };
  const fixtureId = '00000000-0000-4000-8000-000000000000';
  let harness = await launchWindow(instance, env);
  const page = (): Page => harness.page;
  const box = (): ReturnType<Page['getByRole']> => page().getByRole('textbox', { name: 'Prompt' });
  const tab = (index: number): ReturnType<Page['getByTestId']> => page().getByTestId('tab').nth(index);
  const row = (sessionId: string): ReturnType<Page['locator']> => page().getByTestId('sidebar-list').locator(`[data-session="${sessionId}"]`);
  const saved = (owner: string): string => {
    const db = new DatabaseSync(path.join(instance.dataDir, 'side-store.db'), { readOnly: true });
    try {
      return db
        .prepare('SELECT data FROM drafts WHERE owner LIKE ?')
        .all(owner)
        .map((row) => String(row.data))
        .join('\n');
    } finally {
      db.close();
    }
  };
  try {
    await page().waitForURL(`http://127.0.0.1:${instance.port}/`);
    await box().fill('Start.');
    await box().press('Enter');
    await expect(page().getByTestId('chat-column').getByTestId('prompt-text')).toHaveText('Start.');
    const projects = path.join(instance.claudeDir, 'projects');
    const newTranscript = (): string | undefined =>
      fs
        .readdirSync(projects, { recursive: true, encoding: 'utf8' })
        .find((file) => file.endsWith('.jsonl') && !file.includes(fixtureId));
    await expect.poll(newTranscript).toBeDefined();
    const sessionA = path.basename(newTranscript() ?? '', '.jsonl');

    await box().click();
    await page().keyboard.type('Draft of A');
    await row(fixtureId).click();
    await expect(page().getByTestId('resume-warning')).toBeVisible();
    await expect(box()).toHaveText('');
    await page().keyboard.type('Draft of the fixture');
    await row(sessionA).click();
    await expect(box()).toHaveText('Draft of A');
    await row(fixtureId).click();
    await expect(box()).toHaveText('Draft of the fixture');
    await row(sessionA).click();
    await expect(box()).toHaveText('Draft of A');

    await page().keyboard.press('Control+t');
    await expect(tab(1)).toHaveAttribute('aria-selected', 'true');
    await page().keyboard.type('New Session draft');
    await page().keyboard.press('Control+Tab');
    await expect(box()).toHaveText('Draft of A');
    await page().keyboard.press('Control+W');
    await expect(page().getByTestId('tab')).toHaveCount(1);
    await expect(box()).toHaveText('New Session draft');

    await page().keyboard.press('Control+t');
    await expect(tab(1)).toHaveAttribute('aria-selected', 'true');
    await row(sessionA).click();
    await expect(box()).toHaveText('Draft of A');
    await box().press('End');
    await page().keyboard.type(' with ');
    await paste(page(), longPaste);
    await box().evaluate((element, data) => {
      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
      const pasted = new DataTransfer();
      pasted.items.add(new File([bytes], 'shot.png', { type: 'image/png' }));
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: pasted, bubbles: true, cancelable: true }));
    }, png);
    await expect(page().getByTestId('file-thumb')).toHaveCount(1);
    await expect.poll(() => saved(sessionA)).toContain('shot.png');
    expect(JSON.parse(saved(sessionA)).parts.slice(0, 2)).toEqual([
      { kind: 'text', text: 'Draft of A with ' },
      { kind: 'paste', id: 1, text: longPaste },
    ]);
    await page().keyboard.press('Control+Tab');
    await expect(box()).toHaveText('New Session draft');
    await expect.poll(() => saved('tab:%')).toContain('New Session draft');

    await harness.close();
    harness = await launchWindow(instance, env);
    await page().waitForURL(`http://127.0.0.1:${instance.port}/`);
    await expect(tab(0)).toHaveAttribute('aria-selected', 'true');
    await expect(box()).toHaveText('New Session draft');
    await page().keyboard.press('Control+Tab');
    await expect(box()).toHaveText('Draft of A with Pasted text #1 · 42 lines');
    await expect(page().getByTestId('file-thumb')).toHaveCount(1);
    await page().screenshot({ path: path.join(repo, 'test-results', 'draft-after-quit.png') });
  } finally {
    await harness.close();
    instance.dispose();
  }
});

test('text typed at once after a switch to a Tab with an empty Draft is all in the box and in the saved Draft', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
  const savedTexts = (): string[] => {
    const db = new DatabaseSync(path.join(instance.dataDir, 'side-store.db'), { readOnly: true });
    try {
      return db.prepare('SELECT text FROM drafts').all().map((row) => String(row.text)).filter((text) => text !== '');
    } finally {
      db.close();
    }
  };
  try {
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    const tab = (index: number): ReturnType<Page['getByTestId']> => page.getByTestId('tab').nth(index);
    await expect(box).toBeFocused();

    await page.keyboard.press('Control+t');
    await expect(tab(1)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.type('Typed at once into a new Tab');
    await expect(box).toHaveText('Typed at once into a new Tab');

    await page.keyboard.press('Control+Tab');
    await page.keyboard.type('Typed at once after a switch back');
    await expect(box).toHaveText('Typed at once after a switch back');
    await page.keyboard.press('Control+Tab');
    await page.keyboard.type(' and again');
    await expect(box).toHaveText('Typed at once into a new Tab and again');
    await expect(box).toBeFocused();
    await expect.poll(() => savedTexts().sort()).toEqual(['Typed at once after a switch back', 'Typed at once into a new Tab and again']);
  } finally {
    await harness.close();
    instance.dispose();
  }
});
