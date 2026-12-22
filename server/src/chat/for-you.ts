import type { ChatRow, OpenQuestion } from '@harness/protocol/chat';
import { plainMarkdown } from '@harness/protocol/plain';

const longChars = 200;
const longLines = 2;

type Line = { raw: string; bare: string };

function proseLines(text: string): Line[] {
  const lines: Line[] = [];
  let code = false;
  for (const raw of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(raw)) code = !code;
    else if (!code) lines.push({ raw, bare: raw.replace(/`[^`\n]*`/g, '') });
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
  const lines = proseLines(trimmed).map((line) => line.bare);
  return lines.some((line) => asks(line) || tableRule(line) || heading(line)) || lines.filter(listItem).length >= 2;
}

const namesQuestions = (line: string): boolean => /\bquestions? for you\b/i.test(line) || /^[\s#>*_]*(open\s+)?questions?\s*([(:*]|$)/i.test(line);
const speaksToUser = /\b(you|(shall|should|may|can|could|do) (i|we)|want me)\b/i;
const asksUser = (line: string): boolean => line.split(/(?<=[.!?])\s+/).some((sentence) => asks(sentence) && speaksToUser.test(sentence));
const listMark = /^\s*(?:[-*+]|\d+[.)])\s+/;

function askedIn(text: string, reply: boolean): string[] {
  let named = false;
  return proseLines(text.trim()).flatMap(({ raw, bare: line }) => {
    if (/^\s*\|/.test(line)) return [];
    const bare = line.replace(/"[^"\n]*"|“[^”\n]*”/g, '');
    const names = namesQuestions(bare);
    named ||= names;
    return names || (reply || named ? asks(bare) : asksUser(bare)) ? [plainMarkdown(raw.replace(listMark, '')).trim()] : [];
  });
}

const promptKinds = new Set<ChatRow['kind']>(['prompt', 'command', 'shell']);

export function openQuestionOf(rows: readonly ChatRow[], closed: string | null = null): OpenQuestion | null {
  const turns = rows.slice(rows.findLastIndex((row) => promptKinds.has(row.kind)) + 1).filter((row) => row.kind === 'turn');
  for (const turn of turns.slice(0, -1).toReversed()) {
    const notes = turn.work.flatMap((item) => (item.kind === 'note' && item.forYou === true ? [{ target: `item:${item.id}`, lines: askedIn(item.text, false) }] : []));
    const open = [{ target: `reply:${turn.id}`, lines: askedIn(turn.reply, true) }, ...notes.toReversed()].find((item) => item.lines.length > 0);
    if (open !== undefined) return open.target === closed ? null : open;
  }
  return null;
}
