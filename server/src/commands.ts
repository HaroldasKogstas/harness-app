import type { SlashCommand } from '@harness/protocol/slash';
import { callEach } from './listeners.ts';

export type CommandList = { set(commands: readonly SlashCommand[]): void; all(): SlashCommand[]; subscribe(listener: (commands: SlashCommand[]) => void): () => void };

export function createCommandList(): CommandList {
  let commands: SlashCommand[] = [];
  const listeners = new Set<(commands: SlashCommand[]) => void>();
  return {
    set(next) {
      commands = next.map(({ name, description, argumentHint }) => ({ name, description, argumentHint }));
      callEach(listeners, [commands]);
    },
    all: () => commands,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
