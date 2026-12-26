import fs from 'node:fs';
import path from 'node:path';
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { fakeEngine, type TestInstance } from './instance.ts';

export type HarnessWindow = { app: ElectronApplication; page: Page; close(): Promise<void> };

export const clipboardFile = (instance: TestInstance): string => path.join(instance.dataDir, 'dev-clipboard.txt');

export const soundFile = (instance: TestInstance): string => path.join(instance.dataDir, 'dev-sounds.txt');

export const notifyFile = (instance: TestInstance): string => path.join(instance.dataDir, 'dev-notifications.txt');

export const dialogFile = (instance: TestInstance): string => path.join(instance.dataDir, 'dev-dialogs.txt');

export function clipboardText(instance: TestInstance): string | null {
  try {
    return fs.readFileSync(clipboardFile(instance), 'utf8');
  } catch {
    return null;
  }
}

export const windowExe = (instance: TestInstance): string => path.join(instance.dataDir, 'window', 'Harness.exe');

export function windowEnv(instance: TestInstance, env: Record<string, string> = {}): Record<string, string> {
  const parent = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined));
  return { ...parent, ...instance.env, HARNESS_DEV_WINDOWS_OFF_PRIMARY: '1', HARNESS_TEST_NO_AWAY: '1', HARNESS_DEV_CLIPBOARD_FILE: clipboardFile(instance), HARNESS_DEV_SOUND_FILE: soundFile(instance), HARNESS_DEV_NOTIFY_FILE: notifyFile(instance), HARNESS_DEV_DIALOG_FILE: dialogFile(instance), HARNESS_ENGINE: fakeEngine, ...env };
}

export async function launchWindow(instance: TestInstance, env: Record<string, string> = {}, args: string[] = []): Promise<HarnessWindow> {
  const app = await electron.launch({ executablePath: windowExe(instance), args: ['--force-prefers-no-reduced-motion', ...args], env: windowEnv(instance, env) });
  await app.context().addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) => RenderingContext | null;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return kind === 'webgl2' ? null : getContext.call(this, kind, ...rest);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  const page = await app.firstWindow();
  return {
    app,
    page,
    async close() {
      await instance.quit();
      await app.close();
    },
  };
}

export async function extraWindows(app: ElectronApplication): Promise<Page[]> {
  return app.windows().filter((page) => page.url().includes('?window='));
}
