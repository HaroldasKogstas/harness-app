import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { zoomFactor, zoomSteps } from '@harness/protocol/settings';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, oldLook, repo, type TestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

type RunRecord = { dir: string; line?: Record<string, unknown>; ms?: number };

const sonnetId = '5e55a11e-0000-4000-8000-000000000001';
const fableId = '5e55a11e-0000-4000-8000-000000000002';

function heldRun(instance: TestInstance): void {
  const records = fs
    .readFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'running.jsonl'), 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as RunRecord);
  const pause = records.findIndex((record) => record.dir === 'pause');
  const hold = records.findIndex((record) => record.dir === 'hold');
  fs.writeFileSync(path.join(instance.claudeDir, 'fake-engine-run.jsonl'), [...records.slice(0, pause), ...records.slice(hold)].map((record) => `${JSON.stringify(record)}\n`).join(''));
}

function modelSessions(instance: TestInstance): void {
  const folder = 'C:\\work\\names';
  const project = path.join(instance.claudeDir, 'projects', 'C--work-names');
  fs.mkdirSync(project, { recursive: true });
  for (const [sessionId, model] of [
    [sonnetId, 'claude-sonnet-5-5'],
    [fableId, 'claude-fable-5-2'],
  ] as const) {
    const base = { sessionId, cwd: folder, entrypoint: 'cli', isSidechain: false, timestamp: '2026-11-10T10:00:00.000Z' };
    const lines = [
      { ...base, type: 'user', uuid: `${sessionId}-p`, parentUuid: null, message: { role: 'user', content: 'A made-up Prompt.' }, origin: { kind: 'human' } },
      { ...base, type: 'assistant', uuid: `${sessionId}-a`, parentUuid: `${sessionId}-p`, effort: 'medium', message: { id: `msg-${sessionId}`, role: 'assistant', model, content: [{ type: 'text', text: 'A made-up reply.' }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 } } },
    ];
    fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
  }
}

async function startRun(instance: TestInstance, page: Page, name: string, newTab: boolean): Promise<void> {
  const folder = path.join(path.dirname(instance.dataDir), name);
  fs.mkdirSync(folder);
  await sendToServer(instance, { type: 'tab-new-session', folder, newTab });
  await expect(page.getByRole('combobox', { name: 'Folder' })).toHaveAttribute('data-value', folder);
  await page.getByRole('button', { name: /^Effort:/ }).click();
  await page.getByRole('listbox', { name: 'Effort levels' }).getByRole('option', { name: 'max', exact: true }).click();
  const box = page.getByRole('textbox', { name: 'Prompt' });
  await box.fill('Build it.');
  await box.press('Enter');
  await expect(page.getByTestId('chat-column').getByRole('button', { name: /^Working/ })).toBeVisible({ timeout: 15000 });
}

const trayLines = (dataDir: string): Array<Record<string, unknown>> =>
  fs
    .readdirSync(path.join(dataDir, 'logs'))
    .filter((file) => file.startsWith('window-'))
    .flatMap((file) => fs.readFileSync(path.join(dataDir, 'logs', file), 'utf8').split('\n'))
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as Record<string, unknown>);

const lastTray = (instance: TestInstance) => trayLines(instance.dataDir).findLast((line) => line.event === 'tray');

const halo = (dot: Locator): Promise<string> => dot.evaluate((element) => getComputedStyle(element, '::before').animationName);

const fitsCore = (map: Locator): Promise<boolean> =>
  map.getByTestId('map-core-name').evaluate((name) => {
    const core = name.parentElement as HTMLElement;
    const circle = core.getBoundingClientRect();
    return [...core.children].every((text) => {
      const box = text.getBoundingClientRect();
      return [
        [box.left, box.top],
        [box.right, box.top],
        [box.left, box.bottom],
        [box.right, box.bottom],
      ].every(([x, y]) => Math.hypot((x ?? 0) - circle.x - circle.width / 2, (y ?? 0) - circle.y - circle.height / 2) <= circle.width / 2);
    });
  });

test('two running Sessions breathe in the Tabs and the Sidebar, the Work line shows the one spinner, the taskbar icon pulses only while a Session runs, and the Map core shows the model and the effort and fits each name at each rail zoom', async () => {
  test.setTimeout(240_000);
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    heldRun(instance);
    modelSessions(instance);
    instance.build();
    harness = await launchWindow(instance);
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 900));
    await expect.poll(() => lastTray(instance)).toMatchObject({ running: 0, overlay: null, icon: 'resting', pulse: false });

    await startRun(instance, page, 'alpha-project', false);
    await startRun(instance, page, 'beta-project', true);

    const tabDots = page.getByRole('tab').locator('.dot-run');
    await expect(tabDots).toHaveCount(2);
    const rowDots = page.getByTestId('sidebar-list').locator('.dot-run');
    await expect(rowDots).toHaveCount(2);
    for (const dot of [...(await tabDots.all()), ...(await rowDots.all())]) expect(await halo(dot)).toBe('live-halo');
    const spinner = page.getByTestId('activity-line').getByTestId('spinner');
    await expect(spinner).toBeVisible();
    expect(await halo(spinner)).toBe('live-halo');
    await expect.poll(() => lastTray(instance)).toMatchObject({ running: 2, overlay: null, icon: 'running', animation: 'breath', pulse: true });

    await sendToServer(instance, { type: 'rail', parts: ['lot-map.map'] });
    const map = page.getByTestId('rail').getByRole('region', { name: 'Map' });
    await expect(map.getByTestId('map-core-name')).toHaveText('Opus 5.5', { timeout: 15000 });
    await expect(map.getByTestId('map-core-effort')).toHaveText('Max');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await halo(tabDots.first())).toBe('none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    const runningTabs = page.getByRole('tab').filter({ has: page.locator('.dot-run') });
    for (const count of [2, 1]) {
      await expect(runningTabs).toHaveCount(count);
      await runningTabs.first().click();
      await page.getByRole('textbox', { name: 'Prompt' }).press('Escape');
      await page.getByRole('dialog', { name: 'Stop Claude?' }).getByRole('button', { name: 'Stop' }).click();
      await expect(page.getByTestId('chat-column').getByRole('button', { name: /^Stopped by you/ })).toBeVisible();
    }
    await expect(page.locator('.dot-run')).toHaveCount(0);
    await expect.poll(() => lastTray(instance)).toMatchObject({ running: 0, pulse: false });

    for (const [sessionId, name] of [
      [sonnetId, 'Sonnet 5.5'],
      [fableId, 'Fable 5.2'],
    ] as const) {
      await page.getByTestId('sidebar-list').locator(`[data-session="${sessionId}"]`).click();
      await expect(map.getByTestId('map-core-name')).toHaveText(name, { timeout: 15000 });
      await expect(map.getByTestId('map-core-effort')).toHaveText('Medium');
      for (const zoom of zoomSteps) {
        await sendToServer(instance, { type: 'settings-change', key: 'panelZoom', value: { rail: zoom } });
        await expect.poll(() => map.evaluate((element) => Number(element.closest<HTMLElement>('[data-panel="rail"]')?.style.zoom))).toBeCloseTo(zoomFactor(zoom), 3);
        expect(await fitsCore(map), `${name} at ${zoom}%`).toBe(true);
      }
      await sendToServer(instance, { type: 'settings-change', key: 'panelZoom', value: {} });
    }
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
