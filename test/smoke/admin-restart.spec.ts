import fs from 'node:fs';
import path from 'node:path';
import NodeSocket from 'ws';
import { expect, test } from '@playwright/test';
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import { loadConfig } from '@harness/protocol/config';
import type { AdminView } from '@harness/protocol/sessions';
import { restart } from '../../tools/restart.ts';
import { createTestInstance, repo, type TestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const build = '0a000000-0000-4000-8000-000000000001';

function writeSession(instance: TestInstance, folder: string): void {
  const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(project, { recursive: true });
  const line = { type: 'user', uuid: `${build}-p0`, parentUuid: null, sessionId: build, entrypoint: 'cli', cwd: folder, timestamp: '2026-10-01T10:00:00.000Z', message: { role: 'user', content: 'Fix the build' }, origin: { kind: 'human' } };
  fs.writeFileSync(path.join(project, `${build}.jsonl`), `${JSON.stringify(line)}\n`);
  fs.writeFileSync(path.join(instance.claudeDir, '.claude.json'), JSON.stringify({ projects: { [folder.replaceAll('\\', '/')]: { hasTrustDialogAccepted: true } } }));
}

function writeToolRun(instance: TestInstance, commands: string[]): void {
  const lines = fs.readFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), 'utf8').split('\n').filter((line) => line.trim() !== '');
  const at = lines.findIndex((line) => line.includes('"type":"stream_event"'));
  const calls = commands.flatMap((command, index) => [
    { dir: 'out', line: { type: 'control_request', request_id: `step-${index}`, request: { subtype: 'mcp_message', server_name: 'harness', message: { jsonrpc: '2.0', id: index + 1, method: 'tools/call', params: { name: 'run_as_admin', arguments: { command, reason: 'A made-up step.', timeoutSeconds: 120 } } } } } },
    { dir: 'in', line: { type: 'control_response' } },
  ]);
  fs.writeFileSync(path.join(instance.claudeDir, 'fake-engine-run.jsonl'), `${[...lines.slice(0, at), ...calls.map((record) => JSON.stringify(record)), ...lines.slice(at)].join('\n')}\n`);
}

const engineInput = (instance: TestInstance): string => {
  const file = path.join(instance.claudeDir, 'fake-engine-input.jsonl');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
};

const logOf = (instance: TestInstance): string => {
  const logs = path.join(instance.dataDir, 'logs');
  return fs.readdirSync(logs).filter((name) => name.startsWith('admin-')).map((name) => fs.readFileSync(path.join(logs, name), 'utf8')).join('');
};

const keyFile = (instance: TestInstance): { key: string; host: number } => JSON.parse(fs.readFileSync(path.join(instance.dataDir, 'admin.json'), 'utf8')) as { key: string; host: number };

async function windowOf(instance: TestInstance): Promise<{ admin(): Record<string, AdminView>; send(message: ClientMessage): void; close(): void }> {
  const origin = `127.0.0.1:${instance.port}`;
  const socket = new NodeSocket(`ws://${origin}/ws`, { headers: { Host: origin, Origin: `http://${origin}`, Cookie: `harness_token=${instance.token()}` } });
  let views: Record<string, AdminView> = {};
  await new Promise<void>((resolve, reject) => {
    socket.once('error', reject);
    socket.on('message', (data) => {
      const message = JSON.parse(String(data)) as ServerMessage;
      if (message.type === 'admin-mode') views = message.sessions;
      if (message.type !== 'snapshot') return;
      views = message.adminMode ?? {};
      resolve();
    });
  });
  return { admin: () => views, send: (message) => socket.send(JSON.stringify(message)), close: () => socket.close() };
}

test('a Full restart keeps the administrator rights of a Session: its command goes on, its result reaches the agent, and the next command runs with no new question', async () => {
  test.setTimeout(6 * 60_000);
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  let client: Awaited<ReturnType<typeof windowOf>> | undefined;
  try {
    const game = path.join(path.dirname(instance.dataDir), 'demo-game');
    fs.mkdirSync(game);
    writeSession(instance, game);
    writeToolRun(instance, ["while (-not (Test-Path 'go.txt')) { Start-Sleep -Milliseconds 200 }\n'made' + '-up step'", "'next' + ' step'"]);
    instance.build();
    harness = await launchWindow(instance, { HARNESS_TEST_ADMIN: 'serve' });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByTestId('sidebar-list').locator(`[data-session="${build}"]`).click();
    await expect(page.getByTestId('chat-scroll').getByText('Fix the build')).toBeVisible({ timeout: 20000 });
    const shield = page.getByTestId('admin-toggle').filter({ visible: true });
    await shield.click();
    await expect(shield).toHaveAttribute('data-state', 'on', { timeout: 30000 });
    const before = keyFile(instance);
    const box = page.getByRole('textbox', { name: 'Prompt', exact: true });
    await box.fill('Do the made-up step');
    await box.press('Enter');
    await expect.poll(() => logOf(instance), { timeout: 30000 }).toContain('powershell> while');
    const rights = page.getByTestId('admin-shield');
    await expect(rights).toHaveText('1');
    await rights.click();
    await expect(page.getByTestId('admin-row')).toContainText('while (-not');
    await page.waitForTimeout(350);
    await rights.click();

    expect(await restart(loadConfig({ ...process.env, ...instance.env }), 'all')).toContain('A Full restart waits');
    const bar = page.getByTestId('shutdown-bar');
    await expect(bar.getByTitle('Open the Session')).toBeVisible();
    await bar.getByRole('button', { name: 'Restart now' }).click();
    harness = undefined;

    await expect.poll(() => keyFile(instance).host, { timeout: 60000 }).not.toBe(before.host);
    expect(keyFile(instance).key).not.toBe(before.key);
    await expect(async () => {
      client = await windowOf(instance);
    }).toPass({ timeout: 30000 });
    await expect.poll(() => client?.admin()[build], { timeout: 30000 }).toMatchObject({ state: 'on', last: { command: expect.stringContaining('while'), ended: null } });
    fs.writeFileSync(path.join(game, 'go.txt'), '');
    await expect.poll(() => client?.admin()[build]?.last?.ended ?? null, { timeout: 30000 }).not.toBeNull();
    expect(logOf(instance)).toContain('exit code 0');

    await expect.poll(() => engineInput(instance), { timeout: 60000 }).toMatch(/so it did not run a second time[^\n]*made-up step/);
    await expect.poll(() => engineInput(instance), { timeout: 60000 }).toContain('next step');
    expect(logOf(instance).match(/exit code 0/g)).toHaveLength(2);
    expect(logOf(instance).match(/The helper with administrator rights starts/g)).toHaveLength(1);
    client?.send({ type: 'admin-mode', sessionId: null, on: false });
    await expect.poll(() => fs.existsSync(path.join(instance.dataDir, 'admin.json')), { timeout: 15000 }).toBe(false);
  } finally {
    client?.close();
    if (harness !== undefined) await harness.close();
    else await instance.quit();
    instance.dispose();
  }
});
