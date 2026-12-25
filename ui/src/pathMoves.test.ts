import { expect, test } from 'vitest';
import type { Draft } from '@harness/protocol/draft';
import { movedDraft, wholeText } from './pathMoves.ts';

const text = (value: string, cursor = value.length): Draft => ({ parts: [{ kind: 'text', text: value }], cursor });

test('the paths change in place: the quotes, a line number, and the text around them stay, and the caret keeps its place in the text', () => {
  const draft = text('See "C:\\work\\a b.png" and C:\\work\\c.ts:12, then fix it.', 40);
  const moves = [
    { index: 26, path: 'C:\\work\\c.ts', to: 'D:\\repos\\demo\\c.ts' },
    { index: 5, path: 'C:\\work\\a b.png', to: '\\\\desk-pc\\C\\work\\a b.png' },
  ];
  const next = movedDraft(draft, moves);
  expect(next.parts).toEqual([{ kind: 'text', text: 'See "\\\\desk-pc\\C\\work\\a b.png" and D:\\repos\\demo\\c.ts:12, then fix it.' }]);
  expect(next.cursor).toBe(40 + 9 + 6);
  expect(movedDraft(next, [{ index: 5, path: '\\\\desk-pc\\C\\', to: 'C:\\' }, { index: 35, path: 'D:\\repos\\demo\\c.ts', to: 'C:\\work\\c.ts' }])).toEqual(draft);
});

test('a caret inside a path goes to its end, and a caret before a path does not move', () => {
  const moves = [{ index: 4, path: 'C:\\a.png', to: '\\\\desk-pc\\C\\a.png' }];
  expect(movedDraft(text('See C:\\a.png now', 8), moves).cursor).toBe(4 + '\\\\desk-pc\\C\\a.png'.length);
  expect(movedDraft(text('See C:\\a.png now', 4), moves).cursor).toBe(4);
});

test('text that you typed while the answer was on its way moves the place, and a path that is gone stays gone', () => {
  const moves = [{ index: 0, path: 'C:\\a.png', to: 'D:\\a.png' }, { index: 9, path: 'C:\\b.png', to: 'D:\\b.png' }];
  expect(movedDraft(text('Look: C:\\a.png C:\\b.png ok'), moves).parts).toEqual([{ kind: 'text', text: 'Look: D:\\a.png D:\\b.png ok' }]);
  expect(movedDraft(text('Look: C:\\b.png'), moves).parts).toEqual([{ kind: 'text', text: 'Look: D:\\b.png' }]);
  const none = text('Look');
  expect(movedDraft(none, moves)).toBe(none);
});

test('the paths in a pasted block change too, each at its own place, an attached file and a very long block stay as they are, and the caret counts a block as one letter', () => {
  const long = `C:\\a.png\n${'x'.repeat(20_000)}`;
  const draft: Draft = {
    parts: [
      { kind: 'text', text: 'Log ' },
      { kind: 'paste', id: 1, text: 'C:\\a.png\nC:\\b.png\n3\n4' },
      { kind: 'text', text: ' and C:\\a.png' },
      { kind: 'paste', id: 2, text: long },
      { kind: 'file', text: '', name: 'a.png', path: 'C:\\a.png', size: 1, mime: 'image/png' },
      { kind: 'paste', id: 3, text: '1\n2\n3\nC:\\b.png' },
    ],
    cursor: 18,
  };
  const text = wholeText(draft);
  const moves = [...text.matchAll(/C:\\([ab])\.png/g)].map((found) => ({ index: found.index, path: found[0], to: `D:\\x\\${found[1]}.png` }));
  expect(moves).toHaveLength(4);

  const next = movedDraft(draft, moves);

  expect(next.parts).toEqual([
    { kind: 'text', text: 'Log ' },
    { kind: 'paste', id: 1, text: 'D:\\x\\a.png\nD:\\x\\b.png\n3\n4' },
    { kind: 'text', text: ' and D:\\x\\a.png' },
    { kind: 'paste', id: 2, text: long },
    draft.parts[4],
    { kind: 'paste', id: 3, text: '1\n2\n3\nD:\\x\\b.png' },
  ]);
  expect(next.cursor).toBe(20);
});
