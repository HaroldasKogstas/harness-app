import type { ChatRow } from '@harness/protocol/chat';

const longChars = 200;
const longLines = 2;

function proseLines(text: string): string[] {
  const lines: string[] = [];
  let code = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) code = !code;
    else if (!code) lines.push(line.replace(/`[^`\n]*`/g, ''));
  }
  return lines;
}

const asks = (line: string): boolean => /\?[)\]"'*_”’]*(\s|$)/.test(line);
const listItem = (line: string): boolean => /^\s*([-*+]|\d+[.)])\s+\S/.test(line);
const tableRule = (line: string): boolean => line.includes('|') && line.includes('-') && /^[\s|:-]+$/.test(line);
const heading = (line: string): boolean => /^\s{0,3}#{1,6}\s+\S/.test(line);

export function isForYou(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length > longChars) return true;
  if (trimmed.split(/\r?\n/).filter((line) => line.trim() !== '').length > longLines) return true;
  const lines = proseLines(trimmed);
  return lines.some((line) => asks(line) || tableRule(line) || heading(line)) || lines.filter(listItem).length >= 2;
}

const namesQuestions = (line: string): boolean => /\bquestions? for you\b/i.test(line) || /^[\s#>*_]*(open\s+)?questions?\s*([(:*]|$)/i.test(line);
const asksUser = (text: string): boolean => proseLines(text.trim()).some((line) => asks(line) || namesQuestions(line));
const promptKinds = new Set<ChatRow['kind']>(['prompt', 'command', 'shell']);

export function openQuestionOf(rows: readonly ChatRow[]): string | null {
  const turns = rows.slice(rows.findLastIndex((row) => promptKinds.has(row.kind)) + 1).filter((row) => row.kind === 'turn');
  for (const turn of turns.slice(0, -1).toReversed()) {
    if (asksUser(turn.reply)) return turn.id;
    const note = turn.work.findLast((item) => item.kind === 'note' && item.forYou === true && asksUser(item.text));
    if (note !== undefined) return `item:${note.id}`;
  }
  return null;
}
