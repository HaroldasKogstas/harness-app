import { WebSocket, type RawData } from 'ws';
import { ClientMessage, type ServerMessage } from '@harness/protocol';
import { clockText, distrustText, TicketAnswer, type DeviceClientMessage } from '@harness/protocol/devices';
import type { Log } from '@harness/protocol/log';
import { canStillRun, channelFilter, channelPrefix, travels } from '@harness/protocol/peer-channel';
import { allows, needsOf } from '@harness/protocol/remote-access';
import { callEach } from '../listeners.ts';
import { linkStarted, type Devices } from './devices.ts';
import { refusal, type RemoteSocket } from './gate.ts';
import { limitedBytes, limitedText } from './pairing.ts';
import { cookieValue, remoteCookie } from './remote.ts';
import { notTrustedText } from './signed.ts';
import type { Device } from './trust.ts';

export type ChannelState = 'closed' | 'connecting' | 'on' | 'failed';

export type Channel = {
  send(message: ClientMessage): void;
  subscribe(listener: (message: ServerMessage) => void): () => void;
  onState(listener: (state: 'on' | 'failed', error: string | null, lost?: boolean) => void): () => void;
  state(): ChannelState;
  error(): string | null;
  release(): void;
};

export type PeerWindow = { send(message: ClientMessage): void; close(): void };

export type PeerFile = { status: number; body: Buffer | null };

export type Channels = {
  open(device: string, name: string, viewer: string | null): Channel;
  window(device: string, name: string, viewer: string | null, on: { message(message: ServerMessage): void; end(error: string): void }): Promise<PeerWindow>;
  file(device: string, route: string, limit: number): Promise<PeerFile>;
  closeAll(): void;
};

export type ChannelsOptions = {
  devices: Pick<Devices, 'trust' | 'signer' | 'link' | 'identity' | 'subscribe'>;
  log?: Log;
  waits?: { open?: number; pong?: number; idle?: number; ping?: number; windowPing?: number; file?: number };
};

const queueLimit = 200;

const startingMs = 250;

const payloadMax = 32 * 1024 * 1024;

export const olderText = (name: string): string => `${name} runs an older Harness. Update it there.`;

const silentText = (name: string): string => `${name} does not answer. It is off, asleep, or not connected.`;

const lateText = (name: string): string => `${name} did not answer. ${canStillRun}`;

const nameForm = (name: string): string => `${channelPrefix}${name.replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 80 - channelPrefix.length)}`;

class Refused extends Error {}

const closeText = (name: string, code: number): string => {
  if (code === 1008) return olderText(name);
  if (code === 4403) return `${name} ended the connection. It shares no Sessions with this Device now, or its Device link is off.`;
  if (code === 4409) return `${name} changed what it shares. Try again.`;
  return `The connection to ${name} ended. Try again.`;
};

export function openChannels(options: ChannelsOptions): Channels {
  const { devices } = options;
  const waits = { open: 12_000, pong: 15_000, idle: 60_000, ping: 30_000, windowPing: 5_000, file: 120_000, ...options.waits };
  const cookies = new Map<string, string>();
  const open = new Set<{ check(): void; end(): void }>();

  const cookieKey = (device: Device, viewer: string | null): string => [device.deviceId, device.publicKey, device.origin, viewer ?? ''].join('\n');

  function targetOf(deviceId: string, viewer: string | null): Device & { origin: string } {
    const link = devices.link();
    if (link.state !== 'on') throw new Refused(link.error ?? 'Turn on the Device link first.');
    const device = devices.trust.trusted(deviceId);
    if (device === null || device.kind !== 'pc' || device.origin === null) throw new Refused('The other PC is not paired with this PC. Pair it again on the Devices page.');
    if (viewer === deviceId) throw new Refused('This is the PC of the window.');
    return { ...device, origin: device.origin };
  }

  async function enter(device: Device & { origin: string }, window: string, viewer: string | null, left: () => number): Promise<string> {
    const answer = await devices.signer().signedFetch(device, 'POST', '/device/ticket', { window, hostOrigin: null, ...(viewer === null ? {} : { onBehalfOf: viewer }) }, left());
    const text = await limitedText(answer, 8192);
    let body: unknown = null;
    try {
      body = text === null ? null : JSON.parse(text);
    } catch {
      body = null;
    }
    const ticket = TicketAnswer.safeParse(body);
    if (answer.status !== 200 || !ticket.success) {
      const reason = typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string' ? body.error.slice(0, 300) : '';
      if (answer.status === 404) throw new Refused(olderText(device.name));
      if (answer.status === 401) throw new Refused(clockText(device.name, devices.signer().clockOf(device.deviceId) ?? null));
      if (reason === notTrustedText) throw new Refused(distrustText(device.name));
      if (/does not share/.test(reason)) throw new Refused(`${device.name} does not share its Sessions with this Device.`);
      throw new Refused(`${device.name} refused the connection${reason === '' ? '.' : `: ${reason}`}`);
    }
    const url = new URL('/device/enter', device.origin);
    url.search = new URLSearchParams({ ticket: ticket.data.ticket, next: '/' }).toString();
    const entered = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(left()) });
    await entered.body?.cancel();
    const secret = entered.headers.getSetCookie().map((cookie) => cookieValue(cookie, remoteCookie)).find((value) => value !== null);
    if (entered.status !== 303 || secret === undefined || secret === null || !/^[A-Za-z0-9_-]{43}$/.test(secret)) throw new Refused(`${device.name} refused the connection.`);
    return secret;
  }

  function trySocket(device: Device & { origin: string }, window: string, secret: string, left: number): Promise<WebSocket | 'refused' | 'starting'> {
    return new Promise((resolve, reject) => {
      const url = new URL(`/ws/${window}`, device.origin);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(url, { headers: { Cookie: `${remoteCookie}=${secret}` }, maxPayload: payloadMax, handshakeTimeout: Math.max(1, left), followRedirects: false });
      ws.on('error', (error) => {
        const status = /Unexpected server response: (\d+)/.exec(error.message)?.[1];
        if (status === '401') resolve('refused');
        else if (status === '404' && left > startingMs) resolve('starting');
        else reject(error);
      });
      ws.once('open', () => {
        ws.pause();
        resolve(ws);
      });
    });
  }

  async function socketTo(device: Device & { origin: string }, window: string, secret: string, left: () => number): Promise<WebSocket | 'refused'> {
    for (;;) {
      const answer = await trySocket(device, window, secret, left());
      if (answer !== 'starting') return answer;
      await new Promise((resolve) => setTimeout(resolve, startingMs));
    }
  }

  async function connect(deviceId: string, window: string, viewer: string | null): Promise<WebSocket> {
    await linkStarted(devices);
    const end = Date.now() + waits.open;
    const left = (): number => Math.max(1, end - Date.now());
    const device = targetOf(deviceId, viewer);
    const key = cookieKey(device, viewer);
    const kept = cookies.get(key);
    if (kept !== undefined) {
      const ws = await socketTo(device, window, kept, left);
      if (ws !== 'refused') return ws;
      cookies.delete(key);
    }
    const secret = await enter(device, window, viewer, left);
    const ws = await socketTo(device, window, secret, left);
    if (ws === 'refused') throw new Refused(`${device.name} refused the connection.`);
    cookies.set(key, secret);
    return ws;
  }

  async function fileOf(deviceId: string, route: string, limit: number): Promise<PeerFile> {
    await linkStarted(devices);
    const end = Date.now() + waits.open;
    const left = (): number => Math.max(1, end - Date.now());
    const device = targetOf(deviceId, null);
    const key = cookieKey(device, null);
    const ask = (secret: string): Promise<Response> => fetch(new URL(route, device.origin), { headers: { Cookie: `${remoteCookie}=${secret}` }, redirect: 'manual', signal: AbortSignal.timeout(waits.file) });
    const kept = cookies.get(key);
    let answer = kept === undefined ? null : await ask(kept);
    if (answer === null || answer.status === 401) {
      await answer?.body?.cancel();
      const secret = await enter(device, nameForm('files'), null, left);
      cookies.set(key, secret);
      answer = await ask(secret);
    }
    if (answer.status === 200) return { status: 200, body: await limitedBytes(answer, limit) };
    await answer.body?.cancel();
    return { status: answer.status, body: null };
  }

  function openOne(deviceId: string, name: string, viewer: string | null): Channel {
    const window = nameForm(name);
    const listeners = new Set<(message: ServerMessage) => void>();
    const stateListeners = new Set<Parameters<Channel['onState']>[0]>();
    const watches = new Set<number>();
    const agentCalls = new Set<number>();
    const queue: ClientMessage[] = [];
    let filter = channelFilter();
    let state: ChannelState = 'closed';
    let error: string | null = null;
    let ws: WebSocket | null = null;
    let run = 0;
    let released = false;
    let commandOut = false;
    let idle: NodeJS.Timeout | undefined;
    let pong: NodeJS.Timeout | undefined;
    let ping: NodeJS.Timeout | undefined;
    const nameOf = (): string => devices.trust.get(deviceId)?.name ?? 'The other PC';

    const drop = (next: 'closed' | 'failed'): void => {
      run += 1;
      state = next;
      clearTimeout(idle);
      clearTimeout(pong);
      clearInterval(ping);
      pong = undefined;
      const old = ws;
      ws = null;
      if (next === 'closed') old?.close(1000);
      else old?.terminate();
      queue.length = 0;
      watches.clear();
      filter = channelFilter();
    };

    const fail = (text: string, lost = false): void => {
      const calls = [...agentCalls];
      agentCalls.clear();
      drop('failed');
      error = text;
      options.log?.('device-channel-failed', { device: deviceId, window, error: text });
      for (const id of calls) callEach(listeners, [{ type: 'agent-call-result', id, text, error: true }]);
      callEach(stateListeners, ['failed', text, lost]);
    };

    const rest = (): void => {
      clearTimeout(idle);
      idle = setTimeout(() => {
        const late = agentCalls.size > 0;
        agentCalls.clear();
        if (watches.size > 0 || late) rest();
        else if (state === 'on') drop('closed');
      }, waits.idle);
      idle.unref();
    };

    const probe = (): void => {
      if (ws === null || pong !== undefined) return;
      ws.ping();
      pong = setTimeout(() => fail((commandOut ? lateText : silentText)(nameOf()), true), waits.pong);
      pong.unref();
    };

    const write = (message: ClientMessage): void => {
      filter.sent(message);
      commandOut ||= !message.type.startsWith('ext-');
      ws?.send(JSON.stringify(message));
      probe();
      rest();
    };

    const alive = (): void => {
      commandOut = false;
      clearTimeout(pong);
      pong = undefined;
    };

    const receive = (text: string): void => {
      let message: ServerMessage;
      try {
        message = JSON.parse(text) as ServerMessage;
      } catch {
        return;
      }
      if (typeof message !== 'object' || message === null || typeof message.type !== 'string' || !filter.passes(message)) return;
      if (message.type === 'agent-call-result') agentCalls.delete(message.id);
      rest();
      callEach(listeners, [message]);
    };

    const start = (): void => {
      const mine = ++run;
      state = 'connecting';
      error = null;
      connect(deviceId, window, viewer).then(
        (socket) => {
          if (mine !== run) return socket.terminate();
          ws = socket;
          state = 'on';
          socket.on('pong', alive);
          socket.on('message', (data: RawData, binary: boolean) => {
            if (mine !== run) return;
            alive();
            if (!binary) receive(String(data));
          });
          socket.on('close', (code) => {
            if (mine === run) fail(closeText(nameOf(), code), ![1008, 4403, 4409].includes(code));
          });
          socket.resume();
          ping = setInterval(() => (watches.size > 0 || agentCalls.size > 0 ? probe() : undefined), waits.ping);
          ping.unref();
          callEach(stateListeners, ['on', null]);
          for (const message of queue.splice(0)) write(message);
          rest();
        },
        (fault: unknown) => {
          if (mine === run) fail(fault instanceof Refused ? fault.message : silentText(nameOf()), !(fault instanceof Refused));
        },
      );
    };

    const held = {
      check() {
        if (state !== 'on' && state !== 'connecting') return;
        const link = devices.link();
        if (state === 'connecting' && link.state === 'starting') return;
        if (link.state !== 'on') fail(link.error ?? 'The Device link of this PC is off.');
        else if (devices.trust.trusted(deviceId) === null) fail(`${nameOf()} is not paired with this PC now.`);
      },
      end() {
        released = true;
        agentCalls.clear();
        drop('closed');
        listeners.clear();
        stateListeners.clear();
        open.delete(held);
      },
    };
    open.add(held);
    return {
      send(message) {
        if (released) return;
        if (message.type === 'ext-unwatch') {
          if (!watches.delete(message.watch)) return;
        } else if (message.type === 'ext-watch') watches.add(message.watch);
        else if (message.type === 'agent-call') agentCalls.add(message.id);
        if (state === 'on') return write(message);
        if (queue.length >= queueLimit) return fail(`Too many commands wait for ${nameOf()}. Try again.`);
        queue.push(message);
        if (state !== 'connecting') start();
      },
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      onState(listener) {
        stateListeners.add(listener);
        return () => stateListeners.delete(listener);
      },
      state: () => state,
      error: () => error,
      release: held.end,
    };
  }

  async function openWindow(deviceId: string, name: string, viewer: string | null, on: { message(message: ServerMessage): void; end(error: string): void }): Promise<PeerWindow> {
    const nameOf = (): string => devices.trust.get(deviceId)?.name ?? 'The other PC';
    const socket = await connect(deviceId, name, viewer).catch((fault: unknown) => {
      throw new Error(fault instanceof Refused ? fault.message : silentText(nameOf()));
    });
    let pong: NodeJS.Timeout | undefined;
    const close = (): void => {
      clearInterval(ping);
      clearTimeout(pong);
      pong = undefined;
      open.delete(held);
    };
    const end = (error: string): void => {
      if (!open.has(held)) return;
      close();
      socket.terminate();
      on.end(error);
    };
    const ping = setInterval(() => {
      socket.ping();
      pong ??= setTimeout(() => end(silentText(nameOf())), waits.pong);
    }, waits.windowPing);
    const held = {
      check: () => (devices.link().state !== 'on' ? end('The Device link of this PC is off.') : devices.trust.trusted(deviceId) === null ? end(`${nameOf()} is not paired with this PC now.`) : undefined),
      end: () => end(`The connection to ${nameOf()} ended.`),
    };
    open.add(held);
    socket.on('pong', () => {
      clearTimeout(pong);
      pong = undefined;
    });
    socket.on('close', (code) => end(closeText(nameOf(), code)));
    socket.on('message', (data: RawData, binary: boolean) => {
      if (binary || !open.has(held)) return;
      let message: ServerMessage;
      try {
        message = JSON.parse(String(data)) as ServerMessage;
      } catch {
        return;
      }
      if (typeof message === 'object' && message !== null && typeof message.type === 'string') on.message(message);
    });
    socket.resume();
    return {
      send: (message) => socket.send(JSON.stringify(message)),
      close() {
        close();
        socket.close(1000);
      },
    };
  }

  const unsubscribe = devices.subscribe(() => {
    for (const held of [...open]) held.check();
    for (const key of cookies.keys()) if (devices.trust.trusted(key.split('\n')[0] ?? '') === null) cookies.delete(key);
  });

  return {
    open: openOne,
    window: openWindow,
    file: (deviceId, route, limit) =>
      fileOf(deviceId, route, limit).catch((fault: unknown) => {
        throw new Error(fault instanceof Refused ? fault.message : silentText(devices.trust.get(deviceId)?.name ?? 'The other PC'));
      }),
    closeAll() {
      unsubscribe();
      for (const held of [...open]) held.end();
      cookies.clear();
    },
  };
}

export type WindowPeers = { handle(message: Extract<DeviceClientMessage, { type: 'peer-send' }>): void; close(): void };

const hopText = 'Open it from the first window.';

const newAnswers: ReadonlySet<string> = new Set(['draft-add', 'session-send', 'session-resend', 'move-check', 'move-run', 'fallback-move', 'fallback-back', 'terminal-end']);

const needsNewer = (message: ClientMessage): boolean => newAnswers.has(message.type) || (message.type === 'fork' && message.id !== undefined) || (message.type === 'ext-call' && message.extension === 'export-import');

export function openWindowPeers(options: { channels: Channels; window: string; remote: RemoteSocket | undefined; nameOf(device: string): string; older(device: string): boolean; sees(device: string): boolean; send(message: ServerMessage): void }): WindowPeers {
  const { remote, send } = options;
  const own = new Map<string, Channel>();
  const channelOf = (device: string): Channel => {
    const known = own.get(device);
    if (known !== undefined) return known;
    const channel = options.channels.open(device, options.window.split(':').at(-1) ?? 'window', remote?.view().viewer ?? null);
    channel.subscribe((message) => send({ type: 'peer-message', device, message }));
    channel.onState((state, error, lost) => send({ type: 'peer-channel', device, state, error, ...(lost === true ? { lost } : {}) }));
    own.set(device, channel);
    return channel;
  };
  return {
    handle({ device, message }) {
      const answers = (given: ServerMessage[]): void => {
        for (const answer of given) send({ type: 'peer-message', device, message: answer });
      };
      const refuse = (kind: ClientMessage | null, text: string): void => answers(kind === null ? [{ type: 'remote-refused', kind: 'unknown', share: 'never', text }] : refusal(kind, 'never', '', text));
      const parsed = ClientMessage.safeParse(message);
      if (!parsed.success) return refuse(null, 'The command has a wrong form.');
      if (remote !== undefined && remote.via !== null) return refuse(parsed.data, hopText);
      if (travels[parsed.data.type] !== 'window') return refuse(parsed.data, `This works only on ${options.nameOf(device)} itself.`);
      if (remote !== undefined) {
        const missing = needsOf(parsed.data).find((access) => !allows(access, remote.shares()));
        if (missing !== undefined) return answers(refusal(parsed.data, missing, remote.homeName()));
        if (!options.sees(device)) return refuse(parsed.data, 'The other PC is off, or it does not share its Sessions with this Device.');
      }
      if (needsNewer(parsed.data) && options.older(device)) return refuse(parsed.data, olderText(options.nameOf(device)));
      channelOf(device).send(parsed.data);
    },
    close() {
      for (const channel of own.values()) channel.release();
      own.clear();
    },
  };
}
