import type { ExtensionLink } from '../extensions.tsx';
import { notShared, type PeerData, type PeerUpdate } from './peerData.ts';
import { parsePeerKey } from './sidebar.ts';

export type PeerLink = ExtensionLink & { reach(devices: readonly string[]): void };

type Entry = { name: string; device: string; sessionId: string; extension: string; data: string; update: PeerUpdate | undefined; listeners: Set<(update: PeerUpdate) => void>; stop: (() => void) | null; timer: ReturnType<typeof setTimeout> | undefined };

const dashMs = 900;

const keptValues = 60;

const noValue: PeerUpdate = { value: null };

function onOwnClock(update: PeerUpdate, ahead: number): PeerUpdate {
  const value = update.value as { at?: unknown } | null | undefined;
  return ahead === 0 || typeof value?.at !== 'number' ? update : { value: { ...value, at: value.at - ahead } };
}

export function withPeerData(link: ExtensionLink, peers: Pick<PeerData, 'watch'>, aheadOf: (device: string) => number, waitMs = dashMs): PeerLink {
  const entries = new Map<string, Entry>();
  const seen = new Map<string, PeerUpdate>();
  let reached: ReadonlySet<string> = new Set();

  const nameOf = (extension: string, data: string, sessionId: string): string => JSON.stringify([extension, data, sessionId]);

  const tell = (entry: Entry, update: PeerUpdate): void => {
    clearTimeout(entry.timer);
    entry.update = update;
    for (const listener of [...entry.listeners]) listener(update);
  };

  const start = (entry: Entry): void => {
    if (entry.stop !== null) return;
    entry.stop = peers.watch(entry.device, entry.extension, entry.data, entry.sessionId, (given) => {
      const update = onOwnClock(given, aheadOf(entry.device));
      if (update.error === undefined) {
        seen.delete(entry.name);
        seen.set(entry.name, update);
        for (const old of seen.keys()) {
          if (seen.size <= keptValues) break;
          seen.delete(old);
        }
        tell(entry, update);
      } else if (entry.update === undefined || notShared(update)) {
        seen.delete(entry.name);
        tell(entry, noValue);
      }
    });
  };

  const end = (entry: Entry): void => {
    entry.stop?.();
    entry.stop = null;
  };

  return {
    ...link,
    watch(extension, data, sessionId, listener, live) {
      const peer = sessionId === undefined ? null : parsePeerKey(sessionId);
      if (sessionId === undefined || peer === null) return link.watch(extension, data, sessionId, listener, live);
      const name = nameOf(extension, data, sessionId);
      const known = entries.get(name);
      const entry: Entry = known ?? { name, device: peer.device, sessionId: peer.sessionId, extension, data, update: seen.get(name), listeners: new Set(), stop: null, timer: undefined };
      if (known === undefined) entries.set(name, entry);
      entry.listeners.add(listener);
      if (entry.update !== undefined) listener(entry.update);
      if (known === undefined) {
        if (reached.has(entry.device)) start(entry);
        if (entry.update === undefined) entry.timer = setTimeout(() => tell(entry, noValue), waitMs);
      }
      return () => {
        entry.listeners.delete(listener);
        queueMicrotask(() => {
          if (entry.listeners.size > 0 || entries.get(name) !== entry) return;
          entries.delete(name);
          clearTimeout(entry.timer);
          end(entry);
        });
      };
    },
    peek(extension, data, sessionId) {
      if (sessionId === undefined || parsePeerKey(sessionId) === null) return link.peek?.(extension, data, sessionId);
      const name = nameOf(extension, data, sessionId);
      return entries.get(name)?.update ?? seen.get(name);
    },
    reach(devices) {
      reached = new Set(devices);
      for (const entry of entries.values()) {
        if (reached.has(entry.device)) start(entry);
        else end(entry);
      }
    },
  };
}
