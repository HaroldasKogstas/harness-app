import type { ClientMessage, PaneState, RailState, ServerMessage } from '@harness/protocol';
import { checkedOwn, GitLayout, gitLayoutAfter, gitLayoutId, overlayPicked, overlayRail, overlaySettings, overlayTerminals, ownChange, ownGroups, ownGroupsOf, ownSwitches, ownValuesOf, type OwnGroup, type OwnValues } from '@harness/protocol/own-view';
import type { ProjectGroup, ProjectView } from '@harness/protocol/sessions';
import { defaultSettings, type PageSettings } from '@harness/protocol/settings';
import { settingsOwner, type TerminalsState } from '@harness/protocol/terminals';
import { remote } from '../bridge.ts';
import { frameLink } from './frameLink.ts';

type Snapshot = Extract<ServerMessage, { type: 'snapshot' }>;

type ChatMessage = Extract<ServerMessage, { type: 'chat' }>;

export type OwnStorage = Pick<Storage, 'getItem' | 'setItem'>;

export type OwnParent = { sendView(values: OwnValues): void; onView(listener: (groups: readonly string[], values: unknown) => void): void };

export type OwnView = {
  incoming(message: ServerMessage): ServerMessage;
  intercept(message: ClientMessage): ClientMessage[];
  listen(receive: (message: ServerMessage) => void): () => void;
  changed(key: string | null): void;
  learn(extension: string, data: DataSchemas): void;
};

type DataSchemas = Readonly<Record<string, { schema: { safeParse(value: unknown): { success: boolean } } }>>;

export const viewKey = 'harness-own-view';

export const placesKey = 'harness-own-places';

export const placeLimit = 300;

const confirmMs = 3000;

const emptyPane: PaneState = { pane: null, width: null, fill: false, states: {} };

const plainProject: ProjectView = { collapsed: false, more: false };

const rememberedData: Readonly<Record<string, string>> = { 'fork-tree': 'last', inbox: 'last', search: 'last', stats: 'lastChoices', storage: 'last' };

const viewMessages: ReadonlySet<ClientMessage['type']> = new Set(['settings-change', 'zoom', 'rail', 'rail-convert', 'terminal-layout'] as const);

const repoFields: ReadonlySet<string> = new Set(['view', 'commit', 'detailsTab', 'sidebar']);

const sessionPlace = /^(?:pane|open|chat):/;

const followsDefault = 'default';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const splitRecord = (value: Record<string, unknown>, names: ReadonlySet<string>): [Record<string, unknown>, Record<string, unknown>] => {
  const entries = Object.entries(value);
  return [Object.fromEntries(entries.filter(([name]) => names.has(name))), Object.fromEntries(entries.filter(([name]) => !names.has(name)))];
};

const same = (first: unknown, second: unknown): boolean => JSON.stringify(first ?? null) === JSON.stringify(second ?? null);

function slotOf(message: ServerMessage): string | null {
  switch (message.type) {
    case 'settings':
    case 'status-line':
    case 'spell-check':
    case 'rail':
    case 'terminals':
    case 'project-views':
    case 'project-groups':
      return message.type;
    case 'pane':
      return `pane:${message.sessionId}`;
    case 'chat':
      return `chat:${message.chat}`;
    case 'ext-data':
      return `data:${message.watch}`;
    default:
      return null;
  }
}

const faceOf = (message: ServerMessage): string => (message.type === 'chat' ? message.width : JSON.stringify(message));

function readJson(storage: OwnStorage, key: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(key) ?? 'null');
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function openPlaces(storage: OwnStorage, incognito: ReadonlySet<string>) {
  let entries = new Map<string, unknown>();
  const unsaved = new Map<string, unknown>();
  const isUnsaved = (id: string): boolean => sessionPlace.test(id) && incognito.has(id.slice(id.indexOf(':') + 1));
  let seeded = false;
  let kept = true;
  const load = (): void => {
    if (!kept) return;
    const stored = readJson(storage, placesKey);
    seeded = stored.seeded === true;
    entries = new Map((Array.isArray(stored.entries) ? stored.entries : []).filter((entry): entry is [string, unknown] => Array.isArray(entry) && typeof entry[0] === 'string'));
  };
  const write = (written: ReadonlyArray<[string, unknown]>): boolean => {
    try {
      storage.setItem(placesKey, JSON.stringify({ seeded, entries: written }));
      return true;
    } catch {
      return false;
    }
  };
  const save = (): void => {
    const old = new Set([...entries.keys()].filter((id) => sessionPlace.test(id)).slice(0, Math.max(0, entries.size - placeLimit)));
    const list = [...entries].filter(([id]) => !old.has(id)).slice(-placeLimit);
    entries = new Map(list);
    kept = write(list);
    if (!kept) write(list.slice(Math.ceil(list.length / 2)));
  };
  load();
  return {
    load,
    get: (id: string): unknown => (isUnsaved(id) ? unsaved : entries).get(id),
    under: (prefix: string): Array<[string, unknown]> => [...entries, ...unsaved].flatMap(([id, value]) => (id.startsWith(prefix) ? [[id.slice(prefix.length), value]] : [])),
    put(id: string, value: unknown): void {
      if (isUnsaved(id)) return void (value === null ? unsaved.delete(id) : unsaved.set(id, value));
      load();
      entries.delete(id);
      if (value !== null) entries.set(id, value);
      save();
    },
    seed(first: ReadonlyArray<[string, unknown]>): void {
      load();
      if (seeded) return;
      seeded = true;
      entries = new Map([...first.filter(([id]) => !isUnsaved(id)), ...entries]);
      save();
    },
  };
}

type Watched = { extension: string; data: string; key: string | undefined; value: unknown; got: boolean };

type Host = { settings: PageSettings; picked: string[]; rail: RailState; terminals: TerminalsState; projects: Record<string, ProjectView>; groups: ProjectGroup[]; panes: Record<string, PaneState>; zoom: Snapshot['zoom']; statusLine: Snapshot['statusLine']; spellCheck: boolean };

export function createOwnView(storage: OwnStorage, parent: OwnParent | null): OwnView {
  const incognito = new Set<string>();
  const places = openPlaces(storage, incognito);
  let groups: OwnGroup[] = [];
  let values: OwnValues = {};
  let host: Host | null = null;
  let shown: OwnValues = {};
  let receive: ((message: ServerMessage) => void) | null = null;
  const pending = new Map<string, { value: unknown; until: number }>();
  const watches = new Map<number, Watched>();
  const schemas = new Map<string, DataSchemas>();
  const chats = new Map<number, { sessionId: string; last: ChatMessage | null }>();
  const delivered = new Map<string, string>();

  const refresh = (): void => {
    shown = { ...checkedOwn(values, groups), ...Object.fromEntries([...pending].map(([id, change]) => [id, change.value])) };
  };
  const loadView = (): void => {
    const stored = readJson(storage, viewKey);
    groups = ownGroupsOf(isRecord(stored.switches) ? (stored.switches as Record<string, boolean>) : {});
    values = checkedOwn(stored.values, ownGroups);
    refresh();
  };
  const saveView = (): void => {
    refresh();
    try {
      storage.setItem(viewKey, JSON.stringify({ switches: ownSwitches(groups), values }));
    } catch {}
  };
  const own = (group: OwnGroup): boolean => groups.includes(group);

  const seed = (): void => {
    if (host === null) return;
    if (own('panels'))
      places.seed([
        ...Object.entries(host.panes).map(([id, state]): [string, unknown] => [`pane:${id}`, state]),
        ...host.terminals.open.filter((owner) => !owner.startsWith('tab:')).map((owner): [string, unknown] => [`open:${owner}`, true]),
        ...host.groups.filter((group) => group.folded).map((group): [string, unknown] => [`group:${group.id}`, true]),
        ...Object.entries(host.projects).map(([project, { position: _position, group: _group, ...view }]): [string, unknown] => [`project:${project}`, view]),
      ]);
  };

  const copyHost = (message: Snapshot): void => {
    if (parent !== null) return;
    const copy = ownValuesOf({ settings: message.settings, rail: message.rail, terminals: message.terminals, layout: null }, ownGroups);
    const shares = message.remote?.shares;
    const missing = Object.entries(copy).filter(([id]) => !Object.hasOwn(values, id) && (id.startsWith('rail.') || (id.startsWith('terminal.') ? shares?.terminal !== false : shares?.settings !== false)));
    if (missing.length === 0) return;
    values = { ...values, ...checkedOwn(Object.fromEntries(missing), ownGroups) };
    saveView();
  };

  const settingsOf = (now: Host): PageSettings => {
    const settings = overlaySettings(now.settings, shown);
    return { ...settings, devices: { ...settings.devices, ownView: ownSwitches(groups) } };
  };
  const lookOf = (now: Host): PageSettings => overlaySettings({ ...now.settings, statusLine: now.statusLine, spellCheck: now.spellCheck }, shown);
  const terminalsOf = (now: Host): TerminalsState => (own('panels') ? { ...overlayTerminals(now.terminals, shown), open: places.under('open:').map(([owner]) => owner) } : now.terminals);
  const projectsOf = (now: Host): Record<string, ProjectView> => {
    if (!own('panels')) return now.projects;
    const folds = new Map(places.under('project:'));
    return Object.fromEntries(
      [...new Set([...Object.keys(now.projects), ...folds.keys()])].map((project) => {
        const { position, group } = now.projects[project] ?? plainProject;
        return [project, { ...plainProject, ...(folds.get(project) as ProjectView | undefined), ...(position === undefined ? {} : { position }), ...(group === undefined ? {} : { group }) }];
      }),
    );
  };
  const groupsOf = (now: Host): ProjectGroup[] => (own('panels') ? now.groups.map((group) => ({ ...group, folded: places.get(`group:${group.id}`) === true })) : now.groups);
  const paneOf = (now: Host, sessionId: string): PaneState => (own('panels') ? { ...emptyPane, ...(places.get(`pane:${sessionId}`) as PaneState | undefined) } : (now.panes[sessionId] ?? emptyPane));
  const paneIds = (now: Host): string[] => (own('panels') ? places.under('pane:').map(([id]) => id) : Object.keys(now.panes));
  const fitting = (extension: string, data: string, kept: unknown, value: unknown): unknown => (kept !== undefined && schemas.get(extension)?.[data]?.schema.safeParse(kept).success !== false ? kept : value);
  const dataOf = ({ extension, data, key, value }: Watched): unknown => {
    if (extension === 'git' && data === 'layout') return shown[gitLayoutId] ?? value;
    if (extension === 'git' && data === 'view' && own('git') && isRecord(value)) return fitting(extension, data, { ...value, ...(places.get(`repo:${key ?? ''}`) as object | undefined) }, value);
    return own('sidebar') && rememberedData[extension] === data ? fitting(extension, data, places.get(`last:${extension}`), value) : value;
  };
  const isOverlaid = ({ extension, data }: Watched): boolean => (extension === 'git' ? data === 'layout' || data === 'view' : Object.hasOwn(rememberedData, extension) && rememberedData[extension] === data);
  const withWidth = (message: ChatMessage): ChatMessage => (Object.hasOwn(shown, 'proseWidth') ? { ...message, width: (shown.proseWidth ?? defaultSettings.proseWidth) as ChatMessage['width'] } : message);

  const states = (): ServerMessage[] => {
    if (host === null) return [];
    const now = host;
    const settings = settingsOf(now);
    const known = [...delivered.keys()].flatMap((id) => (id.startsWith('pane:') ? [id.slice('pane:'.length)] : []));
    return [
      { type: 'settings', settings, settingsPicked: overlayPicked(now.picked, shown) },
      { type: 'status-line', layout: lookOf(now).statusLine },
      { type: 'spell-check', on: lookOf(now).spellCheck },
      { type: 'rail', rail: overlayRail(now.rail, shown) },
      { type: 'terminals', terminals: terminalsOf(now) },
      { type: 'project-views', views: projectsOf(now) },
      { type: 'project-groups', groups: groupsOf(now) },
      ...[...new Set([...paneIds(now), ...known])].map((sessionId): ServerMessage => ({ type: 'pane', sessionId, state: paneOf(now, sessionId) })),
      ...[...chats.values()].flatMap(({ last }) => (last === null ? [] : [withWidth(last)])),
      ...[...watches].flatMap(([watch, watched]): ServerMessage[] => (watched.got && isOverlaid(watched) ? [{ type: 'ext-data', watch, value: dataOf(watched) }] : [])),
    ];
  };
  const note = (message: ServerMessage): boolean => {
    const slot = slotOf(message);
    if (slot === null || delivered.get(slot) === faceOf(message)) return false;
    delivered.set(slot, faceOf(message));
    return true;
  };
  const deliver = (): void => {
    for (const message of states()) if (note(message)) receive?.(message);
  };
  const place = (id: string, value: unknown): void => {
    places.put(id, value);
    deliver();
  };
  const reply = (call: number, output: unknown): void => queueMicrotask(() => receive?.({ type: 'ext-result', call, output }));

  const expire = (): void => {
    const now = Date.now();
    for (const [id, change] of pending) if (change.until <= now) pending.delete(id);
    refresh();
    deliver();
  };
  const apply = (given: OwnValues): void => {
    const next = checkedOwn(given, groups);
    if (Object.keys(next).length === 0) return;
    if (parent === null) {
      values = { ...values, ...next };
      saveView();
    } else {
      for (const [id, value] of Object.entries(next)) pending.set(id, { value, until: Date.now() + confirmMs });
      refresh();
      parent.sendView(next);
      setTimeout(expire, confirmMs + 50);
    }
    deliver();
  };

  const follow = (now: Host, next: TerminalsState): void => {
    const owners = new Map(now.terminals.terminals.map((terminal) => [terminal.id, terminal.sessionId]));
    const left = new Set(next.terminals.map((terminal) => terminal.sessionId));
    for (const terminal of next.terminals) {
      const before = owners.get(terminal.id);
      if (before === undefined || before === terminal.sessionId || !before.startsWith('tab:') || places.get(`open:${before}`) !== true) continue;
      places.put(`open:${before}`, null);
      places.put(`open:${terminal.sessionId}`, true);
    }
    for (const owner of new Set(owners.values())) if (!left.has(owner) && places.get(`open:${owner}`) === true) places.put(`open:${owner}`, null);
  };

  const openPanel = (owner: string): void => place(`open:${owner}`, true);

  const calls = (message: Extract<ClientMessage, { type: 'ext-call' }>): ClientMessage[] => {
    const { call, extension, action, input } = message;
    if (extension === 'git' && (action === 'setLayout' || action === 'setPane')) {
      const before = shown[gitLayoutId];
      const after = before === undefined ? null : gitLayoutAfter(before as GitLayout, action, input);
      if (after === null) return [message];
      apply({ [gitLayoutId]: after });
      reply(call, null);
      return [];
    }
    if (extension === 'git' && action === 'setView' && own('git') && isRecord(input) && typeof input.repo === 'string' && isRecord(input.patch)) {
      const [mine, rest] = splitRecord(input.patch, repoFields);
      if (Object.keys(mine).length > 0) place(`repo:${input.repo}`, { ...(places.get(`repo:${input.repo}`) as object | undefined), ...mine });
      if (Object.keys(rest).length > 0) return [{ ...message, input: { repo: input.repo, patch: rest } }];
      reply(call, null);
      return [];
    }
    if (action === 'remember' && own('sidebar') && Object.hasOwn(rememberedData, extension)) {
      place(`last:${extension}`, input);
      reply(call, {});
      return [];
    }
    return [message];
  };

  if (parent === null) loadView();
  else
    parent.onView((names, given) => {
      groups = ownGroups.filter((group) => names.includes(group));
      values = checkedOwn(given, groups);
      for (const [id, change] of pending) if (!Object.hasOwn(values, id) || same(values[id], change.value)) pending.delete(id);
      refresh();
      seed();
      deliver();
    });

  return {
    incoming(message) {
      for (const session of message.type === 'snapshot' ? message.sessions : message.type === 'session-added' || message.type === 'session-changed' ? [message.session] : []) if (session.incognito === true) incognito.add(session.sessionId);
      if (message.type === 'snapshot') {
        if (own('panels') && host !== null) follow(host, message.terminals);
        host = { settings: message.settings, picked: message.settingsPicked ?? [], rail: message.rail, terminals: message.terminals, projects: message.projectViews, groups: message.projectGroups ?? [], panes: message.panes ?? {}, zoom: message.zoom, statusLine: message.statusLine, spellCheck: message.spellCheck };
        const owners = new Set(message.terminals.terminals.map((terminal) => terminal.sessionId));
        for (const [owner] of places.under('open:')) if (!owners.has(owner)) places.put(`open:${owner}`, null);
        copyHost(message);
        seed();
        const settings = settingsOf(host);
        const now = host;
        delivered.clear();
        for (const state of states()) note(state);
        return { ...message, settings, settingsPicked: overlayPicked(now.picked, shown), statusLine: lookOf(now).statusLine, spellCheck: lookOf(now).spellCheck, rail: overlayRail(now.rail, shown), terminals: terminalsOf(now), projectViews: projectsOf(now), projectGroups: groupsOf(now), panes: Object.fromEntries(paneIds(now).map((id) => [id, paneOf(now, id)])) };
      }
      if (host === null) return message;
      const result = ((now: Host): ServerMessage | null => {
        switch (message.type) {
          case 'settings':
            now.settings = message.settings;
            now.picked = message.settingsPicked ?? [];
            return { ...message, settings: settingsOf(now), settingsPicked: overlayPicked(now.picked, shown) };
          case 'status-line':
            now.statusLine = message.layout;
            return { ...message, layout: lookOf(now).statusLine };
          case 'spell-check':
            now.spellCheck = message.on;
            return { ...message, on: lookOf(now).spellCheck };
          case 'zoom':
            return own('zoom') ? { ...message, zoom: now.zoom } : message;
          case 'rail':
            now.rail = message.rail;
            return { ...message, rail: overlayRail(now.rail, shown) };
          case 'terminals':
            if (own('panels')) follow(now, message.terminals);
            now.terminals = message.terminals;
            return { ...message, terminals: terminalsOf(now) };
          case 'project-views':
            now.projects = message.views;
            return { ...message, views: projectsOf(now) };
          case 'project-groups':
            now.groups = message.groups;
            return { ...message, groups: groupsOf(now) };
          case 'pane':
            now.panes = { ...now.panes, [message.sessionId]: message.state };
            return { ...message, state: paneOf(now, message.sessionId) };
          case 'chat': {
            const open = chats.get(message.chat);
            if (open !== undefined) open.last = { ...message, rows: [], focus: null };
            if (open !== undefined && own('chat') && places.get(`chat:${open.sessionId}`) === undefined) places.put(`chat:${open.sessionId}`, message.view === now.settings.defaultTranscriptView ? followsDefault : message.view);
            return withWidth(message);
          }
          case 'ext-data': {
            const watched = watches.get(message.watch);
            if (watched === undefined || message.error !== undefined || !isOverlaid(watched)) return message;
            watched.value = message.value;
            watched.got = true;
            keepFirst(watched);
            return { ...message, value: dataOf(watched) };
          }
          default:
            return null;
        }
      })(host);
      if (result === null) return message;
      note(result);
      return result;
    },
    intercept(message) {
      switch (message.type) {
        case 'pane': {
          if (!own('panels') || host === null) break;
          const before = paneOf(host, message.sessionId);
          place(`pane:${message.sessionId}`, {
            pane: message.pane === undefined ? before.pane : message.pane,
            width: message.width === undefined ? before.width : message.width,
            fill: message.fill ?? before.fill,
            states: message.state === undefined ? before.states : { ...before.states, [message.state.pane]: message.state.value },
          } satisfies PaneState);
          return [];
        }
        case 'terminal-pane':
          if (!own('panels')) break;
          place(`open:${message.sessionId}`, message.open ? true : null);
          return [];
        case 'terminal-new':
          if (own('panels')) openPanel(message.sessionId);
          break;
        case 'dialog-run': {
          const owner = message.sessionId ?? settingsOwner;
          if (!own('panels')) return [message, { type: 'terminal-pane', sessionId: owner, open: true }];
          openPanel(owner);
          break;
        }
        case 'project-view': {
          if (!own('panels')) break;
          const { type: _type, project, ...change } = message;
          place(`project:${project}`, { ...plainProject, ...(places.get(`project:${project}`) as object | undefined), ...Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined)) });
          return [];
        }
        case 'project-group':
          if (!own('panels') || message.action.do !== 'fold') break;
          place(`group:${message.action.id}`, message.action.folded ? true : null);
          return [];
        case 'chat-open': {
          chats.set(message.chat, { sessionId: message.sessionId, last: null });
          if (!own('chat')) break;
          const kept = places.get(`chat:${message.sessionId}`) as typeof message.view | typeof followsDefault;
          const view = kept === followsDefault ? host?.settings.defaultTranscriptView : kept;
          return [{ ...message, own: true, ...(view === undefined ? {} : { view }) }];
        }
        case 'chat-close':
          chats.delete(message.chat);
          delivered.delete(`chat:${message.chat}`);
          break;
        case 'chat-view':
          if (!own('chat')) break;
          places.put(`chat:${message.sessionId}`, message.view);
          return [{ ...message, own: true }];
        case 'ext-watch':
          watches.set(message.watch, { extension: message.extension, data: message.data, key: message.sessionId, value: undefined, got: false });
          break;
        case 'ext-unwatch':
          watches.delete(message.watch);
          delivered.delete(`data:${message.watch}`);
          break;
        case 'ext-call':
          return calls(message);
        case 'settings-change':
          if (message.key !== 'devices' || parent !== null || host === null || !isRecord(message.value) || !isRecord(message.value.ownView)) break;
          groups = ownGroupsOf(message.value.ownView as Record<string, boolean>);
          saveView();
          seed();
          deliver();
          return [];
        default:
      }
      if (host === null || !viewMessages.has(message.type)) return [message];
      const change = ownChange(message, (id) => Object.hasOwn(shown, id), settingsOf(host), host.settings);
      if (change === null) return [message];
      apply(change.values);
      return change.rest === null ? [] : [change.rest];
    },
    listen(next) {
      receive = next;
      return () => {
        if (receive === next) receive = null;
      };
    },
    changed(key) {
      if (key === viewKey && parent === null) loadView();
      else if (key === placesKey) places.load();
      else return;
      deliver();
    },
    learn: (extension, data) => void schemas.set(extension, data),
  };

  function keepFirst({ extension, data, key, value }: Watched): void {
    if (extension === 'git' && data === 'layout') {
      const layout = GitLayout.safeParse(value);
      if (parent !== null || !layout.success || !own('git') || Object.hasOwn(values, gitLayoutId)) return;
      values = { ...values, [gitLayoutId]: layout.data };
      saveView();
    } else if (extension === 'git' && own('git') && isRecord(value) && places.get(`repo:${key ?? ''}`) === undefined) places.put(`repo:${key ?? ''}`, splitRecord(value, repoFields)[0]);
    else if (extension !== 'git' && own('sidebar') && value != null && places.get(`last:${extension}`) === undefined) places.put(`last:${extension}`, value);
  }
}

function safeStorage(): OwnStorage {
  try {
    window.localStorage.getItem(viewKey);
    return window.localStorage;
  } catch {
    const kept = new Map<string, string>();
    return { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value) };
  }
}

function startOwnView(): OwnView | null {
  if (remote === null) return null;
  const view = createOwnView(safeStorage(), frameLink);
  window.addEventListener('storage', (event) => view.changed(event.key));
  return view;
}

export const ownView = startOwnView();
