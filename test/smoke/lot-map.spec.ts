import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessionId = '5e551011-0000-4000-8000-000000000301';

test('the Map rail part shows the stations and the feed of a Session, and a new transcript line adds a row', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const folder = path.join(path.dirname(instance.dataDir), 'map-project');
    fs.mkdirSync(folder);
    const start = Date.now() - 120_000;
    let second = 0;
    const base = (agentId?: string) => ({ sessionId, cwd: folder, entrypoint: 'cli', timestamp: new Date(start + 1000 * second++).toISOString(), ...(agentId === undefined ? {} : { agentId, isSidechain: true }) });
    const usage = { input_tokens: 20, cache_read_input_tokens: 61000, cache_creation_input_tokens: 400, output_tokens: 300 };
    const prompt = (uuid: string, text: string) => ({ ...base(), type: 'user', uuid, message: { role: 'user', content: text }, origin: { kind: 'human' } });
    const reply = (uuid: string, id: string, model: string, content: unknown[], stop = 'tool_use', agentId?: string) => ({ ...base(agentId), type: 'assistant', uuid, message: { id, role: 'assistant', model, content, stop_reason: stop, usage } });
    const use = (id: string, name: string, input: Record<string, unknown>) => ({ type: 'tool_use', id, name, input });
    const result = (uuid: string, id: string, text: string, error = false, agentId?: string) => ({ ...base(agentId), type: 'user', uuid, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text, is_error: error }] } });
    const opus = 'claude-opus-4-5';
    const sonnet = 'claude-sonnet-4-5';
    const lines = [
      prompt('m-p1', 'Fix the login.'),
      reply('m-a1', 'msg1', opus, [use('t1', 'Read', { file_path: path.join(folder, 'src', 'auth', 'tokens.ts') }), use('t2', 'Grep', { pattern: 'login' }), use('t3', 'Bash', { command: 'npm test', description: 'Run the tests' })]),
      result('m-r1', 't1', 'export {}'),
      result('m-r2', 't2', 'src/login.ts'),
      result('m-r3', 't3', 'Exit code 1', true),
      reply('m-a2', 'msg2', opus, [use('t4', 'WebFetch', { url: 'https://docs.example.com/auth?q=1' }), use('t5', 'Agent', { description: 'Find the bug', prompt: 'Find it.' })]),
      result('m-r4', 't4', 'Made-up page'),
    ];
    const agent = [
      { ...base('k1'), type: 'user', uuid: 'k-p', message: { role: 'user', content: 'Find it.' } },
      reply('k-a1', 'kmsg1', 'claude-haiku-4-5', [use('k1t', 'Grep', { pattern: 'token' })], 'tool_use', 'k1'),
      result('k-r1', 'k1t', 'src/auth/tokens.ts', false, 'k1'),
      reply('k-a2', 'kmsg2', 'claude-haiku-4-5', [{ type: 'text', text: 'Found it.' }], 'end_turn', 'k1'),
    ];
    lines.push(
      result('m-r5', 't5', 'Found it.'),
      reply('m-a3', 'msg3', sonnet, [use('t6', 'Edit', { file_path: path.join(folder, 'src', 'login.ts'), old_string: 'a', new_string: 'b' }), use('t7', 'Skill', { skill: 'tdd' })]),
      result('m-r6', 't6', 'Edited'),
      result('m-r7', 't7', 'Loaded'),
      reply('m-a4', 'msg4', sonnet, [{ type: 'text', text: 'Fixed.' }], 'end_turn'),
      prompt('m-p2', 'Start the server.'),
      reply('m-a5', 'msg5', sonnet, [use('t8', 'Bash', { command: 'npm start', description: 'Start the server' })]),
      result('m-r8', 't8', "The user doesn't want to proceed with this tool use.", true),
    );
    const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(path.join(project, sessionId, 'subagents'), { recursive: true });
    const file = path.join(project, `${sessionId}.jsonl`);
    const jsonl = (list: unknown[]) => list.map((line) => `${JSON.stringify(line)}\n`).join('');
    fs.writeFileSync(file, jsonl(lines));
    fs.writeFileSync(path.join(project, sessionId, 'subagents', 'agent-k1.jsonl'), jsonl(agent));
    instance.build();
    harness = await launchWindow(instance);
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 900));
    await sendToServer(instance, { type: 'rail', width: 700 });
    await sendToServer(instance, { type: 'open-session', sessionId });

    const rail = page.getByTestId('rail');
    const map = rail.getByRole('region', { name: 'Map' });
    await expect(map.getByRole('group')).toContainText('Network', { timeout: 15000 });
    await expect(map.getByTestId('map-core-name')).toHaveText('Sonnet 4.5');
    const feed = map.getByRole('list', { name: 'Feed' });
    await expect(feed).toContainText('Start the server');
    await expect(feed).toContainText('Sonnet 4.5');
    await expect(map.locator('[data-station="shell"]')).toHaveAttribute('data-faults', '1');

    second = 118;
    fs.appendFileSync(file, jsonl([prompt('m-p3', 'Check it.'), reply('m-a6', 'msg6', sonnet, [use('t9', 'Read', { file_path: path.join(folder, 'live', 'check.ts') }), use('t10', 'Read', { file_path: path.join(folder, 'live', 'other.ts') })])]));
    await expect(feed).toContainText('live/other.ts', { timeout: 15000 });
    await rail.screenshot({ path: path.join(repo, 'test-results', 'lot-map.png') });

    await page.reload();
    await expect(page.getByTestId('rail').getByRole('region', { name: 'Map' })).toBeVisible({ timeout: 15000 });
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('with the Map part on, a Turn on the fake Engine adds its rows to the feed', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    await sendToServer(instance, { type: 'rail', parts: ['lot-map.map'] });
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Hello');
    await box.press('Enter');

    const feed = page.getByTestId('rail').getByRole('region', { name: 'Map' }).getByRole('list', { name: 'Feed' });
    await expect(feed).toContainText('new message', { timeout: 15000 });
    await expect(feed).toContainText('answer ready', { timeout: 15000 });
    await expect(page.getByRole('alert').filter({ hasText: /The Extension .+ has an error/ })).toHaveCount(0);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
