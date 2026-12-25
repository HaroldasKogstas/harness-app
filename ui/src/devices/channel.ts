import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import { answersTo } from '@harness/protocol/peer-channel';

export const peerAnswerMs = 30_000;

type Answer<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

export type PeerChannel = {
  send(device: string, message: ClientMessage): void;
  call<T extends ServerMessage['type']>(device: string, message: ClientMessage, answer: T): Promise<Answer<T>>;
  receive(message: ServerMessage): void;
  subscribe(device: string, listener: (message: ServerMessage) => void): () => void;
  lost(): void;
};

type Call = { device: string; message: ClientMessage; answer: string; done(message: ServerMessage): void; fail(error: string | Error): void };

export class ConnectionLost extends Error {}

export const noAnswerFrom = (name: string): string => `${name} did not answer. Try again.`;

export function createPeerChannel(post: (message: ClientMessage) => void, nameOf: (device: string) => string, waitMs = peerAnswerMs): PeerChannel {
  const calls = new Set<Call>();
  const listeners = new Map<string, Set<(message: ServerMessage) => void>>();
  const send = (device: string, message: ClientMessage): void => post({ type: 'peer-send', device, message });
  return {
    send,
    call<T extends ServerMessage['type']>(device: string, message: ClientMessage, answer: T) {
      return new Promise<Answer<T>>((resolve, reject) => {
        const end = (run: () => void): void => {
          if (!calls.delete(call)) return;
          clearTimeout(timer);
          run();
        };
        const call: Call = { device, message, answer, done: (given) => end(() => resolve(given as Answer<T>)), fail: (error) => end(() => reject(typeof error === 'string' ? new Error(error) : error)) };
        const timer = setTimeout(() => call.fail(noAnswerFrom(nameOf(device))), waitMs);
        calls.add(call);
        send(device, message);
      });
    },
    receive(message) {
      if (message.type === 'peer-channel') {
        if (message.state === 'failed') for (const call of [...calls]) if (call.device === message.device) call.fail(message.error ?? noAnswerFrom(nameOf(message.device)));
        return;
      }
      if (message.type !== 'peer-message') return;
      const given = message.message;
      const call = [...calls].find((item) => item.device === message.device && (item.answer === given.type || given.type === 'remote-refused') && answersTo(item.message, given));
      if (call !== undefined) {
        if (given.type === 'remote-refused') call.fail(given.text);
        else call.done(given);
      }
      for (const listener of [...(listeners.get(message.device) ?? [])]) listener(given);
    },
    subscribe(device, listener) {
      const own = listeners.get(device) ?? new Set();
      listeners.set(device, own);
      own.add(listener);
      return () => {
        own.delete(listener);
        if (own.size === 0 && listeners.get(device) === own) listeners.delete(device);
      };
    },
    lost() {
      for (const call of [...calls]) call.fail(new ConnectionLost('The connection broke. Try again.'));
    },
  };
}

export function usePeerChannel(post: (message: ClientMessage) => void, nameOf: (device: string) => string, connected: boolean): PeerChannel {
  const sender = useRef(post);
  sender.current = post;
  const names = useRef(nameOf);
  names.current = nameOf;
  const send = useCallback((message: ClientMessage) => sender.current(message), []);
  const channel = useMemo(() => createPeerChannel(send, (device) => names.current(device)), [send]);
  useEffect(() => {
    if (!connected) channel.lost();
  }, [channel, connected]);
  return channel;
}
