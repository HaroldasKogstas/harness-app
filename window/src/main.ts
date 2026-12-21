import fs from 'node:fs';
import type net from 'node:net';
import path from 'node:path';
import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, powerMonitor, screen, session, shell, systemPreferences, Tray } from 'electron';
import { appendApply, buildFolder, explorerHelper, readCurrent, startCommand, writeCurrent } from '@harness/protocol/builds';
import { loadConfig, type HarnessConfig } from '@harness/protocol/config';
import { keyMap, keyOf } from '@harness/protocol/keys';
import { createLineSplitter } from '@harness/protocol/lines';
import { createLog, keepRunning, type Log } from '@harness/protocol/log';
import { hostLine, parseHostLine, type PipeMessage } from '@harness/protocol/pipe';
import { connectHost, readToken, serverReady } from '@harness/protocol/pipe-client';
import { defaultSettings, defaultWindowZoom, settingsFrom, waterLooks, zoomFactor, type WaterLook } from '@harness/protocol/settings';
import { emptyTray, taskbarBadge, trayDot, trayTooltip, type TaskbarBadge, type TrayState } from '@harness/protocol/tray';
import { appUserModelId, startMenuShortcut, toastActivatorClsid } from './identity.ts';
import { copyText, devArea, devClipboardFile, devExtra, devKeepInside, devNotifyFile, devPlace, devSoundFile, devToggleDevTools, devWindows } from './dev-windows.ts';
import { activate, createNotifications } from './notifications.ts';
import { holdSessionEnd } from './session-end.ts';
import { updateItems } from './update-item.ts';
import { noUpdate, type UpdateState } from '@harness/protocol/update';
import { createSoundPlayer } from './sound-player.ts';
import { connectOrStart, processRuns, startOutsideTree } from './host-start.ts';
import { readWindowFile, readWindowState, relaunchArgs, restoreWindow, saveLater, startsHidden, updateWindowFile } from './placement.ts';
import { crashLoop } from '@harness/protocol/crash-loop';
import { rescuePage } from './rescue.ts';
import { bubblePixels, pulseTimer, trayIconPixels, whenChanged, type Dot, type IconLook } from './tray-icon.ts';
import { frameCount } from '@harness/protocol/taskbar-icon';
import { taskbarAnimation, type TaskbarAnimation } from './taskbar-animation.ts';
import { contextMenuItems } from './context-menu.ts';
import { watchAway } from './away.ts';
import { rendererErrors } from './renderer-errors.ts';
import { autostartState, stubAutostart } from './autostart.ts';
import { gitPreset, mainWindow, type WindowInfo } from '@harness/protocol/tabs';
import { boundsKey, extraBounds, placeIcon, presetAppId, presetOf, readWindowsFile, shortcutAllowed, shortcutCheck, shortcutFolder, shortcutName, updateWindowsFile, windowMin, withShortcut } from './windows.ts';
import { appIconFile, appIconOf, appIcons, type AppIcon } from '@harness/protocol/app-icons';
import { createCrashNotices } from './crash-notices.ts';
import { createImageJobs } from './images.ts';
import { copyFile, explorerPlace, showInExplorer } from './explorer.ts';
import { folderPicks, startFolder } from './folder-pick.ts';
import { frameLoads, frameSources, noFrames, originOf, permitted } from './frames.ts';

let harnessOrigin: string | null = null;
let quitting = false;

const titleBar = { color: '#00000000', symbolColor: '#a3a39e', height: 50 };

const titleBarOverlay = (zoom: number): Electron.TitleBarOverlayOptions => ({ ...titleBar, height: Math.round(titleBar.height * zoom) });

function savedZoom(settingsFile: string): number {
  try {
    return zoomFactor(settingsFrom(JSON.parse(fs.readFileSync(settingsFile, 'utf8')) as Record<string, unknown>).settings.zoom);
  } catch {
    return zoomFactor(defaultWindowZoom);
  }
}

function savedWater(settingsFile: string): WaterLook | null {
  try {
    const saved = JSON.parse(fs.readFileSync(settingsFile, 'utf8')) as { glyphWater?: unknown; glyphWaterLook?: unknown };
    return saved.glyphWater === false ? null : (waterLooks.find((look) => look === saved.glyphWaterLook) ?? defaultSettings.glyphWaterLook);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? defaultSettings.glyphWaterLook : null;
  }
}

if (process.env.APPDATA !== undefined) app.setPath('userData', path.join(process.env.APPDATA, 'Harness'));
if (!app.requestSingleInstanceLock()) app.exit(0);

app.setAppUserModelId(appUserModelId);
app.setToastActivatorCLSID(toastActivatorClsid);
Menu.setApplicationMenu(null);

function ensureShortcut(log: Log): void {
  const file = startMenuShortcut(process.env);
  if (fs.existsSync(file)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const written = shell.writeShortcutLink(file, 'create', { target: process.execPath, appUserModelId, toastActivatorClsid, description: 'Harness' });
  log('shortcut', { file, written });
}

function writePresetShortcut(shortcut: { preset: string; name: string; folder: string; icon: string }, dataDir: string): { file: string } | { error: string } {
  if (!shortcutAllowed(process.env, dataDir, shortcut.folder)) return { error: 'A test instance writes shortcuts only into its own data folder.' };
  try {
    fs.mkdirSync(shortcut.folder, { recursive: true });
    const file = path.join(shortcut.folder, `${shortcutName(shortcut.name)}.lnk`);
    const written = shell.writeShortcutLink(file, fs.existsSync(file) ? 'replace' : 'create', { target: process.execPath, args: `--window=${shortcut.preset}`, appUserModelId: presetAppId(shortcut.preset), description: shortcut.name, icon: shortcut.icon, iconIndex: 0 });
    return written ? { file } : { error: `Windows did not write ${file}.` };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

function writeHarnessShortcut(folder: string, dataDir: string, icon: string): { file: string; kept: boolean } | { error: string } {
  if (!shortcutAllowed(process.env, dataDir, folder)) return { error: 'A test instance writes shortcuts only into its own data folder.' };
  try {
    fs.mkdirSync(folder, { recursive: true });
    const file = path.join(folder, 'Harness.lnk');
    if (fs.existsSync(file)) return { file, kept: true };
    const written = shell.writeShortcutLink(file, 'create', { target: process.execPath, appUserModelId, description: 'Harness', icon, iconIndex: 0 });
    return written ? { file, kept: false } : { error: `Windows did not write ${file}.` };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

const uiShellMs = 10_000;
let hostSocket: net.Socket | null = null;
let reloadUi = (): void => {};
let onHostMessage = (_message: PipeMessage): void => {};
let lastUpdate: UpdateState = noUpdate;
let onHostGone = (): void => {};
let sessionEndAt = -Infinity;
const inSessionEnd = (): boolean => Date.now() - sessionEndAt < 120_000;
let beforeLeave = (): void => {};

const toHost = (message: PipeMessage): void => void hostSocket?.write(hostLine(message));

let hostHung = (_pid: number): Promise<'retry' | 'roll-back'> => Promise.resolve('retry');

async function serverPort(config: HarnessConfig, log: Log): Promise<number> {
  const fallBack = (to: number, failed: number, error: string): void => {
    log('host-fall-back', { to, failed });
    writeCurrent(config.dataDir, { current: to, lastGood: to });
    appendApply(config.dataDir, { build: failed, ok: false, running: to, parts: ['host'], error, log: '', time: new Date().toISOString() });
  };
  const connect = () =>
    connectOrStart({
      connect: () => connectHost(config),
      current: () => readCurrent(config.dataDir),
      start(build) {
        const host = startCommand(config.dataDir, 'host', build);
        log('start-host', { main: host.args[0] });
        return startOutsideTree(host, process.env);
      },
      runs: processRuns,
      fallBack: (to, failed) => fallBack(to, failed, 'The Session host ended without an answer.'),
      sessionEnds(build) {
        if (!inSessionEnd()) return false;
        log('host-kept', { build });
        return true;
      },
      hangMs: Number(process.env.HARNESS_HOST_HANG_MS) || undefined,
    });
  let socket = await connect();
  while (socket !== null && 'hung' in socket) {
    log('host-hung', { pid: socket.hung });
    const choice = await hostHung(socket.hung);
    try {
      process.kill(socket.hung);
    } catch {}
    const builds = readCurrent(config.dataDir);
    if (choice === 'roll-back' && builds !== null && builds.lastGood !== builds.current) fallBack(builds.lastGood, builds.current, 'The Session host did not answer.');
    socket = await connect();
  }
  if (socket === null) throw new Error(inSessionEnd() ? 'Windows ended the Session host for a shutdown or a sign-out. Retry starts it again.' : 'The Session host did not start.');
  socket.on(
    'data',
    createLineSplitter((line) => {
      const message = parseHostLine(line);
      if (message === null) return;
      if (message.__host === 'update-state') lastUpdate = message.state;
      if (message.__host === 'reload-window') reloadUi();
      if (message.__host === 'quit-window') {
        log('quit-window');
        quitting = true;
        app.quit();
        return;
      }
      if (message.__host === 'restart-window' || message.__host === 'replace-window') {
        log(message.__host);
        quitting = true;
        beforeLeave();
        if (message.__host === 'restart-window') app.relaunch({ args: relaunchArgs(process.argv) });
        app.exit(0);
        return;
      }
      onHostMessage(message);
    }),
  );
  socket.on('close', () => {
    if (!quitting && hostSocket === socket) onHostGone();
  });
  hostSocket = socket;
  return serverReady(socket);
}

function fitBounds(window: BrowserWindow, bounds: Electron.Rectangle): void {
  window.setBounds(bounds);
  const got = window.getBounds();
  if (got.width !== bounds.width || got.height !== bounds.height) window.setBounds({ ...bounds, width: 2 * bounds.width - got.width, height: 2 * bounds.height - got.height });
}

const badgeImage = (badge: NonNullable<TaskbarBadge>): Electron.NativeImage => {
  const image = nativeImage.createFromBitmap(bubblePixels(16, badge.label, badge.kind), { width: 16, height: 16 });
  for (const size of [20, 24, 32]) image.addRepresentation({ scaleFactor: size / 16, width: size, height: size, buffer: bubblePixels(size, badge.label, badge.kind) });
  return image;
};

const iconOf = (dot: Dot, muted = false, update = false, frame: number | null = null, look: IconLook = 'breath'): Electron.NativeImage => {
  const image = nativeImage.createFromBitmap(trayIconPixels(16, dot, muted, update, frame, look), { width: 16, height: 16 });
  image.addRepresentation({ scaleFactor: 2, width: 32, height: 32, buffer: trayIconPixels(32, dot, muted, update, frame, look) });
  return image;
};

const trayFramesMade = new Map<string, Electron.NativeImage[]>();

const framesOf = (key: string, count: number, paint: (frame: number) => Electron.NativeImage): Electron.NativeImage[] => {
  const made = trayFramesMade.get(key) ?? Array.from({ length: count }, (_, frame) => paint(frame));
  trayFramesMade.set(key, made);
  return made;
};

const animationsOff = (): boolean => systemPreferences.getAnimationSettings().prefersReducedMotion;

function showWindow(window: BrowserWindow): void {
  if (window.isMinimized()) window.restore();
  if (devWindows) window.showInactive();
  else {
    window.show();
    window.focus();
  }
}

type ShellActions = { showAll(): void; openSession(sessionId: string): void; newWindow(): void };

function startTray(window: BrowserWindow, log: Log, askShutdown: (kind: 'quit' | 'restart') => void, taskbar: TaskbarAnimation & Pick<BrowserWindow, 'setOverlayIcon'>, actions: ShellActions): (next: { state?: TrayState; update?: UpdateState }) => void {
  const tray = devWindows ? null : new Tray(iconOf(null));
  let shown = '';
  let state = emptyTray;
  let updateState = noUpdate;
  let trayFrames: Electron.NativeImage[] | null = null;
  let taskbarPulse = false;
  const pulse = pulseTimer((tick) => {
    if (animationsOff()) return render({ state, updateState, still: true });
    if (trayFrames !== null) tray?.setImage(trayFrames[tick % trayFrames.length]!);
    taskbar.frame(tick);
  });
  const render = whenChanged(({ state, updateState, still }: { state: TrayState; updateState: UpdateState; still: boolean }): void => {
    const dot = trayDot(state);
    const marks = [state.muted === true, updateState.available || updateState.running] as const;
    const look = still || state.animation === 'none' ? null : (state.animation ?? 'morph');
    trayFrames = tray !== null && dot === 'running' && look !== null ? framesOf(JSON.stringify([...marks, look]), frameCount(look), (frame) => iconOf(dot, ...marks, frame, look)) : null;
    tray?.setImage(trayFrames?.[0] ?? iconOf(dot, ...marks));
    tray?.setToolTip(trayTooltip(state));
    const badge = taskbarBadge(state);
    taskbar.setOverlayIcon(badge === null ? null : badgeImage(badge), badge?.description ?? '');
    taskbarPulse = taskbar.show(state.running > 0, look);
    pulse(trayFrames !== null || taskbarPulse);
    tray?.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Open Harness', click: actions.showAll },
        { label: 'New window', click: actions.newWindow },
        ...(state.needing.length === 0 ? [] : [{ type: 'separator' as const }, ...state.needing.map((item) => ({ label: item.name, click: () => actions.openSession(item.sessionId) }))]),
        { type: 'separator' },
        { label: 'Mute sounds', type: 'checkbox', checked: state.muted === true, click: () => window.webContents.send('mute-toggle') },
        { type: 'separator' },
        { label: 'Restart', submenu: [{ label: 'Engine server', click: () => toHost({ __host: 'restart', part: 'server' }) }, { label: 'Window', click: () => toHost({ __host: 'restart', part: 'window' }) }] },
        { label: 'Roll back', click: () => toHost({ __host: 'roll-back' }) },
        ...updateItems(updateState, () => toHost({ __host: 'update' })),
        { type: 'separator' },
        { label: 'Full restart', click: () => askShutdown('restart') },
        { label: 'Quit Harness', click: () => askShutdown('quit') },
      ]),
    );
    const facts = JSON.stringify({ running: state.running, needs: state.needs, needing: state.needing.length, muted: state.muted === true, update: updateState.running ? 'running' : updateState.available, overlay: badge?.label ?? null, animation: look ?? 'still', icon: state.running > 0 ? 'running' : 'resting', pulse: trayFrames !== null || taskbarPulse });
    if (facts !== shown) log('tray', JSON.parse(facts) as Record<string, number | boolean | string>);
    shown = facts;
  });
  tray?.on('click', actions.showAll);
  render({ state, updateState, still: animationsOff() });
  return (next) => {
    state = next.state ?? state;
    updateState = next.update ?? updateState;
    render({ state, updateState, still: animationsOff() });
  };
}

function openExternally(url: string): void {
  if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
}

function shellAction(input: Electron.Input): string | undefined {
  const key = keyOf({ code: input.code, ctrlKey: input.control, altKey: input.alt, shiftKey: input.shift, metaKey: input.meta });
  return keyMap.find((row) => row.windowShell === true && key !== null && row.keys.includes(key))?.action;
}

function guard(window: BrowserWindow): void {
  window.webContents.on('will-navigate', (event, url) => {
    if (harnessOrigin === null || new URL(url).origin !== harnessOrigin) {
      event.preventDefault();
      openExternally(url);
    }
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternally(url);
    return { action: 'deny' };
  });
  window.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && shellAction(input) === 'devtools') {
      if (devWindows) devToggleDevTools(window, BrowserWindow, screen.getDisplayMatching(window.getBounds()).workArea);
      else window.webContents.toggleDevTools();
      event.preventDefault();
    }
  });
}

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const log = createLog(config.logsDir, 'window');
  keepRunning(log);
  if (config.settingsProblem !== null) log('settings-defaults', { problem: config.settingsProblem });
  log('started', { electron: process.versions.electron });
  nativeTheme.themeSource = 'dark';
  ensureShortcut(log);
  let zoom = savedZoom(config.settingsFile);
  const stateFile = path.join(config.dataDir, 'window-state.json');
  const windowsFile = path.join(config.dataDir, 'windows.json');
  const shortcutsAt = (): string => shortcutFolder(process.env, config.dataDir, () => app.getPath('desktop'));
  const harnessIco = path.join(path.dirname(process.execPath), 'Harness.ico');
  const iconFiles = new Map(appIcons.flatMap((icon) => {
    const file = placeIcon(path.join(import.meta.dirname, 'icons', appIconFile(icon)), path.join(config.dataDir, 'icons'));
    return file === null ? [] : [[icon, file] as const];
  }));
  const iconFile = (icon: AppIcon): string => iconFiles.get(icon) ?? harnessIco;
  const presetIcons = new Map<string, AppIcon>([[gitPreset.id, gitPreset.icon]]);
  const writeShortcut = (shortcut: { preset: string; name: string; folder: string; icon?: AppIcon | null }): { file: string } | { error: string } => {
    const result = writePresetShortcut({ ...shortcut, icon: iconFile(shortcut.icon ?? presetIcons.get(shortcut.preset) ?? 'harness') }, config.dataDir);
    if ('file' in result) updateWindowsFile(windowsFile, (current) => withShortcut(current, shortcut.preset, result.file));
    return result;
  };
  const gitShortcut = path.join(shortcutsAt(), `${shortcutName(gitPreset.name)}.lnk`);
  if (readWindowsFile(windowsFile).gitShortcut !== true) {
    log('git-shortcut', writeShortcut({ preset: gitPreset.id, name: gitPreset.name, folder: shortcutsAt() }));
    updateWindowsFile(windowsFile, (current) => ({ ...current, gitShortcut: true }));
  } else if (readWindowsFile(windowsFile).shortcuts?.[gitPreset.id] === undefined) updateWindowsFile(windowsFile, (current) => withShortcut(current, gitPreset.id, gitShortcut));
  if (readWindowsFile(windowsFile).harnessShortcut !== true) {
    log('harness-shortcut', writeHarnessShortcut(shortcutsAt(), config.dataDir, iconFile('harness')));
    updateWindowsFile(windowsFile, (current) => ({ ...current, harnessShortcut: true }));
  }
  const updateShortcuts = (): void => {
    const recorded = readWindowsFile(windowsFile).shortcuts ?? {};
    const kept = Object.fromEntries(
      Object.entries(recorded).map(([preset, files]) => {
        const icon = presetIcons.get(preset);
        return [
          preset,
          files.filter((file) => {
            if (icon === undefined) return true;
            let link: Electron.ShortcutDetails | null = null;
            try {
              link = fs.existsSync(file) ? shell.readShortcutLink(file) : null;
            } catch {}
            const check = shortcutCheck(link, process.execPath, preset, iconFile(icon));
            if (link !== null && check === 'update') log('shortcut-icon', { file, icon, written: shell.writeShortcutLink(file, 'update', { target: link.target, icon: iconFile(icon), iconIndex: 0 }) });
            return check !== 'gone';
          }),
        ];
      }),
    );
    if (JSON.stringify(kept) !== JSON.stringify(recorded)) updateWindowsFile(windowsFile, (current) => ({ ...current, shortcuts: kept }));
  };
  updateShortcuts();
  if (readWindowFile(stateFile).autostartSet !== true) {
    if (process.env.HARNESS_DATA_DIR === undefined) app.setLoginItemSettings({ openAtLogin: true, path: process.execPath, args: ['--hidden'] });
    else log('autostart-skipped', { reason: 'test instance' });
    updateWindowFile(stateFile, { autostartSet: true });
  }
  const startPreset = presetOf(process.argv);
  const hidden = startsHidden(process.argv, readWindowFile(stateFile)) || startPreset !== null;
  if (readWindowFile(stateFile).restartHidden === true) updateWindowFile(stateFile, { restartHidden: undefined });
  const restored = restoreWindow(screen.getAllDisplays().map((display) => display.workArea), readWindowState(stateFile));
  const place = devWindows ? devPlace(screen.getAllDisplays(), screen.getPrimaryDisplay().id, restored) : restored;
  const window = new BrowserWindow({
    ...(place?.bounds ?? { width: 1100, height: 800 }),
    show: false,
    focusable: !devWindows,
    minWidth: windowMin.width,
    minHeight: windowMin.height,
    title: 'Harness',
    icon: iconFile('harness'),
    backgroundColor: '#0f0f0f',
    titleBarStyle: 'hidden',
    titleBarOverlay: titleBarOverlay(zoom),
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, preload: path.join(import.meta.dirname, 'preload.js') },
  });
  const devDisplay = devWindows && place !== null ? devArea(screen.getAllDisplays(), screen.getPrimaryDisplay().id, place.bounds) : undefined;
  if (devDisplay !== undefined) devKeepInside(window, devDisplay);
  const extras = new Map<string, { window: BrowserWindow; info: WindowInfo; shown: boolean; save(): void }>();
  const allWindows = (): BrowserWindow[] => [window, ...[...extras.values()].map((extra) => extra.window)].filter((item) => !item.isDestroyed());
  const ownerOf = (contents: Electron.WebContents): BrowserWindow => BrowserWindow.fromWebContents(contents) ?? window;
  const focusedWindow = (): BrowserWindow => BrowserWindow.getFocusedWindow() ?? window;
  ipcMain.on('zoom-factor', (event) => {
    event.returnValue = zoom;
  });
  const loginItem = { path: process.execPath, args: ['--hidden'] };
  const stub = process.env.HARNESS_DATA_DIR === undefined ? null : stubAutostart(path.join(config.dataDir, 'autostart-stub.json'));
  ipcMain.handle('autostart', () => stub?.get() ?? autostartState(app.getLoginItemSettings(loginItem)));
  ipcMain.handle('set-autostart', (_event, on: unknown) => {
    if (typeof on !== 'boolean') return stub?.get() ?? autostartState(app.getLoginItemSettings(loginItem));
    if (stub !== null) return stub.set(on);
    app.setLoginItemSettings({ ...loginItem, openAtLogin: on });
    log('autostart', { on });
    return autostartState(app.getLoginItemSettings(loginItem));
  });
  const picks = folderPicks(path.join(config.dataDir, 'last-folder.txt'));
  ipcMain.handle('pick-folder', async (event, start: unknown) => {
    const defaultPath = picks.start(typeof start === 'string' ? start : null);
    const picked = (await dialog.showOpenDialog(ownerOf(event.sender), { properties: ['openDirectory'], ...(defaultPath === undefined ? {} : { defaultPath }) })).filePaths[0] ?? null;
    if (picked !== null) picks.picked(picked);
    return picked;
  });
  const dialogStub = process.env.HARNESS_DATA_DIR === undefined ? null : path.join(config.dataDir, 'dialog-stub.json');
  const stubbed = (kind: 'save' | 'open'): string | null | undefined => {
    if (dialogStub === null || !fs.existsSync(dialogStub)) return undefined;
    const value = (JSON.parse(fs.readFileSync(dialogStub, 'utf8')) as Record<string, unknown>)[kind];
    return typeof value === 'string' ? value : null;
  };
  ipcMain.handle('save-file', async (event, options: unknown) => {
    const stub = stubbed('save');
    if (stub !== undefined) return stub;
    const { defaultPath, filters } = (options ?? {}) as { defaultPath?: unknown; filters?: unknown };
    const result = await dialog.showSaveDialog(ownerOf(event.sender), { ...(typeof defaultPath === 'string' ? { defaultPath } : {}), ...(Array.isArray(filters) ? { filters: filters as Electron.FileFilter[] } : {}) });
    return result.canceled || result.filePath === '' ? null : result.filePath;
  });
  ipcMain.handle('open-file', async (event, options: unknown) => {
    const stub = stubbed('open');
    if (stub !== undefined) return stub;
    const { filters } = (options ?? {}) as { filters?: unknown };
    const result = await dialog.showOpenDialog(ownerOf(event.sender), { properties: ['openFile'], ...(Array.isArray(filters) ? { filters: filters as Electron.FileFilter[] } : {}) });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
  ipcMain.handle('pick-files', async (event, start: unknown) => {
    const defaultPath = typeof start === 'string' ? startFolder(start, null, fs.existsSync) : undefined;
    return (await dialog.showOpenDialog(ownerOf(event.sender), { properties: ['openFile', 'multiSelections'], ...(defaultPath === undefined ? {} : { defaultPath }) })).filePaths;
  });
  ipcMain.on('copy', (_event, text: unknown) => {
    if (typeof text === 'string') copyText(text, clipboard, devClipboardFile);
  });
  const images = createImageJobs({
    thumbnail: (file, width) => nativeImage.createThumbnailFromPath(file, { width, height: width }),
    fromPath: (file) => nativeImage.createFromPath(file),
    writeImage: (image) => void clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(image.toPNG())], { type: 'image/png' }) })]),
    devClipboardFile,
    saveDialog: async (defaultPath, extension) => {
      const stub = stubbed('save');
      if (stub !== undefined) return stub;
      const result = await dialog.showSaveDialog(focusedWindow(), { defaultPath, filters: [{ name: 'Image', extensions: [extension] }] });
      return result.canceled || result.filePath === '' ? null : result.filePath;
    },
  });
  ipcMain.handle('thumbnail', (_event, file: unknown, width: unknown) => images.thumbnail(file, width));
  ipcMain.handle('copy-image', (_event, file: unknown) => images.copyImage(file));
  ipcMain.handle('save-image', (_event, file: unknown) => images.saveImage(file));
  const away = watchAway(powerMonitor, (value) => {
    for (const item of allWindows()) item.webContents.send('away', value);
  });
  ipcMain.on('away', (event) => {
    event.returnValue = away.away();
  });
  const shownNow = (win: BrowserWindow): boolean => win.isVisible() && !win.isMinimized();
  ipcMain.on('shown', (event) => {
    event.returnValue = shownNow(ownerOf(event.sender));
  });
  const prepare = (win: BrowserWindow): void => {
    win.webContents.on('console-message', rendererErrors(log));
    const sendShown = (): void => {
      if (!win.isDestroyed()) win.webContents.send('shown', shownNow(win));
    };
    win.on('show', sendShown);
    win.on('hide', sendShown);
    win.on('minimize', sendShown);
    win.on('restore', sendShown);
    for (const nonClientPress of [0x00a1, 0x00a4]) win.hookWindowMessage(nonClientPress, () => win.webContents.send('title-bar-press'));
    guard(win);
    win.webContents.on('context-menu', (_event, params) => {
      const contents = win.webContents;
      const items = contextMenuItems(params, {
        copy: (selection) => (devClipboardFile === null ? contents.copy() : copyText(selection, clipboard, devClipboardFile)),
        cut: (selection) => {
          if (devClipboardFile === null) return contents.cut();
          copyText(selection, clipboard, devClipboardFile);
          contents.delete();
        },
        copyText: (text) => copyText(text, clipboard, devClipboardFile),
        openLink: openExternally,
        copyImage: () => (devClipboardFile === null ? contents.copyImageAt(params.x, params.y) : copyText(`[image] ${params.srcURL}`, clipboard, devClipboardFile)),
        saveImage: () => contents.downloadURL(params.srcURL),
        replace: (word) => contents.replaceMisspelling(word),
        learn: (word) => contents.session.addWordToSpellCheckerDictionary(word),
      });
      if (items.length > 0) Menu.buildFromTemplate(items).popup({ window: win });
    });
  };
  prepare(window);
  const player = createSoundPlayer({
    devFile: devSoundFile,
    makeWindow: () => {
      const hidden = new BrowserWindow({ show: false, width: 1, height: 1, skipTaskbar: true, focusable: false, webPreferences: { backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', webSecurity: false, sandbox: true } });
      const loaded = hidden.loadURL('about:blank');
      const gone = new Promise<never>((_resolve, reject) => hidden.webContents.once('render-process-gone', (_event, details) => reject(new Error(`Its renderer is gone: ${details.reason}`))));
      gone.catch(() => {});
      return {
        run: async (script) => {
          await Promise.race([loaded, gone]);
          return (await Promise.race([hidden.webContents.executeJavaScript(script, false), gone])) === true;
        },
        destroy: () => {
          if (!hidden.isDestroyed()) hidden.destroy();
        },
      };
    },
    log: (problem) => log('sound-player', { problem }),
  });
  app.once('before-quit', () => player.close());
  ipcMain.handle('play-sound', (_event, file: unknown, volume: unknown) => (typeof file === 'string' && typeof volume === 'number' ? player.play(file, volume) : false));
  let uiReady = false;
  const toMainUi = (channel: string, ...args: unknown[]): void => {
    if (uiReady) window.webContents.send(channel, ...args);
    else showWindow(window);
  };
  const showAll = (): void => {
    showWindow(window);
    for (const extra of extras.values()) {
      if (extra.shown || extra.window.isDestroyed()) continue;
      extra.shown = true;
      extra.window.showInactive();
    }
  };
  const clickNotice = (id: string): void => toMainUi('notification-click', id);
  const notices = createNotifications({ make: (options) => new Notification(options), onClick: clickNotice, devFile: devNotifyFile });
  Notification.handleActivation((details) => activate(details, clickNotice, showAll));
  ipcMain.on('notify', (_event, notice: unknown) => {
    const value = notice as { id?: unknown; title?: unknown; body?: unknown };
    if (typeof value?.id === 'string' && typeof value.title === 'string' && typeof value.body === 'string') notices.show({ id: value.id, title: value.title, body: value.body });
  });
  ipcMain.on('close-notification', (_event, id: unknown) => {
    if (typeof id === 'string') notices.close(id);
  });
  ipcMain.on('dev-clipboard', (event) => {
    event.returnValue = devClipboardFile !== null;
  });
  ipcMain.on('set-zoom', (event, factor: unknown) => {
    if (typeof factor !== 'number' || !(factor >= zoomFactor(25) && factor <= zoomFactor(500))) return;
    zoom = factor;
    ownerOf(event.sender).setTitleBarOverlay(titleBarOverlay(zoom));
  });
  if (place !== null) fitBounds(window, place.bounds);
  if (place?.maximized === true) window.maximize();
  const bounds = saveLater(() => updateWindowFile(stateFile, { bounds: window.getNormalBounds(), maximized: window.isMaximized() }), 500);
  window.on('move', bounds.soon);
  window.on('resize', bounds.soon);
  window.on('maximize', bounds.soon);
  window.on('unmaximize', bounds.soon);
  beforeLeave = () => {
    bounds.now();
    for (const extra of extras.values()) extra.save();
    if (!window.isVisible()) updateWindowFile(stateFile, { restartHidden: true });
  };
  if (hidden) log('hidden-start');
  else if (devWindows) window.showInactive();
  else window.show();
  let pendingShutdown: 'quit' | 'restart' = 'quit';
  const askShutdown = (kind: 'quit' | 'restart'): void => {
    pendingShutdown = kind;
    log('shutdown-asked', { kind });
    toHost({ __host: 'shutdown-wait', kind, quiet: false });
  };
  let taskbarOverlay: [Electron.NativeImage | null, string] = [null, ''];
  const windowIcons = new WeakMap<BrowserWindow, AppIcon>();
  const taskbarLook = taskbarAnimation(path.join(config.dataDir, 'tmp', 'taskbar'), iconFile, allWindows, (win) => windowIcons.get(win) ?? 'harness');
  ipcMain.on('window-icon', (event, icon: unknown) => {
    const valid = appIconOf(icon);
    const win = ownerOf(event.sender);
    if (valid === null || windowIcons.get(win) === valid) return;
    windowIcons.set(win, valid);
    log('window-icon', { window: win === window ? mainWindow : ([...extras].find(([, extra]) => extra.window === win)?.[0] ?? null), icon: valid });
    taskbarLook.refresh(win);
  });
  const taskbar = {
    ...taskbarLook,
    setOverlayIcon(image: Electron.NativeImage | null, description: string) {
      taskbarOverlay = [image, description];
      for (const item of allWindows()) item.setOverlayIcon(image, description);
    },
  };
  const openPreset = (preset: string): void => {
    log('open-preset', { preset });
    if (uiReady) window.webContents.send('open-preset', preset);
    else pendingPresets.push(preset);
  };
  const pendingPresets: string[] = startPreset === null ? [] : [startPreset];
  const updateTray = startTray(window, log, askShutdown, taskbar, { showAll, openSession: (sessionId) => toMainUi('open-session', sessionId), newWindow: () => toMainUi('new-window') });
  updateTray({ update: lastUpdate });
  let running = 0;
  ipcMain.on('tray-state', (event, state: TrayState) => {
    if (event.sender !== window.webContents) return;
    running = state.running;
    updateTray({ state });
  });
  ipcMain.on('show-window', (event) => showWindow(ownerOf(event.sender)));
  window.on('query-session-end', (event) => {
    sessionEndAt = Date.now();
    log('query-session-end', { running });
    holdSessionEnd(running, window, event);
  });
  app.on('second-instance', (_event, argv) => {
    const preset = presetOf(argv);
    if (preset === null) showAll();
    else openPreset(preset);
  });
  app.on('before-quit', () => {
    quitting = true;
  });
  window.on('close', (event) => {
    bounds.now();
    if (quitting) return;
    event.preventDefault();
    window.hide();
    log('hidden');
    if (readWindowFile(stateFile).closeNoticeShown === true) return;
    if (devWindows) log('close-notice-skipped');
    else new Notification({ title: 'Harness still runs', body: 'Harness runs in the tray. Quit is in the tray menu.', silent: true }).show();
    updateWindowFile(stateFile, { closeNoticeShown: true });
  });
  session.defaultSession.setSpellCheckerLanguages(['en-US']);
  const frameLists = new Map<number, ReadonlySet<string>>();
  const framesOf = (id: number | undefined): ReadonlySet<string> => (id === undefined ? noFrames : (frameLists.get(id) ?? noFrames));
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (details.resourceType === 'mainFrame' && details.webContentsId !== undefined) frameLists.set(details.webContentsId, harnessOrigin !== null && originOf(details.url) === harnessOrigin ? frameSources(details.responseHeaders) : noFrames);
    callback({});
  });
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => callback({ cancel: details.resourceType === 'subFrame' && !frameLoads(details.url, harnessOrigin, framesOf(details.webContentsId)) }));
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => callback(permitted({ permission, url: details.requestingUrl, mainFrame: details.isMainFrame, harness: harnessOrigin, frames: framesOf(contents.id), devClipboard: devClipboardFile !== null })));
  session.defaultSession.setPermissionCheckHandler((contents, permission, origin, details) => permitted({ permission, url: details.requestingUrl ?? origin, mainFrame: details.isMainFrame, harness: harnessOrigin, frames: framesOf(contents?.id), devClipboard: devClipboardFile !== null }));
  const water = savedWater(config.settingsFile);
  await window.loadFile(path.join(import.meta.dirname, 'starting.html'), water === null ? {} : { query: { water } });
  const template = fs.readFileSync(path.join(import.meta.dirname, 'rescue.html'), 'utf8');
  let failed: 'ui' | 'server' | 'host' | null = null;
  const showRescue = (part: 'ui' | 'server' | 'host', error: string, tail: string): void => {
    failed = part;
    uiReady = false;
    log('rescue', { part, error });
    const page = path.join(config.dataDir, 'tmp', 'rescue.html');
    fs.mkdirSync(path.dirname(page), { recursive: true });
    fs.writeFileSync(page, rescuePage(template, error, tail));
    void window.loadFile(page);
  };
  const rescue = (error: string): void => {
    toHost({ __host: 'ui-failed', error });
    showRescue('ui', error, '');
  };
  const uiCrashes = crashLoop();
  const hostCrashes = crashLoop();
  const crashNotices = createCrashNotices(toHost);
  const startHostAgain = (): void => {
    void serverPort(config, log).then(
      () => {
        crashNotices.hostBack();
        failed = null;
        reloadUi();
      },
      (error: unknown) => showRescue('host', error instanceof Error ? error.message : String(error), ''),
    );
  };
  let hungChoice: ((choice: 'retry' | 'roll-back') => void) | null = null;
  hostHung = (pid) =>
    new Promise((resolve) => {
      hungChoice = resolve;
      showRescue('host', `The Session host did not answer in time, and its process ${pid} still runs. Retry ends it and starts it again. Roll back ends it and starts the last good build.`, '');
    });
  window.webContents.on('did-navigate-in-page', (_event, url) => {
    if (hungChoice !== null && (url.endsWith('#retry') || url.endsWith('#roll-back'))) {
      const choose = hungChoice;
      hungChoice = null;
      choose(url.endsWith('#retry') ? 'retry' : 'roll-back');
      return;
    }
    if (url.endsWith('#retry') && failed === 'server') toHost({ __host: 'restart', part: 'server' });
    else if (url.endsWith('#retry') && failed === 'host') {
      hostCrashes.reset();
      startHostAgain();
    } else if (url.endsWith('#retry')) {
      uiCrashes.reset();
      failed = null;
      reloadUi();
    }
    if (url.endsWith('#roll-back')) toHost({ __host: 'roll-back' });
  });
  onHostMessage = (message) => {
    if (message.__host === 'part-failed') showRescue('server', message.error, message.log);
  };
  const port = await serverPort(config, log);
  failed = null;
  const origin = `http://127.0.0.1:${port}`;
  const token = await readToken(config.tokenFile);
  await session.defaultSession.cookies.set({ url: origin, name: 'harness_token', value: token, httpOnly: true, sameSite: 'strict' });
  harnessOrigin = origin;
  const extraUrl = (id: string): string => `${origin}/?window=${encodeURIComponent(id)}`;
  const presetNames = new Map<string, string>();
  let firstList = true;
  let pendingFront: string | null = null;
  const showExtra = (id: string, mode: 'front' | 'inactive'): void => {
    const extra = extras.get(id);
    if (extra === undefined || extra.window.isDestroyed()) return;
    extra.shown = true;
    if (mode === 'front') showWindow(extra.window);
    else extra.window.showInactive();
  };
  const presetDetails = (win: BrowserWindow, preset: string | null): void => {
    const icon = iconFile(preset === null ? 'harness' : (presetIcons.get(preset) ?? 'harness'));
    win.setAppDetails(preset === null ? { appId: appUserModelId, relaunchCommand: '', relaunchDisplayName: '' } : { appId: presetAppId(preset), relaunchCommand: `"${process.execPath}" --window=${preset}`, relaunchDisplayName: presetNames.get(preset) ?? 'Harness', appIconPath: icon });
  };
  const openExtra = (info: WindowInfo, mode: 'front' | 'inactive' | 'hidden'): void => {
    const displays = screen.getAllDisplays();
    const from = focusedWindow();
    const placed = extraBounds(displays.map((display) => display.workArea), readWindowsFile(windowsFile).bounds?.[boundsKey(info)] ?? null, info.place, from.isVisible() && !from.isMinimized() ? from.getNormalBounds() : null);
    const bounds = devWindows ? devExtra(displays, screen.getPrimaryDisplay().id, placed.bounds) : placed.bounds;
    const startIcon = info.preset === null ? 'harness' : (presetIcons.get(info.preset) ?? 'harness');
    const icon = iconFile(startIcon);
    const win = new BrowserWindow({ ...bounds, show: false, focusable: !devWindows, minWidth: windowMin.width, minHeight: windowMin.height, title: 'Harness', icon, backgroundColor: '#0f0f0f', titleBarStyle: 'hidden', titleBarOverlay: titleBarOverlay(zoom), webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, preload: path.join(import.meta.dirname, 'preload.js') } });
    const area = devWindows ? devArea(displays, screen.getPrimaryDisplay().id, bounds) : undefined;
    if (area !== undefined) devKeepInside(win, area);
    if (info.preset !== null) presetDetails(win, info.preset);
    prepare(win);
    fitBounds(win, bounds);
    if (placed.maximized && !devWindows) win.maximize();
    windowIcons.set(win, startIcon);
    taskbarLook.refresh(win);
    win.setOverlayIcon(...taskbarOverlay);
    const later = saveLater(() => {
      if (!win.isDestroyed()) updateWindowsFile(windowsFile, (current) => ({ ...current, bounds: { ...current.bounds, [boundsKey(extras.get(info.id)?.info ?? info)]: { bounds: win.getNormalBounds(), maximized: win.isMaximized() } } }));
    }, 500);
    for (const name of ['move', 'resize', 'maximize', 'unmaximize'] as const) win.on(name as 'move', later.soon);
    win.on('close', (event) => {
      later.now();
      if (quitting || !extras.has(info.id)) return;
      event.preventDefault();
      if (win.webContents.getURL().startsWith(origin)) win.webContents.send('close-window', null);
      else toMainUi('close-window', info.id);
    });
    win.webContents.on('render-process-gone', (_event, details) => {
      log('ui-gone', { reason: details.reason, window: info.id });
      if (!win.isDestroyed()) void win.loadURL(extraUrl(info.id));
    });
    extras.set(info.id, { window: win, info, shown: false, save: later.now });
    log('window-open', { window: info.id, preset: info.preset, mode });
    void win.loadURL(extraUrl(info.id));
    if (pendingFront === info.id) {
      pendingFront = null;
      showExtra(info.id, 'front');
    } else if (mode !== 'hidden') showExtra(info.id, mode);
  };
  const syncWindows = (list: WindowInfo[]): void => {
    for (const info of list) {
      const extra = extras.get(info.id);
      if (extra === undefined) openExtra(info, firstList ? (hidden ? 'hidden' : 'inactive') : 'front');
      else if (extra.info.preset !== info.preset) {
        extra.info = info;
        if (!extra.window.isDestroyed()) presetDetails(extra.window, info.preset);
        extra.save();
      }
    }
    for (const [id, extra] of [...extras]) {
      if (list.some((info) => info.id === id)) continue;
      extras.delete(id);
      log('window-close', { window: id });
      if (extra.info.preset !== null) extra.save();
      else updateWindowsFile(windowsFile, (current) => ({ ...current, bounds: Object.fromEntries(Object.entries(current.bounds ?? {}).filter(([key]) => key !== id)) }));
      if (!extra.window.isDestroyed()) extra.window.destroy();
    }
    firstList = false;
  };
  ipcMain.on('windows', (event, list: unknown) => {
    if (event.sender !== window.webContents || !Array.isArray(list)) return;
    syncWindows(list.flatMap((item: Partial<WindowInfo> | null): WindowInfo[] => (typeof item?.id === 'string' && /^[\w-]{1,80}$/.test(item.id) && item.id !== mainWindow ? [{ id: item.id, preset: typeof item.preset === 'string' ? item.preset : null, ...(item.place === undefined ? {} : { place: item.place }) }] : [])));
  });
  ipcMain.on('front-window', (event, id: unknown) => {
    if (event.sender !== window.webContents || typeof id !== 'string') return;
    if (id === mainWindow) showWindow(window);
    else if (extras.has(id)) showExtra(id, 'front');
    else pendingFront = id;
  });
  ipcMain.handle('pointer', () => {
    const point = screen.getCursorScreenPoint();
    const inside = allWindows().some((item) => {
      const box = item.getBounds();
      return item.isVisible() && !item.isMinimized() && point.x >= box.x && point.x < box.x + box.width && point.y >= box.y && point.y < box.y + box.height;
    });
    return { ...point, inside };
  });
  ipcMain.on('tab-drag', (event, on: unknown) => {
    for (const item of allWindows()) if (item.webContents !== event.sender) item.webContents.send('tab-drag', on === true);
  });
  ipcMain.handle('write-shortcut', (_event, shortcut: unknown) => {
    const { preset, name, folder, icon } = (shortcut ?? {}) as { preset?: unknown; name?: unknown; folder?: unknown; icon?: unknown };
    if (typeof preset !== 'string' || !/^[\w-]{1,64}$/.test(preset) || typeof name !== 'string' || typeof folder !== 'string') return { error: 'The shortcut is not valid.' };
    presetNames.set(preset, name);
    return writeShortcut({ preset, name, folder, icon: appIconOf(icon) });
  });
  ipcMain.on('preset-icons', (event, icons: unknown) => {
    if (event.sender !== window.webContents || typeof icons !== 'object' || icons === null) return;
    const next = new Map(
      Object.entries(icons).flatMap(([preset, icon]) => {
        const valid = appIconOf(icon);
        return valid === null ? [] : [[preset, valid] as const];
      }),
    );
    if (JSON.stringify([...next]) === JSON.stringify([...presetIcons])) return;
    presetIcons.clear();
    for (const [preset, icon] of next) presetIcons.set(preset, icon);
    for (const extra of extras.values()) if (extra.info.preset !== null && !extra.window.isDestroyed()) presetDetails(extra.window, extra.info.preset);
    updateShortcuts();
  });
  ipcMain.handle('shortcut-folder', shortcutsAt);
  ipcMain.handle('copy-file', (_event, file: unknown) => {
    const current = readCurrent(config.dataDir)?.current;
    return copyFile(file, current === undefined ? null : explorerHelper(buildFolder(config.dataDir, current)), devClipboardFile);
  });
  ipcMain.on('show-in-explorer', (event, request: unknown) => {
    const owner = ownerOf(event.sender);
    const current = readCurrent(config.dataDir)?.current;
    const all = screen.getAllDisplays().map((display) => ({ id: display.id, workArea: display.workArea, physical: screen.dipToScreenRect(null, display.workArea), scaleFactor: display.scaleFactor }));
    showInExplorer({
      request,
      helper: current === undefined ? null : explorerHelper(buildFolder(config.dataDir, current)),
      explorer: path.join(process.env.SystemRoot ?? 'C:\\Windows', 'explorer.exe'),
      front: !devWindows,
      log,
      place: (found) => {
        const product = explorerPlace(all, screen.getCursorScreenPoint(), found);
        if (!devWindows) return product;
        const others = all.filter((display) => display.id !== screen.getPrimaryDisplay().id);
        const bounds = (owner.isDestroyed() ? window : owner).getBounds();
        const used = explorerPlace(others.length === 0 ? all : others, { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }, found);
        log('explorer-product-place', { product, used });
        return used;
      },
    });
  });
  onHostGone = () => {
    log('host-gone');
    crashNotices.hostGone();
    if (hostCrashes.crash(Date.now())) showRescue('host', 'The Session host crashed 3 times in 5 minutes.', '');
    else startHostAgain();
  };
  onHostMessage = (message) => {
    if (message.__host === 'update-state') updateTray({ update: message.state });
    if (message.__host === 'part-failed') showRescue('server', message.error, message.log);
    if (message.__host === 'server-ready' && failed === 'server') {
      failed = null;
      reloadUi();
    }
    if (message.__host === 'no-server') {
      const quit = pendingShutdown === 'quit';
      void dialog
        .showMessageBox(window, { type: 'question', buttons: [quit ? 'Quit now' : 'Restart now', 'Cancel'], defaultId: 1, cancelId: 1, message: `${quit ? 'Quit' : 'Restart'} now? The Harness cannot see which Sessions are busy` })
        .then(({ response }) => {
          if (response === 0) toHost({ __host: quit ? 'quit' : 'full-restart' });
        });
    }
  };
  const checkUi = async (): Promise<void> => {
    for (let waited = 0; waited < uiShellMs; waited += 100) {
      const shown = await window.webContents.executeJavaScript('document.querySelector(\'[data-testid="main-area"]\') !== null').catch(() => false);
      if (shown === true) {
        toHost({ __host: 'ui-ready' });
        uiReady = true;
        for (const preset of pendingPresets.splice(0)) window.webContents.send('open-preset', preset);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    rescue('The window did not show the UI shell in time.');
  };
  reloadUi = () => {
    uiReady = false;
    void window.loadURL(`${origin}/`);
    for (const [id, extra] of extras) if (!extra.window.isDestroyed()) void extra.window.loadURL(extraUrl(id));
  };
  window.webContents.on('did-finish-load', () => {
    if (window.webContents.getURL().startsWith(origin)) void checkUi();
  });
  window.webContents.on('render-process-gone', (_event, details) => {
    uiReady = false;
    log('ui-gone', { reason: details.reason });
    crashNotices.uiGone(details.reason);
    if (uiCrashes.crash(Date.now())) rescue(`The UI process ended 3 times in 5 minutes: ${details.reason}.`);
    else reloadUi();
  });
  log('load-ui', { origin });
  await window.loadURL(`${origin}/`);
}

app.on('window-all-closed', () => app.quit());
app.whenReady().then(main).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  if (devWindows) process.stderr.write(`Harness cannot start: ${message}\n`);
  else dialog.showErrorBox('Harness cannot start', message);
  app.exit(1);
});
