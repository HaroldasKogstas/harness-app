export type ReplyFile = { message: string | null; counted: number; asked: number | null; from: number | null };

export type Reply = { tokens: number; from: number; to: number };

type Line = { type: string; timestamp?: string; messageId?: string; usage?: Readonly<Record<string, unknown>> };

export function repliesOf(file: ReplyFile, lines: readonly Line[], since: number): Reply[] {
  const replies: Array<Reply & { message: string }> = [];
  for (const line of lines) {
    const time = line.timestamp === undefined ? Number.NaN : Date.parse(line.timestamp);
    if (Number.isNaN(time)) continue;
    if (line.type === 'user') file.asked = time;
    const count = line.usage?.output_tokens;
    if (line.type !== 'assistant' || line.messageId === undefined || typeof count !== 'number') continue;
    if (line.messageId !== file.message) {
      file.message = line.messageId;
      file.counted = 0;
      file.from = file.asked ?? time;
    }
    const tokens = time > since ? Math.max(0, count - file.counted) : 0;
    file.counted = Math.max(file.counted, count);
    const last = replies.at(-1);
    if (last?.message === line.messageId) {
      last.tokens += tokens;
      last.to = Math.max(last.to, time);
    } else if (tokens > 0) replies.push({ message: line.messageId, tokens, from: file.from ?? time, to: time });
  }
  return replies.map(({ tokens, from, to }) => ({ tokens, from, to }));
}
