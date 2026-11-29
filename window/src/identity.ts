import os from 'node:os';
import path from 'node:path';

export const appUserModelId = 'HaroldasKogstas.Harness';

export const toastActivatorClsid = '{8E07439F-433B-45B6-B12C-6904D6FF4D1F}';

export function startMenuShortcut(env: Record<string, string | undefined>): string {
  const roaming = env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(roaming, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Harness.lnk');
}
