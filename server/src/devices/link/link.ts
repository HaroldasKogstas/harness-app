import type http from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import type { PeerAlert, SessionList, SessionStates } from '@harness/extension-api';
import type { ServerMessage } from '@harness/protocol';
import { isRemoteWindow, sharesFor, type DeviceCard, type PeerSession, type ShareSet } from '@harness/protocol/devices';
import type { Log } from '@harness/protocol/log';
import type { PeerProject } from '@harness/protocol/project-join';
import { projectsOf } from '@harness/protocol/project-join';
import type { SessionState } from '@harness/protocol/sessions';
import type { Settings } from '@harness/protocol/settings';
import type { Marks } from '../../marks.ts';
import type { Devices } from '../devices.ts';
import { refuseUpgrade } from '../listener.ts';
import type { DeviceMessages } from '../messages.ts';
import { signedHeaders } from '../signed.ts';
import type { Device } from '../trust.ts';
import { chunked, floodGuard, linkPath, linkProofOk, linkProofText, linkVersion, messageLimit, newestFirst, peerSessionOf, promptChunk, readLink, sessionChunk, sessionLimit, streams, streamShares, type HelloDevice, type LinkMessage, type Stream } from './messages.ts';
import { alertReader, alertsRoute } from './alerts.ts';
import type { PhoneWaits } from '../files/files.ts';
import { createPromptSource, type PromptChange } from './prompts.ts';
import { openPeerStore, type PeerPrompt } from './store.ts';

export type PeerLinkOptions = {
  devices: Pick<Devices, 'routes' | 'trust' | 'identity' | 'signer' | 'summary' | 'link' | 'subscribe'>;
  db: DatabaseSync;
  settings: { current(): Settings; subscribe(listener: () => void): () => void };
  sessions: Pick<SessionList, 'list' | 'get' | 'subscribe'>;
  states: Pick<SessionStates, 'all' | 'state' | 'subscribe'>;
  marks: Pick<Marks, 'all'>;
  files?: PhoneWaits;
  ready?: Promise<unknown>;
  version: string | null;
  build: number | null;
  log: Log;
  projectName?: (deviceId: string, project: string) => string | null;
  onRepos?: (listener: (repos: Record<string, string | null>) => void) => () => void;
  now?: () => number;
  waits?: { first: number; max: number };
  pollMs?: number;
  flushMs?: number;
};

export type PeerLink = {
  attach(send: (message: ServerMessage) => void, window: string): () => void;
  bind(messages: Pick<DeviceMessages, 'setPeerFacts'>): void;
  online(deviceId: string): boolean;
  count(deviceId: string): number;
  subscribe(listener: () => void): () => void;
  subscribeAlerts(listener: (alert: PeerAlert) => void): () => void;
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
  changed: Set<string>;
  removed: Set<string>;
  touched: Set<string>;
  viewers: string;
  gives: boolean | null;
  proof: string;
  hello: string;
};

type Outbound = { deviceId: string; key: string; ws: WebSocket | null; nonce: string; verified: boolean; wait: number; timer: NodeJS.Timeout | null; ping: NodeJS.Timeout | null; alive: boolean; stopped: boolean; hello: string };

type Unit = { sessionId: string; session: PeerSession | null; state: SessionState | null };

const inboundPayload = 64 * 1024;

const pingMs = 30_000;

const listMs = 10_000;

const pendingLimit = 20;

const bytesOf = (value: unknown): number => Buffer.byteLength(JSON.stringify(value));

export function openPeerLink(options: PeerLinkOptions): PeerLink {
  const now = options.now ?? Date.now;
  const waits = options.waits ?? { first: 5_000, max: 60_000 };
  const pollMs = options.pollMs ?? 1_500;
  const flushMs = options.flushMs ?? 500;
  const { trust } = options.devices;
  const store = openPeerStore(options.db);
  const source = createPromptSource(options.db, (sessionId) => options.sessions.get(sessionId)?.project?.path ?? null);
  const unimportant = (sessionId: string): boolean => {
    const marks = options.marks.all();
    const project = options.sessions.get(sessionId)?.project?.path;
    return marks.sessions[sessionId]?.unimportant === true || (project !== undefined && marks.projects[project]?.unimportant === true);
  };
  const reader = alertReader(options.db, (sessionId) => options.sessions.get(sessionId)?.name ?? null, unimportant);
  const alertListeners = new Set<(alert: PeerAlert) => void>();
  const ready = Promise.resolve(options.ready).catch(() => undefined);
  const wss = new WebSocketServer({ noServer: true, maxPayload: inboundPayload, perMessageDeflate: false });
  const inbound = new Set<Inbound>();
  const outbound = new Map<string, Outbound>();
  const cursors = new Map<string, number>();
  const viewers = new Map<string, Set<string>>();
  const sockets = new Set<{ send: (message: ServerMessage) => void; viewer: string | null }>();
  const flushes = new Map<string, NodeJS.Timeout>();
  const slowFlushes = new Map<string, NodeJS.Timeout>();
  const stateFlushes = new Map<string, NodeJS.Timeout>();
  const pendingStates = new Map<string, { states: Set<string>; activity: Map<string, number> }>();
  const lastList = new Map<string, number>();
  const listeners = new Set<() => void>();
  const facts = new Map<string, string>();
  const trustStates = new Map(trust.list().map((device) => [device.deviceId, device.state]));
  const removals = new Map<string, number>();
  const distrusts = new Set<string>();
  const uncontrolled = new Set<string>();
  const stampRemoval = options.db.prepare('UPDATE devices SET removed_at = ? WHERE device_id = ?');
  const removalRow = options.db.prepare('SELECT removed_at FROM devices WHERE device_id = ?');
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
  const removedMessage = (device: Device) => {
    const at = removalRow.get(device.deviceId)?.removed_at;
    return { type: 'device-removed', deviceId: device.deviceId, at: typeof at === 'number' ? at : device.addedAt };
  };
  const helloOf = (): HelloDevice => {
    const own = options.devices.summary();
    return { name: own.name, icon: own.icon, color: own.color, kind: 'pc' };
  };
  const greet = (ws: WebSocket | null, proof: string | null): string => {
    const device = helloOf();
    write(ws, { type: 'hello', v: linkVersion, version: options.version, build: options.build, device, ...(proof === null ? {} : { proof }) });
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
  const online = (deviceId: string): boolean => outbound.get(deviceId)?.verified === true || [...inbound].some((link) => link.deviceId === deviceId);
  const shownDevices = (): Device[] => trust.list().filter((device) => device.state === 'trusted' && device.kind === 'pc');
  const sharingOf = (deviceId: string) => {
    const files = options.files?.sharing(deviceId) ?? null;
    return files === null ? {} : { files };
  };
  const factsOf = (deviceId: string) => (trust.get(deviceId)?.kind === 'pc' ? { online: online(deviceId), sessions: store.count(deviceId), ...(distrusts.has(deviceId) ? { trustsThis: false } : {}), ...(uncontrolled.has(deviceId) ? { controls: false } : {}) } : sharingOf(deviceId));

  const allowedFor = (deviceId: string, viewer: string | null): boolean => viewer === null || (viewer !== deviceId && (viewers.get(deviceId)?.has(viewer) ?? false));

  const messageFor = (deviceId: string, viewer: string | null): ServerMessage => {
    const allowed = allowedFor(deviceId, viewer);
    const up = online(deviceId);
    return { type: 'peer-sessions', device: deviceId, online: up, sessions: allowed ? store.sessions(deviceId) : [], states: allowed && up ? store.states(deviceId) : {} };
  };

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

  const sendList = (deviceId: string): void => {
    for (const timers of [flushes, slowFlushes, stateFlushes]) drop(timers, deviceId);
    pendingStates.delete(deviceId);
    lastList.set(deviceId, now());
    for (const socket of sockets) socket.send(messageFor(deviceId, socket.viewer));
  };

  const sendStates = (deviceId: string): void => {
    const pending = pendingStates.get(deviceId);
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

  const changed = (deviceId: string): void => {
    if (closed) return;
    const next = JSON.stringify(factsOf(deviceId));
    if (facts.get(deviceId) !== next) {
      facts.set(deviceId, next);
      for (const listener of listeners) listener();
    }
    once(flushes, deviceId, flushMs, () => sendList(deviceId));
  };

  const touched = (deviceId: string, states: readonly string[], activity: ReadonlyMap<string, number>, other: boolean): void => {
    if (closed) return;
    if (other) once(slowFlushes, deviceId, Math.max(flushMs, (lastList.get(deviceId) ?? 0) + listMs - now()), () => sendList(deviceId));
    if (states.length === 0 && activity.size === 0) return;
    const pending = pendingStates.get(deviceId) ?? { states: new Set<string>(), activity: new Map<string, number>() };
    for (const sessionId of states) pending.states.add(sessionId);
    for (const [sessionId, at] of activity) pending.activity.set(sessionId, at);
    pendingStates.set(deviceId, pending);
    once(stateFlushes, deviceId, flushMs, () => sendStates(deviceId));
  };

  const putSessions = (deviceId: string, message: Extract<LinkMessage, { type: 'sessions' }>): void => {
    let list = message.full || message.removed.some((sessionId) => store.session(deviceId, sessionId) !== undefined);
    let other = false;
    const activity = new Map<string, number>();
    for (const session of message.sessions) {
      const known = store.session(deviceId, session.sessionId);
      if (known === undefined || known.name !== session.name || known.folder !== session.folder || known.project.path !== session.project.path || known.project.name !== session.project.name || known.project.repo !== session.project.repo || known.project.gone !== session.project.gone) list = true;
      else if (known.lastActivity !== session.lastActivity || known.length !== session.length || known.created !== session.created || known.origin !== session.origin) {
        other = true;
        if (session.lastActivity !== null && session.lastActivity !== known.lastActivity) activity.set(session.sessionId, session.lastActivity);
      }
    }
    store.putSessions(deviceId, message, now());
    if (list) changed(deviceId);
    else touched(deviceId, Object.keys(message.states), activity, other);
  };

  const forget = (deviceId: string): void => {
    uncontrolled.delete(deviceId);
    store.clearSessions(deviceId);
    store.clearPrompts(deviceId);
    viewers.delete(deviceId);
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
    const control = sharesOf(device).control;
    if (control === link.gives) return;
    link.gives = control;
    write(link.ws, { type: 'gives', control });
  }

  function sendSessions(link: Inbound, full: boolean, units: Unit[], removed: string[]): void {
    const chunks = chunked(units, sessionChunk, (unit) => bytesOf(unit.session) + bytesOf(unit.state) + unit.sessionId.length + 8);
    chunks.forEach((chunk, index) => {
      const states: Record<string, SessionState> = {};
      for (const unit of chunk) if (unit.state !== null) states[unit.sessionId] = unit.state;
      write(link.ws, { type: 'sessions', full: full && index === 0, sessions: chunk.flatMap((unit) => unit.session ?? []), removed: index === 0 ? removed : [], states });
    });
  }

  function sendPrompts(link: Inbound, change: PromptChange, full: boolean): void {
    const chunks = chunked(change.entries, promptChunk, bytesOf);
    chunks.forEach((entries, index) => {
      const more = index < chunks.length - 1;
      write(link.ws, { type: 'prompts', full: full && index === 0, entries, removed: more ? [] : change.removed, cursor: change.cursor, more });
    });
  }

  function startStream(link: Inbound, stream: Stream): void {
    link.active.add(stream);
    link.stopped.delete(stream);
    if (stream === 'sessions') {
      void ready.then(() => {
        if (!link.active.has('sessions') || link.live || link.ws.readyState !== WebSocket.OPEN) return;
        const all = options.states.all();
        const units = options.sessions
          .list()
          .flatMap((session) => peerSessionOf(session) ?? [])
          .sort(newestFirst)
          .slice(0, sessionLimit)
          .map((session) => ({ sessionId: session.sessionId, session, state: all[session.sessionId] ?? null }));
        link.live = true;
        sendSessions(link, true, units, []);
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
    } else if (stream === 'alerts') {
      link.alertCursor = reader.newest();
      link.alertPoll = setInterval(() => {
        if (!link.active.has('alerts') || link.alertCursor === null) return;
        const found = reader.since(link.alertCursor);
        link.alertCursor = found.cursor;
        for (const alert of found.alerts) {
          const project = alert.sessionId === null ? null : (options.sessions.get(alert.sessionId)?.project?.name ?? null);
          write(link.ws, { type: 'alert', ...alert, name: alert.name.slice(0, 500), project: project?.slice(0, 300) ?? null, seen: alert.sessionId !== null && options.states.state(alert.sessionId).viewing === true });
        }
      }, pollMs);
    } else {
      for (const device of trust.list()) {
        if (device.deviceId === link.deviceId) continue;
        if (device.state === 'trusted') write(link.ws, { type: 'device-added', device: cardOf(device) });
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
    if (!linkOn()) return void link.ws.close(1001, 'The device link is off.');
    const shares = sharesOf(device);
    sendGives(link, device);
    for (const stream of streams) {
      const allowed = shares[streamShares[stream]];
      if (link.wanted.has(stream) && allowed && !link.active.has(stream)) startStream(link, stream);
      else if (link.active.has(stream) && (!allowed || !link.wanted.has(stream))) stopStream(link, stream, !allowed);
      else if (link.wanted.has(stream) && !allowed) stopStream(link, stream, true);
    }
    if (link.live) sendViewers(link);
  }

  function flushSessions(link: Inbound): void {
    link.flush = null;
    if (!link.live) return;
    const units: Unit[] = [];
    for (const sessionId of new Set([...link.changed, ...link.touched])) {
      const listed = options.sessions.get(sessionId);
      if (listed === undefined) continue;
      units.push({ sessionId, session: link.changed.has(sessionId) ? peerSessionOf(listed) : null, state: options.states.state(sessionId) });
    }
    const removed = [...link.removed];
    link.changed.clear();
    link.removed.clear();
    link.touched.clear();
    sendSessions(link, false, units, removed);
  }

  const later = (link: Inbound): void => {
    if (link.flush === null) link.flush = setTimeout(() => flushSessions(link), flushMs);
  };

  function serve(ws: WebSocket, device: Device, nonce: string): void {
    const deviceId = device.deviceId;
    for (const other of inbound) if (other.deviceId === deviceId) other.ws.close(4000, 'A newer link of this device replaced it.');
    const proof = options.devices.identity().sign(linkProofText(nonce, deviceId, ownId()));
    const link: Inbound = { deviceId, key: keyOf(device), ws, wanted: new Set(), active: new Set(), stopped: new Set(), live: false, cursor: null, poll: null, alertCursor: null, alertPoll: null, flush: null, changed: new Set(), removed: new Set(), touched: new Set(), viewers: '', gives: null, proof, hello: '' };
    const flood = floodGuard(100, 512 * 1024);
    inbound.add(link);
    distrusts.delete(deviceId);
    changed(deviceId);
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
      if (link.active.has('prompts')) stopStream(link, 'prompts', false);
      link.wanted = new Set(message.what);
      link.cursor = message.prompts;
      reconcile(link);
    });
    ws.on('close', () => {
      inbound.delete(link);
      for (const stream of [...link.active]) stopStream(link, stream, false);
      if (link.flush !== null) clearTimeout(link.flush);
      changed(deviceId);
    });
    ws.on('error', () => {});
  }

  function upgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer, context: { device: Device }): void {
    const nonce = req.headers[signedHeaders.nonce];
    if (!linkOn() || context.device.kind !== 'pc' || typeof nonce !== 'string') return refuseUpgrade(socket, 403);
    wss.handleUpgrade(req, socket, head, (ws) => serve(ws, context.device, nonce));
  }

  function receive(link: Outbound, ws: WebSocket, message: LinkMessage): void {
    const device = trust.trusted(link.deviceId);
    if (device === null) return void ws.close(4003, 'The device is not trusted.');
    if (!link.verified || message.type === 'hello') {
      if (message.type !== 'hello' || message.proof === undefined || !linkProofOk(device.publicKey, linkProofText(link.nonce, ownId(), device.deviceId), message.proof)) {
        options.log('device-link-refused', { device: link.deviceId, reason: 'no proof of the device key' });
        return void ws.close(4003, 'The device did not prove its key.');
      }
      if (message.v !== linkVersion) {
        options.log('device-link-refused', { device: link.deviceId, reason: `link version ${message.v}` });
        return void ws.close(4000, 'The device link versions differ.');
      }
      if (link.verified) return void trust.seen(link.deviceId, now(), { version: message.version, ...lookOf(message.device) });
      link.verified = true;
      link.wait = waits.first;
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
      viewers.set(link.deviceId, new Set(message.devices));
      changed(link.deviceId);
    } else if (message.type === 'gives') {
      if (message.control) uncontrolled.delete(link.deviceId);
      else uncontrolled.add(link.deviceId);
      changed(link.deviceId);
    } else if (message.type === 'stop') {
      if (message.what === 'sessions') {
        store.clearSessions(link.deviceId);
        viewers.delete(link.deviceId);
        changed(link.deviceId);
      }
      if (message.what === 'prompts') {
        store.clearPrompts(link.deviceId);
        cursors.delete(link.deviceId);
      }
    } else if (message.type === 'alert') {
      if (!alertsWanted()) return;
      const { type: _type, ...alert } = message;
      const folder = alert.sessionId === null ? undefined : store.session(link.deviceId, alert.sessionId)?.project.path;
      const project = (folder === undefined ? null : options.projectName?.(link.deviceId, folder)) ?? alert.project;
      for (const listener of alertListeners) listener({ ...alert, project, device: link.deviceId, deviceName: device.name });
    } else if ((message.type === 'device-added' || message.type === 'device-removed') && sharesOf(device).devices) {
      const target = message.type === 'device-added' ? message.device.deviceId : message.deviceId;
      if (target === ownId() || target === link.deviceId) return;
      if (message.type === 'device-added') {
        if (trust.list().filter((known) => known.state === 'pending' && known.addedBy === link.deviceId).length >= pendingLimit) return;
        if (trust.learn(message.device, link.deviceId, now()) !== null) options.log('device-learned', { device: target, by: link.deviceId });
      } else {
        const known = trust.get(target);
        const at = Math.min(message.at, now());
        if (known === null || (known.state === 'trusted' && known.addedAt >= at)) return;
        removals.set(target, at);
        if (trust.setState(target, 'removed')) options.log('device-removed-by-peer', { device: target, by: link.deviceId });
        removals.delete(target);
      }
    }
  }

  const subscription = (deviceId: string) => ({ type: 'subscribe', what: ['sessions', 'devices', ...(promptsWanted() ? ['prompts'] : []), ...(alertsWanted() ? ['alerts'] : [])], prompts: promptsWanted() ? (cursors.get(deviceId) ?? null) : null });

  function dial(link: Outbound): void {
    link.timer = null;
    const device = trust.trusted(link.deviceId);
    if (link.stopped || device === null || device.origin === null || !linkOn()) return;
    const headers = options.devices.signer().headersFor(device.deviceId, 'GET', linkPath);
    link.nonce = headers[signedHeaders.nonce] ?? '';
    const url = new URL(linkPath, device.origin);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(url, { headers, maxPayload: messageLimit, handshakeTimeout: 15_000, perMessageDeflate: false, followRedirects: false });
    const flood = floodGuard(600, 40 * 1024 * 1024);
    link.ws = ws;
    link.verified = false;
    link.alive = true;
    ws.on('open', () => {
      link.hello = greet(ws, null);
      write(ws, subscription(link.deviceId));
      link.ping = setInterval(() => {
        if (!link.alive) return void ws.terminate();
        link.alive = false;
        ws.ping();
      }, pingMs);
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
      if (/Unexpected server response: 403\b/.test(error.message) && trust.trusted(link.deviceId) !== null) {
        distrusts.add(link.deviceId);
        forget(link.deviceId);
      }
      if (link.wait === waits.first) options.log('device-link-failed', { device: link.deviceId, error: error.message.slice(0, 200) });
    });
    ws.on('close', () => {
      if (link.ping !== null) clearInterval(link.ping);
      link.ping = null;
      if (link.ws !== ws || closed) return;
      link.ws = null;
      const was = link.verified;
      link.verified = false;
      store.clearStates(link.deviceId);
      if (was) {
        trust.seen(link.deviceId, now());
        options.log('device-link-down', { device: link.deviceId });
        changed(link.deviceId);
      }
      if (link.stopped || closed) return;
      link.timer = setTimeout(() => dial(link), link.wait);
      link.wait = Math.min(link.wait * 2, waits.max);
    });
  }

  function stopDialer(link: Outbound): void {
    link.stopped = true;
    if (link.timer !== null) clearTimeout(link.timer);
    link.timer = null;
    const ws = link.ws;
    link.ws = null;
    if (link.ping !== null) clearInterval(link.ping);
    link.ping = null;
    outbound.delete(link.deviceId);
    ws?.close(1000, 'The device link stopped.');
    if (link.verified) {
      link.verified = false;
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
        if (device.state === 'trusted') write(link.ws, { type: 'device-added', device: cardOf(device) });
        if (device.state === 'removed') write(link.ws, removedMessage(device));
      }
    }
    for (const deviceId of new Set([...store.devices(), ...viewers.keys()])) if (trust.trusted(deviceId) === null) forget(deviceId);
    for (const link of [...inbound]) reconcile(link);
    const wanted = new Map(on ? trust.list().flatMap((device) => (device.state === 'trusted' && device.kind === 'pc' && device.origin !== null && device.deviceId !== ownId() ? [[device.deviceId, keyOf(device)] as const] : [])) : []);
    for (const link of [...outbound.values()]) if (wanted.get(link.deviceId) !== link.key) stopDialer(link);
    for (const [deviceId, key] of wanted) {
      if (outbound.has(deviceId)) continue;
      const link: Outbound = { deviceId, key, ws: null, nonce: '', verified: false, wait: waits.first, timer: null, ping: null, alive: true, stopped: false, hello: '' };
      outbound.set(deviceId, link);
      dial(link);
    }
  }

  let wantedPrompts = promptsWanted();
  let wantedAlerts = alertsWanted();
  const alerts = alertsRoute({ reader, trust, shares: sharesOf, files: options.files, now });
  const unsubscribers = [
    options.files?.subscribe(() => {
      for (const listener of listeners) listener();
    }) ?? (() => {}),
    options.devices.routes.addUpgrade({ path: linkPath, proof: 'signed', upgrade }),
    options.devices.routes.add(alerts),
    options.devices.subscribe(refresh),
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
      for (const link of outbound.values()) if (link.verified) write(link.ws, subscription(link.deviceId));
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
    options.states.subscribe((event) => {
      if (event.type !== 'session-state') return;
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
      const socket = { send, viewer };
      sockets.add(socket);
      for (const device of shownDevices()) send(messageFor(device.deviceId, viewer));
      return () => sockets.delete(socket);
    },
    bind(messages) {
      const factsFor = (deviceId: string) => factsOf(deviceId);
      messages.setPeerFacts(factsFor);
      listeners.add(() => messages.setPeerFacts(factsFor));
    },
    online,
    count: (deviceId) => store.count(deviceId),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    subscribeAlerts(listener) {
      alertListeners.add(listener);
      return () => alertListeners.delete(listener);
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
      alerts.endAll();
      for (const link of [...outbound.values()]) stopDialer(link);
      for (const link of [...inbound]) {
        for (const stream of [...link.active]) stopStream(link, stream, false);
        if (link.flush !== null) clearTimeout(link.flush);
        link.ws.close(1001, 'The engine server stops.');
      }
      inbound.clear();
      for (const timers of [flushes, slowFlushes, stateFlushes]) {
        for (const timer of timers.values()) clearTimeout(timer);
        timers.clear();
      }
      listeners.clear();
      wss.close();
    },
  };
}
