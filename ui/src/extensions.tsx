import { createContext, use, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ComponentType, type CSSProperties, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { z, type ExtensionAbout, type ChatHeaderItemSpec, type ChatStripItemSpec, type ChatTask, type PaneSpec, type TurnEndItemSpec, type NewSessionActionSpec, type ChatRendererSpec, type CommandInput, type CommandSpec, type MenuSpec, type MenuEntry, type ModuleOption, type MuteRequest, type ModulePlace as Place, type ModuleProps, type ModuleSize, type PageProps, type PcChoice, type RailPartSpec, type SettingsSectionSpec, type UiApi, type UiDefinition } from '@harness/extension-api';
import { AudioPlayer } from './chat/AudioPlayer.tsx';
import { CopyTextButton } from './chat/CopyButton.tsx';
import { openImages } from './chat/previews.tsx';
import { GroupedThumb } from './chat/ThumbButton.tsx';

const ExtensionAudio = ({ src, name }: { src: string; name: string }) => <AudioPlayer src={src} name={name} full />;
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import { bridge, copyText, fronting } from './bridge.ts';
import { Icon } from './icons.tsx';
import { ContextPart, KeyHint, PagePart, useKeyPart, useKeys, useSearchBox } from './keys.tsx';
import { StateDot } from './StateDot.tsx';
import { StartedMark } from './StartedMark.tsx';
import { PageIcon, pageOrder, sessionPage } from './pageIcons.tsx';
import { pageToTop } from './pageScroll.ts';
import { Spinner } from './Spinner.tsx';
import { BusyButton, Wait } from './Wait.tsx';
import { FitPcs, FitRow, FitText } from './FitValue.tsx';
import { GlyphWater } from './GlyphWater.tsx';
import { entryItem, SessionMenu, type ShownItem } from './SessionMenu.tsx';
import { Dialog } from './Dialog.tsx';
import { DiffView } from './diff/DiffView.tsx';
import { ModelChips } from './ModelChips.tsx';
import { AutoCompact } from './AutoCompact.tsx';
import { adminMenu, AdminRightsPart } from './AdminRights.tsx';
import type { KeyContext } from '@harness/protocol/keys';
import type { AppIcon } from '@harness/protocol/app-icons';
import { DateFilter, FilterMenu, ProjectFilter } from './filters.tsx';
import { Checkbox, DateField, Radio, Range, Segments, Select, Switch } from './controls.tsx';
import { ColorPicker } from './ColorPicker.tsx';
import { ResetUndo, SettingOwner, SettingRow, type Undoable } from './SettingRow.tsx';
import { useHandheld, usePhone } from './compact/mode.ts';
import { PanelGoContext } from './compact/arrange.ts';
import { PhoneActions, PhoneLayer, PhoneMenu, PhoneTitle } from './compact/screen.tsx';
import { Sheet, SheetRow } from './compact/Sheet.tsx';
import { SightOf, useRests } from './shown.tsx';
import { SortHeader, SortMenu, useListSort, useSortEntries } from './sortable.tsx';
import { DeleteConfirm } from './DeleteConfirm.tsx';
import { useSyncedState } from './synced.ts';
import { useGuard } from './session-actions.ts';
import { chatRoom, PaneAloneContext, PaneLimitsContext, railColumnFit, railColumnGap, railColumnMin, ResizeEdge, sizeIn } from './resize.tsx';
import { Boundary, DataError } from './boundary.tsx';
import { Shift } from './shift.tsx';
import { usePanelFactor, Zoomed } from './zoom.tsx';
import { barMenu, pageSection, useScrollBar } from './scrollBars.tsx';
import { lateMs, useRailHold } from './railHold.ts';
import { usePopup } from './popups.ts';
import { moduleSizes, railColumnLimit, statusRowBreak, statusRowLimit, type ModuleSizeName } from '@harness/protocol/settings';
import { useDrag, useFlip } from './drag.ts';
import { focusBack, focusBefore, useInside, zoomOf } from './float.ts';
import { devicesPage } from './devices/state.ts';
import { DeviceBadge, HeldPanel, HomeBadge, useListedPcs, usePcPick, usePcs, usePeerCount, usePeerPcs, usePeerProjects, useThisPc } from './devices/DeviceMark.tsx';
import { PcChoiceIcons, PcChoiceRows, PcFilter } from './devices/PcPicker.tsx';
import { checkedUpdate, DeviceFilter, DeviceLines, usePeerCall, usePeerData, usePeerHold } from './devices/peerHooks.tsx';
import { ConnectionLost } from './devices/channel.ts';
import type { PeerData } from './devices/peerData.ts';
import { parsePeerKey } from './devices/sidebar.ts';
import { isRefusal, showsAction, showsExtension, showsKind, useOpensHere } from './remote/access.ts';
import { ownSound, soundVolume } from './compact/frameBar.ts';
import { LineList } from './LineList.tsx';
import { ownView } from './remote/ownView.ts';
import { appendLeaf, barAt, barColumns, columnOf as columnPathOf, isSplit, leavesOf, placeLeaf, removeLeaf, resizePair, setBar, setSize, sideOf, tidy, widthCount, type RailDrop, type RailNode, type RailSide, type RailSplit } from '@harness/protocol/rail-tree';

export type UiExtensionEntry = { name: string; server?: boolean; about?: ExtensionAbout; load(): Promise<unknown> };

const titles = new Map<string, string>();

const titleOf = (extension: string): string => titles.get(extension) ?? extension;

type DataUpdate = { value?: unknown; error?: string };

export type ExtensionLink = {
  call(extension: string, action: string, input: unknown): Promise<unknown>;
  watch(extension: string, data: string, sessionId: string | undefined, listener: (update: DataUpdate) => void, live?: boolean): () => void;
  receive(message: ServerMessage): void;
  fail(error: string): void;
  lose?(call: number, error: string): void;
  resync(): void;
  peek?(extension: string, data: string, sessionId: string | undefined): DataUpdate | undefined;
  hold?(sessionIds: readonly string[], liveRests?: boolean): void;
  ready?(): void;
  whenBack?(most?: number): Promise<void> | null;
};

export type SettingsLink = { get(): Record<string, Record<string, unknown>>; subscribe(listener: () => void): () => void; set(extension: string, name: string, value: unknown): void };

export const SpellCheck = createContext(true);

export const noSettings: SettingsLink = { get: () => ({}), subscribe: () => () => {}, set: () => {} };

function undoableOf(extension: string, link: SettingsLink): Undoable {
  return (run) => {
    const before = link.get()[extension] ?? {};
    run();
    const after = link.get()[extension] ?? {};
    const names = Object.keys({ ...before, ...after }).filter((name) => before[name] !== after[name]);
    return names.length === 0 ? null : () => names.forEach((name) => link.set(extension, name, before[name]));
  };
}

function withUndo(Section: ComponentType, undoable: Undoable): ComponentType {
  return function UndoSection() {
    return (
      <ResetUndo value={undoable}>
        <Section />
      </ResetUndo>
    );
  };
}

export type Extensions = {
  modules: ReadonlyArray<{ id: string; extension: string; place: Place; title: string; component: ComponentType<ModuleProps>; header?: ComponentType<ModuleProps>; ofPc?: true; everywhere?: true; slots?: 1 | 2; options?: readonly ModuleOption[]; pcs?: PcChoice; menu?(props: ModuleProps): MenuEntry[] }>;
  pages: ReadonlyArray<{ id: string; extension: string; title: string; component: ComponentType<PageProps>; label?(state: unknown): string | null; button: boolean; useCount?: () => unknown; preview?: ComponentType<{ onClose(): void }>; keyContext?: Exclude<KeyContext, 'Whole window'>; icon?: AppIcon }>;
  commands: ReadonlyArray<Omit<CommandSpec, 'run'> & { extension: string }>;
  runCommand(name: string, input?: CommandInput): Promise<boolean>;
  settingsSections: ReadonlyArray<SettingsSectionSpec & { id: string; extension: string }>;
  settingIssues(values: Record<string, Record<string, unknown>>): string[];
  chatRenderers: ReadonlyArray<ChatRendererSpec & { extension: string }>;
  panes: ReadonlyArray<PaneSpec & { extension: string }>;
  chatHeaderItems: ReadonlyArray<ChatHeaderItemSpec & { extension: string }>;
  chatStripItems: ReadonlyArray<ChatStripItemSpec & { extension: string }>;
  turnEndItems: ReadonlyArray<TurnEndItemSpec & { extension: string }>;
  backgrounds: ReadonlyArray<{ extension: string; component: ComponentType }>;
  windowBackgrounds: ReadonlyArray<{ extension: string; component: ComponentType }>;
  newSessionActions: ReadonlyArray<NewSessionActionSpec & { extension: string }>;
  railParts: ReadonlyArray<RailPartSpec & { extension: string }>;
  off?: readonly string[];
  link?: ExtensionLink;
};

export const noExtensions: Extensions = { modules: [], pages: [], commands: [], runCommand: async () => false, settingsSections: [], settingIssues: () => [], chatRenderers: [], panes: [], chatHeaderItems: [], chatStripItems: [], turnEndItems: [], backgrounds: [], windowBackgrounds: [], newSessionActions: [], railParts: [] };

function settingValue(schema: z.ZodType, value: unknown): unknown {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : schema.safeParse(undefined).data;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

type DataEntry = { watch: number; extension: string; data: string; sessionId: string | undefined; update: DataUpdate | undefined; listeners: Set<(update: DataUpdate) => void> };

const writeWaitMs = 30_000;

function throughBreaks(link: ExtensionLink, ask: () => Promise<unknown>, read: boolean): Promise<unknown> {
  const start = (): Promise<unknown> => link.whenBack?.(read ? undefined : writeWaitMs)?.then(ask) ?? ask();
  if (!read || link.whenBack === undefined) return start();
  const again = (error: unknown): Promise<unknown> => {
    if (!(error instanceof ConnectionLost)) throw error;
    return start().catch(again);
  };
  return start().catch(again);
}

window.addEventListener('unhandledrejection', (event) => {
  if (event.reason instanceof ConnectionLost) event.preventDefault();
});

const seenData = 120;

export function createExtensionLink(post: (message: ClientMessage) => void): ExtensionLink {
  let next = 0;
  const calls = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  const entries = new Map<string, DataEntry>();
  const byWatch = new Map<number, DataEntry>();
  const pairs = new Map<string, [string, string]>();
  const seen = new Map<string, DataUpdate>();
  const live = new Set<string>();
  let held: readonly string[] = [];
  let liveRests = false;
  let gone: { promise: Promise<void>; resolve(): void } | null = null;
  const keyOf = (extension: string, data: string, sessionId: string | undefined): string => JSON.stringify([extension, data, sessionId ?? null]);
  const keeps = (pair: string): boolean => pairs.has(pair) && !(liveRests && live.has(pair));
  const wanted = (entry: DataEntry): boolean => entry.sessionId !== undefined && held.includes(entry.sessionId) && keeps(JSON.stringify([entry.extension, entry.data]));
  const open = (extension: string, data: string, sessionId: string | undefined): DataEntry => {
    const key = keyOf(extension, data, sessionId);
    const known = entries.get(key);
    if (known !== undefined) return known;
    const entry: DataEntry = { watch: ++next, extension, data, sessionId, update: undefined, listeners: new Set() };
    entries.set(key, entry);
    byWatch.set(entry.watch, entry);
    post({ type: 'ext-watch', watch: entry.watch, extension, data, sessionId });
    return entry;
  };
  const closeIfUnused = (entry: DataEntry): void => {
    if (entry.listeners.size > 0 || wanted(entry) || byWatch.get(entry.watch) !== entry) return;
    const key = keyOf(entry.extension, entry.data, entry.sessionId);
    entries.delete(key);
    byWatch.delete(entry.watch);
    seen.delete(key);
    if (entry.sessionId !== undefined && entry.update !== undefined && entry.update.error === undefined) seen.set(key, entry.update);
    for (const old of seen.keys()) {
      if (seen.size <= seenData) break;
      seen.delete(old);
    }
    post({ type: 'ext-unwatch', watch: entry.watch });
  };
  const learn = (entry: DataEntry): boolean => {
    const pair = JSON.stringify([entry.extension, entry.data]);
    if (entry.sessionId === undefined || !held.includes(entry.sessionId) || pairs.has(pair)) return false;
    pairs.set(pair, [entry.extension, entry.data]);
    return true;
  };
  const sync = (): void => {
    for (const entry of [...entries.values()]) learn(entry);
    for (const sessionId of held) for (const [pair, [extension, data]] of pairs) if (keeps(pair)) open(extension, data, sessionId);
    for (const entry of [...entries.values()]) closeIfUnused(entry);
  };
  return {
    call(extension, action, input) {
      const call = ++next;
      post({ type: 'ext-call', call, extension, action, input });
      return new Promise((resolve, reject) => calls.set(call, { resolve, reject }));
    },
    watch(extension, data, sessionId, listener, isLive = false) {
      if (isLive) live.add(JSON.stringify([extension, data]));
      const entry = open(extension, data, sessionId);
      entry.listeners.add(listener);
      if (learn(entry)) for (const id of held) open(extension, data, id);
      if (entry.update !== undefined) listener(entry.update);
      return () => {
        entry.listeners.delete(listener);
        queueMicrotask(() => closeIfUnused(entry));
      };
    },
    peek(extension, data, sessionId) {
      const key = keyOf(extension, data, sessionId);
      return entries.get(key)?.update ?? seen.get(key);
    },
    hold(sessionIds, resting = false) {
      held = [...sessionIds];
      liveRests = resting;
      sync();
    },
    receive(message) {
      if (message.type === 'ext-data') {
        const entry = byWatch.get(message.watch);
        if (entry === undefined) return;
        const update = { value: message.value, error: message.error };
        entry.update = update;
        for (const listener of [...entry.listeners]) listener(update);
      }
      if (message.type !== 'ext-result') return;
      const pending = calls.get(message.call);
      calls.delete(message.call);
      if (message.error !== undefined) pending?.reject(new Error(message.error));
      else pending?.resolve(message.output);
    },
    fail(error) {
      gone ??= Promise.withResolvers<void>();
      for (const pending of calls.values()) pending.reject(new ConnectionLost(error));
      calls.clear();
    },
    lose(call, error) {
      calls.get(call)?.reject(new ConnectionLost(error));
      calls.delete(call);
    },
    resync() {
      for (const entry of entries.values()) post({ type: 'ext-watch', watch: entry.watch, extension: entry.extension, data: entry.data, sessionId: entry.sessionId });
    },
    ready() {
      gone?.resolve();
      gone = null;
    },
    whenBack(most) {
      if (gone === null || most === undefined) return gone?.promise ?? null;
      return Promise.race([gone.promise, new Promise<void>((resolve) => setTimeout(resolve, most))]);
    },
  };
}

type DataUser = (extension: string, data: string, session: boolean, key: string | null | undefined) => void;

export const DataUse = createContext<DataUser | null>(null);

const never = (): boolean => false;

const anyValue = z.unknown();

function plainFailure(error: unknown): never {
  throw new Error(messageOf(error).replace(/^The action \S+ failed: /, ''), { cause: error });
}

function useExtensionData(link: ExtensionLink, extension: string, data: string, sessionId: string | null | undefined, session: boolean, live: boolean): unknown {
  use(DataUse)?.(extension, data, session, sessionId);
  const key = JSON.stringify([extension, data, sessionId ?? null]);
  const [state, setState] = useState<{ key: string; update: DataUpdate } | null>(null);
  const rests = useRests() && live && state?.key === key;
  useEffect(() => {
    if (sessionId === null || rests) return;
    return link.watch(extension, data, sessionId, (update) => setState({ key, update }), live);
  }, [link, extension, data, sessionId, key, rests]);
  const update = state?.key === key ? state.update : sessionId === null ? undefined : link.peek?.(extension, data, sessionId);
  if (update?.error !== undefined) throw new DataError(update.error, (listener) => link.watch(extension, data, sessionId ?? undefined, listener));
  return update?.value;
}

function fitting(schema: z.ZodType, value: unknown): unknown {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : schema.safeParse(null).success ? null : undefined;
}

function usePeerChecked(schema: z.ZodType, sessionId: string | null | undefined, value: unknown): unknown {
  const away = sessionId != null && parsePeerKey(sessionId) !== null;
  return useMemo(() => (away && value !== undefined ? fitting(schema, value) : value), [away, schema, value]);
}

function isDefinition(value: unknown): value is UiDefinition {
  return typeof value === 'object' && value !== null && typeof (value as UiDefinition).setup === 'function';
}

export async function loadExtensions(
  entries: readonly UiExtensionEntry[],
  options: { off: readonly string[]; link: ExtensionLink; peerData?: PeerData; openPage: UiApi['openPage']; openTerminalTab?: UiApi['openTerminalTab']; openSession: UiApi['openSession']; openSessionMenu: UiApi['openSessionMenu']; openRemoteSession?: UiApi['openRemoteSession']; openRemotePage?: UiApi['openRemotePage']; openNewSessionPage: UiApi['openNewSessionPage']; fork: UiApi['fork']; notice: UiApi['notice']; settings: SettingsLink; openSettings(section: string): void; runDialog: UiApi['runDialog']; showRail: UiApi['showRail']; send?: UiApi['send']; openRemote?: UiApi['openRemote']; openRewind?: UiApi['openRewind']; openPane?: UiApi['openPane']; closePane?: UiApi['closePane']; paneOf?: UiApi['paneOf']; setMuted?(until: number | null): void; openPath: UiApi['openPath']; showInExplorer: UiApi['showInExplorer']; renameSession: UiApi['renameSession']; attachMention: UiApi['attachMention']; openPathMenu: UiApi['openPathMenu']; runAway?(command: string, session: string): boolean; report(problem: string): void },
): Promise<Extensions> {
  const modules: Extensions['modules'][number][] = [];
  const pages: Extensions['pages'][number][] = [];
  const commands: Extensions['commands'][number][] = [];
  const runs = new Map<string, CommandSpec['run']>();
  for (const entry of entries) if (entry.about !== undefined) titles.set(entry.name, entry.about.title);
  const schemas = new Map<string, Record<string, z.ZodType>>();

  async function runCommand(name: string, input: CommandInput = {}): Promise<boolean> {
    const run = runs.get(name);
    if (run === undefined) return false;
    if (input.sessionId !== undefined && options.runAway?.(name, input.sessionId) === true) return true;
    try {
      await run(input);
    } catch (error) {
      options.report(`The command ${name} failed: ${messageOf(error)}`);
    }
    return true;
  }

  const loaded = await Promise.all(
    entries
      .filter((entry) => !options.off.includes(entry.name))
      .map(async (entry) => {
        try {
          const definition = ((await entry.load()) as { default?: unknown }).default;
          if (!isDefinition(definition)) throw new Error('ui.tsx has no default export from defineUi.');
          const schemaOf = (action: string): z.ZodType => definition.shared.actions?.[action]?.output ?? z.unknown();
          const api: UiApi = {
            name: entry.name,
            call: (action, input, on = {}) => {
              const { device } = on;
              const ask = (): Promise<unknown> => {
                if (device == null) return options.link.call(entry.name, action, input);
                const output = options.peerData?.call(device, entry.name, action, input) ?? Promise.reject(new Error('This window reaches no other PC.'));
                return output.then((value) => {
                  const checked = checkedUpdate(schemaOf(action), { value }, 'The other PC');
                  if (checked.error !== undefined) throw new Error(checked.error);
                  return checked.value;
                });
              };
              return throughBreaks(options.link, ask, definition.shared.actions?.[action]?.read === true).catch(plainFailure) as never;
            },
            usePeerData: (data, peers, key, last) => usePeerData(options.peerData, entry.name, data, definition.shared.data?.[data]?.schema ?? z.unknown(), peers, typeof key === 'function' ? key : () => key, last) as never,
            usePeerCall: (action, peers, input, round = () => 0, last) => usePeerCall(options.peerData, entry.name, action, schemaOf(action), peers, input, round, last) as never,
            usePeerHold,
            useData: (data, ...session) => usePeerChecked(definition.shared.data?.[data]?.schema ?? anyValue, session[0], useExtensionData(options.link, entry.name, data, session[0], definition.shared.data?.[data]?.scope === 'session', definition.shared.data?.[data]?.live === true)) as never,
            runCommand,
            hasCommand: (name) => runs.has(name),
            playSound: (file, volume) => bridge()?.playSound?.(file, volume) ?? Promise.resolve(false),
            notify: (notice) => bridge()?.notify?.(notice),
            closeNotification: (id) => bridge()?.closeNotification?.(id),
            onNotificationClick: (listener) =>
              bridge()?.onNotificationClick?.((id) => {
                fronting.until = Date.now() + 2000;
                listener(id);
              }) ?? (() => {}),
            setMuted: (until) => {
              ownSound.set({ ...ownSound.get(), muted: until });
              options.setMuted?.(until);
            },
            setVolume: (volume) => ownSound.set({ ...ownSound.get(), volume }),
            soundVolume,
            onMuteToggle: (listener) => {
              const stop = bridge()?.onMuteToggle?.(() => listener('toggle'));
              muteListeners.add(listener);
              return () => {
                stop?.();
                muteListeners.delete(listener);
              };
            },
            openPage: options.openPage,
            openTerminalTab: options.openTerminalTab ?? (() => {}),
            openMenu: setMenu,
            openSession: options.openSession,
            openSessionMenu: options.openSessionMenu,
            openRemote: options.openRemote ?? (() => {}),
            openRemoteSession: options.openRemoteSession ?? (() => {}),
            openRemotePage: options.openRemotePage ?? (() => {}),
            usePeerDevices: usePeerPcs,
            usePcs,
            usePcPick,
            useThisPc,
            usePeerProjects,
            DeviceIcon: DeviceBadge,
            PcFilter,
            StartedMark,
            DeviceFilter,
            DeviceLines,
            openNewSessionPage: options.openNewSessionPage,
            fork: options.fork,
            renameSession: options.renameSession,
            attachMention: options.attachMention,
            openPathMenu: options.openPathMenu,
            openImages,
            Picture: GroupedThumb,
            AudioPlayer: ExtensionAudio,
            useGuard,
            notice: options.notice,
            copy: copyText,
            saveDialog: async (dialog) => (await bridge()?.saveFile?.(dialog)) ?? null,
            openDialog: async (dialog) => (await bridge()?.openFile?.(dialog)) ?? null,
            pickFolder: async (start) => (await bridge()?.pickFolder(start)) ?? null,
            useSetting: (name) => settingValue(definition.shared.settings?.[name] ?? z.unknown(), useSyncExternalStore(options.settings.subscribe, options.settings.get)[entry.name]?.[name]) as never,
            getSetting: (name) => settingValue(definition.shared.settings?.[name] ?? z.unknown(), options.settings.get()[entry.name]?.[name]) as never,
            setSetting: (name, value) => options.settings.set(entry.name, name, value),
            openSettings: options.openSettings,
            runDialog: options.runDialog,
            showRail: options.showRail,
            send: options.send ?? (async () => 'This window sends no Prompts.'),
            openRewind: options.openRewind ?? (() => {}),
            openPane: options.openPane ?? (() => {}),
            closePane: options.closePane ?? (() => {}),
            paneOf: options.paneOf ?? (() => null),
            openPath: options.openPath,
            showInExplorer: options.showInExplorer,
            opensPaths: () => showsKind('path-action'),
            useOpensFiles: useOpensHere,
            canCall: (action) => showsAction(entry.name, action),
            useSearchBox,
            useSpellCheck: () => use(SpellCheck),
            usePopup,
            KeyHint,
            useKeys,
            pathOf: (file) => bridge()?.pathOf(file) ?? null,
            StateDot,
            Spinner,
            Wait,
            FitRow,
            FitText,
            FitPcs,
            BusyButton,
            CopyButton: CopyTextButton,
            GlyphWater,
            DeleteConfirm,
            ProjectFilter,
            FilterMenu,
            DateFilter,
            Select,
            Segments,
            Checkbox,
            Icon,
            ColorPicker,
            SettingRow,
            LineList,
            Radio,
            Switch,
            Range,
            DateField,
            SortHeader,
            SortMenu,
            useListSort,
            useSortEntries,
            Dialog,
            Boundary,
            usePhone,
            useHandheld,
            Sheet,
            SheetRow,
            PhoneActions,
            PhoneMenu,
            PhoneTitle,
            ResizeEdge,
            DiffView,
            ModelChips,
            AutoCompact,
            AdminRights: AdminRightsPart,
            adminMenu,
          };
          const half = definition.setup(api);
          if (definition.shared.settings !== undefined) schemas.set(entry.name, definition.shared.settings);
          if (definition.shared.data !== undefined) ownView?.learn(entry.name, definition.shared.data);
          return {
            settings: half.settings === undefined ? [] : [{ ...half.settings, id: entry.name, extension: entry.name, component: withUndo(half.settings.component, undoableOf(entry.name, options.settings)) }],
            commands: (half.commands ?? []).map(({ run, ...command }) => ({ ...command, name: `${entry.name}.${command.name}`, extension: entry.name, run })),
            modules: (half.modules ?? []).map((module) => ({ ...module, id: `${entry.name}.${module.id}`, extension: entry.name })),
            chatRenderers: (half.chatRenderers ?? []).map((renderer) => ({ ...renderer, id: `${entry.name}.${renderer.id}`, extension: entry.name })),
            panes: (half.panes ?? []).map((pane) => ({ ...pane, id: `${entry.name}.${pane.id}`, extension: entry.name })),
            chatHeaderItems: (half.chatHeaderItems ?? []).map((item) => ({ ...item, id: `${entry.name}.${item.id}`, extension: entry.name })),
            chatStripItems: (half.chatStripItems ?? []).map((item) => ({ ...item, id: `${entry.name}.${item.id}`, extension: entry.name })),
            turnEndItems: (half.turnEndItems ?? []).map((item) => ({ ...item, id: `${entry.name}.${item.id}`, extension: entry.name })),
            backgrounds: half.background === undefined ? [] : [{ extension: entry.name, component: half.background }],
            windowBackgrounds: half.windowBackground === undefined ? [] : [{ extension: entry.name, component: half.windowBackground }],
            newSessionActions: (half.newSessionActions ?? []).map((action) => ({ ...action, id: `${entry.name}.${action.id}`, extension: entry.name })),
            railParts: (half.railParts ?? []).map((tab) => ({ ...tab, id: `${entry.name}.${tab.id}`, extension: entry.name })),
            pages: (half.pages ?? []).map(({ button, ...page }) => {
              const count = button?.count;
              const preview = button?.preview;
              const peerCount = button?.peerCount;
              return {
                ...page,
                id: `${entry.name}.${page.id}`,
                extension: entry.name,
                button: button !== undefined,
                ...(preview === undefined ? {} : { preview }),
                ...(count === undefined
                  ? {}
                  : {
                      useCount: () => {
                        const others = usePeerCount(peerCount ?? never);
                        const own = useExtensionData(options.link, entry.name, count, undefined, false, false);
                        return typeof own === 'number' ? own + others : own;
                      },
                    }),
              };
            }),
          };
        } catch (error) {
          options.report(`The Extension ${titleOf(entry.name)} failed to load: ${messageOf(error)}`);
          return { commands: [], modules: [], pages: [], settings: [], chatRenderers: [], panes: [], chatHeaderItems: [], chatStripItems: [], turnEndItems: [], backgrounds: [], windowBackgrounds: [], newSessionActions: [], railParts: [] };
        }
      }),
  );
  for (const half of loaded) {
    modules.push(...half.modules);
    pages.push(...half.pages);
    for (const { run, ...command } of half.commands) {
      commands.push(command);
      runs.set(command.name, run);
    }
  }
  const settingsSections = loaded.flatMap((half) => half.settings);
  function settingIssues(values: Record<string, Record<string, unknown>>): string[] {
    return [...schemas].flatMap(([extension, specs]) =>
      Object.entries(specs).flatMap(([name, schema]) => {
        const value = values[extension]?.[name];
        const parsed = value === undefined ? null : schema.safeParse(value);
        return parsed === null || parsed.success ? [] : [`extensionSettings.${extension}.${name}: ${parsed.error.issues.map((issue) => issue.message).join(', ')}`];
      }),
    );
  }
  return {
    modules,
    pages,
    commands,
    runCommand,
    settingsSections,
    settingIssues,
    chatRenderers: loaded.flatMap((half) => half.chatRenderers),
    panes: loaded.flatMap((half) => half.panes),
    chatHeaderItems: loaded.flatMap((half) => half.chatHeaderItems),
    chatStripItems: loaded.flatMap((half) => half.chatStripItems),
    turnEndItems: loaded.flatMap((half) => half.turnEndItems),
    backgrounds: loaded.flatMap((half) => half.backgrounds),
    windowBackgrounds: loaded.flatMap((half) => half.windowBackgrounds),
    newSessionActions: loaded.flatMap((half) => half.newSessionActions),
    railParts: loaded.flatMap((half) => half.railParts),
    off: options.off,
    link: options.link,
  };
}

const shiftLimitMs = 1000;

const openLimitMs = 2000;

const beginLimitMs = 600;

function useShownSession(link: ExtensionLink | undefined, sessionId: string | null) {
  const bound = useRef(new Map<string, Set<string>>());
  const users = useRef(new Map<string, DataUser>());
  const keys = useRef(new Map<string, { shown: string | null; key: string }>());
  const [shown, setShown] = useState(sessionId);
  const [late, setLate] = useState(false);
  const [begins, setBegins] = useState(false);
  const begun = useRef(new Set<string>());
  const needed = shown === sessionId || sessionId === null || link?.peek === undefined ? [] : [...new Set([...bound.current.values()].flatMap((pairs) => [...pairs]))].map((pair) => JSON.parse(pair) as [string, string]);
  const ready = (): boolean => needed.every(([extension, data]) => link?.peek?.(extension, data, sessionId ?? undefined) !== undefined);
  const unsure = (): boolean => shown === null && needed.some(([extension, data]) => link?.peek?.(extension, data, sessionId ?? undefined)?.value == null);
  const first = (): boolean => sessionId !== null && !begun.current.has(sessionId) && unsure();
  const now = shown !== sessionId && ready();
  if (now) {
    setShown(sessionId);
    setLate(unsure());
    setBegins(first());
  }
  const waiting = shown === sessionId || now || link === undefined || sessionId === null ? null : JSON.stringify([sessionId, needed]);
  useEffect(() => {
    if (waiting === null || link === undefined || sessionId === null) return;
    let done = false;
    const finish = (tooLate = false): void => {
      if (done) return;
      done = true;
      setShown(sessionId);
      setLate(tooLate || unsure());
      setBegins(!tooLate && first());
    };
    const stops = needed.map(([extension, data]) => link.watch(extension, data, sessionId, () => ready() && finish()));
    const timer = setTimeout(() => finish(true), shiftLimitMs);
    return () => {
      done = true;
      clearTimeout(timer);
      for (const stop of stops) stop();
    };
  }, [waiting]);
  useEffect(() => {
    if (!late) return;
    const timer = setTimeout(() => setLate(false), lateMs);
    return () => clearTimeout(timer);
  }, [late, shown]);
  useEffect(() => {
    if (shown !== null) begun.current.add(shown);
    if (!begins) return;
    const timer = setTimeout(() => setBegins(false), beginLimitMs);
    return () => clearTimeout(timer);
  }, [begins, shown]);
  const [opening, setOpening] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setOpening(false), openLimitMs);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!opening || link === undefined || sessionId === null) return;
    const pairs = [...new Set([...bound.current.values()].flatMap((all) => [...all]))].map((pair) => JSON.parse(pair) as [string, string]);
    const check = (): void => {
      if (users.current.size > 0 && pairs.every(([extension, data]) => link.peek?.(extension, data, sessionId) !== undefined)) setOpening(false);
    };
    check();
    const stops = pairs.map(([extension, data]) => link.watch(extension, data, sessionId, check));
    return () => {
      for (const stop of stops) stop();
    };
  });
  const at = useRef(shown);
  at.current = shown;
  const user = (id: string): DataUser => {
    const known = users.current.get(id);
    if (known !== undefined) return known;
    const made: DataUser = (extension, data, session, key) => {
      if (!session && (key == null || key !== at.current)) return;
      const pairs = bound.current.get(id) ?? new Set<string>();
      pairs.add(JSON.stringify([extension, data]));
      bound.current.set(id, pairs);
    };
    users.current.set(id, made);
    return made;
  };
  const keyOf = (id: string): string => {
    const last = keys.current.get(id);
    if (last !== undefined && last.shown === shown) return last.key;
    const key = last === undefined ? 'first' : bound.current.has(id) ? `session:${shown ?? ''}` : last.key;
    keys.current.set(id, { shown, key });
    return key;
  };
  return { shown, late, begins, opening: opening && sessionId !== null && link?.peek !== undefined, user, keyOf, still: (id: string): boolean => !bound.current.has(id) };
}

const muteListeners = new Set<(request: MuteRequest) => void>();

export function requestMute(request: MuteRequest): void {
  for (const listener of muteListeners) listener(request);
}

let shownMenu: MenuSpec | null = null;
const menuListeners = new Set<() => void>();

function setMenu(menu: MenuSpec | null): void {
  shownMenu = menu;
  for (const listener of menuListeners) listener();
}

const subscribeMenu = (listener: () => void): (() => void) => {
  menuListeners.add(listener);
  return () => menuListeners.delete(listener);
};

export function ExtensionMenu() {
  const menu = useSyncExternalStore(subscribeMenu, () => shownMenu);
  if (menu === null) return null;
  return <SessionMenu label={menu.label} at={menu.at} onClose={() => setMenu(null)} groups={menu.groups.filter((group) => group.length > 0).map((group) => group.map(entryItem))} />;
}

function ExtensionError({ extension, error, oneLine = false, onRetry }: { extension: string; error: Error; oneLine?: boolean; onRetry?(): void }) {
  if (isRefusal(error)) return <p data-refused={oneLine || undefined} className={oneLine ? 'min-w-0 truncate text-muted' : 'text-muted'}>{error.message}</p>;
  const text = `The Extension ${titleOf(extension)} has an error: ${error.message}`;
  return (
    <div className={`flex min-w-0 gap-2 ${oneLine ? 'items-center' : 'flex-col items-start'}`}>
      <p role="alert" title={oneLine ? text : undefined} className={oneLine ? 'min-w-0 truncate text-red' : 'text-red'}>
        {text}
      </p>
      {onRetry !== undefined && (
        <button type="button" onClick={onRetry} className="flex-none text-acc2 hover:underline">
          Try again
        </button>
      )}
    </div>
  );
}

function PageCount({ useCount }: { useCount(): unknown }) {
  const count = useCount();
  return typeof count === 'number' && count > 0 ? <span className="count">{count}</span> : null;
}

export const settingsPage = 'settings';

function pageClick(onOpen: (id: string, newTab: boolean) => void, id: string, current = false) {
  return {
    onClick: (event: { ctrlKey: boolean }) => {
      if (event.ctrlKey || !current) onOpen(id, event.ctrlKey);
      else if (id !== sessionPage) pageToTop();
    },
    onMouseDown: (event: { button: number; preventDefault(): void }) => {
      if (event.button === 1) event.preventDefault();
    },
    onAuxClick: (event: { button: number }) => {
      if (event.button === 1) onOpen(id, true);
    },
  };
}

function PagePreview({ page, at, opener, onClose }: { page: Extensions['pages'][number]; at: { x: number; y: number }; opener: HTMLElement | null; onClose(): void }) {
  const box = useRef<HTMLDivElement>(null);
  const Preview = page.preview;
  usePopup(onClose, () => [box.current, opener]);
  useInside(box, at);
  const [before] = useState(focusBefore);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>('button')?.focus();
    return () => focusBack(before);
  }, [before]);
  if (Preview === undefined) return null;
  return (
    <div ref={box} role="dialog" aria-label={`${page.title} preview`} style={{ left: at.x, top: at.y }} className="unzoom fixed z-50 flex flex-col rounded-[3px] border border-line2 bg-raised text-base shadow-[var(--shadow-float)]">
      <Boundary fallback={(error) => <ExtensionError extension={page.extension} error={error} />}>
        <Preview onClose={onClose} />
      </Boundary>
    </div>
  );
}

type PageCell = { id: string; title: string; hover?: string; page?: Extensions['pages'][number] | undefined };

function PageButton({ cell, hover, current, onOpen }: { cell: PageCell; hover: string; current: boolean; onOpen(id: string, newTab: boolean): void }) {
  const { page } = cell;
  const preview = page?.preview !== undefined;
  const button = useRef<HTMLButtonElement | null>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const show = (): void => {
    const rect = button.current?.getBoundingClientRect();
    if (rect !== undefined) setAt({ x: rect.left, y: rect.bottom + 4 });
  };
  const part = useKeyPart('Whole window', preview ? { menu: show } : {});
  const ref = useCallback(
    (element: HTMLButtonElement | null) => {
      button.current = element;
      return part(element);
    },
    [part],
  );
  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-current={current ? 'page' : undefined}
        aria-haspopup={preview ? 'dialog' : undefined}
        aria-expanded={preview ? at !== null : undefined}
        data-hover={at !== null ? '' : preview ? `${hover} · right-click for a preview` : hover}
        className={`page-button ${current ? 'edge' : ''}`}
        {...pageClick(onOpen, cell.id, current)}
        onContextMenu={(event) => {
          if (!preview) return;
          event.preventDefault();
          if (at === null) show();
          else setAt(null);
        }}
      >
        <PageIcon id={cell.id} title={cell.title} />
        <span className="sr-only">{cell.title}</span>
        {page?.useCount !== undefined && (
          <Boundary
            fallback={(error) => (
              <span className="count" title={error.message}>
                !
              </span>
            )}
          >
            <PageCount useCount={page.useCount} />
          </Boundary>
        )}
      </button>
      {page !== undefined && at !== null && <PagePreview page={page} at={at} opener={button.current} onClose={() => setAt(null)} />}
    </>
  );
}

const pageButtonsKey = 'harness.pageButtons';

const cellWidth = 24;

const pageKeys: Readonly<Record<string, string>> = { 'search.main': 'search.everything', 'prompts.main': 'prompts.open', [devicesPage]: 'devices.open', [settingsPage]: 'settings.open' };

type SavedPage = { id: string; title: string };

function savedPages(): SavedPage[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(pageButtonsKey) ?? 'null');
    return Array.isArray(saved) ? saved.filter((item): item is SavedPage => typeof item?.id === 'string' && typeof item?.title === 'string') : [];
  } catch {
    return [];
  }
}

export function PageButtons({ extensions, open, onOpen, onSession }: { extensions: Extensions; open: string | null; onOpen(id: string, newTab: boolean): void; onSession(): void }) {
  const ready = extensions !== noExtensions;
  const [before] = useState(savedPages);
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const keysOf = useKeys();
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    const width = (): number => element.getBoundingClientRect().width / zoomOf(element);
    setRoom(width());
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      const next = width();
      flushSync(() => setRoom(next));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const rank = (id: string): number => (pageOrder.includes(id) ? pageOrder.indexOf(id) : pageOrder.length);
  const pages = ready ? extensions.pages.filter((page) => (page.button || pageOrder.includes(page.id)) && showsExtension(page.id.split('.')[0] ?? '')) : before;
  const saved = JSON.stringify(pages.map(({ id, title }) => ({ id, title })));
  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(pageButtonsKey, saved);
    } catch {}
  }, [ready, saved]);
  const cells: PageCell[] = [
    { id: sessionPage, title: 'Session', hover: open === null ? 'Session' : 'Back to the Session of this Tab' },
    ...[...pages].sort((one, two) => rank(one.id) - rank(two.id)).map((page) => ({ id: page.id, title: page.title, page: extensions.pages.find((item) => item.id === page.id) })),
    ...(showsKind('devices-refresh') ? [{ id: devicesPage, title: 'Devices' }] : []),
    ...(showsKind('settings-change') ? [{ id: settingsPage, title: 'Settings' }] : []),
  ];
  const fits = room === 0 ? cells.length : Math.max(2, Math.floor(room / cellWidth));
  const shown = cells.length <= fits ? cells : cells.slice(0, fits - 1);
  const more = cells.slice(shown.length);
  const current = open ?? sessionPage;
  const go = (id: string, newTab: boolean): void => (id === sessionPage ? onSession() : onOpen(id, newTab));
  const hoverOf = (cell: PageCell): string => [cell.hover ?? cell.title, ...(pageKeys[cell.id] === undefined ? [] : keysOf(pageKeys[cell.id] ?? '').slice(0, 1))].join(' · ');
  return (
    <div ref={box} data-testid="page-buttons" className="flex">
      {shown.map((cell) => (
        <PageButton key={cell.id} cell={cell} hover={hoverOf(cell)} current={cell.id === current} onOpen={go} />
      ))}
      {more.length > 0 && (
        <button
          type="button"
          aria-label="More pages"
          data-hover={menu === null ? 'More pages' : ''}
          aria-haspopup="menu"
          aria-expanded={menu !== null}
          aria-current={more.some((cell) => cell.id === current) ? 'page' : undefined}
          onMouseDown={(event) => {
            if (menu !== null) event.stopPropagation();
          }}
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            setMenu(menu === null ? { x: rect.left, y: rect.bottom + 4 } : null);
          }}
          className={`page-button ${more.some((cell) => cell.id === current) ? 'edge' : ''}`}
        >
          <Icon name="dots" className="size-4" />
        </button>
      )}
      {menu !== null && (
        <SessionMenu
          label="More pages"
          at={menu}
          onClose={() => setMenu(null)}
          groups={[
            more.map((cell) => ({
              id: cell.id,
              label: cell.title,
              ...(cell.id === current ? { checked: true } : {}),
              ...(pageKeys[cell.id] === undefined ? {} : { hint: pageKeys[cell.id] ?? '' }),
              run: ({ ctrlKey }) => {
                go(cell.id, ctrlKey);
                return null;
              },
            })),
          ]}
        />
      )}
    </div>
  );
}

export function TopSettingsButton({ open, onOpen }: { open: boolean; onOpen(id: string, newTab: boolean): void }) {
  return (
    <button type="button" data-testid="top-settings" aria-label="Settings" title="Settings" className="btn btn-plain no-drag w-[var(--panel-button)] flex-none px-0" {...pageClick(onOpen, settingsPage, open)}>
      <Icon name="gear" />
    </button>
  );
}

export function ExtensionSection({ section }: { section: Extensions['settingsSections'][number] }) {
  return (
    <Boundary fallback={(error) => <ExtensionError extension={section.extension} error={error} />}>
      <SettingOwner value={section.extension}>
        <section.component />
      </SettingOwner>
    </Boundary>
  );
}

export function ExtensionPage({ extensions, id, place, state, setState, onBack, notices }: { extensions: Extensions; id: string; place?: string; state: unknown; setState(state: unknown): void; onBack(): void; notices?: ReactNode }) {
  const [local, change] = useSyncedState(state, setState);
  const page = extensions.pages.find((item) => item.id === id);
  if (page === undefined) return null;
  return (
    <PagePart key={page.id} section={pageSection(page.id)} place={place} onBack={onBack}>
      <Boundary fallback={(error) => <ExtensionError extension={page.extension} error={error} />}>
        {page.keyContext === undefined ? (
          <page.component state={local} setState={change} />
        ) : (
          <ContextPart context={page.keyContext}>
            <page.component state={local} setState={change} />
          </ContextPart>
        )}
      </Boundary>
      {notices !== undefined && <div data-testid="page-notices" data-page={page.id} className="pointer-events-none fixed right-6 bottom-28 z-40 flex max-w-[60vw] justify-end [&>*]:pointer-events-auto [&_[role=note]]:shadow-(--shadow-float)">{notices}</div>}
    </PagePart>
  );
}

const sameIds = (one: readonly string[], two: readonly string[]): boolean => one.length === two.length && one.every((item, index) => item === two[index]);

type At = { x: number; y: number };

const offOf = (off: string | undefined): { off?: string } => (off === undefined ? {} : { off });

export type PcPanel = 'rail' | 'status-line';

export const panelChoices = (extensions: Extensions, place: PcPanel): PcChoice[] =>
  [...(place === 'rail' ? extensions.railParts : []), ...extensions.modules.filter((module) => module.place === place)].flatMap(({ pcs }) => (pcs === undefined ? [] : [pcs]));

function usePcItems(extensions: Extensions, place: PcPanel): (choice: PcChoice | undefined) => MenuItem[] {
  const phone = usePhone();
  const many = useListedPcs().length > 1;
  const name = place === 'status-line' ? 'status line' : phone ? 'Session panel' : 'rail';
  return (choice) => (choice === undefined || !many ? [] : [{ id: 'pcs', label: 'Devices', ...offOf(choice.off?.()), panel: <PcChoiceRows choice={choice} whole={{ name, choices: panelChoices(extensions, place) }} />, run: noChange }]);
}

type MenuItem = { id: string; label: string; off?: string; checked?: boolean; toggle?: boolean; items?: MenuItem[]; panel?: ReactNode; run(): void };

const fromEntry = (entry: MenuEntry): MenuItem => ({
  id: entry.id,
  label: entry.label,
  ...(entry.off === undefined ? {} : { off: entry.off }),
  ...(entry.checked === undefined ? {} : { checked: entry.checked }),
  ...(entry.items === undefined ? {} : { items: entry.items.map(fromEntry) }),
  run: () => void entry.run?.(),
});

const menuItemOf = (item: MenuItem): ShownItem => ({
  id: item.id,
  label: item.label,
  ...(item.off === undefined ? {} : { off: item.off }),
  ...(item.toggle === true ? { toggle: true } : {}),
  ...(item.checked === undefined ? {} : { checked: item.checked }),
  ...(item.items === undefined ? {} : { items: item.items.map(menuItemOf) }),
  ...(item.panel === undefined ? {} : { panel: item.panel }),
  run: () => {
    item.run();
    return null;
  },
});

function useModuleMenu() {
  const [menu, setMenu] = useState<{ at: At; label: string; title?: string; groups: MenuItem[][] } | null>(null);
  const close = useCallback(() => setMenu(null), []);
  const shown = menu === null ? null : <SessionMenu label={menu.label} {...(menu.title === undefined ? {} : { title: menu.title })} at={menu.at} onClose={close} groups={menu.groups.filter((group) => group.length > 0).map((group) => group.map(menuItemOf))} />;
  return {
    open: (at: At, items: MenuItem[], label = 'Module menu', before: MenuItem[][] = [], title?: string) => setMenu({ at, label, ...(title === undefined ? {} : { title }), groups: [...before, items] }),
    openFor: menu?.title,
    menu: shown,
  };
}

function ModuleMenuButton({ title, shown, onOpen }: { title: string; shown: boolean; onOpen(at: At): void }) {
  const closes = useRef(false);
  return (
    <button
      type="button"
      aria-label={`${title} menu`}
      title={`${title} menu`}
      aria-haspopup="menu"
      aria-expanded={shown}
      onPointerDown={() => (closes.current = shown)}
      onClick={(event) => {
        if (closes.current) return void (closes.current = false);
        const box = event.currentTarget.getBoundingClientRect();
        onOpen({ x: box.left, y: box.bottom + 2 });
      }}
      className="module-more"
    >
      <Icon name="dots" className="size-3.5" />
    </button>
  );
}

const optionDefault = (option: ModuleOption): string | undefined => option.default ?? (option.multi === true ? option.values.map((value) => value.id).join(',') : option.values[0]?.id);

export function optionsOf(module: { options?: readonly ModuleOption[] }, chosen: Readonly<Record<string, string>> | undefined): Record<string, string> {
  return Object.fromEntries(
    (module.options ?? []).flatMap((option) => {
      if (option.multi === true) {
        const on = new Set(chosen?.[option.id]?.split(','));
        const shown = option.values.filter((value) => on.has(value.id)).map((value) => value.id);
        return option.values.length === 0 ? [] : [[option.id, shown.length === 0 ? (optionDefault(option) ?? '') : shown.join(',')]];
      }
      const value = option.values.find((item) => item.id === chosen?.[option.id]) ?? option.values[0];
      return value === undefined ? [] : [[option.id, value.id]];
    }),
  );
}

const onMenu = (open: (at: At) => void) => (event: { defaultPrevented: boolean; preventDefault(): void; clientX: number; clientY: number }) => {
  if (event.defaultPrevented) return;
  event.preventDefault();
  open({ x: event.clientX, y: event.clientY });
};

const noChange = (): void => {};

const noOptions: Readonly<Record<string, Readonly<Record<string, string>>>> = {};

const statusColumns = 8;

type StatusModule = Extensions['modules'][number];

type Sizes = Readonly<Record<string, ModuleSizeName>>;

type StatusSpot = { module: StatusModule; at: number; span: 1 | 2; height: 1 | 2 };

const noSizes: Sizes = {};

const sizeLabels: Record<ModuleSizeName, string> = { '1x1': '1×1', '2x1': '2×1 (wide)', '1x2': '1×2 (tall)', '2x2': '2×2 (wide and tall)' };

const defaultSizeOf = (module: StatusModule): ModuleSizeName => (module.slots === 2 ? '2x1' : '1x1');

const sizeOf = (name: ModuleSizeName): ModuleSize => ({ width: name.startsWith('2') ? 2 : 1, height: name.endsWith('2') ? 2 : 1 });

const cellsOf = (at: number, span: number, height: number): number[] => Array.from({ length: span * height }, (_, index) => at + Math.floor(index / span) * statusColumns + (index % span));

function placeRows(rows: ReadonlyArray<readonly string[]>, modules: Extensions['modules'], sizes: Sizes, count = rows.length): { placed: StatusSpot[]; free: number[] } {
  const taken = new Array<boolean>(statusColumns * count).fill(false);
  const placed: StatusSpot[] = [];
  rows.forEach((ids, row) => {
    const end = row === rows.length - 1 ? taken.length : (row + 1) * statusColumns;
    let cursor = row * statusColumns;
    for (const id of ids) {
      const module = modules.find((item) => item.place === 'status-line' && item.id === id);
      if (module === undefined || placed.some((item) => item.module === module)) continue;
      const stored = sizeOf(sizes[module.id] ?? defaultSizeOf(module));
      const span = stored.width;
      const height = count === 1 ? 1 : stored.height;
      const fits = (at: number): boolean => (at % statusColumns) + span <= statusColumns && Math.floor(at / statusColumns) + height <= count && cellsOf(at, span, height).every((cell) => taken[cell] === false);
      let at = cursor;
      while (at < end && !fits(at)) at++;
      if (at >= end) continue;
      for (const cell of cellsOf(at, span, height)) taken[cell] = true;
      placed.push({ module, at, span, height });
      cursor = at + span;
    }
  });
  return { placed, free: taken.flatMap((used, at) => (used ? [] : [at])) };
}

const rowListsOf = (layout: readonly string[]): string[][] => layout.reduce<string[][]>((rows, id) => (id === statusRowBreak ? [...rows, []] : [...rows.slice(0, -1), [...(rows.at(-1) ?? []), id]]), [[]]);

const joinRows = (rows: ReadonlyArray<readonly string[]>): string[] => rows.flatMap((ids, row) => (row === 0 ? [...ids] : [statusRowBreak, ...ids]));

function oldRows(layout: readonly string[], modules: Extensions['modules'], sizes: Sizes): string[][] {
  const { placed } = placeRows([layout], modules, sizes, 2);
  const rows: string[][] = [[], []];
  let row = 0;
  for (const id of layout) {
    const spot = placed.find((item) => item.module.id === id);
    if (spot !== undefined) row = Math.floor(spot.at / statusColumns);
    rows[row]?.push(id);
  }
  return rows;
}

function dropRow(rows: readonly string[][], row: number, modules: Extensions['modules'], sizes: Sizes): string[][] {
  let next = rows.filter((_, index) => index !== row).map((ids) => [...ids]);
  const order = Array.from({ length: rows.length }, (_, step) => [row - step - 1, row + step]).flat().filter((index) => index >= 0 && index < next.length);
  const appended = (target: number, id: string): string[][] => next.map((ids, index) => (index === target ? [...ids, id] : ids));
  for (const id of rows[row] ?? []) {
    if (!modules.some((item) => item.place === 'status-line' && item.id === id)) {
      next = appended(order[0] ?? 0, id);
      continue;
    }
    const before = placeRows(next, modules, sizes).placed.length;
    const target = order.find((index) => {
      const placed = placeRows(appended(index, id), modules, sizes).placed;
      return placed.length === before + 1 && placed.some((spot) => spot.module.id === id);
    });
    if (target !== undefined) next = appended(target, id);
  }
  return next;
}

export function statusRowsOf(layout: readonly string[], modules: Extensions['modules'], sizes: Sizes = noSizes, count = 2): string[] {
  let rows = layout.includes(statusRowBreak) ? rowListsOf(layout) : oldRows(layout, modules, sizes);
  while (rows.length < count) rows = [...rows, []];
  while (rows.length > Math.max(1, count)) rows = dropRow(rows, rows.length - 1, modules, sizes);
  return joinRows(rows);
}

export function placeStatusLine(layout: readonly string[], modules: Extensions['modules'], sizes: Sizes = noSizes, count = 2): { placed: StatusSpot[]; free: number[] } {
  return placeRows(rowListsOf(statusRowsOf(layout, modules, sizes, count)), modules, sizes);
}

export function addStatusRow(layout: readonly string[], at: number): string[] {
  const rows = rowListsOf(layout);
  return joinRows([...rows.slice(0, at), [], ...rows.slice(at)]);
}

export function removeStatusRow(layout: readonly string[], modules: Extensions['modules'], sizes: Sizes, row: number): string[] {
  const rows = rowListsOf(layout);
  return rows.length < 2 ? [...layout] : joinRows(dropRow(rows, row, modules, sizes));
}

export function addToRow(layout: readonly string[], id: string, row: number): string[] {
  const rest = layout.filter((item) => item !== id);
  const at = rest.flatMap((item, index) => (item === statusRowBreak ? [index] : []))[row] ?? rest.length;
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

export function resizeInLayout(saved: readonly string[], modules: Extensions['modules'], sizes: Sizes, id: string, size: ModuleSizeName, count = 2): string[] {
  const layout = statusRowsOf(saved, modules, sizes, count);
  const next = { ...sizes, [id]: size };
  const shown = placeStatusLine(layout, modules, sizes, count).placed;
  const before = shown.find((item) => item.module.id === id);
  if (before === undefined) return layout;
  const rest = layout.filter((item) => item !== id);
  let best = layout;
  let nearest = Infinity;
  for (let index = 0; index <= rest.length; index++) {
    const candidate = [...rest.slice(0, index), id, ...rest.slice(index)];
    const placed = placeStatusLine(candidate, modules, next, count).placed;
    const spot = placed.find((item) => item.module.id === id);
    if (spot === undefined) continue;
    const distance = (shown.length - placed.length) * 100 + Math.abs((spot.at % statusColumns) - (before.at % statusColumns)) + Math.abs(Math.floor(spot.at / statusColumns) - Math.floor(before.at / statusColumns));
    if (distance < nearest || (distance === nearest && sameIds(candidate, layout))) {
      best = candidate;
      nearest = distance;
    }
  }
  return best;
}

function statusPlace(grid: HTMLElement | null, layout: readonly string[], modules: Extensions['modules'], sizes: Sizes, count: number, id: string, x: number, y: number): string[] | null {
  if (grid === null) return null;
  const box = grid.getBoundingClientRect();
  if (x < box.left || x > box.right || y < box.top || y > box.bottom) return null;
  const zoom = zoomOf(grid);
  const style = getComputedStyle(grid);
  const gapX = (Number.parseFloat(style.columnGap) || 0) * zoom;
  const gapY = (Number.parseFloat(style.rowGap) || 0) * zoom;
  const cellX = (box.width - gapX * (statusColumns - 1)) / statusColumns;
  const cellY = (box.height - gapY * (count - 1)) / count;
  const pointerRow = Math.min(count - 1, Math.floor((y - box.top) / (cellY + gapY)));
  const shown = placeStatusLine(layout, modules, sizes, count).placed.length;
  const rest = layout.filter((item) => item !== id);
  let best: string[] | null = null;
  let nearest = Infinity;
  for (let index = 0; index <= rest.length; index++) {
    const candidate = [...rest.slice(0, index), id, ...rest.slice(index)];
    const placed = placeStatusLine(candidate, modules, sizes, count).placed;
    const spot = placed.find((item) => item.module.id === id);
    if (spot === undefined || placed.length < shown) continue;
    const middleX = box.left + (spot.at % statusColumns) * (cellX + gapX) + (spot.span * cellX + (spot.span - 1) * gapX) / 2;
    const middleY = box.top + Math.floor(spot.at / statusColumns) * (cellY + gapY) + (spot.height * cellY + (spot.height - 1) * gapY) / 2;
    const top = Math.floor(spot.at / statusColumns);
    const distance = Math.hypot(middleX - x, middleY - y) + (pointerRow >= top && pointerRow < top + spot.height ? 0 : box.width + box.height);
    if (distance < nearest || (distance === nearest && sameIds(candidate, layout))) {
      best = candidate;
      nearest = distance;
    }
  }
  return best;
}

type LowLine = { open: boolean; onOpen(open: boolean): void; onKeepRows(): void };

export type StatusPart = { id: string; title: string; size: ModuleSize; body: ReactNode; onMenu: ReturnType<typeof onMenu> };

export type StatusFace = { low: boolean; show(parts: StatusPart[]): ReactNode };

const everywhereShare = 0.45;
const wideShare = 0.4;
const tightClass = 'status-low-tight';
const backToWide = 40;

function LowRow({ shape, opening, begins, ofSession, everywhere }: { shape: string; opening: boolean; begins: boolean; ofSession: ReactNode; everywhere: ReactNode }) {
  const [gaps, setGaps] = useState(true);
  const row = useRef<HTMLDivElement>(null);
  const start = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const lookForGaps = (): void => setGaps(start.current?.querySelector('[data-none]') != null);
  useLayoutEffect(lookForGaps);
  useLayoutEffect(() => {
    const element = row.current;
    const own = start.current;
    const group = end.current;
    if (element === null || own === null || group === null || typeof ResizeObserver === 'undefined') return;
    const items = [...element.querySelectorAll<HTMLElement>('.slot')];
    const fixed = items.filter((item) => item.parentElement === group);
    const toWide = (part: HTMLElement): number => {
      const spare = part.classList.contains(tightClass) ? backToWide : 0;
      part.classList.remove(tightClass);
      return spare;
    };
    const mark = (): void => {
      const spare = toWide(group);
      const needed = fixed.reduce((sum, item) => sum + item.offsetWidth + 1, spare);
      group.classList.toggle(tightClass, needed > element.clientWidth * wideShare);
      const most = element.clientWidth * everywhereShare;
      let width = 0;
      for (const item of fixed) {
        const next = width + item.offsetWidth + 1;
        if (next > most) break;
        width = next;
      }
      group.style.width = `${width}px`;
      own.style.paddingRight = `${toWide(own)}px`;
      const wide = items.every((item) => item.parentElement === group || item.offsetTop <= 4);
      own.style.paddingRight = '';
      own.classList.toggle(tightClass, !wide);
      for (const item of items) item.inert = item.offsetTop > 4;
      lookForGaps();
    };
    const observer = new ResizeObserver(mark);
    for (const item of [element, ...items]) observer.observe(item);
    mark();
    return () => observer.disconnect();
  }, [shape]);
  return (
    <div ref={row} className="status-low-row">
      <div ref={start} className="status-low-group flex-1" style={{ visibility: opening || (begins && gaps) ? 'hidden' : undefined }}>
        {ofSession}
      </div>
      <div ref={end} className="status-low-group flex-none justify-end">
        {everywhere}
      </div>
    </div>
  );
}

export function StatusLine({
  extensions,
  layout: saved,
  sessionId,
  onLayout,
  options = noOptions,
  onOptions,
  sizes: savedSizes = noSizes,
  onSizes,
  rows: savedRows = 2,
  onRows,
  low,
  face,
}: {
  extensions: Extensions;
  layout: string[];
  sessionId: string | null;
  onLayout?(next: string[]): void;
  options?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  onOptions?(next: Record<string, Record<string, string>>): void;
  sizes?: Sizes;
  onSizes?(next: Record<string, ModuleSizeName>): void;
  rows?: number;
  onRows?(next: number): void;
  low?: LowLine;
  face?: StatusFace;
}) {
  const go = use(PanelGoContext);
  const { shown, opening, begins, user, keyOf, still } = useShownSession(extensions.link, sessionId);
  const [stored, setLayout] = useSyncedState(saved, onLayout ?? noChange);
  const [sizes, setSizes] = useSyncedState<Sizes>(savedSizes, onSizes ?? noChange);
  const [rows, setRows] = useSyncedState(savedRows, onRows ?? noChange);
  const layout = statusRowsOf(stored, extensions.modules, sizes, rows);
  const grid = useRef<HTMLElement | null>(null);
  const menu = useModuleMenu();
  const { drag, grip } = useDrag<string[]>(
    (id, x, y) => statusPlace(grid.current, layout, extensions.modules, sizes, rows, id, x, y),
    (_id, next) => {
      if (!sameIds(next, layout)) setLayout(next);
    },
  );
  const { placed, free } = placeStatusLine(layout, extensions.modules, sizes, rows);
  const view = drag?.place == null ? { placed, free } : placeStatusLine(drag.place, extensions.modules, sizes, rows);
  useFlip(grid, view.placed.map((item) => `${item.module.id}@${item.at}:${item.span}x${item.height}`).join(' '));
  const pcItems = usePcItems(extensions, 'status-line');
  const editable = onLayout !== undefined;
  const removed = extensions.modules.filter((module) => module.place === 'status-line' && !placed.some((item) => item.module === module));
  const anchor = (element: HTMLElement | null): void => {
    if (element !== null) grid.current = element.parentElement;
  };
  const gridOf = (at: number, span: number, height = 1) => ({ gridRow: `${Math.floor(at / statusColumns) + 1} / span ${height}`, gridColumn: `${(at % statusColumns) + 1} / span ${span}` });
  const slot = drag === null ? undefined : view.placed.find((item) => item.module.id === drag.id);
  const choose = (module: StatusModule, option: string, value: string): void => {
    const chosen = Object.entries({ ...options[module.id], [option]: value }).filter(([id, item]) => {
      const known = module.options?.find((each) => each.id === id);
      return known === undefined || item !== optionDefault(known);
    });
    const rest = Object.entries(options).filter(([id]) => id !== module.id);
    onOptions?.(Object.fromEntries(chosen.length === 0 ? rest : [...rest, [module.id, Object.fromEntries(chosen)]]));
  };
  const optionItems = (module: StatusModule): MenuItem[] => {
    const shown = optionsOf(module, options[module.id]);
    return (module.options ?? []).filter((option) => option.multi !== true).map((option) => ({
      id: `option-${option.id}`,
      label: `${option.title}: ${option.values.find((value) => value.id === shown[option.id])?.title ?? ''}`,
      items: option.values.map((value) => ({ id: `option-${option.id}-${value.id}`, label: value.title, checked: value.id === shown[option.id], run: () => choose(module, option.id, value.id) })),
      run: noChange,
    }));
  };
  const toggleItems = (module: StatusModule): MenuItem[] => {
    const shown = optionsOf(module, options[module.id]);
    return (module.options ?? [])
      .filter((option) => option.multi === true)
      .flatMap((option) => {
        const on = shown[option.id]?.split(',') ?? [];
        return option.values.map((value) => {
          const checked = on.includes(value.id);
          const next = option.values.filter((item) => (item.id === value.id ? !checked : on.includes(item.id))).map((item) => item.id);
          return { id: `option-${option.id}-${value.id}`, label: value.title, toggle: true, checked, ...(next.length === 0 ? { off: 'At least one value stays on' } : {}), run: () => choose(module, option.id, next.join(',')) };
        });
      });
  };
  const resize = (module: StatusModule, size: ModuleSizeName): void => {
    const next = Object.fromEntries(Object.entries({ ...sizes, [module.id]: size }).filter(([id, item]) => item !== defaultSizeOf(extensions.modules.find((known) => known.id === id) ?? module)));
    const moved = resizeInLayout(layout, extensions.modules, sizes, module.id, size, rows);
    if (!sameIds(moved, layout)) setLayout(moved);
    setSizes(next);
  };
  const rowItems = (row: number): MenuItem[] => {
    const full = rows >= statusRowLimit ? { off: `The status line has at most ${statusRowLimit} rows` } : {};
    const addRow = (at: number): void => {
      setLayout(addStatusRow(layout, at));
      setRows(rows + 1);
    };
    return [
      { id: 'row-above', label: 'Add a row above', ...full, run: () => addRow(row) },
      { id: 'row-below', label: 'Add a row below', ...full, run: () => addRow(row + 1) },
      {
        id: 'row-remove',
        label: 'Remove this row',
        ...(rows <= 1 ? { off: 'The last row stays. The status line button in the top row hides the status line' } : {}),
        run: () => {
          setLayout(removeStatusRow(layout, extensions.modules, sizes, row));
          setRows(rows - 1);
        },
      },
    ];
  };
  const slotMenu = (at: number) => (point: At): void => menu.open(point, rowItems(Math.floor(at / statusColumns)), 'Module menu', [removed.map((module) => ({ id: module.id, label: module.title, run: () => setLayout(addToRow(layout, module.id, Math.floor(at / statusColumns))) }))]);
  const sizeItems = (module: StatusModule): MenuItem[] => {
    const shown = sizes[module.id] ?? defaultSizeOf(module);
    return moduleSizes.map((size) => ({ id: `size-${size}`, label: size === defaultSizeOf(module) ? `${sizeLabels[size]} (default)` : sizeLabels[size], checked: size === shown, run: () => resize(module, size) }));
  };
  const bodyOf = (module: StatusModule, size: ModuleSize): ReactNode => (
    <HeldPanel on={shown !== sessionId}>
      <Shift session={shown} still={still(module.id)} moves={false}>
        <DataUse value={user(module.id)}>
          <Boundary key={keyOf(module.id)} fallback={(error, retry) => <ExtensionError extension={module.extension} error={error} oneLine onRetry={retry} />}>
            <module.component sessionId={shown} options={optionsOf(module, options[module.id])} size={size} />
          </Boundary>
        </DataUse>
      </Shift>
    </HeldPanel>
  );
  const arrangeItems = (id: string): MenuItem[] => (go === null ? [] : [{ id: 'arrange', label: 'Arrange…', run: () => go.arrange(id) }]);
  if (face !== undefined) {
    const parts = layout.flatMap((id): StatusPart[] => {
      const module = extensions.modules.find((item) => item.place === 'status-line' && item.id === id);
      if (module === undefined) return [];
      const size = sizeOf(sizes[id] ?? defaultSizeOf(module));
      const open = (point: At): void => menu.open(point, [...arrangeItems(id), { id: 'hide', label: 'Hide', run: () => setLayout(layout.filter((item) => item !== id)) }], 'Module menu', [pcItems(module.pcs), optionItems(module), toggleItems(module), (module.menu?.({ sessionId: shown }) ?? []).map(fromEntry)], module.title);
      return [{ id, title: module.title, size, body: bodyOf(module, face.low ? { width: 1, height: 1, low: true } : size), onMenu: onMenu(open) }];
    });
    return (
      <>
        {face.show(parts)}
        {menu.menu}
      </>
    );
  }
  if (low !== undefined) {
    const lineItems = (id: string): MenuItem[] => [
      { id: 'all', label: low.open ? 'Hide all rows' : 'Show all rows', run: () => low.onOpen(!low.open) },
      { id: 'keep', label: 'Always show all rows', run: low.onKeepRows },
      ...arrangeItems(id),
    ];
    const cells = (everywhere: boolean): ReactNode =>
      placed
        .filter(({ module }) => (module.everywhere === true) === everywhere)
        .map(({ module }) => (
          <section key={module.id} aria-label={module.title} data-module={module.id} data-hover={module.title} className="slot" onContextMenu={editable ? onMenu((point) => menu.open(point, lineItems(module.id), 'Module menu', [pcItems(module.pcs), [...optionItems(module), ...toggleItems(module)]])) : undefined}>
            {bodyOf(module, { width: 1, height: 1, low: true })}
          </section>
        ));
    return (
      <>
        <LowRow shape={placed.map((item) => item.module.id).join(' ')} opening={opening} begins={begins} ofSession={cells(false)} everywhere={cells(true)} />
        <button type="button" aria-label={low.open ? 'Hide all rows of the status line' : 'Show all rows of the status line'} title={low.open ? 'Hide all rows' : 'Show all rows'} aria-expanded={low.open} onClick={() => low.onOpen(!low.open)} className="status-low-all">
          <Icon name="down" className={`size-3.5 ${low.open ? '' : 'rotate-180'}`} />
        </button>
        {menu.menu}
      </>
    );
  }
  return (
    <>
      {placed.map(({ module, at, span, height }) => (
        <section
          key={module.id}
          ref={anchor}
          aria-label={module.title}
          data-module={module.id}
          data-drag-item={module.id}
          data-row={Math.floor(at / statusColumns) + 1}
          data-column={(at % statusColumns) + 1}
          data-span={span}
          data-height={height}
          hidden={module.id === drag?.id}
          className="slot relative"
          style={gridOf(view.placed.find((item) => item.module === module)?.at ?? at, span, height)}
          {...(editable ? grip(module.id) : {})}
          onContextMenu={editable ? onMenu((point) => menu.open(point, [{ id: 'remove', label: 'Remove', run: () => setLayout(layout.filter((item) => item !== module.id)) }], 'Module menu', [pcItems(module.pcs), optionItems(module), toggleItems(module), (module.menu?.({ sessionId: shown }) ?? []).map(fromEntry), sizeItems(module), rowItems(Math.floor(at / statusColumns)), arrangeItems(module.id)])) : undefined}
        >
          {bodyOf(module, { width: span, height })}
        </section>
      ))}
      {slot !== undefined && <div aria-hidden="true" data-testid="drag-slot" data-target={drag?.place != null && !sameIds(drag.place, layout) ? '' : undefined} className="drag-slot" style={gridOf(slot.at, slot.span, slot.height)} />}
      {view.free.map((at) => extensions === noExtensions ? (
        <div key={`free-${at}`} ref={anchor} aria-hidden="true" className="slot slot-empty" style={gridOf(at, 1)} />
      ) : (
        <button
          key={`free-${at}`}
          ref={anchor}
          type="button"
          aria-label="Add a module"
          className="slot slot-empty"
          style={gridOf(at, 1)}
          onClick={(event) => {
            if (editable) slotMenu(at)({ x: event.clientX, y: event.clientY });
          }}
          onContextMenu={editable ? onMenu(slotMenu(at)) : undefined}
        >
          <span className="slot-icon slot-icon-empty" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="type-status-label truncate">Empty slot</span>
            <span className="type-status-value truncate">Add a module</span>
          </span>
        </button>
      ))}
      {menu.menu}
    </>
  );
}

const noHeights: Readonly<Record<string, number>> = {};

type RailElement = { id: string; module: Extensions['modules'][number]; part?: undefined } | { id: string; part: Extensions['railParts'][number]; module?: undefined };

type RailBox = { left: number; top: number; width: number; height: number };

type RailPlaceAt = { drop: RailDrop; zone: RailSide; rect: RailBox };

const railRowMin = 160;

const railRowMax = 4000;

const emptyRail: RailNode = { dir: 'column', items: [], sizes: [] };

function railElements(extensions: Extensions): Map<string, RailElement> {
  const found = new Map<string, RailElement>();
  for (const part of extensions.railParts) found.set(part.id, { id: part.id, part });
  for (const module of extensions.modules) if (module.place === 'rail') found.set(module.id, { id: module.id, module });
  return found;
}

export function railColumnCount(extensions: Extensions, tree: RailNode | null): number {
  if (extensions === noExtensions) return widthCount(tree);
  const found = railElements(extensions);
  return widthCount(tree, (id) => found.has(id));
}

let lastFrameWidth: number | null = null;
let lastFocusAt = 0;

export function RailPlace({
  extensions,
  tree: savedTree,
  sessionId,
  collapsed,
  onCollapsed,
  focus,
  onTree,
  heights: savedHeights = noHeights,
  onHeights,
}: {
  extensions: Extensions;
  tree: RailNode | null;
  sessionId: string | null;
  collapsed: readonly string[];
  onCollapsed(next: string[]): void;
  focus: { id: string; at: number } | null;
  onTree?(next: RailNode): void;
  heights?: Readonly<Record<string, number>>;
  onHeights?(heights: Record<string, number>): void;
}) {
  const { shown: railSession, late, user, keyOf, still } = useShownSession(extensions.link, sessionId);
  const [synced, setSynced] = useSyncedState<RailNode | null>(savedTree, (next) => onTree?.(next ?? emptyRail));
  const [heights, setHeights] = useSyncedState<Readonly<Record<string, number>>>(savedHeights, onHeights ?? noChange);
  const [resized, setResized] = useState<RailNode | null>(null);
  const [sizes, setSizes] = useState<Record<string, number>>({});
  const [frameWidth, setFrameWidth] = useState(lastFrameWidth);
  const [dragHeight, setDragHeight] = useState<{ id: string; height: number } | null>(null);
  const [, remeasure] = useReducer((count: number) => count + 1, 0);
  const frame = useRef<HTMLDivElement | null>(null);
  const sections = useRef(new Map<string, HTMLElement>());
  const rows = useRef(new Map<string, HTMLElement>());
  const hold = useRailHold(sections, railSession, late, (id) => !still(id));
  const menu = useModuleMenu();
  const pcs = useListedPcs();
  const pcItems = usePcItems(extensions, 'rail');
  const factor = usePanelFactor();
  const phone = usePhone();
  const go = use(PanelGoContext);
  const editable = onTree !== undefined;
  const found = railElements(extensions);
  const shows = (id: string): boolean => found.has(id);
  const tree = tidy(resized ?? synced);
  const count = widthCount(tree, shows);
  const change = (next: RailNode | null): void => {
    if (JSON.stringify(next ?? emptyRail) !== JSON.stringify(tree ?? emptyRail)) setSynced(next ?? emptyRail);
  };
  const { drag, grip } = useDrag<RailPlaceAt>(
    (id, x, y) => {
      const element = frame.current;
      if (element === null) return null;
      const box = element.getBoundingClientRect();
      if (x < box.left || x > box.right || y < box.top || y > box.bottom) return null;
      const zoom = zoomOf(element);
      const local = (rect: RailBox): RailBox => ({ left: (rect.left - box.left) / zoom + element.scrollLeft, top: (rect.top - box.top) / zoom + element.scrollTop, width: rect.width / zoom, height: rect.height / zoom });
      const accept = (drop: RailDrop, zone: RailSide, rect: RailBox): RailPlaceAt | null => {
        const next = placeLeaf(tree, id, drop);
        if (JSON.stringify(next) === JSON.stringify(tree) || widthCount(next, shows) > railColumnLimit) return null;
        return { drop, zone, rect: local(rect) };
      };
      for (const edge of element.querySelectorAll<HTMLElement>('[data-drop-edge]')) {
        const zone = edge.getBoundingClientRect();
        if (x < zone.left || x > zone.right || y < zone.top || y > zone.bottom) continue;
        const side = edge.dataset.dropEdge as RailSide;
        const across = side === 'left' || side === 'right';
        const width = across ? box.width / (count + 1) : box.width;
        const height = across ? box.height : box.height / 4;
        return accept({ edge: side }, side, { left: side === 'right' ? box.right - width : box.left, top: side === 'bottom' ? box.bottom - height : box.top, width, height });
      }
      const seen = (item: HTMLElement): RailBox | null => {
        let { left, top, right, bottom } = item.getBoundingClientRect();
        for (let parent = item.parentElement; parent !== null && parent !== element.parentElement; parent = parent.parentElement) {
          if (parent !== element && !/auto|scroll|hidden/.test(getComputedStyle(parent).overflowY)) continue;
          const clip = parent.getBoundingClientRect();
          left = Math.max(left, clip.left);
          top = Math.max(top, clip.top);
          right = Math.min(right, clip.right);
          bottom = Math.min(bottom, clip.bottom);
        }
        return right > left && bottom > top ? { left, top, width: right - left, height: bottom - top } : null;
      };
      const items = [...element.querySelectorAll<HTMLElement>('[data-drag-item]')].flatMap((item) => {
        const zone = seen(item);
        const itemId = item.dataset.dragItem;
        return zone === null || itemId === undefined ? [] : [{ id: itemId, zone }];
      });
      const inside = (zone: RailBox): boolean => x >= zone.left && x <= zone.left + zone.width && y >= zone.top && y <= zone.top + zone.height;
      if (items.some((item) => item.id === id && inside(item.zone))) return null;
      const away = ({ zone }: { zone: RailBox }): number => Math.hypot(Math.max(zone.left - x, 0, x - zone.left - zone.width), Math.max(zone.top - y, 0, y - zone.top - zone.height));
      const target = items.filter((item) => item.id !== id).reduce<{ id: string; zone: RailBox } | null>((best, item) => (best === null || away(item) < away(best) ? item : best), null);
      if (target === null) return null;
      const { id: targetId, zone } = target;
      const side = sideOf((x - zone.left) / zone.width, (y - zone.top) / zone.height);
      const across = side === 'left' || side === 'right';
      return accept({ id: targetId, side }, side, { left: side === 'right' ? zone.left + zone.width / 2 : zone.left, top: side === 'bottom' ? zone.top + zone.height / 2 : zone.top, width: across ? zone.width / 2 : zone.width, height: across ? zone.height : zone.height / 2 });
    },
    (id, place) => change(placeLeaf(tree, id, place.drop)),
  );
  const placed = new Set(leavesOf(tree));
  const removed = extensions.modules.filter((module) => module.place === 'rail' && !placed.has(module.id));
  const removedParts = extensions.railParts.filter((part) => !placed.has(part.id));
  const addTo = (path: number[]) => (event: { clientX: number; clientY: number }) => {
    const into = (id: string) => () => change(appendLeaf(tree, id, path));
    menu.open({ x: event.clientX, y: event.clientY }, removedParts.map((part) => ({ id: part.id, label: part.title, run: into(part.id) })), 'Add module', [removed.map((module) => ({ id: module.id, label: module.title, run: into(module.id) }))]);
  };
  const columnItems = (path: number[], id?: string): MenuItem[] => {
    const rest = [...removed, ...removedParts];
    return [
      ...(phone ? [] : [barMenu(barAt(tree, path), (bar) => tree !== null && change(setBar(tree, path, bar)), count > 1 ? 'Scroll bar of this column' : 'Scroll bar')]),
      {
        id: 'add',
        label: 'Add module',
        ...(rest.length === 0 ? { off: 'Every Module is in the rail' } : {}),
        items: rest.map((item) => ({ id: `add-${item.id}`, label: item.title, run: () => change(appendLeaf(tree, item.id, path)) })),
        run: noChange,
      },
      ...(go === null ? [] : [{ id: 'arrange', label: 'Arrange…', run: () => go.arrange(id) }]),
    ];
  };
  const itemMenu =
    (id: string, title: string, own: () => MenuItem[][]) =>
    (at: At): void =>
      menu.open(at, [{ id: 'remove', label: 'Remove', run: () => change(removeLeaf(tree, id)) }], 'Module menu', [...own(), columnItems(columnPathOf(tree, id) ?? [], id)], title);
  const shape = JSON.stringify(tree);
  useFlip(frame, shape);
  useLayoutEffect(() => {
    const element = frame.current;
    if (element === null || typeof ResizeObserver === 'undefined') return;
    const measure = (): void => {
      lastFrameWidth = element.getBoundingClientRect().width;
      setFrameWidth(lastFrameWidth);
      setSizes(Object.fromEntries([...element.querySelectorAll<HTMLElement>('[data-rail-column]')].map((column) => [column.dataset.railColumn ?? '', column.getBoundingClientRect().width])));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const column of element.querySelectorAll('[data-rail-column]')) observer.observe(column);
    measure();
    return () => observer.disconnect();
  }, [shape]);
  useEffect(() => {
    const section = focus === null || focus.at <= lastFocusAt ? undefined : sections.current.get(focus.id);
    if (focus === null || section === undefined) return;
    lastFocusAt = focus.at;
    section.scrollIntoView?.({ block: phone ? 'start' : 'nearest' });
  }, [focus, shape]);
  const foldable = leavesOf(tree).filter(shows);
  const allFolded = foldable.every((id) => collapsed.includes(id));
  const toggle = (id: string, all: boolean): void => {
    if (all) onCollapsed(allFolded ? [] : foldable);
    else onCollapsed(collapsed.includes(id) ? collapsed.filter((item) => item !== id) : [...collapsed, id]);
  };
  const foldItems = (id: string, open: boolean): MenuItem[] => [
    { id: 'fold', label: open ? 'Fold' : 'Unfold', run: () => toggle(id, false) },
    { id: 'fold-all', label: allFolded ? 'Unfold all Modules' : 'Fold all Modules', run: () => toggle(id, true) },
  ];
  const headOf = (id: string, title: string, open: boolean, onOpen: (at: At) => void, value: ReactNode, badge: ReactNode = null) => (
    <div className="module-bar flex items-center gap-1.5">
      <button type="button" aria-expanded={open} onClick={(event) => toggle(id, event.altKey)} className="module-head flex min-w-0 flex-1 items-center gap-2 text-left select-none" {...(editable ? grip(id) : {})}>
        <h2 className="type-module-title flex min-w-0 flex-1 items-center gap-1.5 text-muted">
          <span className="truncate">{title}</span>
          {badge}
          <Icon name={open ? 'down' : 'right'} className={`size-3 flex-none ${open ? 'fold-hint' : ''}`} />
        </h2>
        {value}
      </button>
      {editable && <ModuleMenuButton title={title} shown={menu.openFor === title} onOpen={onOpen} />}
    </div>
  );
  const keep = (id: string) => (element: HTMLElement | null) => {
    if (element === null) sections.current.delete(id);
    else sections.current.set(id, element);
  };
  const keepRow = (key: string) => (element: HTMLElement | null) => {
    if (element === null) rows.current.delete(key);
    else rows.current.set(key, element);
  };
  const dimmed = (id: string) => (drag?.id === id ? { opacity: 0.4 } : undefined);
  const badgeOf = (choice: PcChoice | undefined, ofPc: boolean): ReactNode => (choice !== undefined && pcs.length > 1 ? <PcChoiceIcons choice={choice} /> : ofPc && <HomeBadge />);
  const element = (item: RailElement) => {
    if (item.part !== undefined) {
      const part = item.part;
      const open = !collapsed.includes(part.id);
      const room = open ? part.height : undefined;
      const openMenu = itemMenu(part.id, part.title, () => [
        pcItems(part.pcs),
        (part.menu?.({ sessionId: railSession }) ?? []).map(fromEntry),
        [
          ...foldItems(part.id, open),
          ...(room === undefined || phone ? [] : [{ id: 'reset-height', label: 'Reset the height', ...(heights[part.id] === undefined ? { off: 'It has its standard height' } : {}), run: () => setHeights(Object.fromEntries(Object.entries(heights).filter(([other]) => other !== part.id))) }]),
        ],
      ]);
      const fit = (height: number): number => (room === undefined ? height : Math.min(room.max, Math.max(room.min, height)));
      const chosen = phone ? room?.initial : dragHeight?.id === part.id ? dragHeight.height : (heights[part.id] ?? room?.initial);
      const body = (
        <SightOf element={() => sections.current.get(part.id)}>
          <part.component sessionId={railSession} />
        </SightOf>
      );
      return (
        <section
          key={part.id}
          ref={keep(part.id)}
          aria-label={part.title}
          data-rail-part={part.id}
          data-drag-item={part.id}
          className="pane relative flex flex-none flex-col gap-2 p-3"
          data-folded={open ? undefined : ''}
          style={{ ...(!open ? {} : chosen === undefined ? { minHeight: hold(part.id) } : { height: fit(chosen) }), ...dimmed(part.id) }}
          onContextMenu={editable ? onMenu(openMenu) : undefined}
        >
          <Shift session={railSession} still={still(part.id)}>
            <DataUse value={user(part.id)}>
              {headOf(
                part.id,
                part.title,
                open,
                openMenu,
                part.header !== undefined && (
                  <Boundary key={keyOf(part.id)} fallback={() => null}>
                    <SightOf element={() => sections.current.get(part.id)}>
                      <part.header sessionId={railSession} open={open} />
                    </SightOf>
                  </Boundary>
                ),
                badgeOf(part.pcs, part.pcs !== undefined),
              )}
              {open && (
                <Boundary key={keyOf(part.id)} fallback={(error, retry) => <ExtensionError extension={part.extension} error={error} onRetry={retry} />}>
                  {room === undefined ? body : <div className="mr-[calc(-1*min(12px,var(--bar-room,12px)))] flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto [scrollbar-gutter:stable]">{body}</div>}
                </Boundary>
              )}
            </DataUse>
          </Shift>
          {room !== undefined && !phone && (
            <div className="module-edge absolute inset-x-0 bottom-0 h-1.5" onPointerEnter={remeasure} onFocus={remeasure}>
              <ResizeEdge
                label={`Height of ${part.title}`}
                side="bottom"
                size={Math.round(chosen === undefined ? (sections.current.get(part.id)?.getBoundingClientRect().height ?? room.min * factor) : fit(chosen) * factor)}
                limits={{ min: room.min * factor, max: room.max * factor, initial: (room.initial ?? room.min) * factor }}
                onDrag={(size) => setDragHeight(size === null ? null : { id: part.id, height: size / factor })}
                onSize={(size) => setHeights(Object.fromEntries([...Object.entries(heights).filter(([id]) => id !== part.id), ...(size === null ? [] : [[part.id, Math.round(size / factor)]])]))}
                className="h-full w-full"
              />
            </div>
          )}
        </section>
      );
    }
    const module = item.module;
    const open = !collapsed.includes(module.id);
    const openMenu = itemMenu(module.id, module.title, () => [pcItems(module.pcs), (module.menu?.({ sessionId: railSession }) ?? []).map(fromEntry), foldItems(module.id, open)]);
    return (
      <section
        key={module.id}
        ref={keep(module.id)}
        aria-label={module.title}
        data-module={module.id}
        data-of-pc={module.ofPc === true ? '' : undefined}
        data-drag-item={module.id}
        className="pane relative flex flex-none flex-col gap-2 p-3"
        data-folded={open ? undefined : ''}
        style={{ ...(open ? { minHeight: hold(module.id) } : {}), ...dimmed(module.id) }}
        onContextMenu={editable ? onMenu(openMenu) : undefined}
      >
        <Shift session={railSession} still={still(module.id)}>
          <DataUse value={user(module.id)}>
            {headOf(
              module.id,
              module.title,
              open,
              openMenu,
              module.header !== undefined && (
                <Boundary key={keyOf(module.id)} fallback={() => null}>
                  <SightOf element={() => sections.current.get(module.id)}>
                    <module.header sessionId={railSession} open={open} />
                  </SightOf>
                </Boundary>
              ),
              badgeOf(module.pcs, module.ofPc === true),
            )}
            {open && (
              <Boundary key={keyOf(module.id)} fallback={(error, retry) => <ExtensionError extension={module.extension} error={error} onRetry={retry} />}>
                <SightOf element={() => sections.current.get(module.id)}>
                  <module.component sessionId={railSession} />
                </SightOf>
              </Boundary>
            )}
          </DataUse>
        </Shift>
      </section>
    );
  };
  const railKeys = useKeyPart('Whole window', {
    menu: (event) => {
      const section = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-drag-item]') : null;
      if (!editable || section === null) return false;
      const { left, top } = section.getBoundingClientRect();
      section.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: left + 12, clientY: top + 30 }));
    },
  });
  const frameRef = useCallback(
    (element: HTMLDivElement | null) => {
      frame.current = element;
      return railKeys(element);
    },
    [railKeys],
  );
  const adds = removed.length + removedParts.length > 0;
  const anyShown = (node: RailNode): boolean => leavesOf(node).some(shows);
  const stacked = count > 1 && frameWidth !== null && (phone || frameWidth < count * railColumnFit * Math.max(1, factor) + (count - 1) * railColumnGap);
  const addButton = (path: number[]) =>
    editable &&
    drag === null &&
    adds && (
      <div className="flex flex-none items-center gap-2">
        <button type="button" onClick={addTo(path)} className="btn btn-secondary min-w-0 flex-none">
          Add module
        </button>
      </div>
    );
  const rowOf = (split: RailSplit, path: number[], bounded: boolean, atEdge = false): ReactNode => {
    const kids = split.items.flatMap((item, index) => (anyShown(item) ? [{ item, index, key: [...path, index].join('.') }] : []));
    return kids.map(({ item, index, key }, order) => {
      const left = kids[order - 1];
      const pair = left === undefined ? 0 : (sizes[left.key] ?? 0) + (sizes[key] ?? 0);
      const least = railColumnMin * factor;
      return (
        <div key={key} data-rail-column={key} style={{ flex: stacked ? 'none' : `${split.sizes[index] ?? 1} 1 0px` }} className="relative flex min-h-0 min-w-0 flex-col">
          {editable && left !== undefined && !stacked && (
            <ResizeEdge
              label={`Width of rail column ${[...path.map((step) => step + 1), order + 1].join('.')}`}
              side="left"
              size={Math.round(sizes[key] ?? 0)}
              limits={{ min: least, max: Math.max(least, pair - least), initial: pair / 2 }}
              onDrag={(size) => setResized(size === null || tree === null ? null : resizePair(tree, path, left.index, index, pair > 0 ? (pair - size) / pair : null))}
              onSize={(size) => tree !== null && change(resizePair(tree, path, left.index, index, size === null || pair === 0 ? null : (pair - size) / pair))}
              className="absolute inset-y-0 -left-2 z-10 w-1.5"
            />
          )}
          {columnOf(item, [...path, index], bounded && !stacked, atEdge && order === kids.length - 1)}
        </div>
      );
    });
  };
  const columnOf = (node: RailNode, path: number[], bounded: boolean, atEdge = false): ReactNode => {
    const items = isSplit(node) ? node.items.map((item, index) => ({ item, index, size: node.sizes[index] ?? null })) : [{ item: node, index: -1, size: null }];
    return (
      <div data-bar={isSplit(node) ? node.bar : undefined} onContextMenu={editable ? onMenu((at) => menu.open(at, columnItems(path), 'Rail menu')) : undefined} className={`flex min-h-0 flex-1 flex-col gap-2 ${bounded ? `overflow-y-auto [scrollbar-gutter:stable] ${atEdge ? 'bar-outside' : ''}` : ''}`}>
        {items.map(({ item, index, size }) => {
          if (!isSplit(item)) {
            const shown = found.get(item);
            return shown === undefined ? null : element(shown);
          }
          if (!anyShown(item)) return null;
          const rowPath = [...path, index];
          const key = rowPath.join('.');
          const fixed = stacked ? null : size;
          const fills = fixed === null && bounded;
          return (
            <div
              key={`row ${key}`}
              ref={keepRow(key)}
              data-rail-row={key}
              style={fixed !== null ? { height: fixed, flex: 'none' } : fills ? { flex: '1 1 auto', minHeight: index === 0 ? `max(${railRowMin}px, 50%)` : railRowMin } : { flex: 'none' }}
              className={`relative flex min-w-0 ${stacked ? 'flex-col gap-2' : 'gap-2.5'}`}
            >
              {rowOf(item, rowPath, fixed !== null || fills)}
              {editable && !stacked && (
                <div className="absolute inset-x-0 -bottom-2 z-10 h-1.5" onPointerEnter={remeasure} onFocus={remeasure}>
                  <ResizeEdge
                    label={`Height of rail row ${rowPath.map((step) => step + 1).join('.')}`}
                    side="bottom"
                    size={Math.round(fixed === null ? (rows.current.get(key)?.getBoundingClientRect().height ?? railRowMin * factor) : fixed * factor)}
                    limits={{ min: railRowMin * factor, max: railRowMax * factor, initial: railRowMin * factor }}
                    onDrag={(height) => setResized(height === null || tree === null ? null : setSize(tree, path, index, height / factor))}
                    onSize={(height) => tree !== null && change(setSize(tree, path, index, height === null ? null : Math.round(height / factor)))}
                    className="h-full w-full"
                  />
                </div>
              )}
            </div>
          );
        })}
        {!phone && !stacked && addButton(path)}
      </div>
    );
  };
  const root = tree !== null && anyShown(tree) ? tree : null;
  const preview = drag?.place ?? null;
  const zones: RailSide[] = count < railColumnLimit ? ['left', 'right', 'top', 'bottom'] : ['top', 'bottom'];
  return (
    <>
      <div ref={frameRef} data-testid="rail-columns" data-stacked={stacked ? '' : undefined} data-bar={barAt(tree, stacked ? (barColumns(tree)[0] ?? []) : [])} className={`relative flex min-h-0 flex-1 ${stacked ? `bar-outside flex-col ${phone ? '' : 'gap-2'} overflow-y-auto [scrollbar-gutter:stable]` : 'overflow-clip [overflow-clip-margin:10px]'}`}>
        {root !== null && isSplit(root) && root.dir === 'row' ? (
          <div className={`flex min-w-0 ${stacked ? 'flex-none flex-col gap-2' : 'min-h-0 flex-1 gap-2.5'}`}>{rowOf(root, [], true, true)}</div>
        ) : (
          <div data-rail-column="" className={`relative flex min-w-0 flex-col ${stacked ? 'flex-none' : 'min-h-0 flex-1'}`}>
            {columnOf(root ?? emptyRail, [], !stacked, true)}
          </div>
        )}
        {(phone || stacked) && addButton(barColumns(tree).at(-1) ?? [])}
        {drag !== null && zones.map((side) => <div key={side} aria-hidden="true" data-drop-edge={side} data-target={preview !== null && 'edge' in preview.drop && preview.drop.edge === side ? '' : undefined} className="drop-edge" />)}
        {preview !== null && <div data-testid="drop-preview" data-zone={preview.zone} className="pointer-events-none absolute z-40 rounded-[3px] border border-acc bg-acc/15 motion-safe:transition-all motion-safe:duration-100" style={preview.rect} />}
      </div>
      {menu.menu}
    </>
  );
}

export function ModulePlace({ extensions, place, sessionId }: { extensions: Extensions; place: 'sidebar' | 'new-session'; sessionId: string | null }) {
  return (
    <>
      {extensions.modules
        .filter((module) => module.place === place)
        .map((module) => (
          <section
            key={module.id}
            aria-label={module.title}
            data-module={module.id}
            className="pane flex flex-col gap-2 p-3"
          >
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="type-module-title min-w-0 flex-1 truncate text-muted">{module.title}</h2>
              {module.header !== undefined && (
                <Boundary key={sessionId ?? ''} fallback={() => null}>
                  <module.header sessionId={sessionId} />
                </Boundary>
              )}
            </div>
            <Boundary key={sessionId ?? ''} fallback={(error, retry) => <ExtensionError extension={module.extension} error={error} onRetry={retry} />}>
              <module.component sessionId={sessionId} />
            </Boundary>
          </section>
        ))}
    </>
  );
}

export function ExtensionSlot({ extension, children }: { extension: string; children: ReactNode }) {
  return <Boundary fallback={(error) => <ExtensionError extension={extension} error={error} oneLine />}>{children}</Boundary>;
}

export function ChatStrip({ extensions, sessionId, tasks }: { extensions: Extensions; sessionId: string; tasks: readonly ChatTask[] }) {
  if (extensions.chatStripItems.length === 0) return null;
  return (
    <div data-testid="chat-strip" className="flex-none">
      {extensions.chatStripItems.map((item) => (
        <ExtensionSlot key={item.id} extension={item.extension}>
          <item.component sessionId={sessionId} tasks={tasks} />
        </ExtensionSlot>
      ))}
    </div>
  );
}

export function ChatHeaderItems({ extensions, sessionId }: { extensions: Extensions; sessionId: string }) {
  return (
    <>
      {extensions.chatHeaderItems.filter((item) => showsExtension(item.extension)).map((item) => (
        <ExtensionSlot key={item.id} extension={item.extension}>
          <item.component sessionId={sessionId} />
        </ExtensionSlot>
      ))}
    </>
  );
}

export function PanePlace({ width, fill }: { width: number | null; fill: boolean }) {
  const limits = use(PaneLimitsContext);
  return <div className={`pane min-h-0 ${fill ? 'min-w-0 flex-1' : 'flex-none'}`} style={fill ? undefined : { width: sizeIn(limits, width) }} />;
}

export function PaneFrame({
  pane,
  sessionId,
  state,
  width,
  fill: filled,
  focus,
  onChange: onAsked,
  onLeave,
}: {
  pane: Extensions['panes'][number];
  sessionId: string;
  state: unknown;
  width: number | null;
  fill: boolean;
  focus: number;
  onChange(change: { width?: number | null; fill?: boolean; pane?: null; state?: unknown }): void;
  onLeave(): void;
}) {
  const frame = useRef<HTMLElement | null>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const bar = useScrollBar('pane');
  const alone = use(PaneAloneContext);
  const fill = filled || alone;
  const onChange = useCallback((change: Parameters<typeof onAsked>[0]): void => onAsked(alone && change.fill === false ? { pane: null } : change), [alone, onAsked]);
  const phone = usePhone();
  const leaving = useRef(false);
  const leave = (): void => {
    if (!fill || phone) return onLeave();
    leaving.current = true;
    onChange({ fill: false });
  };
  const keys = useKeyPart('Diff pane', { 'pane.leave': (event) => (event.target instanceof Element && event.target.closest('[data-keeps-esc]') !== null ? false : leave()) });
  const home = useRef(onLeave);
  home.current = onLeave;
  useEffect(() => {
    if (!fill) return undefined;
    return () => {
      setTimeout(() => {
        if (leaving.current || document.activeElement === document.body) home.current();
        leaving.current = false;
      }, 0);
    };
  }, [fill]);
  const setState = useCallback((next: unknown) => onChange({ state: next }), [onChange]);
  useEffect(() => {
    if (focus > 0) frame.current?.focus();
  }, [focus]);
  const limits = use(PaneLimitsContext);
  const shownWidth = dragged ?? sizeIn(limits, width);
  return (
    <div className={`relative flex min-h-0 ${fill ? 'min-w-0 flex-1' : 'flex-none'}`}>
      {!fill && <ResizeEdge label={`Width of the ${pane.title} pane`} side="left" size={shownWidth} limits={limits} room={chatRoom} onDrag={setDragged} onSize={(next) => onChange({ width: next })} className="absolute inset-y-0 -left-2 w-1.5" />}
      <section
        ref={(element) => {
          frame.current = element;
          return keys(element);
        }}
        tabIndex={-1}
        aria-label={pane.title}
        data-pane={pane.id}
        style={fill ? undefined : { width: shownWidth }}
        className={`pane relative flex min-h-0 flex-col outline-none ${fill ? 'min-w-0 flex-1' : 'flex-none'}`}
      >
        <Zoomed panel="pane" bar={bar} section="pane" className="flex min-h-0 flex-1 flex-col">
          <PhoneLayer>
            <PhoneTitle title={pane.title} back={() => onChange({ pane: null })} />
            <Boundary fallback={(error) => <ExtensionError extension={pane.extension} error={error} />}>
              <pane.component sessionId={sessionId} state={state} setState={setState} fill={fill} onFill={(next) => onChange({ fill: next })} onClose={() => onChange({ pane: null })} />
            </Boundary>
          </PhoneLayer>
        </Zoomed>
      </section>
    </div>
  );
}

export function Backgrounds({ extensions, main }: { extensions: Extensions; main: boolean }) {
  return (
    <>
      {[...(main ? extensions.backgrounds : []), ...extensions.windowBackgrounds].map((item) => (
        <Boundary key={item.extension} fallback={() => null}>
          <item.component />
        </Boundary>
      ))}
    </>
  );
}
