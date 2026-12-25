import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { buildFolder, processHelper, readCurrent } from '@harness/protocol/builds';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, repo, type TestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

type RunRecord = { dir: string; line: Record<string, unknown>; ms?: number };

const shots = path.join(repo, 'test-results', 'round4');
const promptUuid = '92856d6a-d25b-4d2e-b886-10b305dc43da';

const recordsOf = (name: string): RunRecord[] =>
  fs
    .readFileSync(path.join(repo, 'test', 'fixtures', 'runs', name), 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as RunRecord);

const use = (id: string, name: string, input: Record<string, unknown>): Record<string, unknown> => ({ type: 'tool_use', id, name, input });

function taskRun(): RunRecord[] {
  const running = recordsOf('running.jsonl');
  const hello = recordsOf('hello.jsonl');
  const base = { sessionId: '', cwd: '', isSidechain: false, entrypoint: 'sdk-ts', version: '2.1.316', timestamp: '' };
  let parent = promptUuid;
  let count = 0;
  const assistant = (content: unknown[], stop = 'tool_use'): RunRecord[] => {
    count++;
    const message = { id: `msg_tl${count}`, type: 'message', role: 'assistant', model: 'claude-opus-5-5', content, stop_reason: stop, usage: { input_tokens: 3, output_tokens: 10 * count } };
    const uuid = `tl-a${count}`;
    const records = [
      { dir: 'out', line: { type: 'stream_event', event: { type: 'message_start', message: { ...message, content: [], stop_reason: null } }, parent_tool_use_id: null, session_id: '' } },
      { dir: 'out', line: { type: 'assistant', message, parent_tool_use_id: null, session_id: '' } },
      { dir: 'out', line: { type: 'stream_event', event: { type: 'message_stop' }, parent_tool_use_id: null, session_id: '' } },
      { dir: 'transcript', line: { ...base, type: 'assistant', uuid, parentUuid: parent, message } },
    ];
    parent = uuid;
    return records;
  };
  const result = (id: string, content: string, meta?: Record<string, unknown>): RunRecord[] => {
    count++;
    const message = { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] };
    const uuid = `tl-r${count}`;
    const records = [
      { dir: 'out', line: { type: 'user', message, parent_tool_use_id: null, session_id: '' } },
      { dir: 'transcript', line: { ...base, type: 'user', uuid, parentUuid: parent, message, ...(meta === undefined ? {} : { toolUseResult: meta }) } },
    ];
    parent = uuid;
    return records;
  };
  const update = (n: number, taskId: string, status: string): RunRecord[] => [
    ...assistant([use(`toolu_u${n}`, 'TaskUpdate', { taskId, status })]),
    ...result(`toolu_u${n}`, `Updated task #${taskId} status`, { success: true, taskId, updatedFields: ['status'] }),
  ];
  const subjects = ['Write the made-up test', 'Fix the made-up clock', 'Run the made-up suite'];
  const actives = ['Writing the made-up test', 'Fixing the made-up clock', 'Running the made-up suite'];
  const at = running.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
  return [
    ...running.slice(0, at),
    ...assistant(subjects.map((subject, index) => use(`toolu_c${index + 1}`, 'TaskCreate', { subject, description: 'Made up.', activeForm: actives[index] }))),
    ...subjects.flatMap((subject, index) => result(`toolu_c${index + 1}`, `Task #${index + 1} created successfully: ${subject}`, { task: { id: String(index + 1), subject } })),
    ...update(1, '1', 'in_progress'),
    { dir: 'out', line: { type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_b1', name: 'Bash', input: {} } }, parent_tool_use_id: null, session_id: '' } },
    ...assistant([use('toolu_b1', 'Bash', { command: 'npm run build', description: 'Build the made-up app' })]),
    { dir: 'out', line: { type: 'tool_progress', tool_use_id: 'toolu_b1', tool_name: 'Bash', parent_tool_use_id: null, elapsed_time_seconds: 1, session_id: '' } },
    { dir: 'pause', line: {}, ms: 20000 },
    ...result('toolu_b1', 'The made-up build passed.'),
    ...update(2, '1', 'completed'),
    ...update(3, '2', 'in_progress'),
    {
      dir: 'out',
      line: { type: 'control_request', request_id: 'p1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'git push' }, tool_use_id: 'toolu_p1', decision_reason: 'This command changes the remote.' } },
    },
    { dir: 'in', line: { type: 'control_response' } },
    ...update(4, '2', 'completed'),
    ...update(5, '3', 'in_progress'),
    { dir: 'pause', line: {}, ms: 40000 },
    ...update(6, '3', 'completed'),
    ...assistant([{ type: 'text', text: 'The made-up work is done.' }], 'end_turn'),
    ...hello.slice(hello.findIndex((record) => record.dir === 'out' && record.line.type === 'result')),
  ];
}

const boxOf = async (locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('The element has no box.');
  return box;
};

async function expectStacked(page: Page, parts: readonly Locator[]): Promise<void> {
  const column = await boxOf(page.getByTestId('chat-column'));
  const boxes = await Promise.all(parts.map(boxOf));
  boxes.forEach((box, index) => {
    expect(box.x).toBeGreaterThanOrEqual(column.x - 1);
    expect(box.x + box.width).toBeLessThanOrEqual(column.x + column.width + 1);
    const next = boxes[index + 1];
    if (next !== undefined) expect(box.y + box.height).toBeLessThanOrEqual(next.y + 1);
  });
}

const timeOf = async (locator: Locator): Promise<number> => {
  const [, minutes = '0', seconds = '0'] = /^(?:(\d+)m )?(\d+)s$/.exec((await locator.textContent()) ?? '') ?? [];
  return Number(minutes) * 60 + Number(seconds);
};

const setZoom = (instance: TestInstance, zoom: number): void => {
  const file = path.join(instance.dataDir, 'settings.json');
  fs.writeFileSync(file, JSON.stringify({ ...(JSON.parse(fs.readFileSync(file, 'utf8')) as object), panelZoom: zoom === 100 ? {} : { main: zoom } }));
};

test('while a Turn runs, the Task list card shows each task state as it changes, the activity line says what Claude does with a time that grows, the card folds, stays above a docked card, and goes away at the end', async () => {
  test.setTimeout(240_000);
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    fs.writeFileSync(path.join(instance.claudeDir, 'fake-engine-run.jsonl'), taskRun().map((record) => JSON.stringify(record)).join('\n') + '\n');
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const size = (width: number, height: number) => app.evaluate(({ BrowserWindow }, to) => BrowserWindow.getAllWindows()[0]?.setContentSize(to.width, to.height), { width, height });
    await size(1400, 800);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Fix the made-up clock.');
    await page.getByRole('button', { name: 'Send' }).click();

    const chat = page.getByTestId('chat-column');
    const card = chat.getByRole('region', { name: 'Task list' });
    const header = card.getByRole('button', { name: /^Task list/ });
    const statuses = () => card.locator('li').evaluateAll((items) => items.map((item) => `${(item as HTMLElement).dataset.status}: ${item.textContent}`));
    const activity = chat.getByTestId('activity-line');
    const scroll = chat.getByTestId('chat-scroll');
    const dock = chat.getByTestId('docked-area');

    await expect(card.getByTestId('task-count')).toHaveText('0 / 3', { timeout: 15000 });
    await expect.poll(statuses).toEqual(['in_progress: Write the made-up test', 'pending: Fix the made-up clock', 'pending: Run the made-up suite']);
    await expect(chat.getByTestId('activity-text')).toHaveText('Build the made-up app');
    await expect(activity).toHaveAttribute('data-hover', 'Build the made-up app');
    const first = await timeOf(chat.getByTestId('activity-time'));
    await expect.poll(() => timeOf(chat.getByTestId('activity-time')), { timeout: 5000 }).toBeGreaterThan(first + 1);
    await expect(chat.getByRole('button', { name: /^Working/ })).not.toContainText('now:');
    await expect(chat.getByRole('button', { name: /^Working/ })).toHaveAttribute('aria-expanded', 'false');
    await expectStacked(page, [scroll, card, activity, dock]);
    await page.screenshot({ path: path.join(shots, 'c1-tasks-running.png') });

    await header.click();
    await expect(header).toHaveAttribute('aria-expanded', 'false');
    await expect(card.getByTestId('task-now')).toHaveText('Write the made-up test');
    await expect(card.locator('li')).toHaveCount(0);
    await page.screenshot({ path: path.join(shots, 'c1-tasks-folded.png') });
    await header.click();
    await expect(card.locator('li')).toHaveCount(3);

    const permission = chat.getByRole('region', { name: 'Permission prompt' });
    await expect(permission).toContainText('git push', { timeout: 30000 });
    await expect(card.getByTestId('task-count')).toHaveText('1 / 3');
    await expect(header).toHaveAttribute('aria-expanded', 'false');
    await expect(card.getByTestId('task-now')).toHaveText('Fix the made-up clock');
    await expect(activity).toHaveCount(0);
    await expectStacked(page, [scroll, card, permission, box]);
    await size(900, 600);
    await expectStacked(page, [scroll, card, permission, box]);
    await page.screenshot({ path: path.join(repo, 'test-results', 'c1-extra-permission-900.png') });
    expect((await boxOf(card)).height).toBeLessThan(40);
    await size(1400, 800);
    await box.press('1');
    await expect(permission).toHaveCount(0);
    await expect(header).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(statuses).toEqual(['completed: Write the made-up test', 'completed: Fix the made-up clock', 'in_progress: Run the made-up suite']);

    await expect(card.getByTestId('task-count')).toHaveText('2 / 3', { timeout: 15000 });
    await expect(chat.getByTestId('activity-text')).toHaveText('Waiting for Claude');
    const main = page.locator('[data-panel="main"]').first();
    for (const [width, height, zoom] of [
      [1400, 800, 67],
      [900, 600, 100],
      [900, 600, 67],
      [1400, 800, 150],
      [900, 600, 150],
    ] as const) {
      await size(width, height);
      setZoom(instance, zoom);
      await expect.poll(() => main.evaluate((element) => Math.round(element.currentCSSZoom * 100))).toBe(zoom);
      await expectStacked(page, [scroll, card, activity, dock]);
      await expect(chat.getByTestId('activity-text')).toBeVisible();
      if (width === 900) await expect(header).toHaveAttribute('aria-expanded', String(zoom === 67));
      await page.screenshot({ path: zoom === 150 && width === 900 ? path.join(shots, 'c1-tasks-900x600-zoom150.png') : path.join(repo, 'test-results', `c1-extra-${width}x${height}-zoom${zoom}.png`) });
    }
    setZoom(instance, 100);
    await size(1400, 800);

    await expect(chat.getByRole('button', { name: /^Worked/ })).toBeVisible({ timeout: 60000 });
    await expect(card).toHaveCount(0);
    await expect(activity).toHaveCount(0);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('a Session of the Claude app shows its update_plan list and the call that runs from the transcript, and both follow each new line', async () => {
  test.setTimeout(120_000);
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  let sleeper: ChildProcess | undefined;
  const sessionId = 'c4a7e000-0000-4000-8000-0000000000c1';
  try {
    instance.seedFakeEngine();
    const folder = path.join(path.dirname(instance.dataDir), 'plan-project');
    fs.mkdirSync(folder, { recursive: true });
    const transcript = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`);
    fs.mkdirSync(path.dirname(transcript), { recursive: true });
    const start = Date.now() - 60_000;
    let parent: string | null = null;
    const line = (uuid: string, second: number, extra: Record<string, unknown>): string => {
      const text = JSON.stringify({ uuid, parentUuid: parent, sessionId, entrypoint: 'claude-desktop', cwd: folder, isSidechain: false, version: '2.1.316', timestamp: new Date(start + second * 1000).toISOString(), ...extra });
      parent = uuid;
      return `${text}\n`;
    };
    const reply = (uuid: string, second: number, block: Record<string, unknown>, stop = 'tool_use'): string => line(uuid, second, { type: 'assistant', message: { id: `msg-${uuid}`, role: 'assistant', model: 'claude-opus-5-5', content: [block], stop_reason: stop } });
    const result = (uuid: string, second: number, id: string, content: string): string => line(uuid, second, { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] } });
    const items = [
      { content: 'Read the made-up map', status: 'completed' },
      { content: 'Build the made-up card', status: 'in_progress' },
      { content: 'Write the made-up tests', status: 'pending' },
      { content: 'Take the made-up screenshots', status: 'pending' },
    ];
    fs.writeFileSync(
      transcript,
      [
        line('ap-p1', 0, { type: 'user', message: { role: 'user', content: 'Build the made-up card.' }, origin: { kind: 'human' } }),
        reply('ap-a1', 1, use('toolu_plan1', 'mcp__ccd_turn__update_plan', { items, scope: 'first_task' })),
        result('ap-r1', 2, 'toolu_plan1', 'Plan updated.'),
        reply('ap-a2', 55, use('toolu_run1', 'Bash', { command: 'npm run check', description: 'Run the made-up checks' })),
      ].join(''),
    );
    instance.build();
    sleeper = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { stdio: 'ignore', windowsHide: true });
    const pid = sleeper.pid as number;
    const procStart = execFileSync(processHelper(buildFolder(instance.dataDir, readCurrent(instance.dataDir)?.current ?? 0)), { encoding: 'utf8', windowsHide: true })
      .split('\n')
      .filter((row) => row !== '')
      .map((row) => JSON.parse(row) as { pid: number; start: string | null })
      .find((row) => row.pid === pid)?.start;
    fs.mkdirSync(path.join(instance.claudeDir, 'sessions'), { recursive: true });
    fs.writeFileSync(path.join(instance.claudeDir, 'sessions', `${pid}.json`), JSON.stringify({ pid, sessionId, procStart, cwd: folder, kind: 'interactive', entrypoint: 'claude-desktop', status: 'busy', statusUpdatedAt: start }));
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    await sendToServer(instance, { type: 'open-session', sessionId });

    const chat = page.getByTestId('chat-column');
    const card = chat.getByRole('region', { name: 'Task list' });
    await expect(chat.getByTestId('first-row')).toContainText('Claude app', { timeout: 15000 });
    await expect(card.getByTestId('task-count')).toHaveText('1 / 4');
    await expect(card.locator('li[data-status="in_progress"]')).toHaveText('Build the made-up card');
    await expect(chat.getByTestId('activity-text')).toHaveText('Run the made-up checks');
    const first = await timeOf(chat.getByTestId('activity-time'));
    expect(first).toBeGreaterThanOrEqual(5);
    await expect.poll(() => timeOf(chat.getByTestId('activity-time')), { timeout: 5000 }).toBeGreaterThan(first);
    await expectStacked(page, [chat.getByTestId('chat-scroll'), card, chat.getByTestId('activity-line'), chat.getByTestId('docked-area')]);
    await page.screenshot({ path: path.join(shots, 'c1-tasks-app-session.png') });

    fs.appendFileSync(transcript, [result('ap-r2', 60, 'toolu_run1', 'All made-up checks pass.'), reply('ap-a3', 61, use('toolu_plan2', 'mcp__ccd_turn__update_plan', { advance: true })), result('ap-r3', 62, 'toolu_plan2', 'Plan updated.')].join(''));
    await expect(card.getByTestId('task-count')).toHaveText('2 / 4');
    await expect(card.locator('li[data-status="in_progress"]')).toHaveText('Write the made-up tests');
    await expect(chat.getByTestId('activity-text')).toHaveText('Write the made-up tests');

    fs.appendFileSync(transcript, [reply('ap-a4', 63, use('toolu_wrap', 'mcp__ccd_turn__wrap_up', { recap: 'Done.' })), result('ap-r4', 64, 'toolu_wrap', 'Shown.'), reply('ap-a5', 65, { type: 'text', text: 'The made-up card is built.' }, 'end_turn')].join(''));
    await expect(card).toHaveCount(0);
    await expect(chat.getByTestId('activity-line')).toHaveCount(0);
  } finally {
    sleeper?.kill();
    await harness?.close();
    instance.dispose();
  }
});
