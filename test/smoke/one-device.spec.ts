import fs from 'node:fs';
import path from 'node:path';
import NodeSocket from 'ws';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import { createTestInstance, repo, type TestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const buildA = '0a000000-0000-4000-8000-000000000001';
const menuA = '0a000000-0000-4000-8000-000000000002';
const plainA = '0a000000-0000-4000-8000-000000000003';
const notesB = '0b000000-0000-4000-8000-000000000001';

function writeSession(instance: TestInstance, sessionId: string, folder: string, text: string, time: string): void {
  const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(project, { recursive: true });
  const line = { type: 'user', uuid: `${sessionId}-p0`, parentUuid: null, sessionId, entrypoint: 'cli', cwd: folder, timestamp: time, message: { role: 'user', content: text }, origin: { kind: 'human' } };
  fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), `${JSON.stringify(line)}\n`);
}

function endTurn(instance: TestInstance, sessionId: string, folder: string, text: string): void {
  const file = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`);
  const line = { type: 'assistant', uuid: `${sessionId}-r0`, parentUuid: `${sessionId}-p0`, sessionId, entrypoint: 'cli', cwd: folder, timestamp: new Date().toISOString(), message: { id: `msg-${sessionId}`, role: 'assistant', model: 'claude-haiku-4-5', content: [{ type: 'text', text }], stop_reason: 'end_turn' } };
  fs.appendFileSync(file, `${JSON.stringify(line)}\n`);
}

const fakeBin = { HARNESS_RECYCLE_BIN_HELPER: path.join(repo, 'tools', 'fake-recycle-bin.ts'), HARNESS_TEST_ADMIN: 'serve' };

function writeToolRun(instance: TestInstance, calls: ReadonlyArray<{ id: string; tool: string; input: Record<string, unknown> }>): void {
  const lines = fs.readFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), 'utf8').split('\n').filter((line) => line.trim() !== '');
  const at = lines.findIndex((line) => line.includes('"type":"stream_event"'));
  const asked = calls.flatMap(({ id, tool, input }) => [
    { dir: 'out', line: { type: 'control_request', request_id: id, request: { subtype: 'mcp_message', server_name: 'harness', message: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: input } } } } },
    { dir: 'in', line: { type: 'control_response' } },
  ]);
  fs.writeFileSync(path.join(instance.claudeDir, 'fake-engine-run.jsonl'), `${[...lines.slice(0, at), ...asked.map((record) => JSON.stringify(record)), ...lines.slice(at)].join('\n')}\n`);
}

function toolAnswer(instance: TestInstance, id: string): string {
  const file = path.join(instance.claudeDir, 'fake-engine-input.jsonl');
  return fs.existsSync(file) ? (fs.readFileSync(file, 'utf8').split('\n').find((line) => line.includes('"type":"control_response"') && line.includes(`"request_id":"${id}"`)) ?? '') : '';
}

const row = (page: Page, key: string): Locator => page.getByTestId('sidebar-list').locator(`[data-session="${key}"]`);

async function linkOn(page: Page): Promise<string> {
  await page.getByTestId('page-buttons').getByRole('button', { name: 'Devices', exact: true }).click();
  await page.getByRole('switch', { name: 'Device link' }).click();
  const origin = page.getByTestId('device-origin');
  await expect(origin).toBeVisible({ timeout: 20000 });
  return (await origin.textContent()) ?? '';
}

function windowOf(instance: TestInstance): { messages: ServerMessage[]; send(message: ClientMessage): void; peer(device: string, message: ClientMessage): void; fromPeer(): ServerMessage[]; close(): void } {
  const origin = `127.0.0.1:${instance.port}`;
  const socket = new NodeSocket(`ws://${origin}/ws`, { headers: { Host: origin, Origin: `http://${origin}`, Cookie: `harness_token=${instance.token()}` } });
  const messages: ServerMessage[] = [];
  const ready = new Promise<void>((resolve) => socket.once('open', () => resolve()));
  socket.on('message', (data) => messages.push(JSON.parse(String(data)) as ServerMessage));
  const send = (message: ClientMessage): void => void ready.then(() => socket.send(JSON.stringify(message)));
  return {
    messages,
    send,
    peer: (device, message) => send({ type: 'peer-send', device, message }),
    fromPeer: () => messages.flatMap((message) => (message.type === 'peer-message' ? [message.message] : [])),
    close: () => socket.close(),
  };
}

test('two PCs work as one', async () => {
  test.setTimeout(15 * 60_000);
  const a = await createTestInstance({ settings: { devices: { name: 'desk-pc' } } });
  const b = await createTestInstance({ settings: { devices: { name: 'travel-laptop' } } });
  const windows: HarnessWindow[] = [];
  const socketB: { current: ReturnType<typeof windowOf> | null } = { current: null };
  try {
    const game = path.join(path.dirname(a.dataDir), 'demo-game');
    const notes = path.join(path.dirname(b.dataDir), 'demo-notes');
    for (const folder of [game, notes]) fs.mkdirSync(folder);
    writeSession(a, buildA, game, 'Fix the build', '2026-10-01T10:00:00.000Z');
    writeSession(a, menuA, game, 'Add the save menu', '2026-10-02T10:00:00.000Z');
    writeSession(b, notesB, notes, 'Write the release notes', '2026-10-03T10:00:00.000Z');
    a.build();
    b.build();
    const windowA = await launchWindow(a, fakeBin);
    windows.push(windowA);
    const windowB = await launchWindow(b, fakeBin);
    windows.push(windowB);
    const pageA = windowA.page;
    const pageB = windowB.page;
    await pageA.waitForURL(`http://127.0.0.1:${a.port}/`);
    await pageB.waitForURL(`http://127.0.0.1:${b.port}/`);
    const originA = await linkOn(pageA);
    await linkOn(pageB);
    await pageA.getByRole('button', { name: 'Code for a PC' }).click();
    const code = (await pageA.getByTestId('pairing-code').textContent()) ?? '';
    await pageB.getByText('Join by address').click();
    await pageB.getByRole('textbox', { name: 'Address of the other PC' }).fill(originA);
    await pageB.getByRole('textbox', { name: 'Pairing code' }).fill(code);
    await pageB.getByRole('button', { name: 'Join', exact: true }).click();
    const cardOfA = pageB.getByTestId('device-card').filter({ hasText: 'desk-pc' });
    await expect(cardOfA.getByTestId('device-online')).toHaveText('Online', { timeout: 20000 });
    const idA = (await cardOfA.getAttribute('data-device')) ?? '';
    const onB = (sessionId: string): Locator => row(pageB, `peer:${idA}:${sessionId}`);
    await expect(onB(buildA)).toBeVisible({ timeout: 20000 });

    await test.step('a command of B reaches A over the channel: a rename shows in both Sidebars, a pin comes back with the list, and a watch gives the data of A', async () => {
      const client = windowOf(b);
      socketB.current = client;
      client.peer(idA, { type: 'session-rename', sessionId: buildA, name: 'Fix the slow build' });
      await expect.poll(() => client.fromPeer(), { timeout: 20000 }).toContainEqual({ type: 'session-rename-result', sessionId: buildA, error: null });
      await expect(row(pageA, buildA)).toContainText('Fix the slow build', { timeout: 15000 });
      await expect(onB(buildA)).toContainText('Fix the slow build', { timeout: 15000 });
      client.peer(idA, { type: 'set-mark', target: { session: buildA }, mark: 'pinned', on: true });
      const marks = (): unknown => client.messages.findLast((message) => message.type === 'peer-sessions')?.sessions.find((session) => session.sessionId === buildA)?.marks;
      await expect.poll(marks, { timeout: 10000 }).toEqual({ pinned: true });
      client.peer(idA, { type: 'ext-watch', watch: 1, extension: 'inbox', data: 'unread' });
      await expect.poll(() => client.fromPeer(), { timeout: 20000 }).toContainEqual({ type: 'ext-data', watch: 1, value: expect.any(Number) });
      client.peer(idA, { type: 'open-session', sessionId: buildA });
      await expect.poll(() => client.fromPeer(), { timeout: 10000 }).toContainEqual(expect.objectContaining({ type: 'remote-refused', kind: 'open-session', text: 'This works only on desk-pc itself.' }));
      expect(client.messages.filter((message) => message.type === 'peer-channel')).toEqual([{ type: 'peer-channel', device: idA, state: 'on', error: null }]);
      expect([...new Set(client.fromPeer().map((message) => message.type))].filter((type) => type === 'snapshot' || type === 'chat')).toEqual([]);
    });

    await test.step('the Inbox of B shows an unread event of A with the icon of A, the button counts it, and Mark as read changes A', async () => {
      endTurn(a, menuA, game, 'The menu has three slots.');
      const inboxOf = (page: Page): Locator => page.getByTestId('page-buttons').getByRole('button', { name: /^Inbox/ });
      const eventOn = (page: Page): Locator => page.getByRole('list', { name: 'Events' }).getByTestId('inbox-row').filter({ hasText: 'The menu has three slots.' });
      await expect(inboxOf(pageB)).toContainText('1', { timeout: 20000 });
      await inboxOf(pageB).click();
      await inboxOf(pageA).click();
      await expect(eventOn(pageB).getByTestId('device-badge')).toBeVisible({ timeout: 20000 });
      await expect(eventOn(pageA).getByTestId('device-badge')).toHaveCount(0);
      for (const page of [pageA, pageB]) await expect(eventOn(page)).toHaveAttribute('data-unread', 'true');
      await eventOn(pageB).hover();
      await eventOn(pageB).getByRole('button', { name: 'Mark as read' }).click();
      for (const page of [pageA, pageB]) await expect(eventOn(page)).toHaveAttribute('data-unread', 'false', { timeout: 15000 });
      await expect(inboxOf(pageB)).not.toContainText('1');
    });

    await test.step('the status line of B keeps its place in a split view when the focus goes to a Session of A and back, it shows the values of the active Session, and the text that you type while the frame loads goes into its Prompt box', async () => {
      const line = pageB.getByTestId('status-line');
      const session = line.getByRole('region', { name: 'Session', exact: true });
      const frame = pageB.frameLocator('[data-testid="remote-frame"]:visible');
      const box = frame.getByRole('textbox', { name: 'Prompt', exact: true });
      await pageB.reload();
      await onB(buildA).click();
      await pageB.keyboard.type('Look at the cache');
      await expect(box).toHaveText('Look at the cache', { timeout: 20000 });
      await row(pageB, notesB).click({ modifiers: ['Control'] });
      await pageB.getByRole('tab', { selected: true }).click({ button: 'right' });
      await pageB.getByRole('menu').locator('[data-item="tab-split"]').hover();
      await pageB.getByRole('menuitem', { name: 'Split right' }).click();
      const own = pageB.getByRole('textbox', { name: 'Prompt', exact: true });
      await own.click();
      await expect(session).toContainText('Write the release notes', { timeout: 15000 });
      const place = await line.boundingBox();
      await box.click();
      await expect(session).toContainText('Fix the slow build', { timeout: 15000 });
      expect(await line.boundingBox()).toEqual(place);
      await expect(frame.getByTestId('status-line')).toHaveCount(0);
      await own.click();
      await expect(session).toContainText('Write the release notes', { timeout: 15000 });
      expect(await line.boundingBox()).toEqual(place);
    });

    await test.step('the menu of a Session of A in the Sidebar of B pins it, renames it, and deletes it with the dialog, and both Sidebars follow', async () => {
      const menu = pageB.getByRole('menu', { name: 'Session menu' });
      const pick = async (item: string): Promise<void> => {
        await onB(menuA).click({ button: 'right' });
        await menu.locator(`[data-item="${item}"]`).click();
      };
      const pinned = (page: Page, key: string): Locator => page.getByRole('region', { name: 'Pinned' }).locator(`[data-session="${key}"]`);
      await pick('pin');
      await expect(pinned(pageB, `peer:${idA}:${menuA}`)).toBeVisible({ timeout: 2000 });
      await expect(pinned(pageA, menuA)).toBeVisible({ timeout: 15000 });
      await pick('rename');
      await pageB.keyboard.type('Build the save menu');
      await pageB.keyboard.press('Enter');
      await expect(onB(menuA)).toContainText('Build the save menu', { timeout: 2000 });
      await expect(row(pageA, menuA)).toContainText('Build the save menu', { timeout: 15000 });
      await pick('delete');
      const dialog = pageB.getByRole('dialog', { name: 'Delete' });
      await expect(dialog.getByRole('heading')).toContainText('to the Recycle Bin of desk-pc?', { timeout: 15000 });
      await dialog.getByRole('button', { name: 'Delete' }).click();
      await expect(onB(menuA)).toHaveCount(0, { timeout: 15000 });
      await expect(row(pageA, menuA)).toHaveCount(0, { timeout: 15000 });
    });

    await test.step('an agent of B runs a command with administrator rights on A only while Admin mode is on in both Sessions, and the log of A names who asked', async () => {
      const onA = windowOf(a);
      const client = socketB.current as ReturnType<typeof windowOf>;
      const stateOf = (from: typeof client, sessionId: string): string | undefined => from.messages.findLast((message) => message.type === 'admin-mode')?.sessions[sessionId]?.state;
      writeSession(a, plainA, game, 'Draw the map', '2026-10-04T10:00:00.000Z');
      await expect(onB(plainA)).toBeVisible({ timeout: 20000 });
      fs.writeFileSync(path.join(b.claudeDir, '.claude.json'), JSON.stringify({ projects: { [notes.replaceAll('\\', '/')]: { hasTrustDialogAccepted: true } } }));
      const step = { command: 'Write-Output ("made" + "-up step")', reason: 'A made-up step.', timeoutSeconds: 60 };
      writeToolRun(b, [{ id: 'off', tool: 'run_as_admin', input: { ...step, sessionId: plainA } }, { id: 'on', tool: 'run_as_admin', input: { ...step, sessionId: buildA } }]);
      onA.send({ type: 'admin-mode', sessionId: buildA, on: true });
      client.send({ type: 'admin-mode', sessionId: notesB, on: true });
      await expect.poll(() => [stateOf(onA, buildA), stateOf(client, notesB)], { timeout: 30000 }).toEqual(['on', 'on']);
      client.send({ type: 'session-send', id: 1, sessionId: notesB, text: 'Do the step on the other PC' });
      await expect.poll(() => toolAnswer(b, 'on'), { timeout: 60000 }).toContain('made-up step');
      expect(toolAnswer(b, 'on')).toContain('Exit code 0');
      expect(toolAnswer(b, 'on')).toContain('(This command ran on desk-pc.)');
      expect(toolAnswer(b, 'off')).toContain('no command runs there');
      expect(toolAnswer(b, 'off')).toContain(buildA);
      const logs = path.join(a.dataDir, 'logs');
      const log = fs.readdirSync(logs).filter((name) => name.startsWith('admin-')).map((name) => fs.readFileSync(path.join(logs, name), 'utf8')).join('');
      expect(log).toMatch(/Asked by the agent of the Session "[^"]+" \([0-9a-f-]+\) on travel-laptop/);
      expect(log.match(/powershell> /g)).toHaveLength(1);
      onA.close();
    });

    await test.step('a new Prompt template on A shows on B next to the own templates of B, also after B was off, and a change of the view stays on A', async () => {
      const saved = (instance: TestInstance): Record<string, unknown> => JSON.parse(fs.readFileSync(path.join(instance.dataDir, 'settings.json'), 'utf8')) as Record<string, unknown>;
      const names = (instance: TestInstance): string[] => ((saved(instance).promptTemplates ?? []) as Array<{ name: string }>).map((item) => item.name);
      const templates = async (page: Page): Promise<Locator> => {
        await page.getByTestId('top-module').getByRole('button', { name: 'Settings' }).click();
        await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Prompt templates', exact: true }).click();
        return page.getByRole('textbox', { name: 'Template name' });
      };
      const add = async (page: Page, name: string): Promise<void> => {
        await page.getByRole('button', { name: 'Add template' }).click();
        await page.getByRole('textbox', { name: 'Template name' }).last().fill(name);
        await page.getByRole('textbox', { name: 'Template text' }).last().fill(`Do the ${name}`);
      };
      const onB = await templates(pageB);
      await templates(pageA);
      await expect(pageA.getByTestId('sync-mark')).toHaveCount(1);
      await add(pageA, 'review');
      await expect(onB).toHaveCount(2, { timeout: 15000 });
      await expect(onB.last()).toHaveValue('review');
      socketB.current?.close();
      await windows.pop()?.close();
      await add(pageA, 'release');
      await pageA.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Visuals', exact: true }).click();
      await pageA.getByRole('radio', { name: /Classic/ }).click();
      await expect.poll(() => saved(a).tabDesign).toBe('classic');
      const again = await launchWindow(b, fakeBin);
      windows.push(again);
      await expect.poll(() => names(b), { timeout: 30000 }).toEqual(['micro-manage', 'review', 'release']);
      expect(saved(b).tabDesign).toBeUndefined();
    });
  } finally {
    socketB.current?.close();
    for (const harness of windows.reverse()) await harness.close();
    a.dispose();
    b.dispose();
  }
});
