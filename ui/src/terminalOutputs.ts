import { createOutputTail, type OutputTail } from '@harness/protocol/terminal-output';

type Listener = (data: string, reset: boolean, written: () => void) => void;

export type TerminalOutputs = {
  add(id: string, data: string, reset: boolean): void;
  text(id: string): string;
  subscribe(id: string, listener: Listener): () => void;
  forget(id: string): void;
  keep(ids: ReadonlySet<string>): void;
};

export function createTerminalOutputs(ack: (id: string, bytes: number) => void = () => {}): TerminalOutputs {
  const tails = new Map<string, OutputTail>();
  const listeners = new Map<string, Set<Listener>>();
  return {
    add(id, data, reset) {
      let tail = tails.get(id);
      if (tail === undefined || reset) {
        tail = createOutputTail();
        tails.set(id, tail);
      }
      tail.append(data);
      const views = [...(listeners.get(id) ?? [])];
      let left = views.length;
      const written = (): void => {
        if (--left === 0 && !reset) ack(id, data.length);
      };
      if (left === 0 && !reset) ack(id, data.length);
      for (const listener of views) listener(data, reset, written);
    },
    text: (id) => tails.get(id)?.text() ?? '',
    subscribe(id, listener) {
      const set = listeners.get(id) ?? new Set();
      listeners.set(id, set);
      set.add(listener);
      return () => void set.delete(listener);
    },
    forget(id) {
      tails.delete(id);
      listeners.delete(id);
    },
    keep(ids) {
      for (const id of [...tails.keys()]) if (!ids.has(id)) tails.delete(id);
    },
  };
}
