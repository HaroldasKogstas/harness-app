/// <reference lib="dom" />
import { contextBridge, ipcRenderer, webFrame, webUtils } from 'electron';
import type { AutostartState, Bridge } from '@harness/protocol';

webFrame.setZoomFactor(ipcRenderer.sendSync('zoom-factor') as number);

if (location.protocol === 'http:') for (const [key, value] of Object.entries(ipcRenderer.sendSync('page-values') as Record<string, string>)) sessionStorage.setItem(key, value);

let leaves = false;

const keepPage = (): void => {
  window.dispatchEvent(new Event('pagehide'));
  ipcRenderer.send('page-kept', Object.fromEntries(Object.entries(sessionStorage)));
};

ipcRenderer.on('keep-page', keepPage);

const bridge: Bridge = {
  setZoom(factor) {
    webFrame.setZoomFactor(factor);
    ipcRenderer.send('set-zoom', factor);
  },
  copy(text) {
    ipcRenderer.send('copy', text);
  },
  pickFolder: (start) => ipcRenderer.invoke('pick-folder', start) as Promise<string | null>,
  autostart: () => ipcRenderer.invoke('autostart') as Promise<AutostartState>,
  setAutostart: (on) => ipcRenderer.invoke('set-autostart', on) as Promise<AutostartState>,
  pickFiles: (start) => ipcRenderer.invoke('pick-files', start) as Promise<string[]>,
  saveFile: (options) => ipcRenderer.invoke('save-file', options) as Promise<string | null>,
  openFile: (options) => ipcRenderer.invoke('open-file', options) as Promise<string | null>,
  pathOf: (file) => webUtils.getPathForFile(file) || null,
  copyImage: (file, png) => ipcRenderer.invoke('copy-image', file, png) as Promise<boolean>,
  copyFile: (file) => ipcRenderer.invoke('copy-file', file) as Promise<string | null>,
  saveImage: (file) => ipcRenderer.invoke('save-image', file) as Promise<string | null>,
  setTray(state) {
    ipcRenderer.send('tray-state', state);
  },
  showWindow() {
    ipcRenderer.send('show-window');
  },
  playSound: (file, volume) => ipcRenderer.invoke('play-sound', file, volume) as Promise<boolean>,
  notify(notice) {
    ipcRenderer.send('notify', notice);
  },
  closeNotification(id) {
    ipcRenderer.send('close-notification', id);
  },
  onNotificationClick(listener) {
    const handler = (_event: unknown, id: string): void => listener(id);
    ipcRenderer.on('notification-click', handler);
    return () => void ipcRenderer.off('notification-click', handler);
  },
  onMuteToggle(listener) {
    const handler = (): void => listener();
    ipcRenderer.on('mute-toggle', handler);
    return () => void ipcRenderer.off('mute-toggle', handler);
  },
  onTitleBarPress(listener) {
    const handler = (): void => listener();
    ipcRenderer.on('title-bar-press', handler);
    return () => void ipcRenderer.off('title-bar-press', handler);
  },
  onOpenSession(listener) {
    const handler = (_event: unknown, sessionId: string): void => listener(sessionId);
    ipcRenderer.on('open-session', handler);
    return () => void ipcRenderer.off('open-session', handler);
  },
  onAway(listener) {
    const handler = (_event: unknown, away: boolean): void => listener(away);
    ipcRenderer.on('away', handler);
    listener(ipcRenderer.sendSync('away') as boolean);
    return () => void ipcRenderer.off('away', handler);
  },
  onShown(listener) {
    const handler = (_event: unknown, shown: boolean): void => listener(shown);
    ipcRenderer.on('shown', handler);
    listener(ipcRenderer.sendSync('shown') as boolean);
    return () => void ipcRenderer.off('shown', handler);
  },
  windows(list) {
    ipcRenderer.send('windows', list);
  },
  frontWindow(window) {
    ipcRenderer.send('front-window', window);
  },
  onCloseWindow(listener) {
    const handler = (_event: unknown, window: string | null): void => listener(window);
    ipcRenderer.on('close-window', handler);
    return () => void ipcRenderer.off('close-window', handler);
  },
  onNewPage(listener) {
    const handler = (_event: unknown, leave?: boolean): void => {
      leaves = leave === true;
      listener();
    };
    ipcRenderer.on('new-page', handler);
    return () => void ipcRenderer.off('new-page', handler);
  },
  leaves() {
    if (leaves) keepPage();
    return leaves;
  },
  onOpenPreset(listener) {
    const handler = (_event: unknown, preset: string): void => listener(preset);
    ipcRenderer.on('open-preset', handler);
    return () => void ipcRenderer.off('open-preset', handler);
  },
  onNewWindow(listener) {
    const handler = (): void => listener();
    ipcRenderer.on('new-window', handler);
    return () => void ipcRenderer.off('new-window', handler);
  },
  pointer: () => ipcRenderer.invoke('pointer') as Promise<{ x: number; y: number; inside: boolean }>,
  tabDrag(on) {
    ipcRenderer.send('tab-drag', on);
  },
  onTabDrag(listener) {
    const handler = (_event: unknown, on: boolean): void => listener(on);
    ipcRenderer.on('tab-drag', handler);
    return () => void ipcRenderer.off('tab-drag', handler);
  },
  shortcutFolder: () => ipcRenderer.invoke('shortcut-folder') as Promise<string>,
  writeShortcut: (shortcut) => ipcRenderer.invoke('write-shortcut', shortcut) as Promise<{ file: string } | { error: string }>,
  showInExplorer(request) {
    ipcRenderer.send('show-in-explorer', request);
  },
  setWindowIcon(icon) {
    ipcRenderer.send('window-icon', icon);
  },
  presetIcons(icons) {
    ipcRenderer.send('preset-icons', icons);
  },
};

contextBridge.exposeInMainWorld('harness', bridge);

const partsInView = (): string => {
  const names = (selector: string): Array<string | undefined> => [...document.querySelectorAll<HTMLElement>(selector)].map((part) => part.dataset.module ?? part.dataset.railPart ?? part.dataset.testid);
  return [...names('[data-testid="main-area"] [data-testid]').slice(0, 8), ...names('[data-module], [data-rail-part]')].join(' ');
};
let answers = 0;
let waitsForFrame = false;
const answerShell = (): void => {
  ipcRenderer.send('page-answer', { frame: !waitsForFrame, ...(answers++ % 10 === 1 ? { view: partsInView() } : {}) });
  if (waitsForFrame) return;
  waitsForFrame = true;
  requestAnimationFrame(() => (waitsForFrame = false));
};
ipcRenderer.on('page-ask', answerShell);
answerShell();

if (ipcRenderer.sendSync('dev-clipboard') === true) {
  for (const kind of ['copy', 'cut']) {
    window.addEventListener(
      kind,
      (event) => {
        event.preventDefault();
        ipcRenderer.send('copy', String(document.getSelection() ?? ''));
      },
      true,
    );
  }
  window.addEventListener(
    'paste',
    (event) => {
      if (!event.isTrusted) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true,
  );
}
