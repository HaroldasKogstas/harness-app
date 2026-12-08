import fs from 'node:fs';
import path from 'node:path';
import { replaceFile } from '@harness/protocol/files';
import type { SlashCommand } from '@harness/protocol/slash';
import { callEach } from './listeners.ts';

export type CommandList = { set(commands: readonly SlashCommand[]): void; all(): SlashCommand[]; subscribe(listener: (commands: SlashCommand[]) => void): () => void };

const fileName = 'engine-commands.json';

function stored(file: string): SlashCommand[] {
  try {
    const rows: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(rows)) return [];
    return rows.flatMap((row: Partial<SlashCommand> | null) => (typeof row?.name === 'string' ? [{ name: row.name, description: String(row.description ?? ''), argumentHint: String(row.argumentHint ?? '') }] : []));
  } catch {
    return [];
  }
}

export function createCommandList(dataDir?: string): CommandList {
  const file = dataDir === undefined ? null : path.join(dataDir, fileName);
  let commands: SlashCommand[] = file === null ? [] : stored(file);
  const listeners = new Set<(commands: SlashCommand[]) => void>();
  return {
    set(next) {
      commands = next.map(({ name, description, argumentHint }) => ({ name, description, argumentHint }));
      if (file !== null) {
        try {
          const temp = `${file}.${process.pid}.tmp`;
          fs.writeFileSync(temp, `${JSON.stringify(commands)}\n`);
          replaceFile(temp, file);
        } catch {}
      }
      callEach(listeners, [commands]);
    },
    all: () => commands,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
