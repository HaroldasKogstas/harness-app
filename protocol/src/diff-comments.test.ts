import { expect, test } from 'vitest';
import { commentsPrompt, isOutdated, parseCommentsPrompt, type DiffComment } from './diff-comments.ts';

const comments: DiffComment[] = [
  { id: 'a', path: 'C:\\work\\a.ts', from: 12, to: 14, diff: 'T3', quote: ['const a = 1;', 'const b = 2;', ''], text: 'Use one line.\nAnd a name.' },
  { id: 'b', path: 'C:\\work\\b.ts', from: null, to: null, diff: 'Session diff', quote: [], text: 'Why this file?' },
  { id: 'c', path: 'C:\\work\\c.ts', from: 3, to: 3, diff: 'Uncommitted', quote: ['x'], text: 'Revert this.' },
];

test('the comments go into one Prompt with one fixed Markdown block each, and the Prompt reads back into the same comments', () => {
  const text = commentsPrompt(comments);
  expect(text.split('\n').slice(0, 7)).toEqual(['**Diff comment** · `C:\\work\\a.ts:12-14` · T3', '> const a = 1;', '> const b = 2;', '> ', '', 'Use one line.', 'And a name.']);
  expect(parseCommentsPrompt(text)).toEqual(comments.map((comment, index) => ({ ...comment, id: String(index) })));
  expect(parseCommentsPrompt('Fix the parser.')).toBeNull();
});

test('a comment is outdated when the lines under it changed or left the diff, and a file comment never is', () => {
  const line = (number: number, text: string, side: 'old' | 'new' = 'new') => ({ side, number, text });
  const lines = [line(12, 'const a = 1;'), line(13, 'const b = 2;'), line(14, '')];
  expect(isOutdated(comments[0] as DiffComment, lines)).toBe(false);
  expect(isOutdated(comments[0] as DiffComment, [line(12, 'const a = 1;'), line(13, 'const b = 3;'), line(14, '')])).toBe(true);
  expect(isOutdated(comments[0] as DiffComment, [line(12, 'const a = 1;')])).toBe(true);
  expect(isOutdated(comments[1] as DiffComment, [])).toBe(false);
});

test('a comment on a removed line reads the old side, also over a range that runs into the added line after it', () => {
  const lines = [{ side: 'new' as const, number: 10, text: 'keep' }, { side: 'old' as const, number: 11, text: 'removed' }, { side: 'new' as const, number: 11, text: 'added' }];
  const removed = { from: 11, quote: ['removed'], side: { from: 'old' as const, to: 'old' as const } };
  expect(isOutdated(removed, lines)).toBe(false);
  expect(isOutdated({ ...removed, quote: ['removed', 'added'], side: { from: 'old', to: 'new' } }, lines)).toBe(false);
  expect(isOutdated({ from: 11, quote: ['removed'] }, lines)).toBe(true);
});
