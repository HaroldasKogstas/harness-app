import { draftText, type Draft } from '@harness/protocol/draft';
import { effortLevels } from '@harness/protocol/launch';
import { commandMarks, type MenuCommand } from './SlashMenu.tsx';

export type ArgSlot = { name: string; values: readonly string[]; open: boolean };

export type ArgQuery = { slot: ArgSlot; word: string; from: number; to: number };

export const modelValues = ['opus', 'sonnet', 'haiku', 'fable'] as const;

const closers: Readonly<Record<string, string>> = { '[': ']', '<': '>', '(': ')' };

function groups(hint: string): string[] {
  const found: string[] = [];
  const stack: string[] = [];
  let start = 0;
  for (let at = 0; at < hint.length; at += 1) {
    const char = hint[at] ?? '';
    if (char in closers) {
      if (stack.length === 0) start = at + 1;
      stack.push(char);
    } else if (stack.length > 0 && char === closers[stack.at(-1) ?? '']) {
      const opener = stack.pop();
      if (stack.length === 0 && opener !== '(') found.push(hint.slice(start, at));
    }
  }
  if (found.length === 0 && stack.length === 0 && !/[[\]<>()]/.test(hint) && hint.trim() !== '') found.push(hint.trim());
  return found;
}

function alternatives(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let at = 0; at < body.length; at += 1) {
    const char = body[at] ?? '';
    if (char === '[' || char === '<' || char === '(') depth += 1;
    else if ((char === ']' || char === '>' || char === ')') && depth > 0) depth -= 1;
    else if (char === '|' && depth === 0) {
      out.push(body.slice(start, at).trim());
      start = at + 1;
    }
  }
  out.push(body.slice(start).trim());
  return out.filter((item) => item !== '');
}

function slotOf(inner: string, command: string, only: boolean): ArgSlot {
  const named = /^\s*([^:|<>[\]()]+):\s*(.+)$/.exec(inner);
  const body = named?.[2] ?? inner;
  const name = (named?.[1] ?? inner).trim().replace(/^<(.*)>$/, '$1');
  const options = alternatives(body);
  const flag = options.length === 1 && /^--?[A-Za-z][\w-]*$/.test(options[0] ?? '');
  if (options.length > 1 || flag) {
    const values = options.flatMap((item) => /^(?:--?)?[A-Za-z0-9][\w.-]*(?=$|\s|[[<(])/.exec(item)?.[0] ?? []);
    if (values.length > 0) return { name, values, open: values.length < options.length };
  }
  const words = only ? `${name} ${command.slice(command.lastIndexOf(':') + 1)}` : name;
  if (/\bmodels?\b/i.test(words)) return { name, values: modelValues, open: false };
  if (/\beffort\b/i.test(words)) return { name, values: effortLevels, open: false };
  return { name, values: [], open: true };
}

export function argSlots(hint: string, command = ''): ArgSlot[] {
  const found = groups(hint);
  return found.map((inner) => slotOf(inner, command, found.length === 1));
}

function commandsIn(text: string, commands: readonly MenuCommand[]): Array<{ slots: ArgSlot[]; end: number; stop: number }> {
  const marks = commandMarks(text, commands);
  return marks.flatMap(([from, end], index) => {
    const command = commands.find((item) => item.name === text.slice(from + 1, end));
    const line = text.indexOf('\n', end);
    const stop = Math.min(line === -1 ? text.length : line, (marks[index + 1]?.[0] ?? text.length + 1) - 1);
    if (command === undefined || command.argumentHint.trim() === '' || stop <= end) return [];
    const slots = argSlots(command.argumentHint, command.name);
    return slots.length === 0 ? [] : [{ slots, end, stop }];
  });
}

const isValue = (slot: ArgSlot, word: string): boolean => slot.values.some((value) => value.toLowerCase() === word.toLowerCase());

export function argMarks(text: string, commands: readonly MenuCommand[]): Array<[number, number]> {
  return commandsIn(text, commands).flatMap((command) => {
    const words = [...text.slice(command.end, command.stop).matchAll(/\S+/g)];
    return command.slots.flatMap((slot, index): Array<[number, number]> => {
      const word = words[index];
      if (word === undefined || !(slot.open || isValue(slot, word[0]))) return [];
      const from = command.end + (word.index ?? 0);
      return [[from, from + word[0].length]];
    });
  });
}

export function argQuery(draft: Draft, commands: readonly MenuCommand[]): ArgQuery | null {
  if (draft.parts.some((part) => part.kind === 'paste')) return null;
  const text = draftText(draft.parts);
  const command = commandsIn(text, commands).find((item) => draft.cursor > item.end && draft.cursor <= item.stop);
  if (command === undefined) return null;
  const blank = (at: number): boolean => /\s/.test(text[at] ?? ' ');
  let from = draft.cursor;
  while (from > command.end && !blank(from - 1)) from -= 1;
  let to = draft.cursor;
  while (to < text.length && !blank(to)) to += 1;
  const slot = command.slots[text.slice(command.end, from).match(/\S+/g)?.length ?? 0];
  if (slot === undefined || slot.values.length === 0) return null;
  return { slot, word: text.slice(from, to), from, to };
}

export function argRows(query: ArgQuery): string[] {
  const word = query.word.toLowerCase();
  if (isValue(query.slot, word)) return [];
  return query.slot.values.filter((value) => value.toLowerCase().startsWith(word));
}

export function argTaken(draft: Draft, query: ArgQuery, value: string): Draft {
  const text = draftText(draft.parts);
  const after = text.slice(query.to);
  const spaced = /^[^\S\n]/.test(after);
  const next = `${text.slice(0, query.from)}${value}${spaced ? '' : ' '}${after}`;
  return { parts: [{ kind: 'text', text: next }, ...draft.parts.filter((part) => part.kind === 'file')], cursor: query.from + value.length + 1 };
}
