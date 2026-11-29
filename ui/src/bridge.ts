import type { Bridge } from '@harness/protocol';
import { mainWindow } from '@harness/protocol/tabs';

export function copyText(text: string): void {
  const shell = bridge();
  if (shell !== undefined) shell.copy(text);
  else void navigator.clipboard.writeText(text);
}

export function bridge(): Bridge | undefined {
  return (window as Window & { harness?: Bridge }).harness;
}

export const windowId = new URLSearchParams(window.location.search).get('window') ?? mainWindow;

export const mainUi = windowId === mainWindow;

export const fronting = { until: 0 };
