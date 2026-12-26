import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import NodeSocket from 'ws';
import { expect, test, type Frame, type FrameLocator, type Locator, type Page } from '@playwright/test';
import type { ServerMessage } from '@harness/protocol';
import { compileHelper } from '@harness/protocol/builds';
import { loadConfig } from '@harness/protocol/config';
import { restart } from '../../tools/restart.ts';
import { sendToServer, snapshotOf } from '../helpers/client.ts';
import { fixtureEnv } from '../helpers/git-repo.ts';
import { createTestInstance, repo, type TestInstance } from '../helpers/instance.ts';
import { reconnects } from '../helpers/reconnect.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

type RunRecord = { dir: string; line: Record<string, unknown>; ms?: number };

const shots = path.join(repo, 'test-results', 'devices');

const buildA = '0a000000-0000-4000-8000-000000000001';
const menuA = '0a000000-0000-4000-8000-000000000002';
const toolsA = '0a000000-0000-4000-8000-000000000003';
const filesA = '0a000000-0000-4000-8000-000000000004';
const notesB = '0b000000-0000-4000-8000-000000000001';

const onePixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function shot(harness: HarnessWindow, name: string): Promise<void> {
  const png = await harness.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]?.webContents.capturePage())?.toPNG().toString('base64') ?? '');
  fs.mkdirSync(shots, { recursive: true });
  fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from(png, 'base64'));
}

function writeSession(instance: TestInstance, sessionId: string, folder: string, texts: string[], time: string, reply?: string): void {
  const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(project, { recursive: true });
  const lines = texts.map((text, index) => ({ type: 'user', uuid: `${sessionId}-p${index}`, parentUuid: index === 0 ? null : `${sessionId}-p${index - 1}`, sessionId, entrypoint: 'cli', cwd: folder, timestamp: time, message: { role: 'user', content: text }, origin: { kind: 'human' } }));
  const answer = { type: 'assistant', uuid: `${sessionId}-r`, parentUuid: `${sessionId}-p${texts.length - 1}`, sessionId, entrypoint: 'cli', cwd: folder, timestamp: time, message: { id: 'msg_1', role: 'assistant', content: [{ type: 'text', text: reply }], stop_reason: 'end_turn' } };
  fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), [...lines, ...(reply === undefined ? [] : [answer])].map((line) => `${JSON.stringify(line)}\n`).join(''));
}

function helloRun(): RunRecord[] {
  return fs
    .readFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as RunRecord);
}

const exit: RunRecord = { dir: 'exit', line: {} };

function writeRun(instance: TestInstance, records: RunRecord[]): void {
  fs.writeFileSync(path.join(instance.claudeDir, 'fake-engine-run.jsonl'), records.map((record) => JSON.stringify(record)).join('\n') + '\n');
}

function withBefore(records: RunRecord[], added: RunRecord[]): RunRecord[] {
  const at = records.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
  return [...records.slice(0, at), ...added, ...records.slice(at)];
}

function askingRun(): RunRecord[] {
  const questions = [{ question: 'Which file?', header: 'File', options: [{ label: 'a.ts', description: 'The parser' }, { label: 'b.ts', description: 'The lexer' }], multiSelect: false }];
  return withBefore(helloRun(), [
    { dir: 'out', line: { type: 'control_request', request_id: 'q-1', request: { subtype: 'can_use_tool', tool_name: 'AskUserQuestion', input: { questions }, tool_use_id: 'toolu_q' } } },
    { dir: 'in', line: { type: 'control_response' } },
    { dir: 'hold', line: {} },
  ]);
}

const permission = (id: string, command: string): RunRecord[] => [
  { dir: 'out', line: { type: 'control_request', request_id: id, request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command }, tool_use_id: `toolu_${id}` } } },
  { dir: 'in', line: { type: 'control_response' } },
];

async function openPageButton(page: Page, name: string): Promise<void> {
  await page.getByTestId('page-buttons').getByRole('button', { name, exact: true }).click();
}

async function openDevices(page: Page): Promise<void> {
  await openPageButton(page, 'Devices');
  await expect(page.getByTestId('devices-page')).toBeVisible({ timeout: 15000 });
}

async function linkOn(page: Page): Promise<string> {
  await openDevices(page);
  await page.getByRole('switch', { name: 'Device link' }).click();
  const origin = page.getByTestId('device-origin');
  await expect(origin).toBeVisible({ timeout: 20000 });
  return (await origin.textContent()) ?? '';
}

const frameIn = (page: Page, index = 0): FrameLocator => page.locator('[data-testid="page"] [data-testid="remote-frame"]').nth(index).contentFrame();

const ownRow = (page: Page, sessionId: string): Locator => page.getByTestId('sidebar-list').locator(`[data-session="${sessionId}"]`);

const remoteError = (page: Page): Locator => page.getByTestId('remote-error').filter({ visible: true });

const peerRow = (page: Page, device: string, sessionId: string): Locator => ownRow(page, `peer:${device}:${sessionId}`);

function liveFrame(page: Page, origin: string, session: string): Frame {
  const found = page.frames().find((frame) => frame.url().startsWith(`${origin}/?`) && new URL(frame.url()).searchParams.get('session') === session);
  if (found === undefined) throw new Error(`No frame of ${session}`);
  return found;
}

async function shareSwitch(page: Page, share: string): Promise<void> {
  await openDevices(page);
  await page.getByTestId('device-card').filter({ hasText: 'travel-laptop' }).getByRole('button', { name: /^Sharing/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Sharing with travel-laptop' });
  await dialog.getByRole('switch', { name: `${share} for travel-laptop` }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
}

async function cardMenu(page: Page, entry: string): Promise<void> {
  await page.getByTestId('device-card').filter({ hasText: 'travel-laptop' }).getByRole('button', { name: 'More for travel-laptop' }).click();
  await page.getByRole('menuitem', { name: entry }).click();
}

const setting = (instance: TestInstance, key: 'grouping' | 'sessionSort' | 'sessionDevices' | 'chatWrap', value: unknown): Promise<void> => sendToServer(instance, { type: 'settings-change', key, value });

const sessionOrder = (page: Page): Promise<string[]> => page.getByTestId('sidebar-list').locator('[data-session]').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-session') ?? ''));

function watch(instance: TestInstance): { messages: ServerMessage[]; close(): void } {
  const origin = `127.0.0.1:${instance.port}`;
  const socket = new NodeSocket(`ws://${origin}/ws`, { headers: { Host: origin, Origin: `http://${origin}`, Cookie: `harness_token=${instance.token()}` } });
  const messages: ServerMessage[] = [];
  socket.on('message', (data) => messages.push(JSON.parse(String(data)) as ServerMessage));
  return { messages, close: () => socket.close() };
}

const narrowFrame = (page: Page, width: string): Promise<void> =>
  page
    .locator('[data-testid="page"] [data-testid="remote-frame"]')
    .first()
    .evaluate((frame, value) => {
      (frame as HTMLElement).style.width = value;
    }, width);

const engineGone = async (instance: TestInstance, sessionId: string): Promise<void> => expect.poll(async () => (await snapshotOf(instance)).engines[sessionId], { timeout: 20000 }).toBeUndefined();

test('two PCs pair over 127.0.0.1 and see and control the Sessions of each other', async () => {
  test.setTimeout(20 * 60_000);
  const a = await createTestInstance({ settings: { devices: { name: 'desk-pc' } } });
  const b = await createTestInstance({ settings: { devices: { name: 'travel-laptop' }, panelZoom: { sidebar: 90, rail: 90, main: 100 } } });
  const windows: HarnessWindow[] = [];
  const sentSettings: string[] = [];
  const apart = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-apart-'));
  try {
    const game = path.join(path.dirname(a.dataDir), 'demo-game');
    const outside = path.join(path.dirname(a.dataDir), 'outside');
    const notes = path.join(path.dirname(b.dataDir), 'demo-notes');
    for (const folder of [game, outside, notes]) fs.mkdirSync(folder);
    fs.writeFileSync(path.join(game, 'shot.png'), Buffer.from(onePixel, 'base64'));
    fs.writeFileSync(path.join(outside, 'secret.png'), Buffer.from(onePixel, 'base64'));
    fs.writeFileSync(path.join(notes, 'plan.png'), Buffer.from(onePixel, 'base64'));
    fs.writeFileSync(path.join(path.dirname(b.dataDir), 'loose.txt'), 'notes\n');
    fs.writeFileSync(path.join(a.dataDir, 'shared-folders.json'), JSON.stringify({ computer: 'desk-pc', folders: [{ name: 'D', path: path.dirname(a.dataDir) }] }));
    fs.writeFileSync(path.join(b.dataDir, 'mapped-drives.json'), JSON.stringify([{ letter: 'Q', target: '\\\\100.64.0.1\\D' }]));
    fs.writeFileSync(path.join(b.dataDir, 'tailnet-names.json'), JSON.stringify([{ host: '127.0.0.1', addresses: ['100.64.0.1'] }]));
    fs.writeFileSync(path.join(b.dataDir, 'shared-folders.json'), JSON.stringify({ computer: 'travel-laptop', folders: [{ name: 'notes', path: notes }] }));
    const gitA = (...args: string[]): string => execFileSync('git', args, { cwd: game, env: fixtureEnv(path.dirname(a.dataDir)), encoding: 'utf8', windowsHide: true });
    fs.writeFileSync(path.join(game, 'README.md'), '# Demo game\n');
    gitA('init', '-q', '-b', 'main');
    gitA('add', 'README.md', 'shot.png');
    gitA('commit', '-q', '-m', 'Start the game');
    fs.writeFileSync(path.join(game, 'menu.png'), Buffer.from(onePixel, 'base64'));
    gitA('add', 'menu.png');
    gitA('commit', '-q', '-m', 'Add the menu picture');
    gitA('branch', 'menu-work');
    fs.appendFileSync(path.join(game, 'README.md'), 'Save menu notes\n');
    fs.writeFileSync(path.join(game, 'notes.txt'), 'notes\n');
    writeSession(a, buildA, game, ['Fix the build'], '2026-10-01T10:00:00.000Z');
    writeSession(a, menuA, game, ['Add the save menu', `Use ${path.join(game, 'shot.png')} and ${path.join(outside, 'secret.png')}.`], '2026-10-02T10:00:00.000Z');
    writeSession(b, notesB, notes, ['Write the release notes'], '2026-10-03T10:00:00.000Z');
    writeRun(a, helloRun());
    writeRun(b, helloRun());
    a.build();
    b.build();
    const windowA = await launchWindow(a);
    windows.push(windowA);
    const windowB = await launchWindow(b);
    windows.push(windowB);
    const pageA = windowA.page;
    const pageB = windowB.page;
    pageB.on('websocket', (socket) =>
      socket.on('framesent', (event) => {
        const text = String(event.payload);
        if (text.includes('"settings-change"')) sentSettings.push(`${new Date().toISOString()} ${socket.url()} ${text.slice(0, 300)}`);
      }),
    );
    await pageA.waitForURL(`http://127.0.0.1:${a.port}/`);
    await pageB.waitForURL(`http://127.0.0.1:${b.port}/`);
    const originA = `http://127.0.0.1:${a.devicePort}`;

    await test.step('1: A shows a pairing code, B joins with the address of A, and each shows the other as paired and online', async () => {
      expect(await linkOn(pageA)).toBe(originA);
      await linkOn(pageB);
      await pageA.getByRole('button', { name: 'Code for a PC' }).click();
      const code = (await pageA.getByTestId('pairing-code').textContent()) ?? '';
      expect(code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
      await pageB.getByText('Join by address').click();
      await pageB.getByRole('textbox', { name: 'Address of the other PC' }).fill(originA);
      await pageB.getByRole('textbox', { name: 'Pairing code' }).fill(code);
      await pageB.getByRole('button', { name: 'Join', exact: true }).click();
      const cardOfA = pageB.getByTestId('device-card').filter({ hasText: 'desk-pc' });
      const cardOfB = pageA.getByTestId('device-card').filter({ hasText: 'travel-laptop' });
      await expect(cardOfA.getByTestId('device-online')).toHaveText('Online', { timeout: 20000 });
      await expect(cardOfB.getByTestId('device-online')).toHaveText('Online', { timeout: 20000 });
      await expect(cardOfA).toContainText('2 Sessions', { timeout: 15000 });
      await shot(windowA, '1-pair-a');
      await shot(windowB, '1-pair-b');
    });

    const idA = (await pageB.getByTestId('device-card').filter({ hasText: 'desk-pc' }).getAttribute('data-device')) ?? '';

    await test.step('2: the Sidebar of B shows the Sessions of A with the icon of A, groups and sorts them by Device, and hides them for This Device', async () => {
      await expect(peerRow(pageB, idA, buildA)).toBeVisible({ timeout: 20000 });
      await expect(peerRow(pageB, idA, menuA)).toBeVisible();
      await expect(peerRow(pageB, idA, buildA).getByRole('img', { name: 'desk-pc' })).toBeVisible();
      await expect(pageB.getByTestId('sidebar-list').getByRole('region', { name: 'demo-game' }).getByRole('img', { name: 'On desk-pc' })).toBeVisible();
      await shot(windowB, '2-sidebar-b');
      await setting(b, 'grouping', 'device');
      const groupOfA = pageB.getByTestId('sidebar-list').getByRole('region', { name: 'desk-pc' });
      await expect(groupOfA.locator('[data-session]')).toHaveCount(2, { timeout: 15000 });
      await expect(pageB.getByTestId('sidebar-list').getByRole('region', { name: 'travel-laptop' }).locator(`[data-session="${notesB}"]`)).toBeVisible();
      await shot(windowB, '2-by-device-b');
      await setting(b, 'grouping', 'none');
      await setting(b, 'sessionSort', { by: 'device', direction: 'asc' });
      await expect.poll(() => sessionOrder(pageB), { timeout: 15000 }).toEqual([notesB, expect.stringContaining(`peer:${idA}:`), expect.stringContaining(`peer:${idA}:`)]);
      await setting(b, 'sessionSort', { by: 'device', direction: 'desc' });
      await expect.poll(() => sessionOrder(pageB), { timeout: 15000 }).toEqual([expect.stringContaining(`peer:${idA}:`), expect.stringContaining(`peer:${idA}:`), notesB]);
      await setting(b, 'sessionDevices', 'this');
      await expect.poll(() => sessionOrder(pageB), { timeout: 15000 }).toEqual([notesB]);
      await setting(b, 'sessionDevices', 'all');
      await setting(b, 'sessionSort', { by: 'activity', direction: 'desc' });
      await setting(b, 'grouping', 'project');
      await expect(peerRow(pageB, idA, buildA)).toBeVisible({ timeout: 15000 });
    });

    await test.step('search: the Search page of B finds a Session of A with the icon of A', async () => {
      await pageB.getByRole('textbox', { name: 'Filter Sessions' }).fill('save menu');
      await pageB.keyboard.press('Control+Enter');
      const main = pageB.getByRole('searchbox', { name: 'Main box' });
      await expect(main).toHaveValue('save menu');
      await pageB.getByRole('textbox', { name: 'Filter Sessions' }).fill('');
      const row = pageB.locator(`[data-testid="search-result"][data-device="${idA}"]`);
      await expect(row).toBeVisible({ timeout: 20000 });
      await expect(row.getByTestId('result-name')).toContainText('save menu');
      await expect(pageB.getByTestId('device-line')).toHaveCount(0);
      await shot(windowB, '2-search-b');
    });

    await test.step('3: A shows a Session in a local Tab, B opens it in a remote Tab, and both show and answer the same live chat', async () => {
      writeRun(a, [...helloRun(), exit]);
      await ownRow(pageA, buildA).click();
      await expect(pageA.getByTestId('chat-column').getByText('Fix the build').first()).toBeVisible({ timeout: 15000 });
      const spy = watch(a);
      const before = (await snapshotOf(a)).tabs;
      await peerRow(pageB, idA, buildA).click();
      await expect(pageB.getByRole('tab', { selected: true }).getByTestId('tab-device')).toBeVisible({ timeout: 15000 });
      const frame = frameIn(pageB);
      await expect(frame.getByText('Fix the build').first()).toBeVisible({ timeout: 20000 });
      const after = (await snapshotOf(a)).tabs;
      expect({ tabs: after.tabs, active: after.active, layout: after.layout }).toEqual({ tabs: before.tabs, active: before.active, layout: before.layout });
      const boxB = frame.getByRole('textbox', { name: 'Prompt' });
      const boxA = pageA.getByRole('textbox', { name: 'Prompt' });
      await boxB.fill('Hello');
      await boxB.press('Enter');
      await expect(frame.getByTestId('reply')).toHaveText(['mpor'], { timeout: 20000 });
      await expect(pageA.getByTestId('reply')).toHaveText(['mpor'], { timeout: 15000 });
      await engineGone(a, buildA);
      await boxA.fill('Hello again');
      await boxA.press('Enter');
      await expect(frame.getByText('Hello again').first()).toBeVisible({ timeout: 15000 });
      await expect(frame.getByTestId('reply')).toHaveText(['mpor', 'mpor'], { timeout: 20000 });
      await engineGone(a, buildA);
      writeRun(a, [...withBefore(helloRun(), [...permission('p1', 'npm test'), ...permission('p2', 'npm run lint')]), exit]);
      await boxB.fill('Run the checks');
      await boxB.press('Enter');
      const cardA = pageA.getByRole('region', { name: 'Permission prompt' });
      const cardB = frame.getByRole('region', { name: 'Permission prompt' });
      await expect(cardA).toContainText('npm test', { timeout: 20000 });
      await expect(cardB).toContainText('npm test', { timeout: 20000 });
      await shot(windowB, '3-permission-b');
      await boxA.press('1');
      await expect(cardB).toContainText('npm run lint', { timeout: 15000 });
      await expect(cardB).not.toContainText('npm test');
      await boxB.press('1');
      await expect(cardA).toHaveCount(0, { timeout: 15000 });
      await expect(cardB).toHaveCount(0);
      await expect(frame.getByTestId('reply')).toHaveText(['mpor', 'mpor', 'mpor'], { timeout: 20000 });
      await expect(pageA.getByTestId('reply')).toHaveText(['mpor', 'mpor', 'mpor'], { timeout: 15000 });
      const last = (await snapshotOf(a)).tabs;
      expect({ tabs: last.tabs.map((tab) => tab.id), active: last.active }).toEqual({ tabs: before.tabs.map((tab) => tab.id), active: before.active });
      spy.close();
      expect(spy.messages.filter((message) => message.type === 'window-front')).toEqual([]);
      await shot(windowB, '3-remote-session-b');
      await shot(windowA, '3-same-session-a');
      const railShown = await frame.getByTestId('rail').count();
      const railButton = pageB.getByRole('button', { name: /Session rail$/ }).first();
      await railButton.click();
      await expect(frame.getByTestId('rail'), 'the rail button of B works for the Session of A').toHaveCount(1 - railShown);
      await railButton.click();
      await expect(frame.getByTestId('rail')).toHaveCount(railShown);
      writeRun(a, helloRun());
    });

    await test.step('4: the + of a Project of A and the menu of a Session of A open a New Session form that runs on A in that folder, the Session starts on A and its Tab shows it, a Terminal runs on A too, and with no Control the form says why', async () => {
      const tools = path.join(path.dirname(a.dataDir), 'demo-tools');
      fs.mkdirSync(tools);
      writeSession(a, toolsA, tools, ['Check the tools'], '2026-09-01T10:00:00.000Z');
      const groupOf = (page: Page, name: string): Locator => page.getByTestId('sidebar-list').getByRole('region', { name });
      await expect(peerRow(pageB, idA, toolsA)).toBeVisible({ timeout: 20000 });
      await groupOf(pageB, 'demo-tools').getByRole('button', { name: 'New Session on desk-pc' }).click();
      const runsOn = pageB.getByRole('group', { name: 'Runs on' });
      const place = pageB.getByTestId('folder-path');
      await expect(runsOn.getByRole('button', { name: 'desk-pc' })).toHaveAttribute('aria-pressed', 'true', { timeout: 15000 });
      await expect(place).toHaveText(tools, { timeout: 15000 });
      const modelChip = pageB.getByTestId('prompt-row').getByRole('button', { name: /^Model: / });
      await expect(modelChip).toBeVisible({ timeout: 20000 });
      await shot(windowB, '4-new-session-b');
      const box = pageB.getByRole('textbox', { name: 'Prompt' });
      await box.fill('Hello');
      await box.press('Enter');
      await expect(frameIn(pageB).getByTestId('reply')).toHaveText('mpor', { timeout: 20000 });
      await expect(runsOn).toHaveCount(0);
      await expect(groupOf(pageA, 'demo-tools').locator('[data-session]')).toHaveCount(2, { timeout: 15000 });
      expect((await snapshotOf(b)).sessions.some((session) => session.folder === tools)).toBe(false);
      await shot(windowB, '4-followed-b');
      const newOnA = async (): Promise<void> => {
        await peerRow(pageB, idA, menuA).click({ button: 'right' });
        await pageB.getByRole('menu', { name: 'Session menu' }).getByRole('menuitem', { name: 'Open in', exact: true }).click();
        await pageB.getByRole('menuitem', { name: 'New Session on desk-pc' }).click();
        await expect(place).toHaveText(game, { timeout: 15000 });
      };
      await newOnA();
      await pageB.getByRole('group', { name: 'New Session kind' }).getByRole('button', { name: 'Terminal' }).click();
      await shot(windowB, '4-terminal-form-b');
      await pageB.getByRole('button', { name: 'Run', exact: true }).click();
      await expect(frameIn(pageB).locator('.xterm').first()).toBeVisible({ timeout: 20000 });
      await expect(pageB.getByTestId('remote-page-device')).toContainText('Terminal of desk-pc', { timeout: 15000 });
      await shot(windowB, '4-terminal-b');
      await newOnA();
      await shareSwitch(pageA, 'Control');
      await expect(pageB.getByRole('status').filter({ hasText: 'desk-pc does not share Control with this PC.' })).toBeVisible({ timeout: 20000 });
      await shot(windowB, '4-no-control-b');
      await shareSwitch(pageA, 'Control');
      await expect(pageB.getByRole('status').filter({ hasText: 'does not share Control' })).toHaveCount(0, { timeout: 20000 });
      await expect(place).toHaveText(game);
      await expect(modelChip).toBeVisible({ timeout: 20000 });
      await shot(windowB, '4-new-session-game-b');
    });

    await test.step('paths: when the form of B goes to A, the path of a picture becomes a network path and keeps its preview, a file in no shared folder stays with a line that says so, and the way back brings the local path', async () => {
      await sendToServer(b, { type: 'tab-new-session', newTab: true, folder: notes });
      const runsOn = pageB.getByRole('group', { name: 'Runs on' });
      const box = pageB.getByRole('textbox', { name: 'Prompt' });
      const loose = path.join(path.dirname(b.dataDir), 'loose.txt');
      const local = `Look at ${path.join(notes, 'plan.png')} and ${loose}`;
      const preview = pageB.getByTestId('prompt-box').getByRole('button', { name: 'Open plan.png' });
      await expect(pageB.getByTestId('folder-path')).toHaveText(notes, { timeout: 15000 });
      await box.fill(local);
      await expect(preview).toBeVisible({ timeout: 15000 });
      await runsOn.getByRole('button', { name: 'desk-pc' }).click();
      await expect(box).toHaveText(`Look at \\\\travel-laptop\\notes\\plan.png and ${loose}`, { timeout: 15000 });
      await expect(pageB.getByTestId('path-stays')).toHaveText('desk-pc cannot open loose.txt: no shared folder of travel-laptop holds it.Attach the file');
      await expect(preview).toBeVisible();
      await shot(windowB, '4-paths-b');
      await runsOn.getByRole('button', { name: 'travel-laptop' }).click();
      await expect(box).toHaveText(local, { timeout: 15000 });
      await expect(pageB.getByTestId('path-stays')).toHaveCount(0);
      await expect(preview).toBeVisible();
      await box.fill('');
    });

    await test.step('drive: a folder that B picks on a drive of A, mapped by the tailnet address of A, runs on A, in the same Tab, with the buttons of the PCs and an icon in each row of the list', async () => {
      const fresh = path.join(path.dirname(a.dataDir), 'fresh-idea');
      fs.mkdirSync(fresh);
      fs.writeFileSync(path.join(b.dataDir, 'dialog-stub.json'), JSON.stringify({ folder: 'Q:\\fresh-idea' }));
      await sendToServer(b, { type: 'tab-new-session', newTab: true, folder: notes });
      const runsOn = pageB.getByRole('group', { name: 'Runs on' });
      const place = pageB.getByTestId('folder-path');
      const list = pageB.getByRole('combobox', { name: 'Folder', exact: true });
      await expect(place).toHaveText(notes, { timeout: 15000 });
      const tabs = (await snapshotOf(b)).tabs;
      await pageB.getByRole('button', { name: 'Browse', exact: true }).click();
      await expect(runsOn.getByRole('button', { name: 'desk-pc' })).toHaveAttribute('aria-pressed', 'true', { timeout: 15000 });
      await expect(place).toHaveText(fresh);
      await expect(list.getByRole('img', { name: 'desk-pc' })).toBeVisible();
      await expect(pageB.getByText('This folder is gone.')).toHaveCount(0);
      const after = (await snapshotOf(b)).tabs;
      expect([after.active, after.tabs.map((tab) => tab.id)]).toEqual([tabs.active, tabs.tabs.map((tab) => tab.id)]);
      await shot(windowB, '4-drive-b');
      await list.click();
      const rows = pageB.getByRole('listbox', { name: 'Folder' }).getByRole('option');
      await expect(rows.first()).toBeVisible();
      expect(await rows.evaluateAll((items) => items.filter((item) => item.querySelector('[data-testid="device-icon"]') === null).map((item) => item.textContent))).toEqual([]);
      await shot(windowB, '4-drive-list-b');
      await pageB.keyboard.press('Escape');
      await runsOn.getByRole('button', { name: 'travel-laptop' }).click();
      await expect(place).toHaveText(notes, { timeout: 15000 });
      await pageB.getByRole('button', { name: 'Browse', exact: true }).click();
      await expect(place).toHaveText(fresh, { timeout: 15000 });
      const box = pageB.getByRole('textbox', { name: 'Prompt' });
      await box.fill('Hello');
      await box.press('Enter');
      await expect(frameIn(pageB).getByTestId('reply')).toHaveText('mpor', { timeout: 20000 });
      await expect.poll(async () => (await snapshotOf(a)).sessions.some((session) => session.folder === fresh), { timeout: 15000 }).toBe(true);
      expect((await snapshotOf(b)).sessions.some((session) => /fresh-idea/.test(session.folder ?? ''))).toBe(false);
      await shot(windowB, '4-drive-session-b');
      fs.rmSync(path.join(b.dataDir, 'dialog-stub.json'));
    });

    await test.step('5: in a remote Tab, a picture shows, also one outside the Projects, @ lists the files of the Project, and B answers a question card of A and stops the turn', async () => {
      writeRun(a, askingRun());
      await peerRow(pageB, idA, menuA).click();
      const frame = frameIn(pageB);
      await expect(frame.getByText('Add the save menu').first()).toBeVisible({ timeout: 20000 });
      await narrowFrame(pageB, '500px');
      await expect(frame.locator('html')).toHaveAttribute('data-layout', 'two');
      await expect(frame.getByTestId('phone-bar')).toHaveCount(0);
      await narrowFrame(pageB, '');
      await expect(frame.getByRole('button', { name: 'Open shot.png' })).toBeVisible({ timeout: 15000 });
      await expect(frame.getByRole('button', { name: 'Open secret.png' })).toBeVisible({ timeout: 15000 });
      const box = frame.getByRole('textbox', { name: 'Prompt' });
      await box.pressSequentially('@shot');
      await expect(frame.getByRole('listbox', { name: 'Files and folders' })).toContainText('shot.png', { timeout: 15000 });
      await shot(windowB, '5-paths-b');
      await box.press('Escape');
      await box.fill('Ask me.');
      await box.press('Enter');
      const card = frame.getByRole('region', { name: 'Question' });
      await expect(card).toContainText('Which file?', { timeout: 20000 });
      await box.press('1');
      await expect(card).toHaveCount(0);
      await expect.poll(() => fs.readFileSync(path.join(a.claudeDir, 'fake-engine-input.jsonl'), 'utf8').includes('"Which file?":"a.ts"'), { timeout: 15000 }).toBe(true);
      const stop = frame.getByRole('button', { name: 'Stop', exact: true });
      await expect(stop).toBeVisible({ timeout: 15000 });
      await stop.click();
      await expect.poll(() => fs.readFileSync(path.join(a.claudeDir, 'fake-engine-input.jsonl'), 'utf8').includes('"subtype":"interrupt"'), { timeout: 15000 }).toBe(true);
      await expect(stop).toHaveCount(0, { timeout: 20000 });
      writeRun(a, helloRun());
    });

    await test.step('files: in a remote Tab, a file outside the Projects of A shows its text, Open in Rider opens it on B through the drive of A, a file in no shared folder opens as a read-only copy, and a file in a place with keys stays closed', async () => {
      const stubDir = path.join(b.dataDir, 'stub-rider');
      const opened = path.join(stubDir, 'args.txt');
      fs.mkdirSync(stubDir);
      fs.writeFileSync(path.join(stubDir, 'stub.cs'), 'class Stub { static void Main(string[] args) { System.IO.File.WriteAllText(System.IO.Path.Combine(System.AppDomain.CurrentDomain.BaseDirectory, "args.txt"), string.Join("\\n", args)); } }');
      compileHelper(path.join(stubDir, 'stub.cs'), path.join(stubDir, 'rider64.exe'));
      await sendToServer(b, { type: 'settings-change', key: 'riderPath', value: path.join(stubDir, 'rider64.exe') });
      const [list, plan, keys] = [path.join(outside, 'list.md'), path.join(apart, 'plan.md'), path.join(a.claudeDir, 'keys.json')];
      for (const file of [list, plan, keys]) fs.writeFileSync(file, `Made-up text of ${path.basename(file)}\n`);
      writeSession(a, filesA, game, ['Name the files'], '2026-09-02T10:00:00.000Z', `See \`${list}\`, \`${plan}\`, and \`${keys}\`.`);
      await peerRow(pageB, idA, filesA).click();
      const frame = frameIn(pageB);
      const link = (file: string): Locator => frame.getByTestId('reply').getByRole('link', { name: file });
      await link(list).click({ timeout: 20000 });
      const view = frame.getByRole('dialog', { name: 'list.md' });
      await expect(view).toContainText('Made-up text of list.md', { timeout: 15000 });
      await expect(view.getByRole('button', { name: 'Open', exact: true })).toBeVisible();
      await shot(windowB, '5-file-b');
      await pageB.keyboard.press('Escape');
      await expect(view).toHaveCount(0);
      const inRider = async (file: string): Promise<string> => {
        fs.rmSync(opened, { force: true });
        await link(file).click({ button: 'right' });
        await expect(frame.getByRole('menuitem')).toHaveText(['Save file', 'Attach as context', 'Copy▸', 'Open in▸', 'Show in Explorer']);
        await frame.getByRole('menuitem', { name: 'Open in' }).hover();
        await frame.getByRole('menuitem', { name: 'Rider' }).click();
        await expect.poll(() => fs.existsSync(opened) && fs.readFileSync(opened, 'utf8') !== '', { timeout: 15000 }).toBe(true);
        return fs.readFileSync(opened, 'utf8');
      };
      expect(await inRider(list)).toBe('Q:\\outside\\list.md');
      const copy = await inRider(plan);
      expect(copy).toMatch(/\\harness-opened\\[0-9a-f]{16}\\plan\.md$/);
      expect([fs.readFileSync(copy, 'utf8'), fs.statSync(copy).mode & 0o200]).toEqual(['Made-up text of plan.md\n', 0]);
      await expect(frame.getByText('desk-pc does not share this folder with this PC, so this is a read-only copy.')).toBeVisible();
      await shot(windowB, '5-file-copy-b');
      await link(keys).click();
      await expect(frame.getByRole('dialog', { name: 'keys.json' })).toContainText('desk-pc keeps this file closed for other Devices', { timeout: 15000 });
      await shot(windowB, '5-file-closed-b');
      await pageB.keyboard.press('Escape');
    });

    await test.step('6: the Open button of the Device card shows the whole UI of A in a Tab of B, and the Git page of A opens alone with the icon of A', async () => {
      await openDevices(pageB);
      await pageB.getByTestId('device-card').filter({ hasText: 'desk-pc' }).getByRole('button', { name: 'Open', exact: true }).click();
      const frame = frameIn(pageB);
      await expect(frame.getByTestId('sidebar')).toBeVisible({ timeout: 20000 });
      await expect(frame.getByTestId('sidebar-list').locator(`[data-session="${buildA}"]`)).toBeVisible();
      await expect(frame.getByTestId('sidebar-list').locator('[data-session^="peer:"]')).toHaveCount(0);
      await shot(windowB, '6-whole-a-in-b');
      await frame.getByRole('button', { name: 'New Session', exact: true }).click();
      await expect(frame.getByRole('group', { name: 'Runs on' }).getByRole('button')).toHaveText(['desk-pc'], { timeout: 15000 });
      await shot(windowB, '6-new-session-in-a');
      await narrowFrame(pageB, '500px');
      await expect(frame.locator('html')).toHaveAttribute('data-layout', 'two');
      await expect(frame.getByTestId('phone-bar')).toHaveCount(0);
      await shot(windowB, '6-whole-a-narrow');
      await narrowFrame(pageB, '');
      await expect(frame.locator('html')).toHaveAttribute('data-layout', 'wide');
      await sendToServer(b, { type: 'open-remote', device: idA, view: 'page', page: 'git' });
      await expect(pageB.getByTestId('remote-page-device')).toContainText('of desk-pc', { timeout: 15000 });
      await expect(pageB.getByRole('tab', { selected: true }).getByTestId('tab-device')).toBeVisible();
      await expect(frameIn(pageB).getByTestId('page')).toBeVisible({ timeout: 20000 });
      await narrowFrame(pageB, '500px');
      await expect(frameIn(pageB).locator('html')).toHaveAttribute('data-layout', 'two');
      await expect(frameIn(pageB).getByTestId('phone-bar')).toHaveCount(0);
      await narrowFrame(pageB, '');
      await expect(frameIn(pageB).locator('html')).toHaveAttribute('data-layout', 'wide');
      await pageB.waitForTimeout(500);
      await shot(windowB, '6-git-page-of-a');
    });

    await test.step('own view: a change of the panels in a remote Tab changes B and not A, and with the switch off it changes A', async () => {
      const openA = async (): Promise<void> => {
        await openDevices(pageB);
        await pageB.getByTestId('device-card').filter({ hasText: 'desk-pc' }).getByRole('button', { name: 'Open', exact: true }).click();
      };
      const viewOfA = async (): Promise<string> => JSON.stringify([(await snapshotOf(a)).rail, fs.readFileSync(path.join(a.dataDir, 'settings.json'), 'utf8')]);
      const railOf = async (instance: TestInstance) => (await snapshotOf(instance)).rail;
      await openA();
      const frame = frameIn(pageB);
      const edge = frame.getByRole('separator', { name: 'Sidebar width' });
      await frame.getByTestId('sidebar-list').locator(`[data-session="${buildA}"]`).click();
      await expect(frame.getByRole('textbox', { name: 'Prompt' })).toBeVisible({ timeout: 20000 });
      if ((await frame.getByTestId('rail').count()) === 0) await frame.getByRole('button', { name: 'Show the Session rail' }).first().click();
      const fold = frame.getByTestId('rail').locator('[data-module="session-rail.context"] button.module-head');
      await expect(fold).toHaveAttribute('aria-expanded', 'true', { timeout: 15000 });
      const before = await viewOfA();
      const railB = await railOf(b);
      await edge.press('ArrowRight');
      await edge.press('ArrowRight');
      const wide = Number(await edge.getAttribute('aria-valuenow'));
      await expect.poll(async () => (await railOf(b)).sidebarWidth, { timeout: 15000 }).toBe(wide);
      await fold.click();
      await expect(fold).toHaveAttribute('aria-expanded', 'false');
      await expect.poll(async () => (await railOf(b)).collapsed, { timeout: 15000 }).toContain('session-rail.context');
      await expect.poll(async () => Number(await pageB.getByRole('separator', { name: 'Sidebar width' }).getAttribute('aria-valuenow')), { timeout: 15000 }).toBe(wide);
      expect(await viewOfA()).toBe(before);
      await shot(windowB, '6-own-view-b');
      await shot(windowA, '6-own-view-a');
      const own = pageB.getByRole('switch', { name: 'Own Panels and status line' });
      const openOwn = async (): Promise<void> => {
        await openPageButton(pageB, 'Settings');
        await pageB.getByTestId('page').getByRole('button', { name: 'Devices', exact: true }).click();
      };
      await openOwn();
      await own.click();
      await expect(own).not.toBeChecked();
      await pageB.waitForTimeout(500);
      await shot(windowB, '6-own-view-settings-b');
      await openA();
      await expect(fold).toHaveAttribute('aria-expanded', 'true', { timeout: 15000 });
      await edge.press('ArrowRight');
      await expect.poll(async () => (await railOf(a)).sidebarWidth, { timeout: 15000 }).toBeGreaterThan(0);
      expect((await railOf(b)).sidebarWidth).toBe(wide);
      await sendToServer(a, { type: 'rail', sidebarWidth: null });
      await sendToServer(b, { type: 'rail', sidebarWidth: railB.sidebarWidth, collapsed: railB.collapsed });
      await openOwn();
      await own.click();
      await expect(own).toBeChecked();
      await sendToServer(b, { type: 'open-remote', device: idA, view: 'page', page: 'git' });
      await expect(pageB.getByTestId('remote-page-device')).toContainText('of desk-pc', { timeout: 15000 });
    });

    await test.step('git: the Git page of A in a remote Tab of B opens the Repo, shows a picture of a commit and a diff, stages, commits, and changes the branch', async () => {
      const frame = frameIn(pageB);
      const gitPage = frame.getByTestId('git-page');
      const box = gitPage.getByLabel('Filter the repositories, or type the path of a folder');
      await box.fill(game);
      await box.press('Enter');
      const pictureCommit = gitPage.getByTestId('commit-row').filter({ hasText: 'Add the menu picture' });
      await expect(pictureCommit).toBeVisible({ timeout: 20000 });
      await pictureCommit.click();
      const header = gitPage.getByTestId('commit-files').getByRole('listitem', { name: 'menu.png' }).locator('[aria-expanded]');
      await expect(header).toBeVisible({ timeout: 15000 });
      if ((await header.getAttribute('aria-expanded')) === 'false') await header.click();
      await expect(gitPage.getByTestId('image-diff')).toContainText('1 × 1 px', { timeout: 15000 });
      await shot(windowB, 'git-picture-b');
      await gitPage.getByRole('region', { name: 'Git sidebar' }).getByText('Local Changes').click();
      const changes = gitPage.getByTestId('local-changes');
      await changes.getByRole('button', { name: 'File list settings' }).click();
      await frame.getByRole('menuitemcheckbox', { name: 'View as List' }).click();
      const listMode = async (instance: TestInstance): Promise<unknown> => ((await snapshotOf(instance)).settings.extensionSettings as Record<string, Record<string, unknown> | undefined>).git?.localChangesListMode;
      await expect.poll(() => listMode(b), { timeout: 15000 }).toBe('list');
      expect(await listMode(a)).toBeUndefined();
      const logsA = path.join(a.dataDir, 'logs');
      const refusals = fs.readdirSync(logsA).flatMap((file) => fs.readFileSync(path.join(logsA, file), 'utf8').split('\n')).filter((line) => line.includes('remote-refused') && line.includes('settings-change'));
      expect(refusals).toEqual([]);
      const row = (file: string): Locator => changes.getByTestId('unstaged-files').getByRole('listitem', { name: file, exact: true });
      await row('README.md').click();
      await expect(changes.getByTestId('diff-view').locator('[data-kind="+"]').filter({ hasText: 'Save menu notes' })).toBeVisible({ timeout: 15000 });
      await shot(windowB, 'git-diff-b');
      await row('notes.txt').dblclick();
      await expect.poll(() => gitA('diff', '--cached', '--name-only'), { timeout: 15000 }).toContain('notes.txt');
      await row('README.md').dblclick();
      await expect.poll(() => gitA('diff', '--cached', '--name-only'), { timeout: 15000 }).toContain('README.md');
      const subject = changes.getByLabel('Commit subject');
      await subject.fill('Add the notes');
      await subject.press('Control+Enter');
      await expect.poll(() => gitA('log', '-1', '--format=%s').trim(), { timeout: 15000 }).toBe('Add the notes');
      await expect(gitPage.getByRole('region', { name: 'Git sidebar' }).getByRole('button', { name: 'Local Changes', exact: true })).toBeVisible({ timeout: 15000 });
      const refs = gitPage.getByRole('tree', { name: 'Refs' });
      await refs
        .getByRole('treeitem')
        .filter({ has: frame.locator('span.flex-1', { hasText: /^menu-work$/ }) })
        .first()
        .dblclick();
      await expect.poll(() => gitA('branch', '--show-current').trim(), { timeout: 15000 }).toBe('menu-work');
      await shot(windowB, 'git-branch-b');
      await shareSwitch(pageA, 'Git');
      await expect(frame.getByText('desk-pc does not share Git with this Device.')).toHaveCount(1, { timeout: 15000 });
      await expect(frame.getByText(/has an error/)).toHaveCount(0);
      await shot(windowB, 'git-off-b');
      await shareSwitch(pageA, 'Git');
    });

    await test.step('7: Arrow Up in the Prompt box of B recalls a Prompt of A with the icon and the name of A, and not when Prompts from Devices is off', async () => {
      const box = pageB.getByRole('textbox', { name: 'Prompt' });
      const mark = pageB.getByTestId('device-mark');
      const recall = async (): Promise<boolean> => {
        await ownRow(pageB, notesB).click();
        await expect(box).toBeVisible({ timeout: 15000 });
        await box.fill('');
        for (let press = 0; press < 6; press++) {
          await box.press('ArrowUp');
          await pageB.waitForTimeout(300);
          if ((await mark.count()) > 0) return true;
        }
        return false;
      };
      await expect.poll(recall, { timeout: 30000, intervals: [1000] }).toBe(true);
      await expect(mark).toContainText('from desk-pc');
      expect(['Ask me.', 'Hello', 'Hello again', 'Run the checks']).toContain((await box.innerText()).trim());
      await shot(windowB, '7-arrow-up-b');
      await box.fill('');
      await openPageButton(pageB, 'Settings');
      await pageB.getByTestId('page').getByRole('button', { name: 'Devices', exact: true }).click();
      await pageB.getByRole('switch', { name: 'Arrow Up shows the Prompts of my other Devices' }).click();
      await expect(pageB.getByRole('switch', { name: 'Arrow Up shows the Prompts of my other Devices' })).not.toBeChecked();
      expect(await recall()).toBe(false);
      await box.fill('');
    });

    await test.step('copy: A copies the settings of B with a preview, and Undo puts them back', async () => {
      await setting(b, 'chatWrap', false);
      expect((await snapshotOf(a)).settings.chatWrap).toBe(true);
      await openDevices(pageA);
      await cardMenu(pageA, 'Copy settings from it…');
      const dialog = pageA.getByRole('dialog', { name: 'Copy settings from travel-laptop' });
      await expect(dialog.getByTestId('copy-settings-groups')).toBeVisible({ timeout: 20000 });
      await dialog.getByRole('button', { name: 'Show the changes of Chat view' }).click();
      await expect(dialog.getByRole('group', { name: 'Chat view' })).toContainText('Wrap text in a narrow chat');
      await expect(dialog.getByRole('button', { name: 'Copy', exact: true })).toBeDisabled();
      for (const group of ['Chat view', 'Zoom']) await dialog.getByRole('checkbox', { name: `Copy ${group}` }).click();
      await shot(windowA, 'copy-preview-a');
      await dialog.getByRole('button', { name: /^Copy \d/ }).click();
      await expect.poll(async () => (await snapshotOf(a)).settings.chatWrap, { timeout: 15000 }).toBe(false);
      await dialog.getByRole('button', { name: 'Undo the last copy' }).click();
      await expect.poll(async () => (await snapshotOf(a)).settings.chatWrap, { timeout: 15000 }).toBe(true);
      await expect(dialog.getByRole('status')).toHaveText(/^Undo put back 2 settings\./, { timeout: 15000 });
      await expect(dialog.getByTestId('copy-settings-groups')).toContainText('2 settings differ from travel-laptop', { timeout: 15000 });
      await shot(windowA, 'copy-undo-a');
      await dialog.getByRole('button', { name: 'Close' }).click();
    });

    await test.step('8: a share that A turns off leaves the remote window of B', async () => {
      await peerRow(pageB, idA, buildA).click();
      await expect(frameIn(pageB).getByRole('button', { name: 'Terminal', exact: true })).toBeVisible({ timeout: 20000 });
      await shareSwitch(pageA, 'Terminal');
      await expect(frameIn(pageB).getByText('Fix the build').first()).toBeVisible({ timeout: 20000 });
      await expect(frameIn(pageB).getByRole('button', { name: 'Terminal', exact: true })).toHaveCount(0, { timeout: 15000 });
      const refused = await liveFrame(pageB, originA, buildA).evaluate(
        (sessionId) =>
          new Promise<string>((resolve) => {
            const socket = new WebSocket(`ws://${location.host}/ws/probe`);
            socket.onopen = () => socket.send(JSON.stringify({ type: 'terminal-new', sessionId, cols: 80, rows: 24 }));
            socket.onmessage = (event) => {
              const message = JSON.parse(String(event.data)) as { type: string; kind?: string; text?: string };
              if (message.type !== 'remote-refused' || message.kind !== 'terminal-new') return;
              socket.close();
              resolve(message.text ?? '');
            };
            setTimeout(() => resolve('no answer'), 10000);
          }),
        buildA,
      );
      expect(refused).toBe('desk-pc does not share Terminal with this Device.');
      await shot(windowB, '8-terminal-off-b');
      await shareSwitch(pageA, 'Sessions');
      await expect(remoteError(pageB)).toContainText('desk-pc does not share its Sessions with travel-laptop. Turn on Sessions for travel-laptop on the Devices page of desk-pc.', { timeout: 15000 });
      await expect(peerRow(pageB, idA, buildA)).toHaveCount(0, { timeout: 15000 });
      await shot(windowB, '8-sessions-off-b');
      await shareSwitch(pageA, 'Sessions');
      await expect(peerRow(pageB, idA, buildA)).toBeVisible({ timeout: 20000 });
      await expect(frameIn(pageB).getByText('Fix the build').first()).toBeVisible({ timeout: 30000 });
    });

    await test.step('10: after a restart of the engine server of A, two remote Tabs of A in one window of B show their own Sessions again', async () => {
      await peerRow(pageB, idA, menuA).click({ modifiers: ['Control'] });
      const snapshot = await snapshotOf(b);
      await sendToServer(b, { type: 'tab-place', tab: snapshot.tabs.active, group: snapshot.tabs.layout?.id ?? '', side: 'right' });
      await peerRow(pageB, idA, buildA).click();
      await expect(pageB.locator('[data-testid="page"] [data-testid="remote-frame"]')).toHaveCount(2, { timeout: 15000 });
      await expect(frameIn(pageB, 0).getByText('Fix the build').first()).toBeVisible({ timeout: 20000 });
      await expect(frameIn(pageB, 1).getByText('Add the save menu').first()).toBeVisible({ timeout: 20000 });
      await reconnects(pageB, () => restart(loadConfig({ HARNESS_DATA_DIR: a.dataDir }), 'server'), 2, new URL(originA).host);
      await shot(windowB, '10-a-restarts-b');
      await expect(peerRow(pageB, idA, buildA).getByRole('img', { name: 'desk-pc' })).toBeVisible({ timeout: 90000 });
      await expect(frameIn(pageB, 0).getByTestId('reconnecting')).toHaveCount(0, { timeout: 60000 });
      await expect(frameIn(pageB, 1).getByTestId('reconnecting')).toHaveCount(0, { timeout: 60000 });
      await expect(frameIn(pageB, 0).getByText('Fix the build').first()).toBeVisible({ timeout: 20000 });
      await expect(frameIn(pageB, 1).getByText('Add the save menu').first()).toBeVisible({ timeout: 20000 });
      await expect(pageA.getByTestId('reconnecting')).toHaveCount(0, { timeout: 60000 });
      await expect(frameIn(pageB, 0).getByText('Add the save menu')).toHaveCount(0);
      await shot(windowB, '10-after-restart-b');
    });

    await test.step('9: A removes B, an open remote Tab of B ends at once, a remote Tab with no socket ends after its check, and a new ticket ask of B fails', async () => {
      await liveFrame(pageB, originA, buildA).evaluate(() => {
        const Base = WebSocket;
        window.WebSocket = class extends Base {
          constructor(url: string | URL) {
            super(String(url).replace('/ws/', '/ws/~'));
          }
        } as typeof WebSocket;
      });
      await shareSwitch(pageA, 'Terminal');
      await expect(frameIn(pageB, 0).getByTestId('reconnecting')).toBeVisible({ timeout: 15000 });
      await expect(frameIn(pageB, 1).getByText('Add the save menu').first()).toBeVisible({ timeout: 15000 });
      await pageB.waitForTimeout(5000);
      await expect(frameIn(pageB, 0).getByTestId('reconnecting')).toBeVisible();
      await openDevices(pageA);
      await cardMenu(pageA, 'Remove…');
      await pageA.getByRole('dialog', { name: 'Remove travel-laptop?' }).getByRole('button', { name: 'Remove' }).click();
      await expect(pageA.getByTestId('device-card').filter({ hasText: 'travel-laptop' })).toHaveCount(0, { timeout: 15000 });
      const errors = remoteError(pageB);
      await expect(errors).toHaveCount(2, { timeout: 20000 });
      await expect(errors.nth(0)).toContainText(/ended|does not trust this PC now/);
      await expect(errors.nth(1)).toContainText(/ended|does not trust this PC now/);
      await expect(peerRow(pageB, idA, buildA)).toHaveCount(0, { timeout: 15000 });
      await remoteError(pageB).first().getByRole('button', { name: 'Retry' }).click();
      const distrust = 'desk-pc does not trust this PC now. Pair the two again.';
      await expect(remoteError(pageB).first()).toContainText(distrust, { timeout: 15000 });
      await shot(windowB, '9-removed-b');
      await openDevices(pageB);
      await expect(pageB.getByTestId('device-card').filter({ hasText: 'desk-pc' })).toContainText(distrust, { timeout: 30000 });
      await shot(windowB, '9-devices-b');
    });

    await test.step('phone: A shows a QR code for a phone, and the phone page of A shows its two buttons', async () => {
      await openDevices(pageA);
      await pageA.getByRole('button', { name: 'Code for a phone' }).click();
      await expect(pageA.getByRole('img', { name: 'QR code for the phone' })).toBeVisible({ timeout: 15000 });
      const address = (await pageA.getByText(`${originA}/phone#`).textContent()) ?? '';
      expect(address).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/phone#[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
      await shot(windowA, 'phone-offer-a');
      await windowA.app.evaluate(async ({ BrowserWindow }, url) => {
        await BrowserWindow.getAllWindows()[0]?.webContents.loadURL(url);
      }, address);
      await expect(pageA.getByRole('link', { name: 'Get the app' })).toBeVisible({ timeout: 15000 });
      await expect(pageA.getByRole('link', { name: 'Open the app' })).toBeVisible();
      await expect(pageA.getByText('This PC has no app build yet.')).toBeVisible();
      await shot(windowA, 'phone-page-a');
    });
  } finally {
    fs.mkdirSync(shots, { recursive: true });
    fs.writeFileSync(path.join(shots, 'settings-sent.txt'), sentSettings.join('\n'));
    for (const [name, instance] of [['a', a], ['b', b]] as const) {
      const logs = path.join(instance.dataDir, 'logs');
      if (fs.existsSync(logs)) fs.cpSync(logs, path.join(shots, `logs-${name}`), { recursive: true, force: true });
    }
    for (const harness of windows.reverse()) await harness.close();
    b.dispose();
    a.dispose();
    fs.rmSync(apart, { recursive: true, force: true });
  }
});
