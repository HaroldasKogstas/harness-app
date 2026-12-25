import fs from 'node:fs';
import path from 'node:path';
import NodeSocket from 'ws';
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test';
import type { ServerMessage } from '@harness/protocol';
import type { AdminView } from '@harness/protocol/sessions';
import { createTestInstance, repo, type TestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const buildA = '0a000000-0000-4000-8000-000000000001';
const menuA = '0a000000-0000-4000-8000-000000000002';
const notesB = '0b000000-0000-4000-8000-000000000001';

const shots = path.join(repo, 'test-results', 'admin-devices');

async function shot(harness: HarnessWindow, name: string): Promise<void> {
  const png = await harness.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]?.webContents.capturePage())?.toPNG().toString('base64') ?? '');
  fs.mkdirSync(shots, { recursive: true });
  fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from(png, 'base64'));
}

function writeSession(instance: TestInstance, sessionId: string, folder: string, text: string, time: string): void {
  const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(project, { recursive: true });
  const line = { type: 'user', uuid: `${sessionId}-p0`, parentUuid: null, sessionId, entrypoint: 'cli', cwd: folder, timestamp: time, message: { role: 'user', content: text }, origin: { kind: 'human' } };
  fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), `${JSON.stringify(line)}\n`);
}

const row = (page: Page, key: string): Locator => page.getByTestId('sidebar-list').locator(`[data-session="${key}"]`);

const frameIn = (page: Page): FrameLocator => page.frameLocator('[data-testid="remote-frame"]:visible');

async function linkOn(page: Page): Promise<string> {
  await page.getByTestId('page-buttons').getByRole('button', { name: 'Devices', exact: true }).click();
  await page.getByRole('switch', { name: 'Device link' }).click();
  const origin = page.getByTestId('device-origin');
  await expect(origin).toBeVisible({ timeout: 20000 });
  return (await origin.textContent()) ?? '';
}

function adminOf(instance: TestInstance): Promise<Record<string, AdminView>> {
  const origin = `127.0.0.1:${instance.port}`;
  const socket = new NodeSocket(`ws://${origin}/ws`, { headers: { Host: origin, Origin: `http://${origin}`, Cookie: `harness_token=${instance.token()}` } });
  return new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.on('message', (data) => {
      const message = JSON.parse(String(data)) as ServerMessage;
      if (message.type !== 'snapshot') return;
      socket.close();
      resolve(message.adminMode ?? {});
    });
  });
}

const logOf = (instance: TestInstance): string => {
  const logs = path.join(instance.dataDir, 'logs');
  return fs.readdirSync(logs).filter((name) => name.startsWith('admin-')).map((name) => fs.readFileSync(path.join(logs, name), 'utf8')).join('');
};

test('Admin mode for a Session on another PC', async () => {
  test.setTimeout(15 * 60_000);
  const a = await createTestInstance({ settings: { devices: { name: 'desk-pc' } } });
  const b = await createTestInstance({ settings: { devices: { name: 'travel-laptop' } } });
  const windows = new Map<TestInstance, HarnessWindow>();
  const open = async (instance: TestInstance, admin: 'serve' | 'refuse'): Promise<HarnessWindow> => {
    const harness = await launchWindow(instance, { HARNESS_TEST_ADMIN: admin });
    windows.set(instance, harness);
    await harness.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1707, 1000));
    await harness.page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    return harness;
  };
  try {
    const game = path.join(path.dirname(a.dataDir), 'demo-game');
    const notes = path.join(path.dirname(b.dataDir), 'demo-notes');
    for (const folder of [game, notes]) fs.mkdirSync(folder);
    writeSession(a, buildA, game, 'Fix the build', '2026-10-01T10:00:00.000Z');
    writeSession(a, menuA, game, 'Add the save menu', '2026-10-02T10:00:00.000Z');
    writeSession(b, notesB, notes, 'Write the release notes', '2026-10-03T10:00:00.000Z');
    fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), path.join(a.claudeDir, 'fake-engine-run.jsonl'));
    a.build();
    b.build();
    const first = await open(a, 'refuse');
    const laptop = await open(b, 'refuse');
    const pageB = laptop.page;
    const originA = await linkOn(first.page);
    await linkOn(pageB);
    await first.page.getByRole('button', { name: 'Code for a PC' }).click();
    const code = (await first.page.getByTestId('pairing-code').textContent()) ?? '';
    await pageB.getByText('Join by address').click();
    await pageB.getByRole('textbox', { name: 'Address of the other PC' }).fill(originA);
    await pageB.getByRole('textbox', { name: 'Pairing code' }).fill(code);
    await pageB.getByRole('button', { name: 'Join', exact: true }).click();
    const cardOfA = pageB.getByTestId('device-card').filter({ hasText: 'desk-pc' });
    await expect(cardOfA.getByTestId('device-online')).toHaveText('Online', { timeout: 20000 });
    const idA = (await cardOfA.getAttribute('data-device')) ?? '';
    const onB = (sessionId: string): Locator => row(pageB, `peer:${idA}:${sessionId}`);
    const frame = frameIn(pageB);
    const shieldThere = frame.getByTestId('admin-toggle');
    const lineThere = frame.getByTestId('admin-line');
    const nobody = 'Admin mode is off: nobody approved the question of Windows on the screen of desk-pc.';

    await test.step('the shield of a Session of A says on B on which screen to approve, and with no Yes it is off again with one line', async () => {
      await onB(buildA).click();
      await expect(shieldThere).toHaveAttribute('data-state', 'off', { timeout: 30000 });
      await expect(shieldThere).toHaveAttribute('title', /Windows asks one time on the screen of desk-pc/);
      await shot(laptop, '1-off');
      await shieldThere.click();
      await expect(lineThere).toContainText('Approve it on the screen of desk-pc.');
      await expect(shieldThere).toHaveAttribute('data-state', 'asking');
      await shot(laptop, '2-asks');
      await expect(frame.getByText(nobody)).toBeVisible({ timeout: 15000 });
      await expect(shieldThere).toHaveAttribute('data-state', 'off');
      await expect(lineThere).toHaveCount(0);
      await expect(pageB.getByTestId('peer-notice')).toHaveCount(0);
      await shot(laptop, '3-nobody');
      expect(await adminOf(b)).toEqual({});
    });

    const runsOn = (name: string): Locator => pageB.getByRole('group', { name: 'Runs on' }).getByRole('button', { name });
    const shield = pageB.getByTestId('admin-toggle').filter({ visible: true });
    const line = pageB.getByTestId('admin-line').filter({ visible: true });
    const newOnA = async (): Promise<void> => {
      await pageB.getByTestId('sidebar-list').getByRole('region', { name: 'demo-game' }).getByRole('button', { name: 'New Session on desk-pc' }).click();
      await expect(runsOn('desk-pc')).toHaveAttribute('aria-pressed', 'true', { timeout: 20000 });
    };

    await test.step('the shield of a form that runs on A asks nothing on B, and another "Runs on" turns it off with a line', async () => {
      await newOnA();
      await shield.click();
      await expect(shield).toHaveAttribute('data-state', 'planned');
      await expect(line).toContainText('you approve it on the screen of desk-pc.');
      await shot(laptop, '4-planned');
      await runsOn('travel-laptop').click();
      await expect(pageB.getByText('Admin mode is off, because this Session runs on this PC now.')).toBeVisible();
      await expect(shield).toHaveAttribute('data-state', 'off');
      await expect(line).toHaveCount(0);
      await expect(shield).not.toHaveAttribute('data-impulse');
      await shot(laptop, '5-moved');
      expect([await adminOf(a), await adminOf(b)]).toEqual([{}, {}]);
    });

    await first.close();
    windows.delete(a);
    const desk = await open(a, 'serve');
    let started = '';

    await test.step('a Session that starts on A with the shield has Admin mode there, and its frame, the Settings page, and the log of A name B', async () => {
      await expect(onB(buildA)).toBeVisible({ timeout: 30000 });
      await expect(async () => {
        await runsOn('desk-pc').click();
        await expect(runsOn('desk-pc')).toHaveAttribute('aria-pressed', 'true', { timeout: 500 });
      }).toPass({ timeout: 30000 });
      await expect(shield).toHaveAttribute('data-state', 'off');
      await shield.click();
      await expect(shield).toHaveAttribute('data-state', 'planned');
      const box = pageB.getByRole('textbox', { name: 'Prompt', exact: true });
      await box.fill('Hello');
      await box.press('Enter');
      await expect(shieldThere).toHaveAttribute('data-state', 'on', { timeout: 30000 });
      await expect(shieldThere).toHaveAttribute('title', /administrator rights on desk-pc\. travel-laptop turned it on\./);
      await expect(frame.getByTestId('reply')).toHaveText('mpor', { timeout: 20000 });
      await shot(laptop, '6-on');
      const [entry] = Object.entries(await adminOf(a));
      expect(entry?.[1]).toMatchObject({ state: 'on', by: 'travel-laptop' });
      started = entry?.[0] ?? '';
      expect(started).toMatch(/^[0-9a-f-]{36}$/);
      expect(await adminOf(b)).toEqual({});
      await desk.page.getByTestId('top-module').getByRole('button', { name: 'Settings' }).click();
      await desk.page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Admin mode', exact: true }).click();
      await expect(desk.page.getByText(/^on · since .* · turned on from travel-laptop$/)).toBeVisible();
      await shot(desk, '7-settings-of-desk-pc');
    });

    await test.step('while the helper of A runs, the menu of another Session of A turns it on at once, and /admin-mode off in the frame turns it off', async () => {
      await onB(menuA).click({ button: 'right' });
      await pageB.getByRole('menu', { name: 'Session menu' }).getByRole('menuitem', { name: 'Modes', exact: true }).click();
      await pageB.getByRole('menuitemcheckbox', { name: 'Admin mode' }).click();
      await expect.poll(async () => (await adminOf(a))[menuA], { timeout: 15000 }).toMatchObject({ state: 'on', by: 'travel-laptop' });
      await expect(pageB.getByText('Windows asks for administrator rights.')).toHaveCount(0);
      await onB(menuA).click({ button: 'right' });
      await pageB.getByRole('menu', { name: 'Session menu' }).getByRole('menuitem', { name: 'Modes', exact: true }).click();
      await expect(pageB.getByRole('menuitemcheckbox', { name: 'Admin mode' })).toHaveAttribute('aria-checked', 'true', { timeout: 15000 });
      await shot(laptop, '8-menu');
      await pageB.keyboard.press('Escape');
      await pageB.keyboard.press('Escape');
      const box = frame.getByRole('textbox', { name: 'Prompt', exact: true });
      await box.fill('/admin-mode off');
      await box.press('Enter');
      await expect(shieldThere).toHaveAttribute('data-state', 'off', { timeout: 15000 });
      expect(Object.keys(await adminOf(a))).toEqual([menuA]);
      const log = logOf(a);
      expect(log).toContain('asked from travel-laptop');
      for (const [id, what] of [[started, 'on'], [started, 'off'], [menuA, 'on']]) expect(log).toMatch(new RegExp(`${id}\\)?, turned ${what} from travel-laptop`));
    });

    await test.step('without the share Terminal, B has no shield for A, and the menu says why', async () => {
      const page = desk.page;
      await page.getByTestId('page-buttons').getByRole('button', { name: 'Devices', exact: true }).click();
      await page.getByTestId('device-card').filter({ hasText: 'travel-laptop' }).getByRole('button', { name: /^Sharing/ }).click();
      const dialog = page.getByRole('dialog', { name: 'Sharing with travel-laptop' });
      await dialog.getByRole('switch', { name: 'Terminal for travel-laptop' }).click();
      await dialog.getByRole('button', { name: 'Close' }).click();
      await expect(frame.getByRole('textbox', { name: 'Prompt', exact: true })).toBeVisible({ timeout: 30000 });
      await expect(shieldThere).toHaveCount(0, { timeout: 15000 });
      await onB(menuA).click({ button: 'right' });
      await pageB.getByRole('menu', { name: 'Session menu' }).getByRole('menuitem', { name: 'Modes', exact: true }).click();
      await expect(pageB.getByRole('menuitemcheckbox', { name: 'Admin mode' })).toHaveAttribute('title', 'desk-pc does not share Terminal with this PC');
      await pageB.keyboard.press('Escape');
      await pageB.keyboard.press('Escape');
      await newOnA();
      await expect(pageB.getByTestId('prompt-row').filter({ visible: true })).toBeVisible();
      await expect(shield).toHaveCount(0);
    });
  } finally {
    for (const harness of [...windows.values()].reverse()) await harness.close();
    a.dispose();
    b.dispose();
  }
});
