import type http from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import type { PeerAlert, PeerAlertEnd, SessionList, SessionStates } from '@harness/extension-api';
import type { ServerMessage } from '@harness/protocol';
import { clockGap, isRemoteWindow, sharesFor, type DeviceCard, type PeerProjectMarks, type PeerSession, type ShareSet } from '@harness/protocol/devices';
import type { KeepWarmView } from '@harness/protocol/keep-warm';
import type { Log } from '@harness/protocol/log';
import type { PcNetwork } from '@harness/protocol/network-paths';
import type { PeerProject } from '@harness/protocol/project-join';
import { projectsOf } from '@harness/protocol/project-join';
import type { AdminView, KeepGoingView, ListedSession, MarksView, SessionState } from '@harness/protocol/sessions';
import type { Settings } from '@harness/protocol/settings';
import type { Marks } from '../../marks.ts';
import type { SettingsSync } from '../../settings-sync.ts';
import type { Devices } from '../devices.ts';
import { refuseUpgrade } from '../listener.ts';
import type { DeviceMessages } from '../messages.ts';
import { keptAlive } from '../presence.ts';
import { signedHeaders } from '../signed.ts';
import type { Device } from '../trust.ts';
import { chunked, floodGuard, linkPath, linkProofOk, linkProofText, linkVersion, messageLimit, newestFirst, onOwnClock, peerSessionOf, promptChunk, readLink, sessionChunk, sessionLimit, streams, streamShares, syncChunk, type HelloDevice, type LinkMessage, type Stream } from './messages.ts';
import { afterState, alertReader, alertsRoute, isWait, lookMs, seenSince, type AlertLooks, type OpenAlert } from './alerts.ts';
import type { PhoneWaits } from '../files/files.ts';
import { createPromptSource, type PromptChange } from './prompts.ts';
import { openPeerStore, type PeerPrompt } from './store.ts';

type Views<T> = { views(): Record<string, T>; subscribe(listener: (views: Record<string, T>) => void): () => void };

export type PeerList = { online: boolean; sessions: PeerSession[]; states: Record<string, SessionState> };

export type PeerLinkOptions = {
  devices: Pick<Devices, 'routes' | 'trust' | 'identity' | 'signer' | 'summary' | 'link' | 'subscribe'>;
  db: DatabaseSync;
  settings: { current(): Settings; subscribe(listener: () => void): () => void };
  sessions: Pick<SessionList, 'list' | 'get' | 'subscribe'>;
  states: Pick<SessionStates, 'all' | 'state' | 'subscribe'> & { ready?: Promise<void> | undefined };
  lastInput?: () => number;
  looks?: AlertLooks & { lookedAt(sessionId: string): number };
  marks: Pick<Marks, 'all' | 'subscribe'>;
  waiting?: { of(sessionId: string): boolean; subscribe(listener: (sessionId: string) => void): () => void };
  files?: PhoneWaits;
  ready?: Promise<unknown>;
  version: string | null;
  build: number | null;
  log: Log;
  projectName?: (deviceId: string, project: string) => string | null;
  onRepos?: (listener: (repos: Record<string, string | null>) => void) => () => void;
  sharedFolders?: { own(): PcNetwork | null; subscribe(listener: () => void): () => void };
  now?: () => number;
  waits?: { first: number; max: number; ping: number; grace: number };
  pollMs?: number;
  flushMs?: number;
  listMs?: number;
};

export type PeerLink = {
  attach(send: (message: ServerMessage) => void, window: string): () => void;
  bind(messages: Pick<DeviceMessages, 'setPeerFacts'>): void;
  online(deviceId: string): boolean;
  count(deviceId: string): number;
  follow(switches: { keepGoing: Views<KeepGoingView>; keepWarm: Views<KeepWarmView>; adminMode: Views<AdminView> }): void;
  sync(settings: SettingsSync): void;
  agents(deviceId: string): boolean | undefined;
  admin(deviceId: string): boolean;
  network(deviceId: string): PcNetwork | null;
  older(deviceId: string): boolean;
  sees(deviceId: string, viewer: string | null): boolean;
  list(deviceId: string): PeerList;
  subscribe(listener: () => void): () => void;
  subscribeAlerts(listener: (alert: PeerAlert) => void): () => void;
  subscribeAlertEnds(listener: (end: PeerAlertEnd) => void): () => void;
  prompts(): PeerPrompt[];
  projects(): PeerProject[];
  close(): void;
};

type Inbound = {
  deviceId: string;
  key: string;
  ws: WebSocket;
  wanted: Set<Stream>;
  active: Set<Stream>;
  stopped: Set<Stream>;
  live: boolean;
  cursor: number | null;
  poll: NodeJS.Timeout | null;
  alertCursor: number | null;
  alertPoll: NodeJS.Timeout | null;
  flush: NodeJS.Timeout | null;
  flushedAt: number;
  settings: Set<string>;
  settingsFlush: NodeJS.Timeout | null;
  changed: Set<string>;
  removed: Set<string>;
  touched: Set<string>;
  viewers: string;
  gives: string;
  projectMarks: string;
  proof: string;
  hello: string;
};

type Outbound = { deviceId: string; key: string; ws: WebSocket | null; nonce: string; verified: boolean; wait: number; timer: NodeJS.Timeout | null; ping: NodeJS.Timeout | null; alive: boolean; dialAt: number; called: boolean; stopped: boolean; hello: string; settings: string | null };

type Extras = { marks: MarksView; keepGoing: Record<string, KeepGoingView>; keepWarm: Record<string, KeepWarmView>; admin: Record<string, AdminView> };

const faceOf = ({ marks, keepGoing, keepWarm, admin, worktree, file, link, startedBy }: PeerSession): string => JSON.stringify([marks, keepGoing && [keepGoing.limit, keepGoing.blocked], keepWarm && [keepWarm.until, keepWarm.minutes, keepWarm.blocked], admin && [admin.state, admin.by, admin.last?.at, admin.last?.ended], worktree, file, link, startedBy]);

const clocksOf = ({ keepGoing, keepWarm }: PeerSession): string => JSON.stringify([keepGoing?.next, keepWarm?.next, keepWarm?.cacheAt]);

const changedMarks = (before: Record<string, unknown>, after: Record<string, unknown>): string[] => [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((sessionId) => JSON.stringify(before[sessionId]) !== JSON.stringify(after[sessionId]));

type ListSocket = { send: (message: ServerMessage) => void; viewer: string | null; shown: Set<string> };

type Unit = { sessionId: string; session: PeerSession | null; state: SessionState | null };

const inboundPayload = 64 * 1024;

const firstMs = 40;

const pendingLimit = 20;

const bytesOf = (value: unknown): number => Buffer.byteLength(JSON.stringify(value));

export function openPeerLink(options: PeerLinkOptions): PeerLink {
  const now = options.now ?? Date.now;
  const waits = options.waits ?? { first: 500, max: 5_000, ping: 10_000, grace: 5_000 };
  const pollMs = options.pollMs ?? 1_500;
  const flushMs = options.flushMs ?? 500;
  const listMs = options.listMs ?? 10_000;
  const { trust } = options.devices;
  const store = openPeerStore(options.db);
  const source = createPromptSource(options.db, (sessionId) => options.sessions.get(sessionId)?.project?.path ?? null);
  const silent = (sessionId: string): boolean => {
    const marks = options.marks.all();
    const project = options.sessions.get(sessionId)?.project?.path;
    return marks.sessions[sessionId]?.muted === true || marks.sessions[sessionId]?.unimportant === true || (project !== undefined && marks.projects[project]?.unimportant === true);
  };
  const reader = alertReader(options.db, (sessionId) => options.sessions.get(sessionId)?.name ?? null, silent, options.looks?.lookedAt);
  const alertListeners = new Set<(alert: PeerAlert) => void>();
  const endListeners = new Set<(end: PeerAlertEnd) => void>();
  const openAlerts = new Map<string, Map<string, OpenAlert>>();
  const ready = Promise.allSettled([options.ready, options.states.ready]);
  const wss = new WebSocketServer({ noServer: true, maxPayload: inboundPayload, perMessageDeflate: false });
  const inbound = new Set<Inbound>();
  const outbound = new Map<string, Outbound>();
  const cursors = new Map<string, number>();
  const sockets = new Set<ListSocket>();
  const flushes = new Map<string, NodeJS.Timeout>();
  const slowFlushes = new Map<string, NodeJS.Timeout>();
  const stateFlushes = new Map<string, NodeJS.Timeout>();
  const pendingStates = new Map<string, { states: Set<string>; activity: Map<string, number> }>();
  const pendingRows = new Map<string, Set<string>>();
  const lastList = new Map<string, number>();
  const lastStates = new Map<string, number>();
  const listeners = new Set<() => void>();
  const facts = new Map<string, string>();
  const graces = new Map<string, NodeJS.Timeout>();
  const trustStates = new Map(trust.list().map((device) => [device.deviceId, device.state]));
  const removals = new Map<string, number>();
  const distrusts = new Set<string>();
  const uncontrolled = new Set<string>();
  const terminalGives = new Map<string, boolean>();
  const agentGives = new Map<string, boolean>();
  const adminGives = new Set<string>();
  const networks = new Map<string, PcNetwork>();
  const olderPcs = new Set<string>();
  const clockGaps = new Map<string, number>();
  const projectMarks = new Map<string, PeerProjectMarks>();
  const stampRemoval = options.db.prepare('UPDATE devices SET removed_at = ? WHERE device_id = ?');
  const removalRow = options.db.prepare('SELECT removed_at FROM devices WHERE device_id = ?');
  let settingsSync: SettingsSync | null = null;
  let switches: Parameters<PeerLink['follow']>[0] | null = null;
  let closed = false;

  const linkOn = (): boolean => !closed && options.devices.link().state === 'on';
  const settings = () => options.settings.current().devices;
  const sharesOf = (device: Device): ShareSet => sharesFor(device.kind, settings().shares, device.shares);
  const ownId = (): string => options.devices.identity().deviceId;
  const promptsWanted = (): boolean => settings().promptsFromDevices;
  const alertsWanted = (): boolean => settings().alertsFromDevices;
  const write = (ws: WebSocket | null, message: unknown): void => {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
  };
  const keyOf = (device: Device): string => `${device.origin ?? ''}\n${device.publicKey}`;
  const cardOf = (device: Device): DeviceCard => ({ deviceId: device.deviceId, name: device.name, kind: device.kind, icon: device.icon, publicKey: device.publicKey, origin: device.origin });
  const removedAt = (deviceId: string): number | null => {
    const at = removalRow.get(deviceId)?.removed_at;
    return typeof at === 'number' ? at : null;
  };

  const addedMessage = (device: Device) => ({ type: 'device-added', device: cardOf(device), at: device.addedAt });

  const removedMessage = (device: Device) => ({ type: 'device-removed', deviceId: device.deviceId, at: removedAt(device.deviceId) ?? device.addedAt });

  const helloOf = (): HelloDevice => {
    const own = options.devices.summary();
    return { name: own.name, icon: own.icon, color: own.color, kind: 'pc' };
  };
  const greet = (ws: WebSocket | null, proof: string | null): string => {
    const device = helloOf();
    write(ws, { type: 'hello', v: linkVersion, version: options.version, build: options.build, device, now: now(), ...(proof === null ? {} : { proof }) });
    return JSON.stringify(device);
  };
  const lookOf = (device: HelloDevice | null) => (device === null ? {} : { look: { name: device.name, icon: device.icon, color: device.color } });
  const regreet = (): void => {
    const open = [...outbound.values()].filter((link) => link.verified);
    if (inbound.size === 0 && open.length === 0) return;
    const text = JSON.stringify(helloOf());
    for (const link of inbound) if (link.hello !== text) link.hello = greet(link.ws, link.proof);
    for (const link of open) if (link.hello !== text) link.hello = greet(link.ws, null);
  };
  const online = (deviceId: string): boolean => graces.has(deviceId) || outbound.get(deviceId)?.verified === true || [...inbound].some((link) => link.deviceId === deviceId);
  const shownDevices = (): Device[] => trust.list().filter((device) => device.state === 'trusted' && device.kind === 'pc');
  const sharingOf = (deviceId: string) => {
    const files = options.files?.sharing(deviceId) ?? null;
    return files === null ? {} : { files };
  };
  const factsOf = (deviceId: string) => (trust.get(deviceId)?.kind === 'pc' ? { online: online(deviceId), sessions: store.count(deviceId), ...(distrusts.has(deviceId) ? { trustsThis: false } : {}), ...(uncontrolled.has(deviceId) ? { controls: false } : {}), ...(agentGives.has(deviceId) ? { agents: agentGives.get(deviceId) === true } : {}), ...(terminalGives.has(deviceId) ? { terminals: terminalGives.get(deviceId) === true } : {}), ...(adminGives.has(deviceId) ? { admin: true } : {}) } : sharingOf(deviceId));

  const allowedFor = (deviceId: string, viewer: string | null): boolean => viewer === null || (viewer !== deviceId && store.viewers(deviceId).has(viewer));

  const messageFor = (deviceId: string, viewer: string | null): ServerMessage => {
    const allowed = allowedFor(deviceId, viewer);
    const up = online(deviceId);
    const marks = allowed ? projectMarks.get(deviceId) : undefined;
    return { type: 'peer-sessions', device: deviceId, online: up, sessions: allowed ? store.sessions(deviceId) : [], states: allowed && up ? store.states(deviceId) : {}, ...(marks === undefined ? {} : { projectMarks: marks }) };
  };

  const sendTo = (socket: ListSocket, deviceId: string): void => {
    if (allowedFor(deviceId, socket.viewer)) socket.shown.add(deviceId);
    else if (!socket.shown.delete(deviceId)) return;
    socket.send(messageFor(deviceId, socket.viewer));
  };

  const soonAfter = (last = 0): number => Math.min(flushMs, Math.max(firstMs, last + flushMs - now()));

  const once = (timers: Map<string, NodeJS.Timeout>, deviceId: string, ms: number, run: () => void): void => {
    if (timers.has(deviceId)) return;
    timers.set(
      deviceId,
      setTimeout(() => {
        timers.delete(deviceId);
        run();
      }, ms),
    );
  };

  const drop = (timers: Map<string, NodeJS.Timeout>, deviceId: string): void => {
    clearTimeout(timers.get(deviceId));
    timers.delete(deviceId);
  };

  const lost = (deviceId: string): void => {
    const end = (): void => {
      if (outbound.get(deviceId)?.verified === true) return;
      store.clearStates(deviceId);
      changed(deviceId);
    };
    if (waits.grace === 0) end();
    else once(graces, deviceId, waits.grace, end);
  };

  const sendList = (deviceId: string): void => {
    for (const timers of [flushes, slowFlushes, stateFlushes]) drop(timers, deviceId);
    pendingStates.delete(deviceId);
    pendingRows.delete(deviceId);
    lastList.set(deviceId, now());
    for (const socket of sockets) sendTo(socket, deviceId);
  };

  const sendStates = (deviceId: string): void => {
    const pending = pendingStates.get(deviceId);
    lastStates.set(deviceId, now());
    pendingStates.delete(deviceId);
    if (pending === undefined) return;
    const up = online(deviceId);
    const all = store.states(deviceId);
    const states: Record<string, SessionState> = {};
    for (const sessionId of pending.states) {
      const state = all[sessionId];
      if (up && state !== undefined) states[sessionId] = state;
    }
    const activity = Object.fromEntries(pending.activity);
    for (const socket of sockets) if (allowedFor(deviceId, socket.viewer)) socket.send({ type: 'peer-states', device: deviceId, online: up, states, activity });
  };

  const sendRows = (deviceId: string): void => {
    const rows = [...(pendingRows.get(deviceId) ?? [])].flatMap((sessionId) => store.session(deviceId, sessionId) ?? []);
    pendingRows.delete(deviceId);
    lastList.set(deviceId, now());
    for (const socket of sockets) if (allowedFor(deviceId, socket.viewer)) socket.send({ type: 'peer-states', device: deviceId, online: online(deviceId), states: {}, activity: {}, rows });
  };

  const changed = (deviceId: string): void => {
    if (closed) return;
    const next = JSON.stringify(factsOf(deviceId));
    if (facts.get(deviceId) !== next) {
      facts.set(deviceId, next);
      for (const listener of listeners) listener();
    }
    once(flushes, deviceId, soonAfter(lastList.get(deviceId)), () => sendList(deviceId));
  };

  const touched = (deviceId: string, states: readonly string[], activity: ReadonlyMap<string, number>, rows: readonly string[]): void => {
    if (closed) return;
    if (rows.length > 0) {
      pendingRows.set(deviceId, new Set([...(pendingRows.get(deviceId) ?? []), ...rows]));
      once(slowFlushes, deviceId, Math.min(listMs, Math.max(flushMs, (lastList.get(deviceId) ?? 0) + listMs - now())), () => sendRows(deviceId));
    }
    if (states.length === 0 && activity.size === 0) return;
    const pending = pendingStates.get(deviceId) ?? { states: new Set<string>(), activity: new Map<string, number>() };
    for (const sessionId of states) pending.states.add(sessionId);
    for (const [sessionId, at] of activity) pending.activity.set(sessionId, at);
    pendingStates.set(deviceId, pending);
    once(stateFlushes, deviceId, soonAfter(lastStates.get(deviceId)), () => sendStates(deviceId));
  };

  const endAlerts = (deviceId: string, states: Record<string, SessionState>): void => {
    const open = openAlerts.get(deviceId);
    for (const [sessionId, alert] of open ?? []) {
      const state = states[sessionId];
      const next = state === undefined ? alert : afterState(alert, state);
      if (next !== null) open?.set(sessionId, next);
      else {
        open?.delete(sessionId);
        for (const listener of endListeners) listener({ device: deviceId, sessionId });
      }
    }
  };

  const putSessions = (deviceId: string, message: Extract<LinkMessage, { type: 'sessions' }>): void => {
    let list = message.full || message.projectMarks !== undefined || message.removed.some((sessionId) => store.session(deviceId, sessionId) !== undefined);
    const rows: string[] = [];
    const activity = new Map<string, number>();
    for (const session of message.sessions) {
      const known = store.session(deviceId, session.sessionId);
      if (known === undefined || known.name !== session.name || known.folder !== session.folder || known.project.path !== session.project.path || known.project.name !== session.project.name || known.project.repo !== session.project.repo || known.project.gone !== session.project.gone || faceOf(known) !== faceOf(session)) list = true;
      else if (known.lastActivity !== session.lastActivity || known.length !== session.length || known.created !== session.created || known.origin !== session.origin || clocksOf(known) !== clocksOf(session)) {
        rows.push(session.sessionId);
        if (session.lastActivity !== null && session.lastActivity !== known.lastActivity) activity.set(session.sessionId, session.lastActivity);
      }
    }
    store.putSessions(deviceId, message, now());
    endAlerts(deviceId, message.states);
    if (message.projectMarks !== undefined) projectMarks.set(deviceId, message.projectMarks);
    else if (message.full) projectMarks.delete(deviceId);
    if (list) changed(deviceId);
    else touched(deviceId, Object.keys(message.states), activity, rows);
  };

  const forget = (deviceId: string): void => {
    drop(graces, deviceId);
    uncontrolled.delete(deviceId);
    agentGives.delete(deviceId);
    adminGives.delete(deviceId);
    networks.delete(deviceId);
    terminalGives.delete(deviceId);
    olderPcs.delete(deviceId);
    clockGaps.delete(deviceId);
    projectMarks.delete(deviceId);
    openAlerts.delete(deviceId);
    store.clearSessions(deviceId);
    store.clearPrompts(deviceId);
    cursors.delete(deviceId);
    changed(deviceId);
  };

  const viewersOf = (asker: string): string[] =>
    trust
      .list()
      .filter((device) => device.state === 'trusted' && device.deviceId !== asker && sharesOf(device).sessions)
      .map((device) => device.deviceId)
      .sort();

  function sendViewers(link: Inbound): void {
    const list = viewersOf(link.deviceId);
    const text = JSON.stringify(list);
    if (text === link.viewers) return;
    link.viewers = text;
    write(link.ws, { type: 'viewers', devices: list });
  }

  function sendGives(link: Inbound, device: Device): void {
    const { sessions, control, agents, terminal, files } = sharesOf(device);
    const network = files ? (options.sharedFolders?.own() ?? null) : null;
    const gives = { control: sessions && control, agents, terminal, admin: terminal, ...network };
    const text = JSON.stringify(gives);
    if (text === link.gives) return;
    link.gives = text;
    write(link.ws, { type: 'gives', ...gives });
  }

  const peerSession = (session: ListedSession, extras: Extras): PeerSession | null => peerSessionOf(session, { marks: extras.marks.sessions[session.sessionId], keepGoing: extras.keepGoing[session.sessionId], keepWarm: extras.keepWarm[session.sessionId], admin: extras.admin[session.sessionId] });

  const extrasNow = (): Extras => ({ marks: options.marks.all(), keepGoing: switches?.keepGoing.views() ?? {}, keepWarm: switches?.keepWarm.views() ?? {}, admin: switches?.adminMode.views() ?? {} });

  const waitStarts = new Map<string, number>();

  const stateOf = (sessionId: string, state: SessionState | undefined): SessionState | null => {
    if (state === undefined) return null;
    const read = (state.seenAt ?? 0) >= (waitStarts.get(sessionId) ?? Infinity);
    return { ...state, ...(options.waiting?.of(sessionId) === true ? { waits: true } : {}), ...(read ? { waitRead: true } : {}) };
  };

  function sendSessions(link: Inbound, full: boolean, units: Unit[], removed: string[], marks: PeerProjectMarks): void {
    const text = JSON.stringify(marks);
    const marksChanged = full || text !== link.projectMarks;
    link.projectMarks = text;
    if (units.length === 0 && removed.length === 0 && !marksChanged) return;
    const device = trust.get(link.deviceId);
    const seen = device !== null && sharesOf(device).terminal ? (session: PeerSession) => session : ({ admin: _, ...session }: PeerSession): PeerSession => session;
    const chunks = chunked(units, sessionChunk, (unit) => bytesOf(unit.session) + bytesOf(unit.state) + unit.sessionId.length + 8);
    chunks.forEach((chunk, index) => {
      const states: Record<string, SessionState> = {};
      for (const unit of chunk) if (unit.state !== null) states[unit.sessionId] = unit.state;
      write(link.ws, { type: 'sessions', full: full && index === 0, sessions: chunk.flatMap((unit) => (unit.session === null ? [] : [seen(unit.session)])), removed: index === 0 ? removed : [], states, ...(index === 0 && marksChanged ? { projectMarks: marks } : {}) });
    });
  }

  function sendPrompts(link: Inbound, change: PromptChange, full: boolean): void {
    const chunks = chunked(change.entries, promptChunk, bytesOf);
    chunks.forEach((entries, index) => {
      const more = index < chunks.length - 1;
      write(link.ws, { type: 'prompts', full: full && index === 0, entries, removed: more ? [] : change.removed, cursor: change.cursor, more });
    });
  }

  function sendSettings(link: Inbound, ids: ReadonlySet<string> | null): void {
    const entries = settingsSync?.entries(ids) ?? [];
    if (entries.length === 0) return;
    for (const chunk of chunked(entries, syncChunk, bytesOf)) write(link.ws, { type: 'settings', entries: chunk });
  }

  function startStream(link: Inbound, stream: Stream): void {
    link.active.add(stream);
    link.stopped.delete(stream);
    if (stream === 'sessions') {
      void ready.then(() => {
        if (!link.active.has('sessions') || link.live || link.ws.readyState !== WebSocket.OPEN) return;
        const all = options.states.all();
        const extras = extrasNow();
        const units = options.sessions
          .list()
          .flatMap((session) => peerSession(session, extras) ?? [])
          .sort(newestFirst)
          .slice(0, sessionLimit)
          .map((session) => ({ sessionId: session.sessionId, session, state: stateOf(session.sessionId, all[session.sessionId]) }));
        link.live = true;
        sendSessions(link, true, units, [], extras.marks.projects);
        link.viewers = '';
        sendViewers(link);
      });
    } else if (stream === 'prompts') {
      const tick = (): void => {
        if (!link.active.has('prompts')) return;
        const full = link.cursor === null;
        const change = source.since(link.cursor, now());
        if (full || change.entries.length > 0 || change.removed.length > 0) sendPrompts(link, change, full);
        link.cursor = change.cursor;
      };
      tick();
      link.poll = setInterval(tick, pollMs);
    } else if (stream === 'settings') {
      sendSettings(link, null);
    } else if (stream === 'alerts') {
      link.alertCursor = reader.newest();
      link.alertPoll = setInterval(() => {
        if (!link.active.has('alerts') || link.alertCursor === null) return;
        const found = reader.since(link.alertCursor);
        link.alertCursor = found.cursor;
        for (const alert of found.alerts) {
          const project = alert.sessionId === null ? null : (options.sessions.get(alert.sessionId)?.project?.name ?? null);
          write(link.ws, { type: 'alert', ...alert, name: alert.name.slice(0, 500), project: project?.slice(0, 300) ?? null, seen: alert.sessionId !== null && options.states.state(alert.sessionId).viewing === true && now() - (options.lastInput?.() ?? now()) < lookMs, text: reader.text(alert.id, now()) });
        }
      }, pollMs);
    } else {
      for (const device of trust.list()) {
        if (device.deviceId === link.deviceId) continue;
        if (device.state === 'trusted') write(link.ws, addedMessage(device));
        else if (device.state === 'removed') write(link.ws, removedMessage(device));
      }
    }
  }

  function stopStream(link: Inbound, stream: Stream, refused: boolean): void {
    link.active.delete(stream);
    if (stream === 'sessions') {
      link.live = false;
      link.changed.clear();
      link.removed.clear();
      link.touched.clear();
      link.viewers = '';
    }
    if (stream === 'settings') {
      if (link.settingsFlush !== null) clearTimeout(link.settingsFlush);
      link.settingsFlush = null;
      link.settings.clear();
    }
    if (stream === 'alerts') {
      if (link.alertPoll !== null) clearInterval(link.alertPoll);
      link.alertPoll = null;
      link.alertCursor = null;
    }
    if (stream === 'prompts') {
      if (link.poll !== null) clearInterval(link.poll);
      link.poll = null;
      link.cursor = null;
    }
    if (refused && !link.stopped.has(stream)) {
      link.stopped.add(stream);
      write(link.ws, { type: 'stop', what: stream });
    }
  }

  function reconcile(link: Inbound): void {
    const device = trust.trusted(link.deviceId);
    if (device === null || keyOf(device) !== link.key) {
      if (device === null) for (const stream of ['sessions', 'prompts'] as const) stopStream(link, stream, true);
      return void link.ws.close(4003, 'The device is not trusted.');
    }
    if (!linkOn()) return void link.ws.close(1001, 'The Device link is off.');
    const shares = sharesOf(device);
    sendGives(link, device);
    for (const stream of streams) {
      const allowed = shares[streamShares[stream]] && (stream !== 'settings' || shares.sessions);
      if (link.wanted.has(stream) && allowed && !link.active.has(stream)) startStream(link, stream);
      else if (link.active.has(stream) && (!allowed || !link.wanted.has(stream))) stopStream(link, stream, !allowed);
      else if (link.wanted.has(stream) && !allowed) stopStream(link, stream, true);
    }
    if (link.live) sendViewers(link);
  }

  function flushSessions(link: Inbound): void {
    link.flush = null;
    link.flushedAt = now();
    if (!link.live) return;
    const units: Unit[] = [];
    const extras = extrasNow();
    for (const sessionId of new Set([...link.changed, ...link.touched])) {
      const listed = options.sessions.get(sessionId);
      if (listed === undefined) continue;
      units.push({ sessionId, session: link.changed.has(sessionId) ? peerSession(listed, extras) : null, state: stateOf(sessionId, options.states.state(sessionId)) });
    }
    const removed = [...link.removed];
    link.changed.clear();
    link.removed.clear();
    link.touched.clear();
    sendSessions(link, false, units, removed, extras.marks.projects);
  }

  const later = (link: Inbound): void => {
    if (link.flush === null) link.flush = setTimeout(() => flushSessions(link), soonAfter(link.flushedAt));
  };

  function serve(ws: WebSocket, device: Device, nonce: string): void {
    const deviceId = device.deviceId;
    for (const other of inbound) if (other.deviceId === deviceId) other.ws.close(4000, 'A newer link of this device replaced it.');
    const proof = options.devices.identity().sign(linkProofText(nonce, deviceId, ownId()));
    const link: Inbound = { deviceId, key: keyOf(device), ws, wanted: new Set(), active: new Set(), stopped: new Set(), live: false, cursor: null, poll: null, alertCursor: null, alertPoll: null, flush: null, flushedAt: 0, settings: new Set(), settingsFlush: null, changed: new Set(), removed: new Set(), touched: new Set(), viewers: '', gives: '', projectMarks: '', proof, hello: '' };
    const flood = floodGuard(100, 512 * 1024);
    const rest = keptAlive(ws, waits.ping);
    inbound.add(link);
    distrusts.delete(deviceId);
    changed(deviceId);
    dialNow(deviceId);
    link.hello = greet(ws, proof);
    ws.on('message', (data: RawData, binary: boolean) => {
      if (closed) return;
      const text = String(data);
      if (flood(text.length, now())) {
        options.log('device-link-flood', { device: deviceId, side: 'listener' });
        return void ws.close(4008, 'Too many messages.');
      }
      if (binary) return;
      const message = readLink(text);
      if (message?.type === 'hello') trust.seen(deviceId, now(), { version: message.version, ...lookOf(message.device) });
      if (message?.type !== 'subscribe') return;
      for (const stream of ['prompts', 'settings'] as const) if (link.active.has(stream)) stopStream(link, stream, false);
      link.wanted = new Set(message.what);
      link.cursor = message.prompts;
      reconcile(link);
    });
    ws.on('close', () => {
      rest();
      inbound.delete(link);
      for (const stream of [...link.active]) stopStream(link, stream, false);
      if (link.flush !== null) clearTimeout(link.flush);
      if (!closed && outbound.get(deviceId)?.verified !== true) lost(deviceId);
    });
    ws.on('error', () => {});
  }

  function upgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer, context: { device: Device }): void {
    const nonce = req.headers[signedHeaders.nonce];
    if (!linkOn() || context.device.kind !== 'pc' || typeof nonce !== 'string') return refuseUpgrade(socket, 403);
    wss.handleUpgrade(req, socket, head, (ws) => serve(ws, context.device, nonce));
  }

  function receive(link: Outbound, ws: WebSocket, given: LinkMessage): void {
    const message = onOwnClock(given, clockGaps.get(link.deviceId) ?? 0);
    const device = trust.trusted(link.deviceId);
    if (device === null) return void ws.close(4003, 'The device is not trusted.');
    if (!link.verified || message.type === 'hello') {
      if (message.type !== 'hello' || message.proof === undefined || !linkProofOk(device.publicKey, linkProofText(link.nonce, ownId(), device.deviceId), message.proof)) {
        options.log('device-link-refused', { device: link.deviceId, reason: 'no proof of the device key' });
        return void ws.close(4003, 'The device did not prove its key.');
      }
      if (message.v !== linkVersion) {
        options.log('device-link-refused', { device: link.deviceId, reason: `link version ${message.v}` });
        return void ws.close(4000, 'The two Harness versions do not fit. Update both.');
      }
      if (link.verified) return void trust.seen(link.deviceId, now(), { version: message.version, ...lookOf(message.device) });
      link.verified = true;
      link.wait = waits.first;
      clockGaps.set(link.deviceId, message.now === undefined ? 0 : clockGap(message.now, now(), now() - link.dialAt, clockGaps.get(link.deviceId) ?? 0));
      drop(graces, link.deviceId);
      distrusts.delete(link.deviceId);
      trust.seen(link.deviceId, now(), { version: message.version, ...lookOf(message.device) });
      options.log('device-link-up', { device: link.deviceId });
      changed(link.deviceId);
      return;
    }
    if (message.type === 'sessions') putSessions(link.deviceId, message);
    else if (message.type === 'prompts') {
      if (!promptsWanted()) return;
      store.putPrompts(link.deviceId, message);
      if (!message.more) cursors.set(link.deviceId, message.cursor);
    } else if (message.type === 'viewers') {
      store.putViewers(link.deviceId, message.devices, now());
      for (const listener of listeners) listener();
      changed(link.deviceId);
    } else if (message.type === 'gives') {
      if (message.control) uncontrolled.delete(link.deviceId);
      else uncontrolled.add(link.deviceId);
      if (message.network === undefined) networks.delete(link.deviceId);
      else networks.set(link.deviceId, message.network);
      if (message.terminal === undefined) terminalGives.delete(link.deviceId);
      else terminalGives.set(link.deviceId, message.terminal);
      if (message.admin === true) adminGives.add(link.deviceId);
      else adminGives.delete(link.deviceId);
      if (message.agents === undefined) {
        agentGives.delete(link.deviceId);
        olderPcs.add(link.deviceId);
      } else {
        agentGives.set(link.deviceId, message.agents);
        olderPcs.delete(link.deviceId);
      }
      changed(link.deviceId);
    } else if (message.type === 'stop') {
      if (message.what === 'sessions') {
        store.clearSessions(link.deviceId);
        projectMarks.delete(link.deviceId);
        changed(link.deviceId);
      }
      if (message.what === 'prompts') {
        store.clearPrompts(link.deviceId);
        cursors.delete(link.deviceId);
      }
    } else if (message.type === 'settings') {
      settingsSync?.take(link.deviceId, message.entries, sharesOf(device));
    } else if (message.type === 'alert') {
      if (!alertsWanted()) return;
      const { type: _type, ...alert } = message;
      const folder = alert.sessionId === null ? undefined : store.session(link.deviceId, alert.sessionId)?.project.path;
      const project = (folder === undefined ? null : options.projectName?.(link.deviceId, folder)) ?? alert.project;
      const state = alert.sessionId === null ? undefined : store.states(link.deviceId)[alert.sessionId];
      const shown = state?.viewing === true;
      const seen = alert.seen || (!shown && seenSince(state, alert.at));
      if (alert.sessionId !== null && !seen) {
        const open = openAlerts.get(link.deviceId) ?? new Map<string, OpenAlert>();
        openAlerts.set(link.deviceId, open.set(alert.sessionId, { at: alert.at, wait: isWait(alert.kind), waited: isWait(state?.needs?.kind), shown }));
      }
      for (const listener of alertListeners) listener({ ...alert, seen, project, device: link.deviceId, deviceName: device.name });
    } else if ((message.type === 'device-added' || message.type === 'device-removed') && sharesOf(device).devices) {
      const target = message.type === 'device-added' ? message.device.deviceId : message.deviceId;
      if (target === ownId() || target === link.deviceId) return;
      if (message.type === 'device-added') {
        if (trust.list().filter((known) => known.state === 'pending' && known.addedBy === link.deviceId).length >= pendingLimit) return;
        const removed = removedAt(target);
        const pairedAt = Math.min(message.at ?? 0, now());
        const again = removed !== null && pairedAt > removed;
        if (trust.learn(message.device, link.deviceId, again ? pairedAt : now(), again) !== null) options.log('device-learned', { device: target, by: link.deviceId });
      } else {
        const known = trust.get(target);
        const at = Math.min(message.at, now());
        if (known === null || ((known.state === 'trusted' || removedAt(target) !== null) && known.addedAt >= at)) return;
        removals.set(target, at);
        if (trust.setState(target, 'removed')) options.log('device-removed-by-peer', { device: target, by: link.deviceId });
        removals.delete(target);
      }
    }
  }

  const settingsWanted = (deviceId: string): string | null => {
    const device = trust.trusted(deviceId);
    return device === null || settingsSync === null ? null : settingsSync.wants(sharesOf(device));
  };

  const subscribe = (link: Outbound): void => {
    link.settings = settingsWanted(link.deviceId);
    write(link.ws, { type: 'subscribe', what: ['sessions', 'devices', ...(promptsWanted() ? ['prompts'] : []), ...(alertsWanted() ? ['alerts'] : []), ...(link.settings === null ? [] : ['settings'])], prompts: promptsWanted() ? (cursors.get(link.deviceId) ?? null) : null });
  };

  const resubscribe = (): void => {
    for (const link of outbound.values()) if (link.verified && link.settings !== settingsWanted(link.deviceId)) subscribe(link);
  };

  function dial(link: Outbound, called = false): void {
    link.timer = null;
    link.called = called;
    const device = trust.trusted(link.deviceId);
    if (link.stopped || device === null || device.origin === null || !linkOn()) return;
    const headers = options.devices.signer().headersFor(device.deviceId, 'GET', linkPath);
    link.nonce = headers[signedHeaders.nonce] ?? '';
    const url = new URL(linkPath, device.origin);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(url, { headers, maxPayload: messageLimit, handshakeTimeout: 15_000, perMessageDeflate: false, followRedirects: false });
    const flood = floodGuard(600, 40 * 1024 * 1024);
    link.ws = ws;
    link.dialAt = now();
    link.verified = false;
    link.alive = true;
    let refused: http.IncomingMessage | null = null;
    ws.on('unexpected-response', (_request, response) => {
      refused = response;
      ws.terminate();
    });
    ws.on('open', () => {
      options.devices.signer().answered(link.deviceId, link.nonce, 101, {});
      link.hello = greet(ws, null);
      subscribe(link);
      link.ping = setInterval(() => {
        if (!link.alive) return void ws.terminate();
        link.alive = false;
        ws.ping();
      }, waits.ping);
    });
    ws.on('pong', () => {
      link.alive = true;
    });
    ws.on('message', (data: RawData, binary: boolean) => {
      link.alive = true;
      if (link.ws !== ws || closed) return;
      const text = String(data);
      if (flood(text.length, now())) {
        options.log('device-link-flood', { device: link.deviceId, side: 'dialer' });
        return void ws.close(4008, 'Too many messages.');
      }
      if (binary) return;
      const message = readLink(text);
      if (message !== null) receive(link, ws, message);
    });
    ws.on('error', (error) => {
      if (closed) return;
      const status = refused?.statusCode ?? 0;
      if (status === 403 && trust.trusted(link.deviceId) !== null) {
        distrusts.add(link.deviceId);
        forget(link.deviceId);
      }
      if (status === 401) {
        options.devices.signer().answered(link.deviceId, link.nonce, status, refused?.headers ?? {});
        for (const listener of listeners) listener();
      }
      if (link.wait === waits.first) options.log('device-link-failed', { device: link.deviceId, error: refused === null ? error.message.slice(0, 200) : `The Device answered ${status}.` });
    });
    ws.on('close', () => {
      if (link.ws !== ws || closed) return;
      if (link.ping !== null) clearInterval(link.ping);
      link.ping = null;
      link.ws = null;
      const was = link.verified;
      link.verified = false;
      if (was) {
        trust.seen(link.deviceId, now());
        options.log('device-link-down', { device: link.deviceId });
        lost(link.deviceId);
      }
      if (link.stopped || closed) return;
      link.timer = setTimeout(() => dial(link), link.wait);
      link.wait = Math.min(link.wait * 2, waits.max);
    });
  }

  let ticked = now();
  const clockWatch = setInterval(() => {
    const passed = now() - ticked;
    ticked = now();
    if (passed >= 0 && passed <= waits.ping * 2 + 5_000) return;
    for (const link of outbound.values()) link.ws?.terminate();
    for (const link of inbound) link.ws.terminate();
  }, waits.ping).unref();

  function dialNow(deviceId: string): void {
    const link = outbound.get(deviceId);
    if (link === undefined || link.verified || (link.timer === null && (link.called || now() - link.dialAt < 1_000))) return;
    if (link.timer !== null) clearTimeout(link.timer);
    const old = link.ws;
    link.ws = null;
    if (link.ping !== null) clearInterval(link.ping);
    link.ping = null;
    old?.terminate();
    link.wait = waits.first;
    dial(link, true);
  }

  function stopDialer(link: Outbound): void {
    link.stopped = true;
    const shown = link.verified || graces.has(link.deviceId);
    drop(graces, link.deviceId);
    if (link.timer !== null) clearTimeout(link.timer);
    link.timer = null;
    const ws = link.ws;
    link.ws = null;
    if (link.ping !== null) clearInterval(link.ping);
    link.ping = null;
    outbound.delete(link.deviceId);
    ws?.close(1000, 'The Device link stopped.');
    link.verified = false;
    if (shown) {
      store.clearStates(link.deviceId);
      changed(link.deviceId);
    }
  }

  function refresh(): void {
    if (closed) return;
    const on = linkOn();
    for (const device of trust.list()) {
      const before = trustStates.get(device.deviceId);
      trustStates.set(device.deviceId, device.state);
      if (before === device.state) continue;
      if (device.state === 'removed') stampRemoval.run(removals.get(device.deviceId) ?? now(), device.deviceId);
      if (!on) continue;
      for (const link of inbound) {
        if (!link.active.has('devices') || link.deviceId === device.deviceId) continue;
        if (device.state === 'trusted') write(link.ws, addedMessage(device));
        if (device.state === 'removed') write(link.ws, removedMessage(device));
      }
    }
    for (const deviceId of store.devices()) if (trust.trusted(deviceId) === null) forget(deviceId);
    for (const link of [...inbound]) reconcile(link);
    const wanted = new Map(on ? trust.list().flatMap((device) => (device.state === 'trusted' && device.kind === 'pc' && device.origin !== null && device.deviceId !== ownId() ? [[device.deviceId, keyOf(device)] as const] : [])) : []);
    for (const link of [...outbound.values()]) if (wanted.get(link.deviceId) !== link.key) stopDialer(link);
    for (const [deviceId, key] of wanted) {
      if (outbound.has(deviceId)) continue;
      const link: Outbound = { deviceId, key, ws: null, nonce: '', verified: false, wait: waits.first, timer: null, ping: null, alive: true, dialAt: 0, called: false, stopped: false, hello: '', settings: null };
      outbound.set(deviceId, link);
      dial(link);
    }
    resubscribe();
  }

  const relist = (sessionId: string): void => {
    for (const link of inbound) {
      if (!link.live) continue;
      link.changed.add(sessionId);
      later(link);
    }
  };
  let lastMarks: Record<string, unknown> = options.marks.all().sessions;
  const waitsNow = new Set<string>();
  let wantedPrompts = promptsWanted();
  let wantedAlerts = alertsWanted();
  const alerts = alertsRoute({ reader, looks: options.looks, trust, shares: sharesOf, files: options.files, now });
  const unsubscribers = [
    options.files?.subscribe(() => {
      for (const listener of listeners) listener();
    }) ?? (() => {}),
    options.devices.routes.addUpgrade({ path: linkPath, proof: 'signed', upgrade }),
    options.devices.routes.add(alerts),
    options.devices.subscribe(refresh),
    options.sharedFolders?.subscribe(() => {
      for (const link of inbound) if (link.wanted.size > 0) reconcile(link);
    }) ?? (() => {}),
    options.settings.subscribe(() => {
      refresh();
      regreet();
      if (promptsWanted() === wantedPrompts && alertsWanted() === wantedAlerts) return;
      if (wantedPrompts && !promptsWanted()) {
        store.clearPrompts();
        cursors.clear();
      }
      wantedPrompts = promptsWanted();
      wantedAlerts = alertsWanted();
      for (const link of outbound.values()) if (link.verified) subscribe(link);
    }),
    options.sessions.subscribe((event) => {
      for (const link of inbound) {
        if (!link.live) continue;
        const sessionId = event.type === 'session-removed' ? event.sessionId : event.session.sessionId;
        if (event.type === 'session-removed') {
          link.removed.add(sessionId);
          link.changed.delete(sessionId);
        } else {
          link.changed.add(sessionId);
          link.removed.delete(sessionId);
        }
        later(link);
      }
    }),
    options.onRepos?.((repos) => {
      const live = [...inbound].filter((link) => link.live);
      if (live.length === 0) return;
      const changedIds = options.sessions.list().flatMap((session) => (session.project !== null && Object.hasOwn(repos, session.project.path) ? [session.sessionId] : []));
      for (const link of live) {
        for (const sessionId of changedIds) link.changed.add(sessionId);
        if (changedIds.length > 0) later(link);
      }
    }) ?? (() => {}),
    options.marks.subscribe((view) => {
      for (const sessionId of changedMarks(lastMarks, view.sessions)) relist(sessionId);
      lastMarks = view.sessions;
      for (const link of inbound) if (link.live) later(link);
    }),
    options.waiting?.subscribe((sessionId) => {
      if (waitsNow.has(sessionId) === options.waiting?.of(sessionId)) return;
      if (!waitsNow.delete(sessionId)) waitsNow.add(sessionId);
      for (const link of inbound) {
        if (!link.live) continue;
        link.touched.add(sessionId);
        later(link);
      }
    }) ?? (() => {}),
    options.states.subscribe((event) => {
      if (event.type !== 'session-state') return;
      if (event.state.state !== 'needs-you') waitStarts.delete(event.sessionId);
      else if (!waitStarts.has(event.sessionId)) waitStarts.set(event.sessionId, now());
      for (const link of inbound) {
        if (!link.live) continue;
        link.touched.add(event.sessionId);
        later(link);
      }
    }),
  ];
  refresh();

  return {
    attach(send, window) {
      const viewer = isRemoteWindow(window) ? (window.split(':')[1] ?? '') : null;
      const socket: ListSocket = { send, viewer, shown: new Set() };
      sockets.add(socket);
      for (const device of shownDevices()) sendTo(socket, device.deviceId);
      return () => sockets.delete(socket);
    },
    bind(messages) {
      const factsFor = (deviceId: string) => factsOf(deviceId);
      messages.setPeerFacts(factsFor);
      listeners.add(() => messages.setPeerFacts(factsFor));
    },
    online,
    count: (deviceId) => store.count(deviceId),
    follow(given) {
      switches = given;
      for (const source of [given.keepGoing, given.keepWarm, given.adminMode] as Array<Views<unknown>>) {
        let last: Record<string, unknown> = {};
        const take = (views: Record<string, unknown>): void => {
          for (const sessionId of changedMarks(last, views)) relist(sessionId);
          last = { ...views };
        };
        take(source.views());
        unsubscribers.push(source.subscribe(take));
      }
    },
    sync(given) {
      settingsSync = given;
      unsubscribers.push(
        given.subscribe(({ ids, from }) => {
          for (const link of inbound) {
            if (!link.active.has('settings') || link.deviceId === from) continue;
            if (ids === null) {
              sendSettings(link, null);
              continue;
            }
            for (const id of ids) link.settings.add(id);
            link.settingsFlush ??= setTimeout(() => {
              link.settingsFlush = null;
              sendSettings(link, link.settings);
              link.settings.clear();
            }, flushMs);
          }
        }),
      );
      for (const link of inbound) if (link.active.has('settings')) sendSettings(link, null);
      resubscribe();
    },
    agents: (deviceId) => agentGives.get(deviceId),
    admin: (deviceId) => adminGives.has(deviceId),
    network: (deviceId) => networks.get(deviceId) ?? null,
    sees: (deviceId, viewer) => trust.trusted(deviceId) !== null && allowedFor(deviceId, viewer),
    older: (deviceId) => olderPcs.has(deviceId),
    list: (deviceId) => ({ online: online(deviceId), sessions: store.sessions(deviceId), states: online(deviceId) ? store.states(deviceId) : {} }),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    subscribeAlerts(listener) {
      alertListeners.add(listener);
      return () => alertListeners.delete(listener);
    },
    subscribeAlertEnds(listener) {
      endListeners.add(listener);
      return () => endListeners.delete(listener);
    },
    prompts() {
      if (!promptsWanted()) return [];
      const trusted = new Set(trust.list().flatMap((device) => (device.state === 'trusted' ? [device.deviceId] : [])));
      return store.prompts().filter((prompt) => trusted.has(prompt.deviceId));
    },
    projects: () => shownDevices().flatMap((device) => projectsOf(store.sessions(device.deviceId)).map((project) => ({ ...project, device: device.deviceId }))),
    close() {
      closed = true;
      for (const unsubscribe of unsubscribers) unsubscribe();
      clearInterval(clockWatch);
      alerts.endAll();
      for (const link of [...outbound.values()]) stopDialer(link);
      for (const link of [...inbound]) {
        for (const stream of [...link.active]) stopStream(link, stream, false);
        if (link.flush !== null) clearTimeout(link.flush);
        link.ws.close(1001, 'The engine server stops.');
      }
      inbound.clear();
      for (const timers of [flushes, slowFlushes, stateFlushes, graces]) {
        for (const timer of timers.values()) clearTimeout(timer);
        timers.clear();
      }
      listeners.clear();
      wss.close();
    },
  };
}
