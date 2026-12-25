import type { HookWords } from '@harness/extension-api';
import { hookReason } from '../transcript/hook-words.ts';

const withReason = (words: string, text: string): string => (text === '' ? `${words}.` : `${words}: ${text}`);

export function hookText({ kind, name, text }: HookWords): string {
  switch (kind) {
    case 'says':
      return `A hook says: ${text}`;
    case 'failed':
      return withReason(`The hook ${name} failed`, text);
    case 'late':
      return `The hook ${name} took too long, so Claude Code went on without it.`;
    case 'objected':
      return withReason('A hook told Claude', text);
    case 'again':
      return withReason('A hook sent Claude back to work', text);
    case 'ended':
      return withReason('A hook ended this Turn', text);
  }
}

export function promptStopOf(text: string): string | null {
  const found = /^\w+ operation blocked by hook:\s*([\s\S]*?)(?:\n\nOriginal prompt: ([\s\S]*))?$/.exec(text.trim());
  if (found === null) return null;
  const prompt = found[2]?.trim() ?? '';
  return `${withReason('A hook stopped this Prompt', hookReason(found[1] ?? ''))}${prompt === '' ? '' : `\n\n${prompt}`}`;
}
