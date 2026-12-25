import { useSyncExternalStore } from 'react';
import type { Bridge } from '@harness/protocol';
import { remoteParams } from '@harness/protocol/remote-frame';
import { mainWindow } from '@harness/protocol/tabs';

export const copied = { text: '' };

export function copyText(text: string): void {
  copied.text = text;
  const shell = bridge();
  if (shell !== undefined) shell.copy(text);
  else void navigator.clipboard.writeText(text);
}

export const remote = remoteParams(window.location.search);

export function bridge(): Bridge | undefined {
  return remote === null ? (window as Window & { harness?: Bridge }).harness : undefined;
}

export type PhoneApp = { reenter(): void; knows?(origin: string): boolean; again?(): boolean; drawn?(origin: string): void; resized?(): void; still?(): boolean };

export type PhonePage = { open(session: string, device?: string): boolean; inbox(): boolean; network(there?: boolean): void; shown(): void };

type PhoneWindow = Window & { HarnessPhone?: PhoneApp; harnessPage?: PhonePage };

export function phoneApp(): PhoneApp | undefined {
  return remote === null || window.top !== window ? undefined : (window as PhoneWindow).HarnessPhone;
}

let shownInApp = phoneApp()?.drawn === undefined;

const shownWatchers = new Set<() => void>();

const watchShown = (changed: () => void): (() => void) => {
  shownWatchers.add(changed);
  return () => shownWatchers.delete(changed);
};

export const useShownInApp = (): boolean => useSyncExternalStore(watchShown, () => shownInApp);

const networkEvent = 'harness-network';

export const tellNetwork = (there = true): void => void window.dispatchEvent(new CustomEvent(networkEvent, { detail: there }));

export function onNetwork(listener: (there: boolean) => void): () => void {
  const told = (event: Event): void => listener((event as CustomEvent<boolean>).detail);
  window.addEventListener(networkEvent, told);
  return () => window.removeEventListener(networkEvent, told);
}

export const phoneCalls: PhonePage = {
  open: () => false,
  inbox: () => false,
  network: tellNetwork,
  shown: () => {
    shownInApp = true;
    for (const changed of shownWatchers) changed();
  },
};

if (phoneApp() !== undefined) {
  (window as PhoneWindow).harnessPage = phoneCalls;
  window.history.replaceState(null, '');
}

const firstChatMs = 1500;

let told = false;

export function tellDrawn(): void {
  const app = phoneApp();
  if (told || app?.drawn === undefined) return;
  told = true;
  const until = Date.now() + firstChatMs;
  const tell = (): void => app.drawn?.(window.location.origin);
  const look = (): void => {
    if (Date.now() < until && document.querySelector('[data-testid="chat-scroll"] [data-testid="wait"], .phone-window:not([data-screen="list"]) .phone-wait') !== null) setTimeout(look, 30);
    else if (document.visibilityState === 'hidden') tell();
    else requestAnimationFrame(() => requestAnimationFrame(tell));
  };
  look();
}

export function tellResized(): void {
  const app = phoneApp();
  if (app?.resized !== undefined) requestAnimationFrame(() => requestAnimationFrame(() => app.resized?.()));
}

export const windowId = new URLSearchParams(window.location.search).get('window') ?? mainWindow;

export const mainUi = windowId === mainWindow && remote === null;

export const fronting = { until: 0 };
