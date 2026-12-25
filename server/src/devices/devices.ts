import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { DeviceCard, deviceColor, DeviceHello, DeviceName, devicePublicPort, remoteWindowId, type DeviceLook, type DeviceSummary, type LinkView } from '@harness/protocol/devices';
import type { Log } from '@harness/protocol/log';
import { channelPrefix } from '@harness/protocol/peer-channel';
import type { Settings } from '@harness/protocol/settings';
import { loadIdentity, type Identity } from './identity.ts';
import { createDeviceRoutes, sendJson, startDeviceListener, type DeviceListener, type DeviceRoutes, type ListenerAddress } from './listener.ts';
import { createPairing, limitedText, type Pairing } from './pairing.ts';
import { pcsRoute } from './pcs.ts';
import { servePhone } from './phone.ts';
import type { RemoteSocket } from './gate.ts';
import { createPresence, keptAlive } from './presence.ts';
import { openRemoteSessions, type RemoteSession, type RemoteSessions } from './remote.ts';
import { createSigner, type Signer } from './signed.ts';
import type { Tailscale, TailnetStatus } from './tailscale.ts';
import { openTrustStore, type TrustStore } from './trust.ts';

export type DevicesOptions = {
  dataDir: string;
  claudeFolder?: string;
  home?: string;
  db: DatabaseSync;
  settings: { current(): Settings; subscribe(listener: () => void): () => void };
  tailscale: Tailscale;
  hostName: string;
  log: Log;
  now?: () => number;
  protect?: (file: string) => void;
};

export type Devices = {
  routes: DeviceRoutes;
  trust: TrustStore;
  pairing: Pairing;
  remote: RemoteSessions;
  remoteSocket(session: RemoteSession, name: string): RemoteSocket;
  name(): string;
  look(): { deviceId: string; look: DeviceLook } | null;
  summary(): DeviceSummary;
  frameOrigins(): string[];
  places(): { dataDir: string; claudeFolder: string; home: string };
  identity(): Identity;
  signer(): Signer;
  card(): DeviceCard;
  link(): LinkView;
  online(deviceId: string): boolean;
  port(): number | null;
  origin(): string | null;
  tailnet(fresh?: boolean): Promise<TailnetStatus>;
  setEnabled(on: boolean): Promise<void>;
  subscribe(listener: () => void): () => void;
  close(): Promise<void>;
};

const statusMs = 10_000;

export const warmMs = 120_000;

const linkWaitMs = 12_000;

export function linkStarted(devices: Pick<Devices, 'link' | 'subscribe'>, ms = linkWaitMs): Promise<void> {
  if (devices.link().state !== 'starting') return Promise.resolve();
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      unsubscribe();
      resolve();
    };
    const timer = setTimeout(done, ms);
    timer.unref();
    const unsubscribe = devices.subscribe(() => (devices.link().state === 'starting' ? undefined : done()));
  });
}

const warmStepMs = 3_000;

export const warmNote = 'Tailscale gets the certificate of this PC. The first time can take a minute.';

const jsonOf = (body: Buffer): unknown => {
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    return undefined;
  }
};

export function openDevices(options: DevicesOptions): Devices {
  const now = options.now ?? Date.now;
  const looks = () => options.settings.current().deviceLooks;
  const trust = openTrustStore(options.db, looks);
  const routes = createDeviceRoutes();
  const listeners = new Set<() => void>();
  let identity: Identity | null = null;
  let signer: Signer | null = null;
  let listener: DeviceListener | null = null;
  let state: LinkView['state'] = 'off';
  let error: string | null = null;
  let note: string | null = null;
  let generation = 0;
  let publicOrigin: string | null = null;
  let owner: string | null = null;
  let status: { at: number; value: Promise<TailnetStatus> } | null = null;
  let turn: Promise<void> = Promise.resolve();
  const changed = () => {
    for (const listen of listeners) listen();
  };
  const ownIdentity = (): Identity => (identity ??= loadIdentity(options.dataDir, options.protect));
  const presence = createPresence({ seen: (deviceId, at) => trust.seen(deviceId, at), now });
  const ownSigner = (): Signer => (signer ??= createSigner({ identity: ownIdentity(), trust, now }));
  const watchedSigner = (): Signer => ({
    ...ownSigner(),
    verifySigned(request, body) {
      const verified = ownSigner().verifySigned(request, body);
      if (verified.ok) presence.used(verified.device.deviceId);
      return verified;
    },
  });
  const settings = () => options.settings.current().devices;
  const ownLook = () => (Object.keys(looks()).length === 0 ? undefined : looks()[ownIdentity().deviceId]);
  const ownName = (): string => ownLook()?.name ?? settings().name ?? (DeviceName.safeParse(options.hostName).success ? options.hostName.trim() : 'PC');
  const card = (): DeviceCard => {
    const own = ownIdentity();
    return DeviceCard.parse({ deviceId: own.deviceId, name: ownName(), kind: 'pc', icon: ownLook()?.icon ?? settings().icon, publicKey: own.publicKey, origin: publicOrigin });
  };
  const pairing = createPairing({ self: card, trust, now, paired: (device) => options.log('device-paired', { device: device.deviceId, kind: device.kind }) });
  const summary = (): DeviceSummary => {
    const own = card();
    return { deviceId: own.deviceId, name: own.name, icon: own.icon, color: (ownLook() ?? settings()).color ?? deviceColor(own.deviceId), kind: own.kind };
  };
  const remote = openRemoteSessions({ db: options.db, trust, settings, on: () => listener !== null, publicHost: () => (publicOrigin?.startsWith('https://') === true ? new URL(publicOrigin).host : null), now });
  pairing.subscribe(changed);
  presence.subscribe(changed);
  trust.subscribe(() => {
    remote.check();
    changed();
  });
  const tailnet = (fresh = false): Promise<TailnetStatus> => {
    if (fresh || status === null || status.at + statusMs <= now()) {
      const value = options.tailscale.status();
      status = { at: now(), value };
      void value.then((found) => {
        if (found.owner !== null) owner = found.owner;
      }, () => {});
    }
    return status.value;
  };
  const address = (): ListenerAddress => {
    if (publicOrigin === null || publicOrigin.startsWith('http://')) return { hosts: [], origins: [], owner };
    return { hosts: [new URL(publicOrigin).host], origins: [publicOrigin], owner };
  };
  routes.add({ path: '/device/hello', methods: ['GET'], proof: 'none', handle: (_req, res) => sendJson(res, 200, pairing.hello()) });
  routes.add({
    path: '/device/pair/start',
    methods: ['POST'],
    proof: 'none',
    handle: (_req, res, context) => {
      const answer = pairing.start(jsonOf(context.body));
      sendJson(res, answer.status, answer.body);
    },
  });
  routes.add({
    path: '/device/ticket',
    methods: ['POST'],
    proof: 'signed',
    handle: (_req, res, context) => {
      const answer = context.device === null ? { status: 401, body: { error: 'The request has no signature.' } } : remote.ticket(context.device, jsonOf(context.body));
      sendJson(res, answer.status, answer.body);
    },
  });
  routes.add(pcsRoute({ trust, settings, identity: ownIdentity }));
  routes.add({ path: '/device/enter', methods: ['GET'], proof: 'none', handle: (req, res) => remote.enter(req, res) });
  routes.add({ path: '/phone', prefix: true, methods: ['GET', 'HEAD'], proof: 'none', handle: (req, res) => servePhone(req, res, options.dataDir) });
  routes.add({
    path: '/device/pair/finish',
    methods: ['POST'],
    proof: 'none',
    handle: (_req, res, context) => {
      const answer = pairing.finish(jsonOf(context.body));
      sendJson(res, answer.status, answer.body);
    },
  });

  async function start(): Promise<void> {
    if (listener !== null) return;
    state = 'starting';
    error = null;
    changed();
    try {
      ownIdentity();
    } catch (fault) {
      state = 'error';
      error = fault instanceof Error ? fault.message : String(fault);
      changed();
      return;
    }
    const port = options.settings.current().devicePort;
    const found = await tailnet(true);
    owner = found.owner;
    publicOrigin = options.tailscale.origin(found, port);
    if (publicOrigin === null) {
      state = 'error';
      error = found.problem === 'not-installed' ? 'Tailscale is not installed.' : found.problem === 'no-https' ? 'HTTPS is not enabled in the tailnet.' : found.problem === 'logged-out' ? 'Tailscale is logged out.' : 'Tailscale does not run.';
      changed();
      return;
    }
    try {
      listener = await startDeviceListener({ port, routes, signer: watchedSigner(), address, log: options.log, now });
      publicOrigin = options.tailscale.origin(found, listener.port);
    } catch (fault) {
      state = 'error';
      error = `The device listener cannot use port ${port}: ${fault instanceof Error ? fault.message : String(fault)}`;
      changed();
      return;
    }
    const served = await options.tailscale.serve(listener.port);
    if (served !== null) {
      await listener.close();
      listener = null;
      state = 'error';
      error = `tailscale serve failed: ${served}`;
      changed();
      return;
    }
    const mine = ++generation;
    const started = Date.now();
    note = warmNote;
    changed();
    void warm(publicOrigin, mine).then((reached) => {
      if (generation !== mine || listener === null) return;
      state = 'on';
      note = null;
      if (!reached) options.log('device-warm-timeout', { ms: Date.now() - started });
      options.log('device-link-on', { port: listener.port, public: devicePublicPort, fake: options.tailscale.fake, warmMs: Date.now() - started });
      changed();
    });
  }

  async function helloOk(origin: string): Promise<boolean> {
    try {
      const answer = await fetch(`${origin}/device/hello`, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
      const hello = DeviceHello.safeParse(JSON.parse((await limitedText(answer, 4096)) ?? ''));
      return answer.status === 200 && hello.success && hello.data.deviceId === ownIdentity().deviceId;
    } catch {
      return false;
    }
  }

  async function warm(origin: string | null, mine: number): Promise<boolean> {
    const end = Date.now() + warmMs;
    while (origin !== null && generation === mine && Date.now() < end) {
      if (await helloOk(origin)) return true;
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, Math.min(warmStepMs, end - Date.now()))));
    }
    return false;
  }

  async function stop(): Promise<void> {
    const running = listener;
    generation++;
    listener = null;
    note = null;
    state = 'off';
    changed();
    remote.endAll();
    const unserved = await options.tailscale.unserve(running?.port ?? options.settings.current().devicePort);
    if (unserved.error !== null) options.log('device-unserve-failed', { error: unserved.error });
    await running?.close();
    pairing.cancel();
    state = 'off';
    error = unserved.error === null ? null : `tailscale serve could not stop: ${unserved.error}`;
    options.log('device-link-off', {});
    changed();
  }

  const follow = (on: boolean): Promise<void> => {
    turn = turn.then(() => (on ? start() : listener !== null || state !== 'off' ? stop() : undefined)).catch((fault: unknown) => options.log('device-link-failed', { error: String(fault) }));
    return turn;
  };
  let wanted = settings().enabled;
  let shownLooks = JSON.stringify(looks());
  const unsubscribe = options.settings.subscribe(() => {
    remote.check();
    const nextLooks = JSON.stringify(looks());
    if (nextLooks !== shownLooks) {
      shownLooks = nextLooks;
      trust.looksChanged();
    }
    if (settings().enabled === wanted) return;
    wanted = settings().enabled;
    void follow(wanted);
  });
  if (wanted) void follow(true);
  else if (!options.tailscale.fake) {
    turn = turn
      .then(async () => {
        const port = options.settings.current().devicePort;
        const unserved = await options.tailscale.unserve(port);
        if (unserved.removed) options.log('device-stale-serve-removed', { port });
        if (unserved.error !== null) options.log('device-unserve-failed', { error: unserved.error });
      })
      .catch((fault: unknown) => options.log('device-unserve-failed', { error: String(fault) }));
  }

  return {
    routes,
    trust,
    pairing,
    remote,
    remoteSocket: (session, name) => ({
      windowId: remoteWindowId(session.deviceId, name),
      via: session.via,
      view: () => ({ device: summary(), viewer: session.deviceId, via: session.via, ...(session.device.kind === 'phone' ? { phone: true as const } : {}), shares: session.shares() }),
      shares: session.shares,
      homeName: () => card().name,
      track: (socket) => {
        const untrack = remote.track(session, socket);
        const leave = name.startsWith(channelPrefix) ? keptAlive(socket) : session.via === null ? presence.opened(session.deviceId, socket) : () => {};
        return () => {
          untrack();
          leave();
        };
      },
    }),
    name: ownName,
    look: () => (settings().enabled || identity !== null ? { deviceId: ownIdentity().deviceId, look: { name: ownName(), icon: card().icon, color: (ownLook() ?? settings()).color } } : null),
    summary,
    places: () => ({ dataDir: options.dataDir, claudeFolder: options.claudeFolder ?? path.join(os.homedir(), '.claude'), home: options.home ?? os.homedir() }),
    frameOrigins: () => trust.list().flatMap((device) => (device.state === 'trusted' && device.kind === 'pc' && device.origin !== null ? [device.origin] : [])),
    identity: ownIdentity,
    signer: ownSigner,
    card,
    link: () => ({ enabled: settings().enabled, state, error, origin: state === 'on' ? publicOrigin : null, ...(note === null ? {} : { note }) }),
    online: presence.online,
    port: () => listener?.port ?? null,
    origin: () => (state === 'on' ? publicOrigin : null),
    tailnet,
    setEnabled(on) {
      wanted = on;
      return follow(on);
    },
    subscribe(listen) {
      listeners.add(listen);
      return () => listeners.delete(listen);
    },
    async close() {
      unsubscribe();
      presence.close();
      await turn;
      const running = listener;
      generation++;
      listener = null;
      if (running !== null) {
        const unserved = await options.tailscale.unserve(running.port);
        if (unserved.error !== null) options.log('device-unserve-failed', { error: unserved.error });
      }
      await running?.close();
    },
  };
}
