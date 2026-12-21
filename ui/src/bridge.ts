import type { Bridge } from '@harness/protocol';
import { remoteParams } from '@harness/protocol/remote-frame';
import { mainWindow } from '@harness/protocol/tabs';

export function copyText(text: string): void {
  const shell = bridge();
  if (shell !== undefined) shell.copy(text);
  else void navigator.clipboard.writeText(text);
}

export const remote = remoteParams(window.location.search);

export function bridge(): Bridge | undefined {
  return remote === null ? (window as Window & { harness?: Bridge }).harness : undefined;
}

export function phoneApp(): { reenter(): void } | undefined {
  return remote === null ? undefined : (window as Window & { HarnessPhone?: { reenter(): void } }).HarnessPhone;
}

export const windowId = new URLSearchParams(window.location.search).get('window') ?? mainWindow;

export const mainUi = windowId === mainWindow && remote === null;

export const fronting = { until: 0 };
