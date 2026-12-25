import type { ClientMessage, ServerMessage } from '@harness/protocol';
import { withPatch } from '@harness/protocol/patch';
import { createPeerChannel } from './channel.ts';

export type PeerUpdate = { value?: unknown; error?: string };

export const notShared = (update: PeerUpdate | undefined): boolean => / does not share (?!its )/.test(update?.error ?? '');

export type PeerData = {
  call(device: string, extension: string, action: string, input: unknown): Promise<unknown>;
  watch(device: string, extension: string, data: string, key: string | undefined, listener: (update: PeerUpdate) => void): () => void;
  receive(message: ServerMessage): void;
  resync(): void;
  lost(): void;
};

type Entry = { id: number; name: string; device: string; extension: string; data: string; key: string | undefined; update: PeerUpdate | undefined; tries: number; timer: ReturnType<typeof setTimeout> | undefined; listeners: Set<(update: PeerUpdate) => void> };

const answerMs = 120_000;

const firstRetryMs = 2000;

const longestRetryMs = 60_000;

export function createPeerData(post: (message: ClientMessage) => void, nameOf: (device: string) => string, waitMs = answerMs): PeerData {
  const channel = createPeerChannel(post, nameOf, waitMs);
  const entries = new Map<string, Entry>();
  let next = 0;

  const ask = (entry: Entry): void => {
    clearTimeout(entry.timer);
    entry.timer = undefined;
    channel.send(entry.device, { type: 'ext-watch', watch: entry.id, extension: entry.extension, data: entry.data, sessionId: entry.key, patches: true });
  };

  const tell = (entry: Entry, update: PeerUpdate): void => {
    entry.update = update;
    for (const listener of [...entry.listeners]) listener(update);
  };

  const failed = (entry: Entry, error: string): void => {
    if (entry.timer !== undefined) return;
    if (entry.update === undefined || entry.tries > 1) tell(entry, { error });
    entry.timer = setTimeout(() => ask(entry), Math.min(longestRetryMs, firstRetryMs * 2 ** entry.tries));
    entry.tries++;
  };

  return {
    async call(device, extension, action, input) {
      const answer = await channel.call(device, { type: 'ext-call', call: ++next, extension, action, input }, 'ext-result');
      if (answer.error !== undefined) throw new Error(answer.error);
      return answer.output;
    },
    watch(device, extension, data, key, listener) {
      const name = JSON.stringify([device, extension, data, key ?? null]);
      let entry = entries.get(name);
      if (entry === undefined) {
        entry = { id: ++next, name, device, extension, data, key, update: undefined, tries: 0, timer: undefined, listeners: new Set() };
        entries.set(name, entry);
        ask(entry);
      }
      const held = entry;
      held.listeners.add(listener);
      if (held.update !== undefined) listener(held.update);
      return () => {
        held.listeners.delete(listener);
        queueMicrotask(() => {
          if (held.listeners.size > 0 || entries.get(name) !== held) return;
          entries.delete(name);
          clearTimeout(held.timer);
          channel.send(device, { type: 'ext-unwatch', watch: held.id });
        });
      };
    },
    receive(message) {
      channel.receive(message);
      if (message.type === 'peer-channel' && message.state === 'failed') {
        for (const entry of [...entries.values()]) if (entry.device === message.device) failed(entry, message.error ?? `${nameOf(message.device)} does not answer.`);
      }
      if (message.type !== 'peer-message' || message.message.type !== 'ext-data') return;
      const { watch, value, patch, error } = message.message;
      const entry = [...entries.values()].find((item) => item.id === watch && item.device === message.device);
      if (entry === undefined) return;
      if (error !== undefined || patch === undefined) {
        entry.tries = 0;
        return tell(entry, error === undefined ? { value } : { error });
      }
      let next: unknown;
      try {
        next = withPatch(entry.update?.value, patch);
      } catch {
        return failed(entry, `${nameOf(entry.device)} gave an update that does not fit.`);
      }
      entry.tries = 0;
      tell(entry, { value: next });
    },
    resync() {
      for (const entry of entries.values()) ask(entry);
    },
    lost() {
      channel.lost();
    },
  };
}
