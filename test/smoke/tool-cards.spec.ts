import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { buildFolder, processHelper, readCurrent } from '@harness/protocol/builds';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessionId = 'c4a7e000-0000-4000-8000-000000000031';
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('tool cards: an Edit and a Write show inline diffs, a tool image a thumbnail, a WebSearch its sources, a sent file its card, and a sample renderer its view; off in settings.json, the plain lines show', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const project = path.join(instance.claudeDir, 'projects', 'C--work-demo');
    fs.mkdirSync(project, { recursive: true });
    const sent = path.join(instance.dataDir, 'made-up-shot.png');
    fs.writeFileSync(sent, Buffer.from(png, 'base64'));
    const base = { isSidechain: false, entrypoint: 'cli', cwd: 'C:\work\demo', version: '2.1.316', sessionId, timestamp: '2026-10-05T21:50:00.000Z' };
    let parent: string | null = null;
    const lines: object[] = [];
    const push = (uuid: string, line: object): void => {
      lines.push({ ...base, uuid, parentUuid: parent, ...line });
      parent = uuid;
    };
    const call = (n: number, name: string, input: object, content: unknown, extra: object = {}): void => {
      push(`a${n}`, { type: 'assistant', message: { id: `m${n}`, role: 'assistant', content: [{ type: 'tool_use', id: `toolu_${n}`, name, input }] } });
      push(`r${n}`, { type: 'user', ...extra, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `toolu_${n}`, content }] } });
    };
    push('p1', { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: 'Show the made-up tools.' } });
    call(1, 'Edit', { file_path: 'C:\work\demo\a.ts', old_string: 'const a = 1;', new_string: 'const a = 2;' }, 'Done.', { toolUseResult: { structuredPatch: [{ oldStart: 7, newStart: 7, lines: ['-const a = 1;', '+const a = 2;'] }] } });
    call(2, 'Write', { file_path: 'C:\work\demo\notes.md', content: 'Made-up first line\nSecond line' }, 'Created.', { toolUseResult: { type: 'create', filePath: 'C:\work\demo\notes.md' } });
    call(3, 'mcp__browser__shot', {}, [{ type: 'text', text: 'A shot.' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png } }]);
    call(4, 'WebSearch', { query: 'made-up query' }, 'Web search results for query: "made-up query"\n\nLinks: [{"title":"Made-up source","url":"https://example.com/source"}]');
    call(5, 'SendUserFile', { files: [sent] }, 'Sent.');
    call(6, 'SampleTool', { text: 'x' }, 'Sampled.');
    push('z1', { type: 'assistant', message: { id: 'm9', role: 'assistant', content: [{ type: 'text', text: 'All made-up tools ran.' }], stop_reason: 'end_turn' } });
    fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), lines.map((line) => JSON.stringify(line)).join('\n') + '\n');
    instance.build({ extensions: [path.join(repo, 'test', 'extensions')] });
    const env = { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') };
    const open = async (): Promise<HarnessWindow> => {
      const window = await launchWindow(instance, env);
      await window.page.waitForURL(`http://127.0.0.1:${instance.port}/`);
      await sendToServer(instance, { type: 'open-session', sessionId });
      const chat = window.page.getByTestId('chat-column');
      await chat.getByRole('button', { name: /^Worked/ }).click();
      await expect(chat.getByTestId('tool-call')).toHaveCount(6);
      return window;
    };
    harness = await open();
    const chat = harness.page.getByTestId('chat-column');

    await expect(chat.getByTestId('inline-diff')).toHaveCount(2);
    await expect(chat.getByTestId('inline-diff').first()).toContainText('const a = 2;');
    await expect(chat.getByTestId('tool-images').getByRole('img')).toHaveCount(1);
    await expect.poll(() => chat.getByTestId('tool-images').getByRole('img').evaluate((image: HTMLCanvasElement) => image.height - Math.round(78 * window.devicePixelRatio * image.currentCSSZoom))).toBe(0);
    await expect.poll(() => chat.getByTestId('file-card').getByRole('img').evaluate((image: HTMLCanvasElement) => image.height - Math.round(46 * window.devicePixelRatio * image.currentCSSZoom))).toBe(0);
    await expect(chat.getByRole('link', { name: 'Made-up source' })).toBeVisible();
    await expect(chat.getByTestId('file-card')).toContainText('made-up-shot.png');
    await expect(chat.getByTestId('sample-renderer')).toHaveText('Sample view of x');
    await chat.getByTestId('tool-images').getByRole('button').click();
    await expect(harness.page.getByRole('dialog')).toBeVisible();
    await harness.page.keyboard.press('Escape');

    await harness.close();
    const settingsFile = path.join(instance.dataDir, 'settings.json');
    fs.writeFileSync(settingsFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')), extensions: { 'tool-cards': false } }));
    harness = await open();
    const plain = harness.page.getByTestId('chat-column');
    await expect(plain.getByTestId('tool-label').first()).toBeVisible();
    await expect(plain.getByTestId('sample-renderer')).toHaveText('Sample view of x');
    await expect(plain.getByTestId('inline-diff')).toHaveCount(0);
    await expect(plain.getByTestId('tool-images')).toHaveCount(0);
    await expect(plain.getByTestId('file-card')).toHaveCount(0);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('tool cards: a Subagent shows as a live lane that follows its Subagent file, and the task list shows once, in the Task list card', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  let sleeper: ChildProcess | undefined;
  try {
    instance.seedFakeEngine();
    const lanesId = 'c4a7e000-0000-4000-8000-000000000032';
    const start = Date.now() - 15_000;
    const at = (second: number): string => new Date(start + second * 1000).toISOString();
    const project = path.join(instance.claudeDir, 'projects', 'C--work-demo');
    const folder = path.join(project, lanesId, 'subagents');
    fs.mkdirSync(folder, { recursive: true });
    const base = { isSidechain: false, entrypoint: 'cli', cwd: 'C:\\work\\demo', version: '2.1.316', sessionId: lanesId };
    const line = (value: object): string => `${JSON.stringify(value)}\n`;
    const todos = [
      { content: 'Look around', status: 'in_progress', activeForm: 'Looking around' },
      { content: 'Write the fix', status: 'pending', activeForm: 'Writing the fix' },
    ];
    fs.writeFileSync(
      path.join(project, `${lanesId}.jsonl`),
      [
        { ...base, type: 'user', uuid: 'p1', parentUuid: null, timestamp: at(0), origin: { kind: 'human' }, message: { role: 'user', content: 'Look around.' } },
        { ...base, type: 'assistant', uuid: 'a1', parentUuid: 'p1', timestamp: at(1), message: { id: 'm1', role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_1', name: 'TodoWrite', input: { todos } }] } },
        { ...base, type: 'user', uuid: 'r1', parentUuid: 'a1', timestamp: at(2), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'Saved.' }] } },
        { ...base, type: 'assistant', uuid: 'a2', parentUuid: 'r1', timestamp: at(3), message: { id: 'm2', role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_2', name: 'Agent', input: { description: 'Find the made-up bug', subagent_type: 'Explore', prompt: 'Look.' } }] } },
      ]
        .map(line)
        .join(''),
    );
    fs.writeFileSync(path.join(folder, 'agent-x1.meta.json'), JSON.stringify({ toolUseId: 'toolu_2', agentType: 'Explore' }));
    const subagent = (uuid: string, parentUuid: string | null, second: number, id: string, pattern: string): string =>
      line({ ...base, isSidechain: true, agentId: 'x1', type: 'assistant', uuid, parentUuid, timestamp: at(second), message: { id: `m-${uuid}`, role: 'assistant', content: [{ type: 'tool_use', id, name: 'Grep', input: { pattern } }], usage: { input_tokens: 1200, output_tokens: 34 } } });
    fs.writeFileSync(path.join(folder, 'agent-x1.jsonl'), subagent('s1', null, 10, 'toolu_s1', 'madeUpOne'));
    instance.build({ extensions: [path.join(repo, 'test', 'extensions')] });
    sleeper = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { stdio: 'ignore', windowsHide: true });
    const pid = sleeper.pid as number;
    const procStart = execFileSync(processHelper(buildFolder(instance.dataDir, readCurrent(instance.dataDir)?.current ?? 0)), { encoding: 'utf8', windowsHide: true })
      .split('\n')
      .filter((row) => row !== '')
      .map((row) => JSON.parse(row) as { pid: number; start: string | null })
      .find((row) => row.pid === pid)?.start;
    fs.mkdirSync(path.join(instance.claudeDir, 'sessions'));
    fs.writeFileSync(path.join(instance.claudeDir, 'sessions', `${pid}.json`), JSON.stringify({ pid, sessionId: lanesId, procStart, kind: 'interactive', entrypoint: 'cli', status: 'busy', statusUpdatedAt: 1793534564151 }));
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    await harness.page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await sendToServer(instance, { type: 'open-session', sessionId: lanesId });
    const chat = harness.page.getByTestId('chat-column');

    const card = chat.getByRole('region', { name: 'Task list' });
    await expect(card.getByTestId('task-count')).toHaveText('0 / 2');
    await expect(card.locator('li')).toHaveText(['Look around', 'Write the fix']);
    await expect(chat.getByTestId('sample-strip')).toHaveText('Sample strip of 2 tasks');
    await expect(chat.getByTestId('task-strip')).toHaveCount(0);
    await expect(chat.getByText('Write the fix', { exact: true })).toHaveCount(1);

    const worked = chat.getByRole('button', { name: /^Work/ });
    if ((await worked.getAttribute('aria-expanded')) === 'false') await worked.click();
    const lane = chat.getByTestId('subagent-lane');
    await expect(lane).toContainText('Find the made-up bug');
    await expect(lane).toContainText('1 tool');
    await expect(chat.getByTestId('lane-live')).toBeVisible();
    await expect(chat.getByTestId('lane-now')).toHaveText('now: Search for madeUpOne');

    fs.appendFileSync(path.join(folder, 'agent-x1.jsonl'), subagent('s2', 's1', 20, 'toolu_s2', 'madeUpTwo'));
    await expect(chat.getByTestId('lane-now')).toHaveText('now: Search for madeUpTwo');
    await expect(lane).toContainText(/2 tools · 68 tokens · (\d+m )?\d+s/);

    fs.appendFileSync(
      path.join(project, `${lanesId}.jsonl`),
      line({ ...base, type: 'user', uuid: 'r2', parentUuid: 'a2', timestamp: at(30), toolUseResult: { agentId: 'x1', totalToolUseCount: 2, totalTokens: 1300, totalDurationMs: 27000 }, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_2', content: 'Found it.' }] } }),
    );
    await expect(chat.getByTestId('lane-done')).toBeVisible();
    await expect(chat.getByTestId('lane-now')).toHaveCount(0);
    await expect(lane).toContainText('2 tools · 68 tokens · 27s');
    await lane.click();
    await expect(chat.getByTestId('tool-label').filter({ hasText: 'Grep' })).toHaveCount(2);

    const many = Array.from({ length: 40 }, (_, index) => ({ content: `Made-up task ${index}`, status: index === 0 ? 'in_progress' : 'pending', activeForm: `Doing made-up task ${index}` }));
    fs.appendFileSync(path.join(project, `${lanesId}.jsonl`), line({ ...base, type: 'assistant', uuid: 'a3', parentUuid: 'r2', timestamp: at(31), message: { id: 'm3', role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_3', name: 'TodoWrite', input: { todos: many } }] } }));
    await expect(card.getByTestId('task-count')).toHaveText('0 / 40');
    await expect(card.locator('li')).toHaveCount(40);
    expect((await chat.getByTestId('chat-scroll').boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(200);
  } finally {
    sleeper?.kill();
    await harness?.close();
    instance.dispose();
  }
});
