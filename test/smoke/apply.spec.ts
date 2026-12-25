import fs from 'node:fs';
import path from 'node:path';
import { chromium, expect, test, type Browser } from '@playwright/test';
import { buildFolder, readCurrent, writeCurrent } from '@harness/protocol/builds';
import { loadConfig } from '@harness/protocol/config';
import { applyBuild } from '../../tools/apply.ts';
import { restart } from '../../tools/restart.ts';
import { createTestInstance, freePort, repo, type TestInstance } from '../helpers/instance.ts';
import { launchWindow } from '../helpers/window.ts';

type RunRecord = { dir: string; line: Record<string, unknown>; ms?: number };

function copyBuild(instance: TestInstance, change: (dir: string) => void): number {
  const from = readCurrent(instance.dataDir)?.current ?? 0;
  const to = from + 1;
  const dir = buildFolder(instance.dataDir, to);
  fs.cpSync(buildFolder(instance.dataDir, from), dir, { recursive: true });
  const info = JSON.parse(fs.readFileSync(path.join(dir, 'build.json'), 'utf8')) as { number: number };
  fs.writeFileSync(path.join(dir, 'build.json'), JSON.stringify({ ...info, number: to }));
  change(dir);
  return to;
}

const env = { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts'), HARNESS_GOOD_WAIT_MS: '8000' };

test('apply: a UI build reloads the window and keeps the Draft, an engine server build restarts the engine server while a turn runs and the turn ends, and a build whose engine server fails rolls back', async () => {
  const instance = await createTestInstance();
  const records = fs
    .readFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as RunRecord);
  const at = records.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
  fs.writeFileSync(path.join(instance.claudeDir, 'fake-engine-run.jsonl'), [...records.slice(0, at), { dir: 'pause', line: {}, ms: 5000 }, ...records.slice(at)].map((record) => JSON.stringify(record)).join('\n') + '\n');
  instance.build();
  const config = loadConfig({ ...process.env, ...instance.env });
  const harness = await launchWindow(instance, env);
  try {
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Half a thought');
    await page.waitForTimeout(800);
    await page.evaluate(() => Object.assign(window, { beforeApply: true }));

    const served = (): Promise<string> => page.evaluate(() => fetch('/', { cache: 'no-store' }).then((response) => response.text()));
    const before = readCurrent(instance.dataDir);
    const ui = copyBuild(instance, (dir) => fs.appendFileSync(path.join(dir, 'ui', 'index.html'), '\n<!-- made-up UI change -->\n'));
    writeCurrent(instance.dataDir, { current: ui, lastGood: before?.current ?? ui });
    expect(await served()).not.toContain('made-up UI change');
    const serverStarts = (): number => fs.readdirSync(config.logsDir).filter((name) => name.startsWith('host')).flatMap((name) => fs.readFileSync(path.join(config.logsDir, name), 'utf8').split('\n')).filter((line) => line.includes('"server-started"')).length;
    const starts = serverStarts();
    await restart(config, 'server');
    await expect.poll(serverStarts).toBe(starts + 1);
    await expect.poll(() => served().then((text) => text.includes('made-up UI change'), () => null), { timeout: 15000 }).toBe(false);
    if (before !== null) writeCurrent(instance.dataDir, before);
    expect(await applyBuild(config, ui)).toMatchObject({ ok: true, build: ui, parts: ['ui'] });
    await expect.poll(() => page.evaluate(() => 'beforeApply' in window)).toBe(false);
    expect(await served()).toContain('made-up UI change');
    await expect(box).toHaveText('Half a thought');

    await box.fill('Run long.');
    await box.press('Enter');
    await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
    await expect.poll(() => fs.existsSync(path.join(instance.claudeDir, 'fake-engine-input.jsonl')) && fs.readFileSync(path.join(instance.claudeDir, 'fake-engine-input.jsonl'), 'utf8').includes('"type":"user"')).toBe(true);
    const server = copyBuild(instance, (dir) => fs.appendFileSync(path.join(dir, 'server', 'main.js'), '\n// made-up engine server change\n'));
    expect(await applyBuild(config, server)).toMatchObject({ ok: true, build: server, parts: ['server'] });
    await expect(page.getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });

    const bad = copyBuild(instance, (dir) => fs.writeFileSync(path.join(dir, 'server', 'main.js'), "console.log('The made-up engine server fails.');\nprocess.exit(1);\n"));
    const result = await applyBuild(config, bad);
    expect(result).toMatchObject({ ok: false, build: bad, running: server, error: 'The new build did not answer in time.' });
    expect(result?.log).toContain('The made-up engine server fails.');
    expect(readCurrent(instance.dataDir)).toEqual({ current: server, lastGood: ui });
    await expect(page.getByTestId('reconnecting')).toHaveCount(0, { timeout: 15000 });
    await expect(page.getByTestId('reply')).toHaveText('mpor');
  } finally {
    await harness.close();
    instance.dispose();
  }
});

test('apply: a window shell build waits until you do not type, and the new window has the half answer of a card, the filter text, and the caret of the old one', async () => {
  const instance = await createTestInstance();
  const records = fs
    .readFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as RunRecord);
  const at = records.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
  const questions = ['Which file?', 'Which check?'].map((question) => ({ question, header: 'Pick', options: ['One', 'Two'].map((label) => ({ label, description: 'A made-up choice' })), multiSelect: false }));
  const ask: RunRecord[] = [
    { dir: 'out', line: { type: 'control_request', request_id: 'q-1', request: { subtype: 'can_use_tool', tool_name: 'AskUserQuestion', input: { questions }, tool_use_id: 'toolu_q' } } },
    { dir: 'in', line: { type: 'control_response' } },
  ];
  fs.writeFileSync(path.join(instance.claudeDir, 'fake-engine-run.jsonl'), [...records.slice(0, at), ...ask, ...records.slice(at)].map((record) => JSON.stringify(record)).join('\n') + '\n');
  instance.build();
  const config = loadConfig({ ...process.env, ...instance.env });
  const { page } = await launchWindow(instance, { HARNESS_ENGINE: env.HARNESS_ENGINE });
  let next: Browser | undefined;
  try {
    const origin = `http://127.0.0.1:${instance.port}/`;
    await page.waitForURL(origin);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Ask me.');
    await box.press('Enter');
    await expect(page.getByTestId('step-count')).toHaveText('1 of 2');
    await box.press('2');
    await expect(page.getByTestId('step-count')).toHaveText('2 of 2');

    const windowStarts = (): number => fs.readdirSync(config.logsDir).filter((name) => name.startsWith('window-')).flatMap((name) => fs.readFileSync(path.join(config.logsDir, name), 'utf8').split('\n')).filter((line) => line.includes('"event":"started"')).length;
    const port = await freePort();
    const build = copyBuild(instance, (dir) => {
      const file = path.join(dir, 'window', 'main.js');
      fs.writeFileSync(file, `import { app as madeUp } from 'electron';\nmadeUp.commandLine.appendSwitch('remote-debugging-port', '${port}');\n${fs.readFileSync(file, 'utf8')}`);
    });
    const applied = applyBuild(config, build);
    const filter = page.getByRole('textbox', { name: 'Filter Sessions' });
    await filter.click();
    for (const letter of 'ask me for a moment') {
      await page.keyboard.type(letter);
      await page.waitForTimeout(300);
    }
    expect(windowStarts()).toBe(1);
    expect(await applied).toMatchObject({ ok: true, build, parts: ['window'] });
    expect(windowStarts()).toBe(2);

    next = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    const shown = next.contexts().flatMap((context) => context.pages()).find((item) => item.url() === origin);
    if (shown === undefined) throw new Error('The new window shows no page of the Harness.');
    await expect(shown.getByTestId('step-count')).toHaveText('2 of 2');
    const again = shown.getByRole('textbox', { name: 'Filter Sessions' });
    await expect(again).toHaveValue('ask me for a moment');
    await expect(again).toBeFocused();
  } finally {
    await next?.close();
    await instance.quit();
    instance.dispose();
  }
});

test('an engine server that crashes 3 times before it is ready shows the rescue page at the start, and Retry starts it again', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  const main = path.join(buildFolder(instance.dataDir, readCurrent(instance.dataDir)?.current ?? 0), 'server', 'main.js');
  const good = fs.readFileSync(main, 'utf8');
  fs.writeFileSync(main, "console.log('The made-up engine server fails.');\nprocess.exit(1);\n");
  const harness = await launchWindow(instance, env);
  try {
    const { page } = harness;
    await expect(page.getByRole('heading', { name: 'The Harness stopped' })).toBeVisible({ timeout: 30000 });
    await expect(page.getByText('The engine server crashed 3 times in 5 minutes.')).toBeVisible();
    fs.writeFileSync(main, good);
    await page.getByRole('link', { name: 'Retry' }).click();
    await expect(page.getByRole('textbox', { name: 'Prompt' })).toBeVisible({ timeout: 30000 });
  } finally {
    await harness.close();
    instance.dispose();
  }
});

test('a Session host that hangs before it listens shows the rescue page after the hang limit, and Retry ends it and starts it again', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  const main = path.join(buildFolder(instance.dataDir, readCurrent(instance.dataDir)?.current ?? 0), 'host', 'main.js');
  const good = fs.readFileSync(main, 'utf8');
  fs.writeFileSync(main, 'setTimeout(() => {}, 120000);\n');
  const harness = await launchWindow(instance, { ...env, HARNESS_HOST_HANG_MS: '1000' });
  try {
    const { page } = harness;
    await expect(page.getByText('The Session host did not answer in time')).toBeVisible({ timeout: 45000 });
    fs.writeFileSync(main, good);
    await page.getByRole('link', { name: 'Retry' }).click();
    await expect(page.getByRole('textbox', { name: 'Prompt' })).toBeVisible({ timeout: 30000 });
  } finally {
    await harness.close();
    instance.dispose();
  }
});

test('a UI that fails later shows the rescue page of the window shell, and Retry loads the UI again', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  const harness = await launchWindow(instance, env);
  try {
    const { page, app } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await expect(page.getByRole('textbox', { name: 'Prompt' })).toBeVisible();

    await app.evaluate(({ BrowserWindow }, url) => BrowserWindow.getAllWindows()[0]?.webContents.loadURL(url), `${page.url()}no-ui-here`);

    await expect(page.getByRole('heading', { name: 'The window did not load' })).toBeVisible({ timeout: 30000 });
    await page.screenshot({ path: path.join(repo, 'test-results', 'rescue-page.png') });
    await page.getByRole('link', { name: 'Retry' }).click();
    await expect(page.getByRole('textbox', { name: 'Prompt' })).toBeVisible();
  } finally {
    await harness.close();
    instance.dispose();
  }
});
