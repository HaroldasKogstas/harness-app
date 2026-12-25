import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { writeLongTranscript } from '../helpers/long-transcript.ts';
import { clipboardText, launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessionId = 'c4a7e000-0000-4000-8000-000000000001';

test('a Tab opens a CLI Session in the chat column: the folded Work line, the reply, the Prompt bubbles, the Latest button, and a new line of the transcript shows live', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const transcript = path.join(instance.claudeDir, 'projects', 'C--work-demo', `${sessionId}.jsonl`);
    fs.mkdirSync(path.dirname(transcript), { recursive: true });
    fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'transcripts', 'chat', 'cli.jsonl'), transcript);
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 800));
    await sendToServer(instance, { type: 'open-session', sessionId });

    const chat = page.getByTestId('chat-column');
    await expect(chat.getByTestId('chat-header')).toContainText('demofeature/chat-view');
    await expect(chat.getByTestId('first-row')).toContainText('started in the CLI (2.1.286)');
    await expect(chat.getByTestId('prompt-text')).toHaveText([
      'Find the slow test in the suite and fix it.',
      ['Now update the notes.', 'Line two of the notes.', 'Line three.', 'Line four.', 'Line five.', 'Line six.', 'Line seven: the end.'].join('\n'),
      'Explain the fake timers.',
      'Thanks.',
    ]);
    const workLine = chat.getByRole('button', { name: /^Worked 9m 57s/ });
    await expect(workLine).toHaveAttribute('aria-expanded', 'false');
    await expect(workLine.getByTestId('work-chip')).toHaveText(['1 error', '800 tokens', '1 command', '1 edit', '1 search', 'thought 10s']);
    await expect(chat.getByTestId('agents-chip').first()).toHaveText('1 subagent');
    await expect(chat.getByTestId('reply').first().getByRole('heading', { name: 'The slow test' })).toBeVisible();
    await expect(chat.getByRole('link', { name: 'octo/demo#42' })).toHaveAttribute('href', 'https://github.com/octo/demo/issues/42');
    await expect(chat.getByRole('button', { name: 'Show the full Prompt' })).toBeVisible();

    const scroll = chat.getByTestId('chat-scroll');
    await expect.poll(() => scroll.evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight)).toBeLessThan(2);
    await expect(chat.getByRole('button', { name: 'Latest' })).toHaveCount(0);
    await scroll.evaluate((element) => {
      element.scrollTop = 0;
    });
    await expect(chat.getByRole('button', { name: 'Latest' })).toBeVisible();
    await page.screenshot({ path: path.join(repo, 'test-results', 'chat-view-top.png') });
    await chat.getByRole('button', { name: 'Latest' }).click();
    await expect(chat.getByRole('button', { name: 'Latest' })).toHaveCount(0);
    await workLine.click();
    await expect(chat.getByTestId('work-body')).toBeVisible();
    await page.screenshot({ path: path.join(repo, 'test-results', 'chat-view.png') });

    const code = chat.getByTestId('code-block');
    await expect(code.getByTestId('code-language')).toHaveText('ts');
    await expect(code.locator('.hljs-number')).toHaveText('5000');
    await code.scrollIntoViewIfNeeded();
    await code.hover();
    await code.getByRole('button', { name: 'Copy code' }).click();
    await expect.poll(() => clipboardText(instance)).toBe('vi.useFakeTimers();\nvi.advanceTimersByTime(5000);');
    await code.screenshot({ path: path.join(repo, 'test-results', 'parity-code.png') });

    await app.evaluate(({ shell }) => {
      shell.openExternal = async (url: string) => {
        (globalThis as { opened?: string[] }).opened = [...((globalThis as { opened?: string[] }).opened ?? []), url];
      };
    });
    await chat.getByRole('link', { name: 'the Vitest guide' }).click();
    await chat.getByRole('link', { name: 'octo/demo#42' }).click();
    await expect
      .poll(() => app.evaluate(() => (globalThis as { opened?: string[] }).opened))
      .toEqual(['https://vitest.dev/guide/mocking', 'https://github.com/octo/demo/issues/42']);
    expect(page.url()).toBe(`http://127.0.0.1:${instance.port}/`);

    const line = {
      type: 'user',
      uuid: 'c-p5',
      parentUuid: 'c-d4',
      timestamp: '2026-10-02T13:10:00.000Z',
      entrypoint: 'cli',
      cwd: 'C:\\work\\demo',
      gitBranch: 'feature/chat-view',
      origin: { kind: 'human' },
      promptSource: 'typed',
      message: { role: 'user', content: 'One more question.' },
    };
    fs.appendFileSync(transcript, `${JSON.stringify(line)}\n`);

    await expect(chat.getByTestId('prompt-text').last()).toHaveText('One more question.', { timeout: 5000 });
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('a Session that holds every kind of message shows one row of each kind, and a click on a tool call opens its raw output', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  const kindsId = 'c4a7e000-0000-4000-8000-000000000003';
  try {
    instance.seedFakeEngine();
    const project = path.join(instance.claudeDir, 'projects', 'C--work-kinds');
    const fixtures = path.join(repo, 'test', 'fixtures', 'transcripts', 'chat');
    fs.mkdirSync(project, { recursive: true });
    fs.copyFileSync(path.join(fixtures, 'kinds.jsonl'), path.join(project, `${kindsId}.jsonl`));
    fs.cpSync(path.join(fixtures, 'kinds'), path.join(project, kindsId), { recursive: true });
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await sendToServer(instance, { type: 'open-session', sessionId: kindsId });

    const chat = page.getByTestId('chat-column');
    await expect(chat.getByTestId('setting-line')).toContainText('Model: Opus');
    await expect(chat.getByTestId('shell')).toContainText('git log --oneline -1');
    await expect(chat.getByTestId('report').first()).toContainText('checker reported back');
    await expect(chat.getByTestId('message')).toContainText('Message from Build manager');
    await expect(chat.getByTestId('compaction')).toContainText('Conversation compacted · 349.1k → 19.3k tokens · 2m 1s · manual');
    await expect(chat.getByRole('note').last()).toContainText('5-hour limit reached · resets');
    await expect(chat.getByText(/^Interrupted by you/)).toBeVisible();

    await chat.getByRole('button', { name: /^Worked/ }).first().click();
    await expect(chat.getByRole('button', { name: /Bash.*npm run build.*exit 2/ })).toBeVisible();
    await expect(chat.getByText('The made-up build failed.')).toBeVisible();
    await expect(chat.getByTestId('tasks')).toHaveText('Tasks updated · 0 of 1 done');
    await expect(chat.getByRole('note').first()).toContainText('The API had an error · try 2 of 10');
    await chat.getByRole('button', { name: /Read.*src\/build\.ts.*2 lines/ }).click();
    await expect(chat.getByTestId('tool-output')).toContainText('export const made = "up";');
    await chat.getByTestId('subagent-lane').filter({ hasText: 'Find the broken import' }).click();
    await expect(chat.getByRole('button', { name: /Grep.*from "\.\/build"/ })).toBeVisible();
    await page.screenshot({ path: path.join(repo, 'test-results', 'chat-kinds.png') });
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('the running Turn shows Working and the current tool call, the Activity line shows the output tokens, and the Turn shows again with the reply in progress after a reload, and Esc stops it', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'running.jsonl'), path.join(instance.claudeDir, 'fake-engine-run.jsonl'));
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByRole('textbox', { name: 'Prompt' }).fill('Build it.');
    await page.getByRole('button', { name: 'Send' }).click();

    const chat = page.getByTestId('chat-column');
    await expect(chat.getByTestId('first-row')).toContainText('started in the Harness');
    await expect(chat.getByText(/This Session is not here any more/)).toHaveCount(0);
    const workLine = chat.getByRole('button', { name: /^Working/ });
    await expect(chat.getByTestId('activity-text')).toHaveText('Build the made-up app');
    await expect(chat.getByTestId('activity-tokens')).toContainText('40 tokens');
    await expect(workLine).not.toContainText('tokens');
    await expect(workLine).toHaveAttribute('aria-expanded', 'false');
    await expect(chat.getByTestId('tool-call')).toHaveCount(0);
    await workLine.click();
    await expect(chat.getByTestId('tool-call')).toContainText('running');
    await expect(chat.getByTestId('reply')).toHaveText('The made-up build passed, and I check the tests next.', { timeout: 15000 });
    await expect(chat.getByTestId('activity-tokens')).toContainText('65 tokens');

    await page.reload();
    await expect(chat.getByTestId('reply')).toHaveText('The made-up build passed, and I check the tests next.');
    await expect(chat.getByRole('button', { name: /^Working/ })).toBeVisible();
    await page.screenshot({ path: path.join(repo, 'test-results', 'chat-running.png') });

    await chat.getByRole('textbox', { name: 'Prompt' }).press('Escape');
    await expect(page.getByRole('dialog', { name: 'Stop Claude?' })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(chat.getByRole('button', { name: /^Stopped by you/ })).toHaveAttribute('aria-expanded', 'true');
    await expect(chat.getByRole('button', { name: 'Send' })).toBeVisible();
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('a long Session opens at its end, a scroll to its start loads each part on the way, a jump loads its part first, and the scroll position comes back after a swap', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  const longId = 'c4a7e000-0000-4000-8000-000000000004';
  try {
    instance.seedFakeEngine();
    const project = path.join(instance.claudeDir, 'projects', 'C--work-long');
    fs.mkdirSync(project, { recursive: true });
    writeLongTranscript(path.join(project, `${longId}.jsonl`), 258, longId);
    const other = path.join(instance.claudeDir, 'projects', 'C--work-demo');
    fs.mkdirSync(other, { recursive: true });
    fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'transcripts', 'chat', 'cli.jsonl'), path.join(other, `${sessionId}.jsonl`));
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page, app } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 800));
    const open = (id: string, at?: string): Promise<void> => sendToServer(instance, { type: 'open-session', sessionId: id, at });
    await open(longId);

    const chat = page.getByTestId('chat-column');
    await expect(chat.getByTestId('prompt-text').last()).toHaveText('Question 257 of the long Session.');
    await expect(chat.getByTestId('gap')).toContainText('not loaded yet · loads as you scroll');
    const scroll = chat.getByTestId('chat-scroll');
    for (let step = 0; step < 40 && (await chat.getByTestId('first-row').count()) === 0; step++) {
      await scroll.evaluate((element) => {
        element.scrollTop = 0;
      });
      await page.waitForTimeout(150);
    }
    await expect(chat.getByTestId('first-row')).toContainText('started in the CLI');
    await expect(chat.getByTestId('prompt-text').first()).toHaveText('Question 0 of the long Session.');
    expect(await chat.locator('[data-row]').count()).toBeLessThan(300);

    await open(longId, 'L120-c');
    await expect(chat.getByRole('button', { name: /Bash.*npm run step 120/ })).toBeInViewport();

    await scroll.evaluate((element) => {
      element.scrollTop -= 300;
    });
    await page.waitForTimeout(800);
    const before = await chat.locator('[data-row]').evaluateAll((rows) => rows.find((row) => row.getBoundingClientRect().bottom > (row.closest('[data-testid="chat-scroll"]')?.getBoundingClientRect().top ?? 0))?.getAttribute('data-row'));
    await open(sessionId);
    await expect(chat.getByTestId('chat-header')).toContainText('demofeature/chat-view');
    await open(longId);
    await expect
      .poll(() => chat.locator('[data-row]').evaluateAll((rows) => rows.find((row) => row.getBoundingClientRect().bottom > (row.closest('[data-testid="chat-scroll"]')?.getBoundingClientRect().top ?? 0))?.getAttribute('data-row')))
      .toBe(before);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('the Transcript view of a Session stays after a swap and a reload, the default of settings.json applies to the other Sessions, and a side path opens', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  const rewindId = 'c4a7e000-0000-4000-8000-000000000005';
  try {
    instance.seedFakeEngine();
    const project = path.join(instance.claudeDir, 'projects', 'C--work-demo');
    fs.mkdirSync(project, { recursive: true });
    fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'transcripts', 'chat', 'cli.jsonl'), path.join(project, `${sessionId}.jsonl`));
    const at = (second: number): string => new Date(Date.UTC(2026, 9, 5, 21, 50, second)).toISOString();
    const base = { isSidechain: false, entrypoint: 'cli', cwd: 'C:\work\demo', version: '2.1.290', sessionId: rewindId };
    const prompt = (uuid: string, parentUuid: string | null, second: number, text: string): string =>
      JSON.stringify({ ...base, type: 'user', uuid, parentUuid, timestamp: at(second), origin: { kind: 'human' }, message: { role: 'user', content: text } });
    const reply = (uuid: string, parentUuid: string, second: number, text: string): string =>
      JSON.stringify({ ...base, type: 'assistant', uuid, parentUuid, timestamp: at(second), message: { id: `m-${uuid}`, role: 'assistant', content: [{ type: 'text', text }], stop_reason: 'end_turn' } });
    fs.writeFileSync(
      path.join(project, `${rewindId}.jsonl`),
      [prompt('w1', null, 0, 'Start.'), reply('w2', 'w1', 1, 'Started.'), prompt('w3', 'w2', 5, 'A made-up first idea.'), reply('w4', 'w3', 6, 'The first idea.'), prompt('w5', 'w2', 9, 'A made-up second idea.'), reply('w6', 'w5', 10, 'The second idea.')].join('\n') + '\n',
    );
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const open = (id: string): Promise<void> => sendToServer(instance, { type: 'open-session', sessionId: id });
    const chat = page.getByTestId('chat-column');

    await open(sessionId);
    await chat.getByRole('button', { name: 'Verbose' }).click();
    await expect(chat.getByRole('button', { name: /^Worked 9m 57s/ })).toHaveAttribute('aria-expanded', 'true');
    await open(rewindId);
    await expect(chat.getByRole('button', { name: 'Normal' })).toHaveAttribute('aria-pressed', 'true');
    await open(sessionId);
    await expect(chat.getByRole('button', { name: 'Verbose' })).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(chat.getByRole('button', { name: 'Verbose' })).toHaveAttribute('aria-pressed', 'true');

    const settingsFile = path.join(instance.dataDir, 'settings.json');
    fs.writeFileSync(settingsFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')), defaultTranscriptView: 'thinking' }));
    await open(rewindId);
    await expect(chat.getByRole('button', { name: 'Thinking' })).toHaveAttribute('aria-pressed', 'true');

    const sidePath = chat.getByRole('button', { name: /^Side path · 2 messages that a rewind left/ });
    await expect(sidePath).toHaveAttribute('aria-expanded', 'false');
    await sidePath.click();
    await expect(chat.getByText('A made-up first idea.')).toBeVisible();
    await expect(chat.getByTestId('prompt-text').last()).toHaveText('A made-up second idea.');
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
