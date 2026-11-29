import fsp from 'node:fs/promises';

export type ContextSize = { size: number; lastReplyAt: number | null };

const tailBytes = 4 * 1024 * 1024;

export async function contextOf(file: string): Promise<ContextSize | null> {
  let text: string;
  try {
    const handle = await fsp.open(file, 'r');
    try {
      const { size } = await handle.stat();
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
    return { size: (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0), lastReplyAt: Number.isFinite(time) ? time : null };
  }
  return { size: 0, lastReplyAt: null };
}
