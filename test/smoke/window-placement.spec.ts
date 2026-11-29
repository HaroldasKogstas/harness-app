import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';
import { loadConfig } from '@harness/protocol/config';
import { restart } from '../../tools/restart.ts';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const run = promisify(execFile);

type Rect = { x: number; y: number; width: number; height: number };

const facts = (harness: HarnessWindow) =>
  harness.app.evaluate(({ BrowserWindow, screen }) => {
    const window = BrowserWindow.fromId(1);
    if (window === null) throw new Error('The Harness has no window.');
    const primary = screen.getPrimaryDisplay();
    const others = screen.getAllDisplays().filter((display) => display.id !== primary.id);
    return {
      pid: process.pid,
      bounds: window.getBounds(),
      visible: window.isVisible(),
      focused: window.isFocused(),
      primary: screen.dipToScreenRect(null, primary.bounds),
      offPrimary: others.length > 0,
      otherAreas: others.map((display) => display.workArea),
    };
  });

async function windowsOnPrimary(pid: number, primary: Rect): Promise<string[]> {
  const script = path.join(repo, 'test', 'helpers', 'windows-of.ps1');
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-ProcessId', String(pid)], { windowsHide: true });
  return stdout
    .trim()
    .split(';')
    .filter((item) => item !== '')
    .filter((item) => {
      const [left = 0, top = 0, right = 0, bottom = 0] = item.split(',').map(Number);
      const x = (left + right) / 2;
      const y = (top + bottom) / 2;
      return x >= primary.x && x < primary.x + primary.width && y >= primary.y && y < primary.y + primary.height;
    });
}

async function runningFrom(folder: string): Promise<number> {
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-Command', `@(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '${folder}\\*' }).Count`], { windowsHide: true });
  return Number(stdout.trim());
}

const inside = (bounds: Rect, area: Rect): boolean =>
  bounds.x >= area.x && bounds.y >= area.y && bounds.x + bounds.width <= area.x + area.width && bounds.y + bounds.height <= area.y + area.height;

test('with the dev-only window switch, no window of the run is on the primary display, DevTools included, the window shows without the focus, and its saved bounds come back', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  const env = { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') };
  const origin = `http://127.0.0.1:${instance.port}/`;
  let harness = await launchWindow(instance, env);
  try {
    await harness.page.waitForURL(origin);
    const first = await facts(harness);
    expect(first).toMatchObject({ visible: true, focused: false });
    test.skip(!first.offPrimary, 'This PC has only the primary display.');
    expect(first.otherAreas.some((area) => inside(first.bounds, area))).toBe(true);

    await harness.app.evaluate(({ BrowserWindow }) => BrowserWindow.fromId(1)?.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'I', modifiers: ['control', 'alt'] }));
    await expect.poll(() => harness.app.evaluate(({ BrowserWindow }) => (BrowserWindow.fromId(1)?.webContents.devToolsWebContents ?? null) !== null)).toBe(true);
    await harness.page.waitForTimeout(500);
    expect(await windowsOnPrimary(first.pid, first.primary)).toEqual([]);
    expect((await facts(harness)).focused).toBe(false);

    const moved = await harness.app.evaluate(({ BrowserWindow }, area) => {
      const window = BrowserWindow.fromId(1);
      window?.setBounds({ x: area.x + 40, y: area.y + 30, width: 1100, height: 700 });
      return window?.getBounds();
    }, first.otherAreas.find((area) => inside(first.bounds, area)) as Rect);
    await harness.close();
    expect(JSON.parse(fs.readFileSync(path.join(instance.dataDir, 'window-state.json'), 'utf8'))).toEqual({ autostartSet: true, bounds: moved, maximized: false });

    harness = await launchWindow(instance, env);
    await harness.page.waitForURL(origin);
    const second = await facts(harness);
    expect(second).toMatchObject({ bounds: moved, visible: true, focused: false });
    expect(await windowsOnPrimary(second.pid, second.primary)).toEqual([]);
  } finally {
    await harness.close();
    instance.dispose();
  }
});

test('a move of the window saves its bounds, so a window restart brings the window back at the new place', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
  const stateFile = path.join(instance.dataDir, 'window-state.json');
  const saved = (): unknown => (fs.existsSync(stateFile) ? (JSON.parse(fs.readFileSync(stateFile, 'utf8')) as { bounds?: unknown }).bounds : undefined);
  try {
    await harness.page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const moved = await harness.app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.fromId(1);
      const bounds = window?.getBounds() ?? { x: 0, y: 0 };
      window?.setBounds({ x: bounds.x + 30, y: bounds.y + 20, width: 1080, height: 700 });
      return window?.getBounds();
    });
    await expect.poll(saved).toEqual(moved);
    const again = await harness.app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.fromId(1);
      const bounds = window?.getBounds() ?? { x: 0, y: 0, width: 1080, height: 700 };
      window?.setBounds({ ...bounds, x: bounds.x + 10 });
      return window?.getBounds();
    });
    const closed = new Promise((resolve) => harness.app.process().once('exit', resolve));
    expect(await restart(loadConfig({ ...process.env, ...instance.env }), 'window')).toBe('The window restarts.');
    await closed;
    expect(saved()).toEqual(again);
    const loads = (): number =>
      fs
        .readdirSync(path.join(instance.dataDir, 'logs'))
        .filter((file) => file.startsWith('window-'))
        .flatMap((file) => fs.readFileSync(path.join(instance.dataDir, 'logs', file), 'utf8').split('\n'))
        .filter((line) => line.includes('"event":"load-ui"')).length;
    await expect.poll(loads, { timeout: 30000 }).toBe(2);
  } finally {
    await instance.quit();
    await expect.poll(() => runningFrom(instance.dataDir), { timeout: 30000 }).toBe(0);
    instance.dispose();
  }
});
