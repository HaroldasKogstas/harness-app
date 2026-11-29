export type ReplyFile = { message: string | null; counted: number; last: number | null };

export type Reply = { tokens: number; covers: number };

type Line = { type: string; timestamp?: string; messageId?: string; usage?: Readonly<Record<string, unknown>> };

export function replyOf(file: ReplyFile, lines: readonly Line[], since: number): Reply | null {
  const before = file.last;
  let first: number | null = null;
  let tokens = 0;
  for (const line of lines) {
    const time = line.timestamp === undefined ? Number.NaN : Date.parse(line.timestamp);
    if (Number.isNaN(time)) continue;
    first ??= time;
    file.last = Math.max(file.last ?? time, time);
    const count = line.usage?.output_tokens;
    if (line.type !== 'assistant' || line.messageId === undefined || typeof count !== 'number') continue;
    const counted = line.messageId === file.message ? file.counted : 0;
    if (count > counted && time > since) tokens += count - counted;
    file.message = line.messageId;
    file.counted = Math.max(counted, count);
  }
  if (tokens === 0 || file.last === null) return null;
  return { tokens, covers: file.last - (before ?? first ?? file.last) };
}
