import { expect, test } from 'vitest';
import type { DraftPart } from '@harness/protocol/draft';
import { menuAfter, menuHolds, takesEnter, type BoxMenu } from './boxMenu.ts';
import { completed, menuQuery, type MenuCommand } from './SlashMenu.tsx';
import { mentioned, mentionQuery } from './MentionMenu.tsx';

const commands: MenuCommand[] = [
  { name: 'team:lead', description: '', argumentHint: '[subagent model] [effort]', skill: true },
  { name: 'model', description: '', argumentHint: '[name]', skill: false },
];

const draft = (text: string, cursor = text.length) => ({ parts: [{ kind: 'text', text }] as DraftPart[], cursor });

const typed = (text: string, old: BoxMenu | null = null): BoxMenu | null => menuAfter(old, draft(text), commands, true);

const enter = (text: string): boolean | null => {
  const menu = typed(text);
  return menu === null ? null : takesEnter(menu);
};

test('only typing opens a menu, and an edit of the same word keeps the menu that is open', () => {
  expect(menuAfter(null, draft('/mo'), commands, false)).toBeNull();
  const open = typed('/mo');
  expect(open).toMatchObject({ kind: 'slash', from: 0, to: 3, closed: false });
  expect(menuAfter(open, draft('/mod'), commands, false)).toMatchObject({ kind: 'slash', to: 4 });
  expect(menuAfter(open, draft('/mod @src'), commands, false)).toBeNull();
});

test('a menu that Esc closed stays closed for its word, and the next word opens one again', () => {
  const closed = { ...(typed('/team:lead ') as BoxMenu), closed: true };
  expect(typed('/team:lead o', closed)?.closed).toBe(true);
  expect(typed('/team:lead opus ', closed)?.closed).toBe(false);
});

test('a menu holds while the caret is in its word', () => {
  const slash = typed('Use /tea') as BoxMenu;
  expect([3, 4, 5, 8, 9].map((at) => menuHolds(slash, at))).toEqual([false, false, true, true, false]);
  const value = menuAfter(null, draft('/team:lead op high', 13), commands, true) as BoxMenu;
  expect([10, 11, 13, 14].map((at) => menuHolds(value, at))).toEqual([false, true, true, false]);
});

test('Enter takes a row only after a letter of it, or a "/" at the start of a line', () => {
  expect(enter('/')).toBe(true);
  expect(enter('Fix it\n/')).toBe(true);
  expect(enter('this /')).toBe(false);
  expect(enter('this /t')).toBe(true);
  expect(enter('Read @')).toBe(false);
  expect(enter('Read @ma')).toBe(true);
  expect(enter('/team:lead ')).toBe(false);
  expect(enter('/team:lead o')).toBe(true);
});

test('a pick replaces the rest of its own word, keeps other text and paste chips, and adds no second space', () => {
  const pick = (text: string, cursor: number) => completed(draft(text, cursor), menuQuery(draft(text, cursor)) as NonNullable<ReturnType<typeof menuQuery>>, 'team:lead');
  expect(pick('/teafix it', 4)).toEqual(draft('/team:lead fix it', 11));
  expect(pick('/team:le now', 4)).toEqual(draft('/team:lead now', 11));
  const chip: DraftPart = { kind: 'paste', id: 1, text: 'a\nb\nc\nd' };
  const mixed = { parts: [chip, { kind: 'text', text: '\n/lea' }] as DraftPart[], cursor: 6 };
  expect(completed(mixed, menuQuery(mixed) as NonNullable<ReturnType<typeof menuQuery>>, 'team:lead')).toEqual({ parts: [chip, { kind: 'text', text: '\n/team:lead ' }], cursor: 13 });
  const file = { kind: 'file', label: 'src/main.ts', insert: '@src/main.ts' };
  const at = draft('see @src/main.ts now', 9);
  expect(mentioned(at, mentionQuery(at) as NonNullable<ReturnType<typeof mentionQuery>>, file)).toEqual(draft('see @src/main.ts now', 17));
});
