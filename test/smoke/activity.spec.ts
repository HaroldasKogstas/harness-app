import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { defaultActivityPhrases } from '@harness/protocol/settings';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

type RunRecord = { dir: string; line: Record<string, unknown>; ms?: number };

const shots = path.join(repo, 'test-results', 'activity');
const promptUuid = '92856d6a-d25b-4d2e-b886-10b305dc43da';

const recordsOf = (name: string): RunRecord[] =>
  fs
    .readFileSync(path.join(repo, 'test', 'fixtures', 'runs', name), 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as RunRecord);

const use = (id: string, name: string, input: Record<string, unknown>): Record<string, unknown> => ({ type: 'tool_use', id, name, input });
const thought = (text: string): Record<string, unknown> => ({ type: 'thinking', thinking: text, signature: 'made-up' });
const out = (line: Record<string, unknown>): RunRecord => ({ dir: 'out', line });

function activityRun(): RunRecord[] {
  const running = recordsOf('running.jsonl');
  const hello = recordsOf('hello.jsonl');
  const base = { sessionId: '', cwd: '', isSidechain: false, entrypoint: 'sdk-ts', version: '2.1.316', timestamp: '' };
  let parent = promptUuid;
  let count = 0;
  const assistant = (content: unknown[], stop = 'tool_use'): RunRecord[] => {
    count++;
    const message = { id: `msg_ac${count}`, type: 'message', role: 'assistant', model: 'claude-opus-5-5', content, stop_reason: stop, usage: { input_tokens: 3, output_tokens: 400 * count } };
    const uuid = `ac-a${count}`;
    const records = [
      out({ type: 'stream_event', event: { type: 'message_start', message: { ...message, content: [], stop_reason: null } }, parent_tool_use_id: null, session_id: '' }),
      out({ type: 'assistant', message, parent_tool_use_id: null, session_id: '' }),
      out({ type: 'stream_event', event: { type: 'message_stop' }, parent_tool_use_id: null, session_id: '' }),
      { dir: 'transcript', line: { ...base, type: 'assistant', uuid, parentUuid: parent, message } },
    ];
    parent = uuid;
    return records;
  };
  const result = (id: string, content: string): RunRecord[] => {
    count++;
    const message = { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] };
    const uuid = `ac-r${count}`;
    const records = [out({ type: 'user', message, parent_tool_use_id: null, session_id: '' }), { dir: 'transcript', line: { ...base, type: 'user', uuid, parentUuid: parent, message } }];
    parent = uuid;
    return records;
  };
  const tasks = (list: Array<[string, string]>): RunRecord => out({ type: 'system', subtype: 'background_tasks_changed', tasks: list.map(([task_id, description]) => ({ task_id, task_type: 'local_bash', description })) });
  const at = running.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
  return [
    ...running.slice(0, at),
    ...assistant([thought('The made-up build file comes first.'), { type: 'text', text: 'I read the made-up build file first.' }, use('toolu_r1', 'Read', { file_path: 'build.config.ts' })]),
    ...result('toolu_r1', '1\texport const made = "up";'),
    ...assistant([use('toolu_g1', 'Grep', { pattern: 'madeUpClock' })]),
    ...result('toolu_g1', 'src/clock.ts'),
    ...assistant([thought('The config looks right, so the tests are next.'), { type: 'text', text: 'The made-up build file looks right. Now I run the made-up tests.' }, use('toolu_b1', 'Bash', { command: 'npm test', description: 'Run the made-up tests' })]),
    out({ type: 'tool_progress', tool_use_id: 'toolu_b1', tool_name: 'Bash', parent_tool_use_id: null, elapsed_time_seconds: 1, session_id: '' }),
    { dir: 'pause', line: {}, ms: 30000 },
    ...result('toolu_b1', '12 made-up tests passed.'),
    out({ type: 'control_request', request_id: 'p1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'git push' }, tool_use_id: 'toolu_p1', decision_reason: 'This command changes the remote.' } }),
    { dir: 'in', line: { type: 'control_response' } },
    ...assistant([use('toolu_bg1', 'Bash', { command: 'npm run dev', description: 'Start the made-up dev server', run_in_background: true })]),
    ...result('toolu_bg1', 'Command running in background with ID: bg1. Output is being written to: C:/made-up/bg1.output'),
    out({ type: 'system', subtype: 'task_started', task_id: 'bg1', description: 'npm run dev', task_type: 'local_bash' }),
    out({ type: 'system', subtype: 'task_started', task_id: 'bg2', description: 'npm run watch', task_type: 'local_bash' }),
    tasks([
      ['bg1', 'npm run dev'],
      ['bg2', 'npm run watch'],
    ]),
    ...assistant([{ type: 'text', text: 'The made-up tests pass, and the dev server runs.' }], 'end_turn'),
    ...hello.slice(hello.findIndex((record) => record.dir === 'out' && record.line.type === 'result')),
    { dir: 'pause', line: {}, ms: 15000 },
    tasks([]),
  ];
}

const fromEnd = (page: Page): Promise<number> => page.getByTestId('chat-scroll').evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight);

test('while Claude works, the Normal view folds the Work line with the newest note under it, the Thinking view opens it, and the pinned Activity line says what the Session does until it is idle; the Settings page edits the phrases', async () => {
  test.setTimeout(240_000);
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    fs.writeFileSync(path.join(instance.claudeDir, 'fake-engine-run.jsonl'), activityRun().map((record) => JSON.stringify(record)).join('\n') + '\n');
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Check the made-up build and push it.');
    await page.getByRole('button', { name: 'Send' }).click();

    const chat = page.getByTestId('chat-column');
    const line = chat.getByTestId('activity-line');
    const workLine = chat.getByRole('button', { name: /^Working/ });
    await expect(chat.getByTestId('activity-text')).toHaveText('Run the made-up tests', { timeout: 20000 });
    await expect(line).toHaveAttribute('data-state', 'turn');
    expect(defaultActivityPhrases.map((phrase) => `${phrase}…`)).toContain(await chat.getByTestId('activity-phrase').textContent());
    await expect(chat.getByTestId('activity-tokens')).toContainText('tokens');
    await expect(chat.getByTestId('activity-turn-time')).toBeVisible();
    await expect(workLine).toHaveAttribute('aria-expanded', 'false');
    await expect(chat.getByTestId('work-body')).toHaveCount(0);
    await expect(chat.getByTestId('tool-call')).toHaveCount(0);
    await expect(chat.getByTestId('reply')).toHaveText('The made-up build file looks right. Now I run the made-up tests.');
    const lineBox = await line.boundingBox();
    const boxBox = await chat.getByTestId('docked-area').boundingBox();
    expect((lineBox?.y ?? 0) + (lineBox?.height ?? 0)).toBeLessThanOrEqual((boxBox?.y ?? 0) + 1);
    expect(await fromEnd(page)).toBeLessThan(2);
    await page.screenshot({ path: path.join(shots, 'normal-running.png') });

    await chat.getByRole('button', { name: 'Thinking', exact: true }).click();
    await expect(workLine).toHaveAttribute('aria-expanded', 'true');
    await expect(chat.getByTestId('tool-call')).toHaveCount(3);
    await expect(chat.getByText('The config looks right, so the tests are next.')).toBeVisible();
    await expect(chat.getByTestId('tool-output')).toHaveCount(0);
    await expect(chat.getByTestId('reply')).toHaveCount(0);
    await expect(line).toBeVisible();
    await page.screenshot({ path: path.join(shots, 'thinking-running.png') });
    await chat.getByRole('button', { name: 'Normal', exact: true }).click();
    await expect(workLine).toHaveAttribute('aria-expanded', 'false');
    await workLine.click();
    await expect(chat.getByTestId('tool-call')).toHaveCount(3);
    await workLine.click();

    const permission = chat.getByRole('region', { name: 'Permission prompt' });
    await expect(permission).toContainText('git push', { timeout: 40000 });
    await expect(line).toHaveAttribute('data-state', 'waiting');
    await expect(line).toContainText('Waiting for you');
    await expect(chat.getByTestId('activity-text')).toHaveText('allow git push?');
    await expect(chat.getByTestId('activity-phrase')).toHaveCount(0);
    await page.screenshot({ path: path.join(shots, 'waiting-for-you.png') });
    await box.press('1');

    await expect(line).toHaveAttribute('data-state', 'background', { timeout: 20000 });
    await expect(chat.getByTestId('activity-text')).toHaveText('2 background tasks:');
    await expect(chat.getByTestId('activity-names')).toHaveText('npm run dev · npm run watch');
    await expect(chat.getByRole('button', { name: /^Worked/ })).toHaveAttribute('aria-expanded', 'false');
    await expect(chat.getByTestId('reply')).toHaveText('The made-up tests pass, and the dev server runs.');
    await expect.poll(() => fromEnd(page)).toBeLessThan(2);
    await page.screenshot({ path: path.join(shots, 'background-tasks.png') });

    await expect(line).toHaveCount(0, { timeout: 30000 });
    await expect.poll(() => fromEnd(page)).toBeLessThan(2);

    await page.getByTestId('top-module').getByRole('button', { name: 'Settings' }).click();
    const settings = page.getByTestId('page');
    await settings.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Chat' }).click();
    const area = settings.getByRole('textbox', { name: 'Activity phrases' });
    await expect(area).toHaveValue(defaultActivityPhrases.join('\n'));
    await expect(settings.getByRole('button', { name: 'Reset Activity phrases' })).toHaveCount(0);
    await page.screenshot({ path: path.join(shots, 'settings-phrases.png') });
    await area.fill('Baking\nBrewing');
    const file = path.join(instance.dataDir, 'settings.json');
    await expect.poll(() => (JSON.parse(fs.readFileSync(file, 'utf8')) as { activityPhrases?: string[] }).activityPhrases).toEqual(['Baking', 'Brewing']);
    await settings.getByRole('button', { name: 'Reset Activity phrases' }).click();
    await expect.poll(() => 'activityPhrases' in (JSON.parse(fs.readFileSync(file, 'utf8')) as object)).toBe(false);
    await expect(area).toHaveValue(defaultActivityPhrases.join('\n'));
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
