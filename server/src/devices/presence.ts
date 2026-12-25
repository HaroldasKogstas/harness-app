import { callEach } from '../listeners.ts';

export const presenceMs = 75_000;

const pingMs = 30_000;

const writeMs = 60_000;

export type PingSocket = { ping(): void; on(event: 'pong', listener: () => void): unknown };

export type Presence = {
  used(deviceId: string): void;
  opened(deviceId: string, socket: PingSocket): () => void;
  online(deviceId: string): boolean;
  subscribe(listener: () => void): () => void;
  close(): void;
};

type Trace = { used: number; written: number; online: boolean; timer: ReturnType<typeof setTimeout> | undefined };

export function keptAlive(socket: PingSocket & { close(code?: number, reason?: string): void; terminate?(): void }, everyMs = pingMs): () => void {
  let alive = true;
  socket.on('pong', () => {
    alive = true;
  });
  const timer = setInterval(() => {
    if (!alive) return socket.terminate?.() ?? socket.close(1001, 'The other PC does not answer.');
    alive = false;
    socket.ping();
  }, everyMs).unref();
  return () => clearInterval(timer);
}

export function createPresence(options: { seen(deviceId: string, at: number): void; now?: () => number }): Presence {
  const now = options.now ?? Date.now;
  const traces = new Map<string, Trace>();
  const listeners = new Set<() => void>();
  let closed = false;
  const write = (deviceId: string, trace: Trace): void => {
    if (trace.written === trace.used) return;
    trace.written = trace.used;
    options.seen(deviceId, trace.used);
  };
  const settle = (deviceId: string, trace: Trace): void => {
    clearTimeout(trace.timer);
    const left = trace.used + presenceMs - now();
    const online = left > 0;
    if (online) trace.timer = setTimeout(() => settle(deviceId, trace), left).unref();
    if (online === trace.online) return;
    trace.online = online;
    write(deviceId, trace);
    callEach(listeners, []);
  };
  const touch = (deviceId: string, last = false): void => {
    if (closed) return;
    const trace = traces.get(deviceId) ?? { used: 0, written: 0, online: false, timer: undefined };
    traces.set(deviceId, trace);
    trace.used = now();
    if (last || trace.used >= trace.written + writeMs) write(deviceId, trace);
    settle(deviceId, trace);
  };
  const online = (deviceId: string): boolean => traces.get(deviceId)?.online ?? false;
  return {
    used: (deviceId) => touch(deviceId),
    opened(deviceId, socket) {
      touch(deviceId);
      socket.on('pong', () => touch(deviceId));
      const timer = setInterval(() => socket.ping(), pingMs).unref();
      let open = true;
      return () => {
        clearInterval(timer);
        if (open && online(deviceId)) touch(deviceId, true);
        open = false;
      };
    },
    online,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    close() {
      closed = true;
      for (const trace of traces.values()) clearTimeout(trace.timer);
      traces.clear();
    },
  };
}
