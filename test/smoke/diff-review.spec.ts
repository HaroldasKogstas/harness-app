import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { compileHelper } from '@harness/protocol/builds';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';
import { choose } from '../helpers/controls.ts';

const sessionId = 'c4a7e000-0000-4000-8000-000000000138';
const otherId = 'c4a7e000-0000-4000-8000-000000000139';

test('diff review: the chip opens the Session diff, the Turn link its Turn diff, the pane state stays after a Tab swap, and off in settings.json the chip, the link, and the files chip hide', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const work = path.join(instance.dataDir, 'work');
    fs.mkdirSync(work);
    const file = path.join(work, 'a.ts');
    fs.writeFileSync(file, 'one\nTWO\nthree\n');
    const project = path.join(instance.claudeDir, 'projects', 'C--work-demo');
    fs.mkdirSync(project, { recursive: true });
    const lines = (id: string, edit: boolean): string => {
      const base = { isSidechain: false, entrypoint: 'cli', cwd: work, version: '2.1.316', sessionId: id, timestamp: '2026-11-01T09:00:00.000Z' };
      const rows = [
        { ...base, uuid: 'p1', parentUuid: null, type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: 'Make two upper case.' } },
        ...(edit
          ? [
              { ...base, uuid: 'a1', parentUuid: 'p1', type: 'assistant', message: { id: 'm1', role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_1', name: 'Edit', input: { file_path: file, old_string: 'two', new_string: 'TWO' } }] } },
              {
                ...base,
                uuid: 'r1',
                parentUuid: 'a1',
                type: 'user',
                message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'Done.' }] },
                toolUseResult: { filePath: file, oldString: 'two', newString: 'TWO', originalFile: 'one\ntwo\nthree\n', replaceAll: false, structuredPatch: [{ oldStart: 1, oldLines: 3, newStart: 1, newLines: 3, lines: [' one', '-two', '+TWO', ' three'] }], userModified: false },
              },
            ]
          : []),
        { ...base, uuid: 'z1', parentUuid: edit ? 'r1' : 'p1', type: 'assistant', message: { id: 'm9', role: 'assistant', content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn' } },
      ];
      return rows.map((row) => JSON.stringify(row)).join('\n') + '\n';
    };
    fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), lines(sessionId, true));
    fs.writeFileSync(path.join(project, `${otherId}.jsonl`), lines(otherId, false));
    instance.build();
    const env = { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') };
    const open = async (): Promise<HarnessWindow> => {
      const window = await launchWindow(instance, env);
      await window.page.waitForURL(`http://127.0.0.1:${instance.port}/`);
      await window.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
      await sendToServer(instance, { type: 'open-session', sessionId });
      return window;
    };
    harness = await open();
    const { page } = harness;
    const chat = page.getByTestId('chat-column');

    await expect(chat.getByTestId('diff-chip')).toHaveText('+1 −1');
    await chat.getByTestId('diff-chip').click();
    const pane = page.getByTestId('diff-pane');
    await expect(pane.getByRole('combobox', { name: 'Diff' })).toHaveAttribute('data-value', 'session');
    await expect(pane.getByRole('region', { name: file })).toContainText('TWO');

    await pane.getByRole('button', { name: 'Close the Diff pane' }).click();
    await expect(pane).toHaveCount(0);
    await chat.getByTestId('turn-diff-link').click();
    await expect(pane.getByRole('combobox', { name: 'Diff' })).toHaveAttribute('data-value', 'p1');
    await choose(pane.getByRole('combobox', { name: 'Diff' }), 'session');
    await chat.getByTestId('files-chip').click();
    await expect(pane.getByRole('combobox', { name: 'Diff' })).toHaveAttribute('data-value', 'p1');

    await page.keyboard.press('Control+Shift+D');
    await expect(pane).toHaveCount(0);
    await page.keyboard.press('Control+Shift+D');
    await expect(page.getByRole('region', { name: 'Diff' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('main-area').getByRole('textbox', { name: 'Prompt' })).toBeFocused();
    await sendToServer(instance, { type: 'open-session', sessionId: otherId, newTab: true });
    await expect(chat.getByTestId('diff-chip')).toHaveAttribute('aria-label', 'No changes');
    await expect(pane).toHaveCount(0);
    await sendToServer(instance, { type: 'open-session', sessionId, newTab: true });
    await expect(pane.getByRole('combobox', { name: 'Diff' })).toHaveAttribute('data-value', 'p1');

    await harness.close();
    const settingsFile = path.join(instance.dataDir, 'settings.json');
    fs.writeFileSync(settingsFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')), extensions: { 'diff-review': false } }));
    harness = await open();
    const plain = harness.page.getByTestId('chat-column');
    await expect(plain.getByTestId('reply')).toBeVisible();
    await expect(plain.getByTestId('diff-chip')).toHaveCount(0);
    await expect(plain.getByTestId('turn-diff-link')).toHaveCount(0);
    await expect(plain.getByTestId('files-chip')).toHaveCount(0);
    await expect(harness.page.getByTestId('diff-pane')).toHaveCount(0);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('diff review: Uncommitted shows a git change of the Session folder, and the diffs update live after a file event and a new edit in the transcript', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const work = path.join(instance.dataDir, 'work');
    fs.mkdirSync(work);
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_')));
    const git = (...args: string[]): void => void execFileSync('git', args, { cwd: work, env, stdio: 'ignore', windowsHide: true });
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test');
    const tracked = path.join(work, 'tracked.txt');
    fs.writeFileSync(tracked, 'first\n');
    const a = path.join(work, 'a.ts');
    fs.writeFileSync(a, 'x\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'start');
    const project = path.join(instance.claudeDir, 'projects', 'C--work-git');
    fs.mkdirSync(project, { recursive: true });
    const transcript = path.join(project, `${sessionId}.jsonl`);
    const base = { isSidechain: false, entrypoint: 'cli', cwd: work, version: '2.1.316', sessionId, timestamp: '2026-11-01T09:00:00.000Z' };
    const line = (row: object): string => `${JSON.stringify({ ...base, ...row })}\n`;
    fs.writeFileSync(
      transcript,
      line({ uuid: 'p1', parentUuid: null, type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: 'Wait.' } }) +
        line({ uuid: 'z1', parentUuid: 'p1', type: 'assistant', message: { id: 'm1', role: 'assistant', content: [{ type: 'text', text: 'Waiting.' }], stop_reason: 'end_turn' } }),
    );
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await harness.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    await sendToServer(instance, { type: 'open-session', sessionId });
    const chat = page.getByTestId('chat-column');
    await expect(chat.getByTestId('diff-chip')).toHaveAttribute('aria-label', 'No changes');

    await chat.getByTestId('diff-chip').click();
    const pane = page.getByTestId('diff-pane');
    await choose(pane.getByRole('combobox', { name: 'Diff' }), 'uncommitted');
    await expect(pane.getByText('No changes')).toBeVisible();
    fs.writeFileSync(tracked, 'first\nsecond\n');
    await expect(pane.getByRole('region', { name: tracked })).toContainText('second');

    fs.appendFileSync(
      transcript,
      line({ uuid: 'p2', parentUuid: 'z1', type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: 'Edit a.' } }) +
        line({ uuid: 'c2', parentUuid: 'p2', type: 'assistant', message: { id: 'm2', role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_2', name: 'Edit', input: {} }] } }) +
        line({ uuid: 'r2', parentUuid: 'c2', type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_2', content: 'Done.' }] }, toolUseResult: { filePath: a, oldString: 'w', newString: 'x', originalFile: 'w\n', replaceAll: false, structuredPatch: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-w', '+x'] }], userModified: false } }) +
        line({ uuid: 'z2', parentUuid: 'r2', type: 'assistant', message: { id: 'm3', role: 'assistant', content: [{ type: 'text', text: 'Edited.' }], stop_reason: 'end_turn' } }),
    );
    await expect(chat.getByTestId('diff-chip')).toHaveText('+1 −1');
    await choose(pane.getByRole('combobox', { name: 'Diff' }), 'session');
    await expect(pane.getByRole('region', { name: a })).toContainText('x');
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('diff comments: two comments on Uncommitted, sent during a turn, go to the Queue as one Prompt in the fixed form, and reach the Engine after the turn', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    type RunRecord = { dir: string; line: Record<string, unknown>; ms?: number };
    const records = fs
      .readFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), 'utf8')
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line) as RunRecord);
    const at = records.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
    fs.writeFileSync(path.join(instance.claudeDir, 'fake-engine-run.jsonl'), [...records.slice(0, at), { dir: 'pause', line: {}, ms: 10000 }, ...records.slice(at)].map((record) => JSON.stringify(record)).join('\n') + '\n');
    const work = path.join(instance.dataDir, 'work');
    fs.mkdirSync(work);
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_')));
    const git = (...args: string[]): void => void execFileSync('git', args, { cwd: work, env, stdio: 'ignore', windowsHide: true });
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test');
    const file = path.join(work, 'a.txt');
    fs.writeFileSync(file, 'one\ntwo\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'start');
    fs.writeFileSync(file, 'one\nTWO\nthree\n');
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await harness.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    await sendToServer(instance, { type: 'tab-new-session', newTab: true, folder: work });
    const box = page.getByTestId('main-area').getByRole('textbox', { name: 'Prompt' });
    await box.fill('Work long.');
    await box.press('Enter');
    await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();

    await page.keyboard.press('Control+Shift+D');
    const pane = page.getByTestId('diff-pane');
    await choose(pane.getByRole('combobox', { name: 'Diff' }), 'uncommitted');
    await pane.getByRole('button', { name: 'Comment on line 2' }).first().click();
    await pane.getByRole('textbox', { name: 'Diff comment' }).fill('Upper case?');
    await pane.getByRole('textbox', { name: 'Diff comment' }).press('Enter');
    await pane.getByRole('button', { name: 'Comment on a.txt' }).click();
    await pane.getByRole('textbox', { name: 'Diff comment' }).fill('Why this file?');
    await pane.getByRole('textbox', { name: 'Diff comment' }).press('Enter');
    await expect(pane.getByTestId('diff-comment')).toHaveCount(2);
    await pane.getByRole('button', { name: 'Send 2 comments' }).click();

    await expect(page.getByTestId('queue-row').filter({ hasText: 'Diff comment' })).toBeVisible();
    await expect(pane.getByTestId('diff-comment')).toHaveCount(0);
    const input = path.join(instance.claudeDir, 'fake-engine-input.jsonl');
    await expect.poll(() => (fs.existsSync(input) ? fs.readFileSync(input, 'utf8') : ''), { timeout: 30000 }).toContain('Why this file?');
    const sent = fs.readFileSync(input, 'utf8');
    expect(sent).toContain('**Diff comment** · `');
    expect(sent).toContain('a.txt:2` · Uncommitted');
    expect(sent).toContain('> two');
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('Open in Rider runs the Rider of the Rider path with diff, a read-only old copy in the diff temp folder, and the real file', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const stubDir = path.join(instance.dataDir, 'stub-rider');
    fs.mkdirSync(stubDir);
    const source = path.join(stubDir, 'stub.cs');
    fs.writeFileSync(source, 'class Stub { static void Main(string[] args) { System.IO.File.WriteAllText(System.IO.Path.Combine(System.AppDomain.CurrentDomain.BaseDirectory, "args.txt"), string.Join("\\n", args)); } }');
    const stub = path.join(stubDir, 'rider64.exe');
    compileHelper(source, stub);
    const settingsFile = path.join(instance.dataDir, 'settings.json');
    fs.writeFileSync(settingsFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')), riderPath: stub }));
    const work = path.join(instance.dataDir, 'work');
    fs.mkdirSync(work);
    const file = path.join(work, 'a.ts');
    fs.writeFileSync(file, 'one\nTWO\n');
    const project = path.join(instance.claudeDir, 'projects', 'C--work-rider');
    fs.mkdirSync(project, { recursive: true });
    const base = { isSidechain: false, entrypoint: 'cli', cwd: work, version: '2.1.316', sessionId, timestamp: '2026-11-01T09:00:00.000Z' };
    const rows = [
      { ...base, uuid: 'p1', parentUuid: null, type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: 'Upper case.' } },
      { ...base, uuid: 'a1', parentUuid: 'p1', type: 'assistant', message: { id: 'm1', role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_1', name: 'Edit', input: {} }] } },
      { ...base, uuid: 'r1', parentUuid: 'a1', type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'Done.' }] }, toolUseResult: { filePath: file, oldString: 'two', newString: 'TWO', originalFile: 'one\ntwo\n', replaceAll: false, structuredPatch: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, lines: [' one', '-two', '+TWO'] }], userModified: false } },
      { ...base, uuid: 'z1', parentUuid: 'r1', type: 'assistant', message: { id: 'm9', role: 'assistant', content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn' } },
    ];
    fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), rows.map((row) => JSON.stringify(row)).join('\n') + '\n');
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await harness.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    await sendToServer(instance, { type: 'open-session', sessionId });
    await page.getByTestId('chat-column').getByTestId('diff-chip').click();
    await page.getByTestId('diff-pane').getByRole('button', { name: 'Open a.ts in Rider' }).click();

    const record = path.join(stubDir, 'args.txt');
    await expect.poll(() => fs.existsSync(record)).toBe(true);
    const [command, left, right] = fs.readFileSync(record, 'utf8').split('\n');
    expect(command).toBe('diff');
    expect(left?.startsWith(path.join(instance.dataDir, 'tmp', 'diff'))).toBe(true);
    expect(fs.readFileSync(left as string, 'utf8')).toBe('one\ntwo\n');
    expect(right).toBe(file);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
