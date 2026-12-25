import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { buildFolder, processHelper } from '@harness/protocol/builds';
import { systemTool } from '@harness/protocol/config';
import { sendToServer } from '../helpers/client.ts';
import { filesWith, pictureWith, storedRows, writeIncognitoRun } from '../helpers/incognito-run.ts';
import { createTestInstance, repo, type TestInstance } from '../helpers/instance.ts';
import { reconnects } from '../helpers/reconnect.ts';
import { launchWindow } from '../helpers/window.ts';

const secret = 'zebrafalcon';

const factsOfThePc: ReadonlySet<string> = new Set(['tabs', 'tab_layout', 'engine_models', 'context_points', 'ext_inbox_marks', 'sqlite_sequence']);

const rootOf = (instance: TestInstance): string => path.dirname(instance.dataDir);
const own = path.join('data', 'incognito') + path.sep;

const hostLog = (instance: TestInstance): Array<{ event?: string; pid?: number; session?: string }> =>
  fs
    .readdirSync(path.join(instance.dataDir, 'logs'))
    .filter((name) => name.startsWith('host'))
    .flatMap((name) => fs.readFileSync(path.join(instance.dataDir, 'logs', name), 'utf8').split('\n').filter(Boolean))
    .map((line) => JSON.parse(line) as { event?: string; pid?: number });

const serverPid = (instance: TestInstance): number => hostLog(instance).flatMap((line) => (line.event === 'server-started' && line.pid !== undefined ? [line.pid] : [])).at(-1) ?? 0;

const hostPid = (instance: TestInstance): number =>
  execFileSync(processHelper(buildFolder(instance.dataDir, 1)), { encoding: 'utf8', windowsHide: true })
    .split('\n')
    .filter((row) => row !== '')
    .map((row) => JSON.parse(row) as { pid: number; parent: number })
    .find((row) => row.pid === serverPid(instance))?.parent ?? 0;

const killed = (pid: number, ...more: string[]): void => void execFileSync(systemTool('taskkill.exe'), ['/PID', String(pid), ...more, '/F'], { stdio: 'ignore', windowsHide: true });

const outside = (instance: TestInstance, words: string): string[] => filesWith(rootOf(instance), words).hits.filter((file) => !file.startsWith(own));

async function paste(page: Page, picture: Buffer): Promise<void> {
  await page.getByRole('textbox', { name: 'Prompt' }).evaluate((element, data) => {
    const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
    const pasted = new DataTransfer();
    pasted.items.add(new File([bytes], 'shot.png', { type: 'image/png' }));
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: pasted, bubbles: true, cancelable: true }));
  }, picture.toString('base64'));
}

const ownFolders = (instance: TestInstance): string[] => {
  const folder = path.join(instance.dataDir, 'incognito');
  return fs.existsSync(folder) ? fs.readdirSync(folder) : [];
};

const sessionIdOf = (instance: TestInstance): string => {
  const starts = path.join(instance.dataDir, 'incognito', ownFolders(instance)[0] ?? '', 'claude', 'fake-engine-continue.jsonl');
  return /--session-id=([0-9a-f-]{36})/.exec(fs.readFileSync(starts, 'utf8'))?.[1] ?? '';
};

async function inInstance(run: (instance: TestInstance) => Promise<void>): Promise<void> {
  const instance = await createTestInstance();
  try {
    writeIncognitoRun(instance);
    instance.build();
    await run(instance);
  } finally {
    instance.dispose();
  }
}

const startIncognito = async (page: Page, words: string): Promise<void> => {
  await page.getByTestId('incognito-toggle').click();
  await expect(page.getByTestId('incognito-toggle')).toHaveAttribute('aria-pressed', 'true');
  const box = page.getByRole('textbox', { name: 'Prompt' });
  await box.fill(words);
  await box.press('Enter');
};

test('an incognito Session keeps nothing on the PC: not while it runs, not after a kill of the engine server, and not after its end', async () => {
  test.setTimeout(150_000);
  await inInstance(async (instance) => {
    const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const place = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-place-'));
    const folder = path.join(place, `${secret}-project`);
    fs.mkdirSync(path.join(folder, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(folder, '.claude', 'settings.json'), '{}');
    let before: Record<string, string[]> = {};
    let sessionId = '';
    try {
      const { page } = harness;
      await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
      const box = page.getByRole('textbox', { name: 'Prompt' });
      await expect(box).toBeVisible();
      before = storedRows(instance);
      await sendToServer(instance, { type: 'tab-new-session', folder });
      await expect(page.getByRole('region', { name: 'Launch options' }).getByRole('combobox', { name: 'Folder' })).toHaveAttribute('data-value', folder);
      await box.fill(`An early Draft with ${secret}`);
      await expect.poll(() => outside(instance, secret).length, { timeout: 15000 }).toBeGreaterThan(0);
      await page.getByTestId('incognito-toggle').click();
      await expect(page.getByTestId('incognito-toggle')).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => outside(instance, secret), { timeout: 15000 }).toEqual([]);
      await expect(box).toHaveText(`An early Draft with ${secret}`);
      await box.fill('');
      await expect(page.getByTestId('incognito-line')).toContainText('Nothing of this Session stays on this PC when it ends.');
      await box.click();
      await paste(page, pictureWith(`${secret} picture`));
      await expect(page.getByTestId('file-thumb')).toHaveCount(1);
      await box.pressSequentially(`Fix the build ${secret}`);
      await page.waitForTimeout(800);
      expect(outside(instance, secret)).toEqual([]);
      await box.press('Enter');
      await page.getByRole('region', { name: 'Trust this folder?' }).getByRole('button', { name: 'Trust' }).click();

      await expect(page.getByTestId('incognito-chip')).toBeVisible();
      await expect(page.getByTestId('prompt').last().getByTestId('file-thumb')).toHaveCount(1);
      await expect(page.getByTestId('reply')).toHaveText(`${secret} first reply`);
      const card = page.getByRole('region', { name: 'Permission' });
      await expect(card).toContainText(`echo ${secret}`);
      await expect(card.getByText('Always allow in')).toHaveCount(0);
      sessionId = sessionIdOf(instance);
      expect(sessionId).not.toBe('');
      expect(outside(instance, secret)).toEqual([]);

      await reconnects(page, () => killed(serverPid(instance)));
      await expect(page.getByTestId('reconnecting')).toHaveCount(0, { timeout: 15000 });
      await expect(page.getByTestId('prompt-text').last()).toHaveText(`Fix the build ${secret}`);
      await expect(page.getByTestId('prompt').last().getByTestId('file-thumb')).toHaveCount(1);
      await expect(page.getByTestId('reply')).toHaveText(`${secret} first reply`);
      await expect(card).toContainText(`echo ${secret}`);
      await box.press('1');

      const question = page.getByRole('region', { name: 'Question' });
      await expect(question).toContainText(`${secret} which color?`);
      expect(outside(instance, secret)).toEqual([]);
      expect(filesWith(rootOf(instance), secret).hits.length).toBeGreaterThan(4);
      await page.reload();
      await expect(question).toContainText(`${secret} which color?`, { timeout: 15000 });
      await box.press('1');
      await expect(page.getByTestId('reply').last()).toHaveText(`${secret} end of the first Turn`, { timeout: 15000 });

      await box.press('Shift+Tab');
      await expect(page.getByRole('button', { name: 'Permission mode: accept edits' })).toBeVisible();
      await box.fill(`Fail with ${secret}`);
      await box.press('Enter');
      await expect(page.getByText(`${secret} made-up refusal`).first()).toBeVisible();
      await box.fill(`Try again ${secret}`);
      await box.press('Enter');
      await expect(page.getByTestId('reply').last()).toHaveText(`${secret} end of the last Turn`, { timeout: 15000 });
      expect(outside(instance, secret)).toEqual([]);
      expect(outside(instance, sessionId)).toEqual([]);
      await page.screenshot({ path: path.join(repo, 'test-results', 'incognito.png') });

      await page.keyboard.press('Control+W');
      const ask = page.getByRole('region', { name: 'End the incognito Session?' });
      await expect(ask).toContainText('Nothing of it is kept.');
      await ask.getByRole('button', { name: 'Keep it open' }).click();
      await expect(ask).toHaveCount(0);
      await expect(page.getByTestId('reply').last()).toHaveText(`${secret} end of the last Turn`);
      await page.keyboard.press('Control+W');
      await ask.getByRole('button', { name: 'End it' }).click();
      await expect(page.getByTestId('incognito-chip')).toHaveCount(0);
      await expect(page.getByTestId('sidebar-list').locator('[data-session]')).toHaveCount(0);
      await expect.poll(() => ownFolders(instance), { timeout: 15000 }).toEqual([]);
      expect(outside(instance, secret)).toEqual([]);

      await page.keyboard.press('Control+Shift+T');
      await page.keyboard.press('Control+T');
      await expect(page.getByTestId('incognito-toggle')).toHaveAttribute('aria-pressed', 'false');
      await expect(page.getByTestId('incognito-chip')).toHaveCount(0);
    } finally {
      await harness.close();
      fs.rmSync(place, { recursive: true, force: true });
    }
    const { hits, unread } = filesWith(rootOf(instance), secret);
    expect({ hits, unread }).toEqual({ hits: [], unread: [] });
    const grown = Object.entries(storedRows(instance)).flatMap(([table, rows]) => (factsOfThePc.has(table) ? [] : rows.filter((row) => !before[table]?.includes(row) && !row.includes('"kind":"harness"')).map((row) => `${table} ${row}`)));
    expect(grown).toEqual([]);
    expect(filesWith(rootOf(instance), sessionId).hits).toEqual([]);
  });
});

test('after a crash of the PC, the next start removes what an incognito Session left, and opens no Tab of it', async () => {
  await inInstance(async (instance) => {
    const env = { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') };
    const first = await launchWindow(instance, env);
    await first.page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await startIncognito(first.page, `Fix the build ${secret}`);
    const box = first.page.getByRole('textbox', { name: 'Prompt' });
    await expect(first.page.getByRole('region', { name: 'Permission' })).toBeVisible();
    await box.press('1');
    await expect(first.page.getByRole('region', { name: 'Question' })).toBeVisible();
    const sessionId = sessionIdOf(instance);
    expect(filesWith(rootOf(instance), secret).hits.length).toBeGreaterThan(4);
    const window = first.app.process();
    const closed = new Promise((resolve) => window.once('exit', resolve));
    const host = hostPid(instance);
    killed(window.pid ?? 0, '/T');
    killed(host, '/T');
    await closed;

    const second = await launchWindow(instance, env);
    try {
      const { page } = second;
      await page.waitForURL(`http://127.0.0.1:${instance.port}/`, { timeout: 30000 });
      await expect(page.getByRole('textbox', { name: 'Prompt' })).toBeVisible();
      await expect(page.getByTestId('incognito-chip')).toHaveCount(0);
      await expect(page.getByTestId('incognito-mark')).toHaveCount(0);
      await expect.poll(() => ownFolders(instance), { timeout: 15000 }).toEqual([]);
    } finally {
      await second.close();
    }
    expect(filesWith(rootOf(instance), secret)).toEqual({ hits: [], unread: [] });
    expect(filesWith(rootOf(instance), sessionId).hits).toEqual([]);
  });
});
