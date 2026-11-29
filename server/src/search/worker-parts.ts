import fs from 'node:fs';
import { wholeLinesAt } from '../transcript/chunks.ts';

export function copiedLines(file: string): Set<string> {
  const copied = new Set<string>();
  const fd = fs.openSync(file, 'r');
  try {
    const { size } = fs.fstatSync(fd);
    for (let at = 0; at < size; ) {
      const buffer = wholeLinesAt(fd, at, size);
      if (buffer.length === 0) break;
      at += buffer.length;
      if (!buffer.includes('"forkedFrom"')) continue;
      for (const text of buffer.toString('utf8').split('\n')) {
        if (!text.includes('"forkedFrom"')) continue;
        try {
          const line = JSON.parse(text) as { uuid?: unknown; forkedFrom?: unknown };
          if (typeof line.uuid === 'string' && line.forkedFrom !== undefined) copied.add(line.uuid);
        } catch {}
      }
    }
  } finally {
    fs.closeSync(fd);
  }
  return copied;
}

const askOf = ({ id: _, ...ask }: { type: string; id?: unknown }): string => JSON.stringify(ask);

export function takeNext<T extends { type: string }>(queue: T[], replaced: (kind: string) => boolean): { next: T | undefined; dropped: T[] } {
  const next = queue.shift();
  if (next === undefined || !replaced(next.type)) return { next, dropped: [] };
  if (!queue.some((item) => item.type === next.type && askOf(item) !== askOf(next))) return { next, dropped: [] };
  return { next: undefined, dropped: [next] };
}

export function createModelCache<M>(build: (file: string, key: string) => M, maxBytes = 200 * 1024 * 1024): (file: string, key?: string) => M {
  const kept = new Map<string, { stamp: string; bytes: number; model: M }>();
  return (file, key = '') => {
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    const stamp = `${stat?.size ?? -1}:${stat?.mtimeMs ?? -1}:${key}`;
    const found = kept.get(file);
    kept.delete(file);
    if (found !== undefined && found.stamp === stamp) {
      kept.set(file, found);
      return found.model;
    }
    const model = build(file, key);
    kept.set(file, { stamp, bytes: stat?.size ?? 0, model });
    let total = [...kept.values()].reduce((sum, item) => sum + item.bytes, 0);
    for (const [id, item] of kept) {
      if (total <= maxBytes || kept.size === 1) break;
      kept.delete(id);
      total -= item.bytes;
    }
    return model;
  };
}
