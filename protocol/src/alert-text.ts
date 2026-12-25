import { plainMarkdown } from './plain.ts';
import { day, sameDay } from './when.ts';

const dayMs = 24 * 60 * 60 * 1000;

const plainKinds: readonly string[] = ['finished', 'prompt', 'question', 'plan'];

export const noText = /^Finished(?= · |$)/;

export function alertText(kind: string, text: string, at: number, prompt: string | undefined, now: number): string {
  if (kind === 'limit' || kind === 'forecast') return sameDay(at, now) ? text : text.replace(/\b(today|tomorrow) (?=\d\d:\d\d)/, (_whole, word: string) => (word === 'today' ? '' : `${day(at + dayMs, now)} `));
  if (kind === 'error' && text.startsWith('[ede_diagnostic]')) return 'Claude Code stopped the Turn and gave no reason.';
  if (!plainKinds.includes(kind)) return text;
  const plain = plainMarkdown(text).trim() || (kind === 'finished' ? 'Finished' : text);
  return kind === 'finished' && prompt !== undefined && prompt !== '' ? plain.replace(noText, () => `Finished: ${plainMarkdown(prompt)}`) : plain;
}

export const peerTextLimit = 300;

export function peerAlertText(text: string): string {
  const line = text.replace(/[\s\p{Cc}]+/gu, ' ').trim();
  return line.length <= peerTextLimit ? line : `${line.slice(0, peerTextLimit - 1).replace(/[\ud800-\udbff]$/, '').trimEnd()}…`;
}
