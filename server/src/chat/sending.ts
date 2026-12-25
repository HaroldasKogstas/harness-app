import { sendingRow, type ChatRow, type SendingPrompt } from '@harness/protocol/chat';

const earlyMs = 1000;

const wordsLength = 60;

const words = (text: string): string => text.replace(/\s+/g, ' ').trim().slice(0, wordsLength);

export function stillSending(rows: readonly ChatRow[], prompts: readonly SendingPrompt[], compacting = false): ChatRow[] {
  const taken = new Set<string>();
  return prompts.flatMap((prompt) => {
    const row = sendingRow(prompt);
    const text = words(row.kind === 'command' ? row.command : row.text);
    const known = rows.findLast((item) => {
      if (item.id === prompt.id) return true;
      if ((item.kind !== 'prompt' && item.kind !== 'command') || item.time === null || taken.has(item.id)) return false;
      return Date.parse(item.time) >= prompt.at - earlyMs && words(item.kind === 'command' ? item.command : item.text) === text;
    });
    if (known !== undefined) taken.add(known.id);
    if (known !== undefined) return [];
    const { sending: _sending, ...arrived } = row;
    return [compacting && row.kind === 'command' && row.command.startsWith('/compact') ? arrived : row];
  });
}
