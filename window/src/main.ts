import fs from 'node:fs';
import type net from 'node:net';
import path from 'node:path';
import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, powerMonitor, screen, session, shell, systemPreferences, Tray } from 'electron';
import { appendApply, buildFolder, explorerHelper, readCurrent, startCommand, writeCurrent } from '@harness/protocol/builds';
import type { WindowFacts } from '@harness/protocol';
import { parseJson } from '@harness/protocol/files';
import { loadConfig, type HarnessConfig } from '@harness/protocol/config';
import { keyMap, keyOf } from '@harness/protocol/keys';
import { createLineSplitter } from '@harness/protocol/lines';
import { createLog, keepRunning, type Log } from '@harness/protocol/log';
import { hostLine, parseHostLine, type PipeMessage } from '@harness/protocol/pipe';
import { connectHost, readToken, serverReady } from '@harness/protocol/pipe-client';
import { raisePriority } from '@harness/protocol/priority';
import { defaultSettings, defaultWindowZoom, settingsFrom, waterLooks, zoomFactor, type WaterLook } from '@harness/protocol/settings';
import { emptyTray, taskbarBadge, trayDot, trayTooltip, type TaskbarBadge, type TrayState } from '@harness/protocol/tray';
import { appUserModelId, startMenuShortcut, toastActivatorClsid } from './identity.ts';
import { copyText, devArea, devClipboardFile, devDialogFile, devExtra, devKeepInside, devNotifyFile, devPlace, devSoundFile, devToggleDevTools, devWindows } from './dev-windows.ts';
import { activate, createNotifications } from './notifications.ts';
import { createFaultReport, watchPage, type PageWatch } from './page-watch.ts';
import { createSessionEnd, holdSessionEnd } from './session-end.ts';
import { updateItems } from './update-item.ts';
import { noUpdate, type UpdateState } from '@harness/protocol/update';
import { createSoundPlayer } from './sound-player.ts';
import { connectOrStart, processRuns, startOutsideTree } from './host-start.ts';
import { canGrab, lookOf, readWindowFile, readWindowState, recenterWindow, relaunchArgs, restoreWindow, saveLater, startsHidden, updateWindowFile, type WindowLook } from './placement.ts';
import { crashLimit, crashLoop } from '@harness/protocol/crash-loop';
import { createLeaving } from './leaving.ts';
import { rescuePage, type RescuePart } from './rescue.ts';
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
import { dialogStart, folderPicks } from './folder-pick.ts';
import { frameLoads, frameSources, noFrames, originOf, permitted } from './frames.ts';

let harnessOrigin: string | null = null;
let quitting = false;

const titleBar = { color: '#00000000', symbolColor: '#a3a39e', height: 50 };

const titleBarOverlay = (zoom: number): Electron.TitleBarOverlayOptions => ({ ...titleBar, height: Math.round(titleBar.height * zoom) });

function savedZoom(settingsFile: string): number {
  try {
    return zoomFactor(settingsFrom(parseJson(fs.readFileSync(settingsFile, 'utf8')) as Record<string, unknown>).settings.zoom);
  } catch {
    return zoomFactor(defaultWindowZoom);
  }
}

function savedWater(settingsFile: string): WaterLook | null {
  try {
    const saved = parseJson(fs.readFileSync(settingsFile, 'utf8')) as { glyphWater?: unknown; glyphWaterLook?: unknown };
    return saved.glyphWater === false ? null : (waterLooks.find((look) => look === saved.glyphWaterLook) ?? defaultSettings.glyphWaterLook);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? defaultSettings.glyphWaterLook : null;
  }
}

if (process.env.APPDATA !== undefined) app.setPath('userData', path.join(process.env.APPDATA, 'Harness'));
if (!app.requestSingleInstanceLock()) app.exit(0);

raisePriority();
app.commandLine.appendSwitch('disable-renderer-backgrounding');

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

const shutdownAskMs = 3000;
const quitLimitMs = 3000;
const uiShellMs = 20_000;
const uiLoadMs = 30_000;
const uiRetryMs = 1000;
const newPageLimitMs = 20_000;
const keepPageMs = 500;
const abortedLoad = -3;
const endSessionMessage = 0x0016;
let hostSocket: net.Socket | null = null;
let reloadUi = (): void => {};
let renewUi = (): void => {};
let onHostMessage = (_message: PipeMessage): void => {};
let lastUpdate: UpdateState = noUpdate;
let onHostGone = (): void => {};
const sessionEnd = createSessionEnd();
let leaves = false;
let beforeLeave = (_hurry: Promise<unknown> | null): Promise<void> => Promise.resolve();

const toHost = (message: PipeMessage): void => void hostSocket?.write(hostLine(message));

let hostHung = (_pid: number): Promise<'retry' | 'roll-back'> => Promise.resolve('retry');

function olderBuild(config: HarnessConfig): { current: number; lastGood: number } | null {
  try {
    const builds = readCurrent(config.dataDir);
    return builds === null || builds.lastGood === builds.current ? null : builds;
  } catch {
    return null;
  }
}

function fallBack(config: HarnessConfig, log: Log, builds: { current: number; lastGood: number }, error: string): void {
  log('host-fall-back', { to: builds.lastGood, failed: builds.current });
  writeCurrent(config.dataDir, { current: builds.lastGood, lastGood: builds.lastGood });
  appendApply(config.dataDir, { build: builds.current, ok: false, running: builds.lastGood, parts: ['host'], error, log: '', time: new Date().toISOString() });
}

async function serverPort(config: HarnessConfig, log: Log): Promise<number> {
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
      fallBack: (lastGood, current) => fallBack(config, log, { current, lastGood }, 'The Session host ended without an answer.'),
      sessionEnds(build) {
        if (!sessionEnd.active()) return false;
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
    const builds = olderBuild(config);
    if (choice === 'roll-back' && builds !== null) fallBack(config, log, builds, 'The Session host did not answer.');
    socket = await connect();
  }
  if (socket === null) throw new Error(sessionEnd.active() ? 'Windows stopped the Harness for a shutdown or a sign-out. Retry starts it again.' : 'The Session host did not start.');
  socket.on(
    'data',
    createLineSplitter((line) => {
      const message = parseHostLine(line);
      if (message === null) return;
      if (message.__host === 'update-state') lastUpdate = message.state;
      if (message.__host === 'reload-window') renewUi();
      if (message.__host === 'quit-window') {
        log('quit-window');
        quitting = true;
        app.quit();
        setTimeout(() => app.exit(0), quitLimitMs);
        return;
      }
      if (message.__host === 'restart-window' || message.__host === 'replace-window') {
        log(message.__host);
        const again = message.__host === 'restart-window';
        leaves = true;
        void beforeLeave(again ? null : new Promise((resolve) => socket.once('close', resolve))).finally(() => {
          quitting = true;
          if (again) app.relaunch({ args: relaunchArgs(process.argv) });
          app.exit(0);
        });
        return;
      }
      onHostMessage(message);
    }),
  );
  socket.on('close', () => {
    if (!quitting && !leaves && hostSocket === socket) onHostGone();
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

const maximizeAtShow = new WeakSet<BrowserWindow>();

const isMaximized = (window: BrowserWindow): boolean => window.isMaximized() || maximizeAtShow.has(window);

function beforeShow(window: BrowserWindow): void {
  if (!window.isVisible() && !window.isMinimized() && !canGrab(screen.getAllDisplays().map((display) => display.workArea), window.getBounds())) {
    const place = recenterWindow(screen.getPrimaryDisplay().workArea, { bounds: window.getNormalBounds(), maximized: isMaximized(window) });
    if (!devWindows) window.setBounds(place.bounds);
    if (!devWindows && place.maximized) maximizeAtShow.add(window);
  }
  if (maximizeAtShow.delete(window)) window.maximize();
}

function showMinimized(window: BrowserWindow): void {
  window.minimize();
  window.once('restore', () => beforeShow(window));
}

function showWindow(window: BrowserWindow): void {
  beforeShow(window);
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
    const menu = Menu.buildFromTemplate([
      { label: 'Open Harness', click: actions.showAll },
      { label: 'New window', click: actions.newWindow },
      ...(state.needing.length === 0 ? [] : [{ type: 'separator' as const }, ...state.needing.map((item) => ({ label: item.name, click: () => actions.openSession(item.sessionId) }))]),
      { type: 'separator' },
      { label: 'Mute sounds', type: 'checkbox', checked: state.muted === true, click: () => window.webContents.send('mute-toggle') },
      { type: 'separator' },
      { label: 'Restart', submenu: [{ label: 'Harness (Sessions keep running)', click: () => toHost({ __host: 'restart', part: 'server' }) }, { label: 'Window', click: () => toHost({ __host: 'restart', part: 'window' }) }] },
      { label: 'Roll back', click: () => toHost({ __host: 'roll-back' }) },
      ...updateItems(updateState, () => toHost({ __host: 'update' })),
      { type: 'separator' },
      { label: 'Full restart', click: () => askShutdown('restart') },
      { label: 'Quit Harness', click: () => askShutdown('quit') },
    ]);
    tray?.setContextMenu(menu);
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
  if (/^(https?:\/\/|mailto:)/i.test(url)) void shell.openExternal(url);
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
  const startFile = readWindowFile(stateFile);
  const looks = startFile.restart ?? {};
  const startLook = looks[mainWindow] ?? (startsHidden(process.argv, startFile) || startPreset !== null ? 'hidden' : 'front');
  const hidden = startLook === 'hidden';
  const pages = new Map(Object.entries(startFile.pages ?? {}));
  if (startFile.restartHidden !== undefined || startFile.restart !== undefined || startFile.pages !== undefined) updateWindowFile(stateFile, { restartHidden: undefined, restart: undefined, pages: undefined });
  const saved = readWindowState(stateFile);
  const restored = restoreWindow(screen.getAllDisplays().map((display) => display.workArea), saved) ?? (saved === null ? null : recenterWindow(screen.getPrimaryDisplay().workArea, saved));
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
  const leaving = createLeaving({ quietMs: newPageLimitMs, keepMs: keepPageMs });
  ipcMain.on('page-kept', (event, values: unknown) => leaving.kept(event.sender.id, values));
  ipcMain.on('page-values', (event) => {
    const id = [...extras].find(([, extra]) => extra.window.webContents === event.sender)?.[0] ?? mainWindow;
    event.returnValue = pages.get(id) ?? {};
    pages.delete(id);
  });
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
    const stub = stubbed('folder');
    if (stub !== undefined) return stub;
    const defaultPath = await picks.start(typeof start === 'string' ? start : null);
    const picked = (await dialog.showOpenDialog(ownerOf(event.sender), { properties: ['openDirectory'], ...(defaultPath === undefined ? {} : { defaultPath }) })).filePaths[0] ?? null;
    if (picked !== null) picks.picked(picked);
    return picked;
  });
  const dialogStub = process.env.HARNESS_DATA_DIR === undefined ? null : path.join(config.dataDir, 'dialog-stub.json');
  const stubbed = (kind: 'save' | 'open' | 'box' | 'folder'): string | null | undefined => {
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
    const defaultPath = typeof start === 'string' ? await dialogStart(start) : undefined;
    return (await dialog.showOpenDialog(ownerOf(event.sender), { properties: ['openFile', 'multiSelections'], ...(defaultPath === undefined ? {} : { defaultPath }) })).filePaths;
  });
  ipcMain.on('copy', (_event, text: unknown) => {
    if (typeof text === 'string') copyText(text, clipboard, devClipboardFile);
  });
  const images = createImageJobs({
    fromPath: (file) => nativeImage.createFromPath(file),
    fromPng: (url) => nativeImage.createFromDataURL(url),
    writeImage: (image) => void clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(image.toPNG())], { type: 'image/png' }) })]),
    devClipboardFile,
    saveDialog: async (defaultPath, extension) => {
      const stub = stubbed('save');
      if (stub !== undefined) return stub;
      const result = await dialog.showSaveDialog(focusedWindow(), { defaultPath, filters: [{ name: 'Image', extensions: [extension] }] });
      return result.canceled || result.filePath === '' ? null : result.filePath;
    },
  });
  ipcMain.handle('copy-image', (_event, file: unknown, png: unknown) => images.copyImage(file, png));
  ipcMain.handle('save-image', (_event, file: unknown) => images.saveImage(file));
  const away = watchAway(powerMonitor, (value) => {
    for (const item of allWindows()) item.webContents.send('away', value);
  });
  ipcMain.on('away', (event) => {
    event.returnValue = away.away();
  });
  const askBox = async (win: BrowserWindow, box: { message: string; detail?: string; buttons: [string, string] }, signal: AbortSignal): Promise<boolean> => {
    if (devDialogFile === null) return (await dialog.showMessageBox(win, { type: 'warning', noLink: true, defaultId: 0, cancelId: 1, signal, ...box })).response === 0;
    const write = (line: Record<string, unknown>): void => fs.appendFileSync(devDialogFile ?? '', `${JSON.stringify(line)}\n`);
    write({ action: 'show', ...box });
    const answer = stubbed('box');
    if (typeof answer === 'string') return answer === box.buttons[0];
    if (!signal.aborted) await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
    write({ action: 'close', message: box.message });
    return false;
  };
  const shownNow = (win: BrowserWindow): boolean => !win.isDestroyed() && win.isVisible() && !win.isMinimized();
  const raisePages = (win: BrowserWindow): void => {
    if (win.isDestroyed() || win.webContents.isCrashed()) return;
    for (const frame of win.webContents.mainFrame.framesInSubtree) if (!frame.isDestroyed()) raisePriority(frame.osProcessId);
  };
  ipcMain.on('shown', (event) => {
    event.returnValue = shownNow(ownerOf(event.sender));
  });
  let callServer = (_method: 'GET' | 'POST', _route: string): Promise<Response | null> => Promise.resolve(null);
  const windowFacts = async (): Promise<WindowFacts | null> => (await callServer('GET', '/window-facts'))?.json().catch(() => null) ?? null;
  const watches = new Map<BrowserWindow, PageWatch>();
  const reportFault = createFaultReport({ metrics: () => app.getAppMetrics(), kill: (pid) => process.kill(pid), facts: windowFacts, log });
  ipcMain.on('page-answer', (event, value: unknown) => watches.get(ownerOf(event.sender))?.answer(value));
  app.on('child-process-gone', (_event, details) => log('child-process-gone', { ...details }));
  const watch = (win: BrowserWindow, name: string): void => {
    const contents = win.webContents;
    const watched = watchPage({
      ask: () => {
        if (contents.isCrashed()) return;
        contents.send('page-ask');
        raisePages(win);
      },
      skip: () => quitting || contents.isDevToolsOpened(),
      inView: () => shownNow(win) && !away.away(),
      shown: () => shownNow(win),
      front: () => devWindows || (!win.isDestroyed() && win.isFocused()),
      report: (fault, view) => void reportFault({ window: name, pid: contents.getOSProcessId(), stack: async () => contents.mainFrame.collectJavaScriptCallStack(), frozen: () => watched.frozen() && shownNow(win) }, fault, view),
      offer: (signal) => askBox(win, { message: 'The Harness window does not respond. Your Sessions go on.', buttons: ['Reload the window', 'Wait'] }, signal),
      reload() {
        log('page-reload', { window: name });
        contents.forcefullyCrashRenderer();
      },
      back: (seconds) => log('page-back', { window: name, seconds }),
    });
    watches.set(win, watched);
    contents.on('render-process-gone', watched.leave);
    contents.on('did-frame-navigate', () => raisePages(win));
    win.on('unresponsive', () => log('unresponsive', { window: name }));
    win.on('responsive', () => log('responsive', { window: name }));
    win.on('closed', () => {
      watched.stop();
      watches.delete(win);
    });
  };
  const prepare = (win: BrowserWindow, name: string): void => {
    watch(win, name);
    if (devSoundFile !== null) win.webContents.setAudioMuted(true);
    win.webContents.on('console-message', rendererErrors(log));
    const sendShown = (): void => {
      if (win.isDestroyed()) return;
      win.webContents.send('shown', shownNow(win));
      raisePages(win);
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
  prepare(window, mainWindow);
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
      beforeShow(extra.window);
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
  if (place?.maximized === true) {
    if (startLook === 'front') window.maximize();
    else maximizeAtShow.add(window);
  }
  const bounds = saveLater(() => {
    if (!window.isDestroyed() && !window.isMinimized()) updateWindowFile(stateFile, { bounds: window.getNormalBounds(), maximized: isMaximized(window) });
  }, 500);
  window.on('move', bounds.soon);
  window.on('resize', bounds.soon);
  window.on('maximize', bounds.soon);
  window.on('unmaximize', bounds.soon);
  beforeLeave = async (hurry) => {
    const open = (): Array<[string, BrowserWindow]> => [[mainWindow, window] as [string, BrowserWindow], ...[...extras].map(([id, extra]): [string, BrowserWindow] => [id, extra.window])].filter(([, win]) => !win.isDestroyed());
    const kept = uiReady ? await Promise.all(open().map(async ([id, win]) => [id, await leaving.ask({ id: win.webContents.id, send: (...args) => void (win.isDestroyed() || win.webContents.send(...args)) }, hurry)] as const)) : [];
    bounds.now();
    for (const extra of extras.values()) extra.save();
    const restart = Object.fromEntries(open().map(([id, win]) => [id, lookOf(win)]));
    updateWindowFile(stateFile, { restart, pages: Object.fromEntries(kept), ...(restart[mainWindow] === 'hidden' ? { restartHidden: true } : {}) });
  };
  if (hidden) log('hidden-start');
  else if (startLook === 'minimized') showMinimized(window);
  else if (devWindows || startLook === 'behind') {
    window.showInactive();
    beforeShow(window);
  } else window.show();
  let pendingShutdown: 'quit' | 'restart' = 'quit';
  let shutdownTimer: NodeJS.Timeout | undefined;
  let shutdownBox: AbortController | null = null;
  const shutdownShown = (): void => {
    clearTimeout(shutdownTimer);
    shutdownBox?.abort();
    shutdownBox = null;
  };
  const askWithoutPage = async (kind: 'quit' | 'restart'): Promise<void> => {
    const facts = await windowFacts();
    const waits = facts?.shutdown;
    if (facts !== null && waits == null) return;
    const busy = waits?.busy.length ?? running;
    if (busy + (waits?.commands?.length ?? 0) === 0) return;
    log('shutdown-question', { kind, busy });
    showWindow(window);
    const verb = kind === 'quit' ? 'Quit' : 'Restart';
    const box = (shutdownBox = new AbortController());
    const hidden = waits?.busy.filter((item) => item.hold === 'incognito').length ?? 0;
    const atWork = busy - hidden;
    const work = [
      ...(busy === 0 ? ['A command still runs.'] : []),
      ...(atWork === 0 ? [] : [`${atWork === 1 ? '1 Session is' : `${atWork} Sessions are`} at work.`]),
      ...(hidden === 0 ? [] : [hidden === 1 ? '1 incognito Session ends, and nothing of it is kept.' : `${hidden} incognito Sessions end, and nothing of them is kept.`]),
    ].join(' ');
    const now = await askBox(window, { message: `${verb} now?`, detail: `The Harness window does not respond. ${work}`, buttons: [`${verb} now`, 'Cancel'] }, box.signal);
    if (box.signal.aborted) return;
    shutdownBox = null;
    const told = await callServer('POST', now ? '/shutdown-now' : '/shutdown-cancel');
    if (now && told === null) toHost({ __host: kind === 'quit' ? 'quit' : 'full-restart' });
  };
  const askShutdown = (kind: 'quit' | 'restart'): void => {
    pendingShutdown = kind;
    log('shutdown-asked', { kind });
    toHost({ __host: 'shutdown-wait', kind, quiet: false });
    shutdownShown();
    shutdownTimer = setTimeout(() => void askWithoutPage(kind), shutdownAskMs);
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
  ipcMain.on('show-window', (event) => {
    if (event.sender === window.webContents) shutdownShown();
    showWindow(ownerOf(event.sender));
  });
  window.on('query-session-end', (event) => {
    sessionEnd.asked();
    log('query-session-end', { running });
    if (running > 0) beforeShow(window);
    holdSessionEnd(running, window, event);
  });
  window.hookWindowMessage(endSessionMessage, (wParam) => {
    const ends = wParam.some((byte) => byte !== 0);
    log('end-session', { ends });
    if (ends) return;
    sessionEnd.cancelled();
    if (retryAfterSessionEnd) hostChoice?.('retry');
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
  const showStarting = (): Promise<void> => window.loadFile(path.join(import.meta.dirname, 'starting.html'), water === null ? {} : { query: { water } }).catch((error: unknown) => log('page-failed', { error: String(error) }));
  await showStarting();
  const template = fs.readFileSync(path.join(import.meta.dirname, 'rescue.html'), 'utf8');
  let failed: RescuePart | null = null;
  let uiLoad = 0;
  let uiSince = 0;
  let uiRetry: NodeJS.Timeout | undefined;
  const showRescue = (part: RescuePart, error: string, tail: string): void => {
    failed = part;
    uiReady = false;
    uiLoad++;
    clearTimeout(uiRetry);
    uiRetry = undefined;
    log('rescue', { part, error });
    const page = path.join(config.dataDir, 'tmp', 'rescue.html');
    try {
      fs.mkdirSync(path.dirname(page), { recursive: true });
      fs.writeFileSync(page, rescuePage(template, part, error, tail, olderBuild(config)?.lastGood ?? null));
    } catch (problem) {
      log('page-failed', { error: String(problem) });
    }
    window.loadFile(page).catch((error: unknown) => log('page-failed', { error: String(error) }));
  };
  const rescue = (error: string): void => {
    toHost({ __host: 'ui-failed', error });
    showRescue('ui', error, '');
  };
  const uiCrashes = crashLoop();
  const hostCrashes = crashLoop();
  const crashNotices = createCrashNotices(toHost);
  type HostChoice = 'retry' | 'roll-back';
  let hostChoice: ((choice: HostChoice) => void) | null = null;
  let retryAfterSessionEnd = false;
  const askHost = (error: string): Promise<HostChoice> =>
    new Promise((resolve) => {
      retryAfterSessionEnd = sessionEnd.active();
      hostChoice = (choice) => {
        hostChoice = null;
        retryAfterSessionEnd = false;
        hostCrashes.reset();
        void showStarting().then(() => resolve(choice));
      };
      showRescue('host', error, '');
    });
  let hostStarts = false;
  const startParts = async (problem: string | null = null): Promise<number> => {
    hostStarts = true;
    let error = problem;
    try {
      for (;;) {
        if (error !== null) {
          const choice = await askHost(error);
          const builds = olderBuild(config);
          if (choice === 'roll-back' && builds !== null) fallBack(config, log, builds, error);
        }
        const before = hostSocket;
        try {
          return await serverPort(config, log);
        } catch (thrown) {
          error = thrown instanceof Error ? thrown.message : String(thrown);
          log('host-start-failed', { error });
          if (hostSocket !== before && !hostCrashes.crash(Date.now())) error = null;
        }
      }
    } finally {
      hostStarts = false;
    }
  };
  const startHostAgain = async (problem: string | null): Promise<void> => {
    await startParts(problem);
    crashNotices.hostBack();
    if (!uiReady) reloadUi();
  };
  hostHung = (pid) => askHost(`The Session host did not answer in time, and its process ${pid} still runs. Retry ends it and starts it again.`);
  window.webContents.on('did-navigate-in-page', (_event, url) => {
    const choice = url.endsWith('#retry') ? 'retry' : url.endsWith('#roll-back') ? 'roll-back' : null;
    if (choice === null) return;
    log('rescue-choice', { part: failed, choice });
    if (hostChoice !== null) return hostChoice(choice);
    if (choice === 'roll-back') toHost({ __host: 'roll-back' });
    if (choice === 'roll-back' || failed === 'server') void showStarting();
    if (choice === 'retry' && failed === 'server') toHost({ __host: 'restart', part: 'server' });
    else if (choice === 'retry') {
      uiCrashes.reset();
      reloadUi();
    }
  });
  onHostMessage = (message) => {
    if (message.__host === 'part-failed') showRescue('server', message.error, message.log);
  };
  let port = await startParts();
  failed = null;
  const token = await readToken(config.tokenFile);
  let origin = '';
  const openOrigin = async (): Promise<void> => {
    origin = `http://127.0.0.1:${port}`;
    await session.defaultSession.cookies.set({ url: origin, name: 'harness_token', value: token, httpOnly: true, sameSite: 'strict' });
    harnessOrigin = origin;
  };
  await openOrigin();
  callServer = (method, route) => fetch(`${origin}${route}`, { method, headers: { 'x-harness-token': token }, signal: AbortSignal.timeout(1000) }).then((reply) => (reply.ok ? reply : null), () => null);
  const extraUrl = (id: string): string => `${origin}/?window=${encodeURIComponent(id)}`;
  const presetNames = new Map<string, string>();
  let firstList = true;
  let pendingFront: string | null = null;
  const showExtra = (id: string, look: WindowLook): void => {
    const extra = extras.get(id);
    if (extra === undefined || extra.window.isDestroyed() || look === 'hidden') return;
    extra.shown = true;
    if (look === 'minimized') return showMinimized(extra.window);
    beforeShow(extra.window);
    if (look === 'front') showWindow(extra.window);
    else extra.window.showInactive();
  };
  const presetDetails = (win: BrowserWindow, preset: string | null): void => {
    const icon = iconFile(preset === null ? 'harness' : (presetIcons.get(preset) ?? 'harness'));
    win.setAppDetails(preset === null ? { appId: appUserModelId, relaunchCommand: '', relaunchDisplayName: '' } : { appId: presetAppId(preset), relaunchCommand: `"${process.execPath}" --window=${preset}`, relaunchDisplayName: presetNames.get(preset) ?? 'Harness', appIconPath: icon });
  };
  const openExtra = (info: WindowInfo, look: WindowLook): void => {
    const primary = screen.getPrimaryDisplay();
    const displays = [primary, ...screen.getAllDisplays().filter((display) => display.id !== primary.id)];
    const from = focusedWindow();
    const placed = extraBounds(displays.map((display) => display.workArea), readWindowsFile(windowsFile).bounds?.[boundsKey(info)] ?? null, info.place, from.isVisible() && !from.isMinimized() ? from.getNormalBounds() : null);
    const bounds = devWindows ? devExtra(displays, screen.getPrimaryDisplay().id, placed.bounds) : placed.bounds;
    const startIcon = info.preset === null ? 'harness' : (presetIcons.get(info.preset) ?? 'harness');
    const icon = iconFile(startIcon);
    const win = new BrowserWindow({ ...bounds, show: false, focusable: !devWindows, minWidth: windowMin.width, minHeight: windowMin.height, title: 'Harness', icon, backgroundColor: '#0f0f0f', titleBarStyle: 'hidden', titleBarOverlay: titleBarOverlay(zoom), webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, preload: path.join(import.meta.dirname, 'preload.js') } });
    const area = devWindows ? devArea(displays, screen.getPrimaryDisplay().id, bounds) : undefined;
    if (area !== undefined) devKeepInside(win, area);
    if (info.preset !== null) presetDetails(win, info.preset);
    prepare(win, info.id);
    fitBounds(win, bounds);
    if (placed.maximized && !devWindows) maximizeAtShow.add(win);
    windowIcons.set(win, startIcon);
    taskbarLook.refresh(win);
    win.setOverlayIcon(...taskbarOverlay);
    const later = saveLater(() => {
      if (!win.isDestroyed() && !win.isMinimized()) updateWindowsFile(windowsFile, (current) => ({ ...current, bounds: { ...current.bounds, [boundsKey(extras.get(info.id)?.info ?? info)]: { bounds: win.getNormalBounds(), maximized: isMaximized(win) } } }));
    }, 500);
    for (const name of ['move', 'resize', 'maximize', 'unmaximize'] as const) win.on(name as 'move', later.soon);
    win.on('close', (event) => {
      later.now();
      if (quitting || !extras.has(info.id)) return;
      event.preventDefault();
      const frozen = watches.get(win)?.frozen() === true;
      if (frozen) win.hide();
      if (!frozen && win.webContents.getURL().startsWith(origin)) win.webContents.send('close-window', null);
      else toMainUi('close-window', info.id);
    });
    const load = (): void => {
      if (!win.isDestroyed()) win.loadURL(extraUrl(info.id)).catch(() => {});
    };
    const crashes = crashLoop();
    win.webContents.on('render-process-gone', (_event, details) => {
      log('ui-gone', { reason: details.reason, window: info.id });
      setTimeout(load, crashes.crash(Date.now()) ? 30_000 : 0);
    });
    win.webContents.on('did-fail-load', (_event, code, _text, url, mainFrame) => {
      if (mainFrame && code !== abortedLoad && url.startsWith(origin) && !quitting) setTimeout(load, uiRetryMs);
    });
    extras.set(info.id, { window: win, info, shown: false, save: later.now });
    log('window-open', { window: info.id, preset: info.preset, look });
    load();
    if (pendingFront === info.id) {
      pendingFront = null;
      showExtra(info.id, 'front');
    } else showExtra(info.id, look);
  };
  const syncWindows = (list: WindowInfo[]): void => {
    for (const info of list) {
      const extra = extras.get(info.id);
      if (extra === undefined) openExtra(info, firstList ? (looks[info.id] ?? (hidden ? 'hidden' : 'behind')) : 'front');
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
    if (hostStarts) return;
    hostStarts = true;
    void sessionEnd.settled().then(() => startHostAgain(hostCrashes.crash(Date.now()) ? `The Session host crashed ${crashLimit} times in 5 minutes.` : null));
  };
  onHostMessage = (message) => {
    if (message.__host === 'update-state') updateTray({ update: message.state });
    if (message.__host === 'part-failed') showRescue('server', message.error, message.log);
    if (message.__host === 'server-ready') {
      const moved = message.port !== port;
      port = message.port;
      if (moved) void openOrigin().then(reloadUi);
      else if (failed === 'server') reloadUi();
    }
    if (message.__host === 'applied' && failed !== null) reloadUi();
    if (message.__host === 'no-server') {
      const kind = message.kind ?? pendingShutdown;
      const quit = kind === 'quit';
      showWindow(window);
      void dialog
        .showMessageBox(window, { type: 'question', buttons: [quit ? 'Quit now' : 'Restart now', 'Cancel'], defaultId: 1, cancelId: 1, message: `${quit ? 'Quit' : 'Restart'} now? The Harness cannot see which Sessions are busy` })
        .then(({ response }) => {
          if (response === 0) toHost({ __host: quit ? 'quit' : 'full-restart' });
        });
    }
  };
  updateTray({ update: lastUpdate });
  const checkUi = async (): Promise<void> => {
    const load = ++uiLoad;
    for (let waited = 0; waited < uiShellMs; waited += 100) {
      const shown = await window.webContents.executeJavaScript('document.querySelector(\'[data-testid="main-area"]\') !== null').catch(() => false);
      if (load !== uiLoad || window.isDestroyed()) return;
      if (shown === true) {
        uiSince = 0;
        toHost({ __host: 'ui-ready' });
        uiReady = true;
        for (const preset of pendingPresets.splice(0)) window.webContents.send('open-preset', preset);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (load === uiLoad) rescue('The window did not show the UI shell in time.');
  };
  const loadUi = (): Promise<void> => {
    failed = null;
    uiReady = false;
    uiLoad++;
    clearTimeout(uiRetry);
    uiRetry = undefined;
    return window.isDestroyed() ? Promise.resolve() : window.loadURL(`${origin}/`).catch(() => {});
  };
  reloadUi = () => {
    void loadUi();
    for (const [id, extra] of extras) if (!extra.window.isDestroyed()) void extra.window.loadURL(extraUrl(id));
  };
  renewUi = () => {
    if (!uiReady) return reloadUi();
    const pages: Array<[BrowserWindow, () => void]> = [[window, () => void loadUi()], ...[...extras].map(([id, extra]): [BrowserWindow, () => void] => [extra.window, () => void extra.window.loadURL(extraUrl(id)).catch(() => {})])];
    for (const [win, load] of pages) {
      if (win.isDestroyed()) continue;
      const late = setTimeout(() => !win.isDestroyed() && load(), newPageLimitMs);
      win.webContents.once('did-navigate', () => clearTimeout(late));
      win.webContents.send('new-page');
    }
  };
  window.webContents.on('did-navigate', () => {
    uiReady = false;
  });
  window.webContents.on('did-fail-load', (_event, code, text, url, mainFrame) => {
    if (!mainFrame || code === abortedLoad || !url.startsWith(origin) || quitting || failed !== null) return;
    if (uiSince === 0) uiSince = Date.now();
    log('ui-load-failed', { code, text });
    const late = Date.now() - uiSince > uiLoadMs;
    if (late) {
      uiSince = 0;
      return rescue(`The page of the window did not load: ${text}.`);
    }
    clearTimeout(uiRetry);
    uiRetry = setTimeout(() => void loadUi(), uiRetryMs);
    void showStarting();
  });
  window.webContents.on('did-finish-load', () => {
    if (uiRetry === undefined && window.webContents.getURL().startsWith(origin)) void checkUi();
  });
  window.webContents.on('render-process-gone', (_event, details) => {
    uiReady = false;
    log('ui-gone', { reason: details.reason });
    crashNotices.uiGone(details.reason);
    if (uiCrashes.crash(Date.now())) rescue(`The UI process ended 3 times in 5 minutes: ${details.reason}.`);
    else reloadUi();
  });
  log('load-ui', { origin });
  await loadUi();
}

app.on('window-all-closed', () => app.quit());
app.whenReady().then(main).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  if (devWindows) process.stderr.write(`Harness cannot start: ${message}\n`);
  else dialog.showErrorBox('Harness cannot start', message);
  app.exit(1);
});
