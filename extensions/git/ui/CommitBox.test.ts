import { expect, test } from 'vitest';
import { coAuthorAt, freshLast, wrapAt } from './CommitBox.tsx';

test('Wrap at the guide fills each paragraph and bullet to the column, and keeps code, trailers, and blank lines', () => {
  const text = [
    'This paragraph is long enough that it must wrap at the guide of twenty',
    'and this line joins it.',
    '',
    '- a bullet that wraps with an indent',
    '  more text of the bullet',
    '1. a numbered item here',
    '    code line that stays as it is even when it is long',
    'Co-authored-by: Somebody With A Long Name <somebody@example.com>',
    'averyveryverylongwordthatcannotbreak ok',
  ].join('\n');
  expect(wrapAt(text, 20).split('\n')).toEqual([
    'This paragraph is',
    'long enough that it',
    'must wrap at the',
    'guide of twenty and',
    'this line joins it.',
    '',
    '- a bullet that',
    '  wraps with an',
    '  indent more text',
    '  of the bullet',
    '1. a numbered item',
    '   here',
    '    code line that stays as it is even when it is long',
    'Co-authored-by: Somebody With A Long Name <somebody@example.com>',
    'averyveryverylongwordthatcannotbreak',
    'ok',
  ]);
  expect(wrapAt('short\r\nlines', 72)).toBe('short lines');
  expect(wrapAt('', 72)).toBe('');
});

test('the co-author completion applies only after the Co-authored-by key of the line with the caret', () => {
  const text = 'Body\nco-authored-by: Ann';
  expect(coAuthorAt(text, text.length)).toEqual({ start: 21, end: text.length, query: 'Ann' });
  expect(coAuthorAt(text, 3)).toBeNull();
  expect(coAuthorAt(text, 8)).toBeNull();
  expect(coAuthorAt('Co-authored-by:', 15)).toEqual({ start: 15, end: 15, query: '' });
});

test('Amend right after a commit takes the message of that commit while the data still names the commit before it', () => {
  const before = { sha: 'aaa', subject: 'Merge branch main', description: '', pushed: true };
  const committed = { was: 'aaa', last: { sha: '', subject: 'Day commit', description: 'Body', pushed: false } };
  expect(freshLast(before, committed)?.subject).toBe('Day commit');
  expect(freshLast(null, { was: null, last: committed.last })?.subject).toBe('Day commit');
  const read = { sha: 'bbb', subject: 'Day commit', description: 'Body', pushed: false };
  expect(freshLast(read, committed)).toBe(read);
  expect(freshLast(before, null)).toBe(before);
});
