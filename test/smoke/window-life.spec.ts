import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { buildFolder, processHelper, readCurrent } from '@harness/protocol/builds';
import { pipeAnswers } from '@harness/protocol/pipe-client';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, windowEnv, windowExe, type HarnessWindow } from '../helpers/window.ts';

const sessionId = '5e55a0f1-0000-4000-8000-0000000000eb';

const trayLines = (dataDir: string): Array<Record<string, unknown>> =>
  fs
    .readdirSync(path.join(dataDir, 'logs'))
    .filter((file) => file.startsWith('window-'))
    .flatMap((file) => fs.readFileSync(path.join(dataDir, 'logs', file), 'utf8').split('\n'))
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as Record<string, unknown>);

test('the tray follows a Session that needs you, Close hides the window and saves its file, a second start shows it, and a kill of the window tree leaves the Session host running', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  let sleeper: ChildProcess | undefined;
  try {
    instance.seedFakeEngine();
    const project = path.join(instance.claudeDir, 'projects', 'C--work-tray');
    fs.mkdirSync(project, { recursive: true });
    const base = { isSidechain: false, entrypoint: 'cli', cwd: 'C:\work\tray', sessionId, timestamp: '2026-10-06T10:00:00.000Z' };
    fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), `${JSON.stringify({ ...base, type: 'user', uuid: 't1', parentUuid: null, message: { role: 'user', content: 'The made-up tray work.' }, origin: { kind: 'human' } })}\n`);
    instance.build();
    sleeper = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { stdio: 'ignore', windowsHide: true });
    const pid = sleeper.pid as number;
    const table = execFileSync(processHelper(buildFolder(instance.dataDir, readCurrent(instance.dataDir)?.current ?? 0)), { encoding: 'utf8', windowsHide: true });
    const procStart = table
      .split('\n')
      .filter((row) => row !== '')
      .map((row) => JSON.parse(row) as { pid: number; start: string | null })
      .find((row) => row.pid === pid)?.start;
    fs.mkdirSync(path.join(instance.claudeDir, 'sessions'));
    fs.writeFileSync(path.join(instance.claudeDir, 'sessions', `${pid}.json`), JSON.stringify({ pid, sessionId, procStart, kind: 'interactive', entrypoint: 'cli', status: 'waiting', waitingFor: 'permission prompt', statusUpdatedAt: 1793534564151 }));

    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await expect.poll(() => trayLines(instance.dataDir).findLast((line) => line.event === 'tray')).toMatchObject({ needs: 1, needing: 1, overlay: '1' });
    expect(trayLines(instance.dataDir).some((line) => line.event === 'autostart-skipped')).toBe(true);

    const visible = (): Promise<boolean> => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible() ?? false);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
    await expect.poll(visible).toBe(false);
    const file = JSON.parse(fs.readFileSync(path.join(instance.dataDir, 'window-state.json'), 'utf8')) as Record<string, unknown>;
    expect(file).toMatchObject({ autostartSet: true, closeNoticeShown: true, maximized: false });
    expect(file.bounds).toBeDefined();
    expect(await pipeAnswers(instance.pipeName)).toBe(true);

    const second = spawn(windowExe(instance), [], { env: windowEnv(instance), stdio: 'ignore', windowsHide: true });
    expect(await new Promise((resolve) => second.once('exit', resolve))).toBe(0);
    await expect.poll(visible).toBe(true);

    const windowPid = app.process().pid as number;
    execFileSync('taskkill.exe', ['/PID', String(windowPid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(await pipeAnswers(instance.pipeName)).toBe(true);
    harness = undefined;
  } finally {
    sleeper?.kill();
    if (harness !== undefined) await harness.close();
    else await instance.quit();
    instance.dispose();
  }
});
