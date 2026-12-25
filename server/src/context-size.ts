import { openRead, statRead } from './transcript/memory-files.ts';

export type ContextSize = { size: number; lastReplyAt: number | null; cacheAt: number | null };

const tailBytes = 4 * 1024 * 1024;

function requestAt(lines: readonly string[], reply: number): number | null {
  for (let index = reply - 1; index >= 0; index--) {
    const line = lines[index]?.trim() ?? '';
    if (!line.startsWith('{') || !line.includes('"user"')) continue;
    let parsed: { type?: string; isSidechain?: boolean; timestamp?: string };
    try {
      parsed = JSON.parse(line) as typeof parsed;
    } catch {
      continue;
    }
    if (parsed.type !== 'user' || parsed.isSidechain === true) continue;
    const time = Date.parse(parsed.timestamp ?? '');
    return Number.isFinite(time) ? time : null;
  }
  return null;
}

export async function contextOf(file: string): Promise<ContextSize | null> {
  let text: string;
  try {
    const handle = await openRead(file);
    try {
      const { size } = await statRead(file);
      const start = Math.max(0, size - tailBytes);
      const buffer = Buffer.alloc(size - start);
      await handle.read(buffer, 0, buffer.length, start);
      text = buffer.toString('utf8');
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
  const lines = text.split('\n');
  for (let index = lines.length - 1; index >= 0; index--) {
    const line = lines[index]?.trim() ?? '';
    if (!line.startsWith('{') || !line.includes('"assistant"')) continue;
    let parsed: { type?: string; isSidechain?: boolean; timestamp?: string; message?: { model?: string; usage?: Record<string, number> } };
    try {
      parsed = JSON.parse(line) as typeof parsed;
    } catch {
      continue;
    }
    const usage = parsed.message?.usage;
    if (parsed.type !== 'assistant' || parsed.isSidechain === true || usage === undefined || parsed.message?.model === '<synthetic>') continue;
    const time = Date.parse(parsed.timestamp ?? '');
    const lastReplyAt = Number.isFinite(time) ? time : null;
    return { size: (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0), lastReplyAt, cacheAt: requestAt(lines, index) ?? lastReplyAt };
  }
  return { size: 0, lastReplyAt: null, cacheAt: null };
}
