import { statRead } from './transcript/memory-files.ts';

export function fileMemo<T>(limit: number, empty: T): (file: string, read: () => Promise<T>) => Promise<T> {
  const kept = new Map<string, { size: number; changed: number; value: T }>();
  return async (file, read) => {
    let stat: { size: number; mtimeMs: number };
    try {
      stat = await statRead(file);
    } catch {
      kept.delete(file);
      return empty;
    }
    const known = kept.get(file);
    kept.delete(file);
    if (known !== undefined && known.size === stat.size && known.changed === stat.mtimeMs) {
      kept.set(file, known);
      return known.value;
    }
    const value = await read();
    kept.set(file, { size: stat.size, changed: stat.mtimeMs, value });
    for (const oldest of kept.keys()) {
      if (kept.size <= limit) break;
      kept.delete(oldest);
    }
    return value;
  };
}
