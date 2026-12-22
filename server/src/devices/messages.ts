import type { ServerMessage } from '@harness/protocol';
import { deviceColor, DeviceHello, devicePublicPort, deviceProtocol, distrustText, shareClasses, sharesFor, showCode, terminalWindow, TicketAnswer, type DeviceClientMessage, type DevicesView, type DeviceSummary, type DeviceView, type TailnetView } from '@harness/protocol/devices';
import type { PhoneSharing } from '@harness/protocol/phone-files';
import type { Settings } from '@harness/protocol/settings';
import type { Devices } from './devices.ts';
import type { RemoteSocket } from './gate.ts';
import type { DevicePlacesLink } from './places.ts';
import { joinOffer, limitedText, noAnswer, noAnswerText } from './pairing.ts';
import { notTrustedText } from './signed.ts';
import type { TailnetNode, TailnetStatus } from './tailscale.ts';
import type { Device } from './trust.ts';

export type DeviceSettings = { current(): Settings; change(values: Partial<Settings>): boolean };

export type PeerFacts = (deviceId: string) => { online?: boolean; sessions?: number; lastSeen?: number | null; trustsThis?: boolean; controls?: boolean; agents?: boolean; terminals?: boolean; files?: PhoneSharing };

export type DeviceMessages = {
  view(): DevicesView;
  refresh(fresh?: boolean): Promise<void>;
  handle(message: DeviceClientMessage, send: (message: ServerMessage) => void, context: { remote?: RemoteSocket; enginePort: number }): Promise<void>;
  setPeerFacts(facts: PeerFacts): void;
  subscribe(listener: () => void): () => void;
};

const probeMs = 4_000;

const probeKeepMs = 60_000;

export const oneHopText = 'Open it from the first window.';

const secondHop = (remote: RemoteSocket | undefined): boolean => remote !== undefined && remote.via !== null;

const emptyTailnet: TailnetView = { installed: false, running: false, https: false, self: null, peers: [], problem: null };

export function createDeviceMessages(options: { devices: Devices; settings: DeviceSettings; places?: Pick<DevicePlacesLink, 'ask'>; fetch?: typeof fetch; now?: () => number }): DeviceMessages {
  const { devices, settings } = options;
  const now = options.now ?? Date.now;
  const doFetch = options.fetch ?? fetch;
  const listeners = new Set<() => void>();
  const probes = new Map<string, { at: number; hello: DeviceHello | null }>();
  let tailnet: TailnetStatus | null = null;
  let peerFacts: PeerFacts = () => ({});
  const changed = () => {
    for (const listener of listeners) listener();
  };
  devices.subscribe(changed);
  const own = () => settings.current().devices;
  const originOf = (node: TailnetNode): string | null => (node.host === null ? null : `https://${node.host}:${devicePublicPort}`);

  async function probe(origin: string): Promise<DeviceHello | null> {
    const kept = probes.get(origin);
    if (kept !== undefined && kept.at + probeKeepMs > now()) return kept.hello;
    let hello: DeviceHello | null = null;
    try {
      const response = await doFetch(new URL('/device/hello', origin), { redirect: 'error', signal: AbortSignal.timeout(probeMs) });
      const text = await limitedText(response, 4096);
      const parsed = response.status === 200 && text !== null ? DeviceHello.safeParse(JSON.parse(text)) : null;
      hello = parsed?.success === true && parsed.data.v === deviceProtocol ? parsed.data : null;
    } catch {
      hello = null;
    }
    probes.set(origin, { at: now(), hello });
    return hello;
  }

  function deviceView(device: Device): DeviceView {
    const facts = peerFacts(device.deviceId);
    const host = device.origin === null ? null : new URL(device.origin).hostname;
    const node = tailnet?.peers.find((peer) => peer.host !== null && peer.host === host);
    return {
      deviceId: device.deviceId,
      name: device.name,
      kind: device.kind,
      icon: device.icon,
      color: device.color ?? deviceColor(device.deviceId),
      origin: device.origin,
      state: device.state,
      online: device.kind === 'phone' ? devices.online(device.deviceId) : (facts.online ?? node?.online ?? false),
      lastSeen: facts.lastSeen ?? device.lastSeen ?? node?.lastSeen ?? null,
      version: device.version,
      addedAt: device.addedAt,
      addedBy: device.addedBy,
      shares: sharesFor(device.kind, own().shares, device.shares),
      custom: device.shares ?? {},
      sessions: facts.sessions ?? 0,
      trustsThis: facts.trustsThis ?? true,
      ...(facts.controls === undefined ? {} : { controls: facts.controls }),
      ...(facts.terminals === undefined ? {} : { terminals: facts.terminals }),
      ...(facts.agents === undefined ? {} : { agents: facts.agents }),
      ...(facts.files === undefined ? {} : { files: facts.files }),
    };
  }

  function tailnetView(): TailnetView {
    if (tailnet === null) return emptyTailnet;
    return {
      installed: tailnet.installed,
      running: tailnet.running,
      https: tailnet.https,
      self: tailnet.self === null ? null : { name: tailnet.self.name, host: tailnet.self.host },
      peers: tailnet.peers
        .filter((peer) => !peer.tagged)
        .map((peer) => {
          const origin = originOf(peer);
          const hello = origin === null ? null : (probes.get(origin)?.hello ?? null);
          return { name: peer.name, host: peer.host, os: peer.os, online: peer.online, lastSeen: peer.lastSeen, harness: hello !== null, deviceId: hello?.deviceId ?? null, origin: hello === null ? null : origin };
        }),
      problem: tailnet.problem,
    };
  }

  function view(): DevicesView {
    const linkOn = devices.link().state === 'on';
    const offer = linkOn ? devices.pairing.offer() : null;
    const origin = devices.origin();
    const fallback: DeviceSummary = { deviceId: '', name: own().name ?? 'This PC', icon: own().icon, color: own().color ?? '#5b8def', kind: 'pc' };
    let self = fallback;
    try {
      if (linkOn || own().enabled) self = devices.summary();
    } catch {
      self = fallback;
    }
    return {
      self: { ...self, origin },
      devices: devices.trust.list().filter((device) => device.state !== 'removed').map(deviceView),
      link: devices.link(),
      offer: offer === null ? null : { code: showCode(offer.code), kind: offer.kind, expires: offer.expires, phoneUrl: offer.kind === 'phone' && origin !== null ? `${origin}/phone#${showCode(offer.code)}` : null },
      tailnet: tailnetView(),
    };
  }

  async function refresh(fresh = false): Promise<void> {
    if (!fresh && !own().enabled) return;
    tailnet = await devices.tailnet(fresh);
    changed();
    if (devices.link().state !== 'on') return;
    const origins = tailnet.peers.filter((peer) => peer.online && !peer.tagged && peer.mine).flatMap((peer) => originOf(peer) ?? []);
    await Promise.all(origins.map((origin) => probe(origin)));
    changed();
  }

  const setDevices = (change: Partial<Settings['devices']>) => settings.change({ devices: { ...own(), ...change } });

  async function ticket(message: Extract<DeviceClientMessage, { type: 'device-ticket' }>, context: { remote?: RemoteSocket; enginePort: number }): Promise<{ url: string | null; error: string | null }> {
    if (devices.link().state !== 'on') return { url: null, error: 'Turn on the device link first.' };
    const target = devices.trust.trusted(message.device);
    if (target === null || target.kind !== 'pc' || target.origin === null) return { url: null, error: 'The other PC is not paired with this PC. Pair it again on the Devices page, or close this Tab.' };
    const viewer = context.remote?.view().viewer;
    const hostOrigin = viewer === undefined ? `http://127.0.0.1:${context.enginePort}` : devices.origin();
    if (viewer !== undefined && viewer === target.deviceId) return { url: null, error: 'This is the PC of the window.' };
    const name = message.view === 'session' && message.session !== undefined ? `s-${message.session}` : message.view === 'page' && message.terminal !== undefined ? terminalWindow(message.terminal) : message.view === 'page' && message.page !== undefined ? `p-${message.page}${message.form === undefined ? '' : `-${message.form}`}` : 'window';
    let answer: Response;
    try {
      answer = await devices.signer().signedFetch(target, 'POST', '/device/ticket', { window: name.slice(0, 80), hostOrigin, ...(viewer === undefined ? {} : { onBehalfOf: viewer }) });
    } catch (error) {
      return { url: null, error: noAnswer(error) ? noAnswerText(target.name) : `${target.name} did not answer: ${error instanceof Error ? error.message.slice(0, 200) : 'unknown fault'}` };
    }
    const text = await limitedText(answer, 8192).catch(() => null);
    let body: unknown = null;
    try {
      body = text === null ? null : JSON.parse(text);
    } catch {
      body = null;
    }
    const parsed = TicketAnswer.safeParse(body);
    if (answer.status !== 200 || !parsed.success) {
      const error = typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string' ? body.error.slice(0, 300) : `${target.name} refused the remote window.`;
      return { url: null, error: answer.status === 403 && error === notTrustedText ? distrustText(target.name) : error };
    }
    const next = new URLSearchParams({ remote: '1', window: parsed.data.window, view: message.view, ...(message.session === undefined ? {} : { session: message.session }), ...(message.at === undefined ? {} : { at: message.at }), ...(message.page === undefined ? {} : { page: message.page }), ...(message.folder === undefined ? {} : { folder: message.folder }), ...(message.place === undefined ? {} : { place: message.place }), ...(message.fresh === true ? { fresh: '1' } : {}), ...(message.form === undefined ? {} : { form: message.form }), ...(message.terminal === undefined ? {} : { terminal: message.terminal }) });
    const enter = new URL('/device/enter', target.origin);
    enter.search = new URLSearchParams({ ticket: parsed.data.ticket, next: `/?${next.toString()}` }).toString();
    return { url: enter.toString(), error: null };
  }

  return {
    view,
    refresh,
    setPeerFacts(facts) {
      peerFacts = facts;
      changed();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async handle(message, send, context) {
      const result = (id: number, error: string | null) => send({ type: 'device-result', id, error });
      switch (message.type) {
        case 'devices-enable':
          setDevices({ enabled: message.on });
          return;
        case 'devices-refresh':
          await refresh(true);
          return;
        case 'device-pair-offer':
          if (devices.link().state !== 'on' || devices.origin() === null) return result(message.id, 'Turn on the device link first.');
          devices.pairing.open(message.kind);
          return result(message.id, null);
        case 'device-pair-cancel':
          devices.pairing.cancel();
          return;
        case 'device-pair-join': {
          if (devices.link().state !== 'on') return result(message.id, 'Turn on the device link first.');
          const joined = await joinOffer({ origin: message.origin, code: message.code, self: devices.card(), trust: devices.trust, now });
          return result(message.id, joined.ok ? null : joined.error);
        }
        case 'device-approve': {
          if (context.remote !== undefined && !shareClasses.every((share) => share === 'agents' || context.remote?.shares()[share] === true)) return result(message.id, `Approve it on ${devices.card().name} itself.`);
          const device = devices.trust.get(message.deviceId);
          if (device?.state !== 'pending') return result(message.id, 'Only a Device that waits for approval can be approved.');
          devices.trust.setState(message.deviceId, 'trusted');
          return result(message.id, null);
        }
        case 'device-remove':
          return result(message.id, devices.trust.setState(message.deviceId, 'removed') ? null : 'The Device is unknown or removed.');
        case 'device-update': {
          if (message.deviceId === 'self') {
            setDevices({ ...(message.name === undefined ? {} : { name: message.name }), ...(message.icon === undefined ? {} : { icon: message.icon }), ...(message.color === undefined ? {} : { color: message.color }), ...(message.shares === undefined ? {} : { shares: message.shares ?? {} }) });
            changed();
            return result(message.id, null);
          }
          const done = devices.trust.update(message.deviceId, { name: message.name, icon: message.icon, color: message.color, shares: message.shares });
          return result(message.id, done ? null : 'The Device is unknown.');
        }
        case 'devices-shares':
          setDevices({ shares: message.shares });
          return;
        case 'device-ticket': {
          const answer = secondHop(context.remote) ? { url: null, error: oneHopText } : await ticket(message, context);
          send({ type: 'device-ticket-result', id: message.id, url: answer.url, error: answer.error });
          return;
        }
        case 'device-places':
          send({ type: 'device-places-result', id: message.id, ...(context.remote !== undefined || options.places === undefined ? { state: 'off', git: false, places: [] } : await options.places.ask(message.device, message.folder)) });
          return;
        case 'peer-send':
        case 'agent-call':
          return;
        case 'open-remote':
          if (secondHop(context.remote)) send({ type: 'remote-refused', kind: message.type, share: 'never', text: oneHopText });
          return;
      }
    },
  };
}

export function noDevices(message: DeviceClientMessage, send: (message: ServerMessage) => void): void {
  const error = 'This engine server has no device link.';
  if (message.type === 'device-ticket') send({ type: 'device-ticket-result', id: message.id, url: null, error });
  else if (message.type === 'device-places') send({ type: 'device-places-result', id: message.id, state: 'off', git: false, places: [] });
  else if ('id' in message) send({ type: 'device-result', id: message.id, error });
}
