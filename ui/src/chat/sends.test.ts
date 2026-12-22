import { expect, test } from 'vitest';
import { sendOf, sendsIn, withoutEnded, withSends, type Send } from './sends.ts';

const text = (words: string) => [{ kind: 'text' as const, text: words }];
const ids = (sends: readonly Send[]): string[] => sends.map((send) => send.row.id);

test('a New Session page shows the same Prompt one time, because the engine server drops the second one while the Session starts', () => {
  const first = withSends([], sendOf('p1', 'tab-1', null, text('Fix the build')));
  expect(ids(withSends(first, sendOf('p2', 'tab-1', null, text('Fix the build'))))).toEqual(['p1']);
  expect(ids(withSends(first, sendOf('p2', 'tab-1', null, text('Run the tests'))))).toEqual(['p1', 'p2']);
  expect(ids(withSends(first, sendOf('p2', 'tab-2', null, text('Fix the build'))))).toEqual(['p1', 'p2']);
  const open = withSends([], sendOf('p1', 'tab-1', 's1', text('go on')));
  expect(ids(withSends(open, sendOf('p2', 'tab-1', 's1', text('go on'))))).toEqual(['p1', 'p2']);
});

test('the end of a Turn takes the Prompts of its Session that never came back, also of the Tab that started it', () => {
  const sends = [...sendOf('p1', 'tab-1', null, text('one')), ...sendOf('p2', 'tab-1', 's1', text('two')), ...sendOf('p3', 'tab-2', 's2', text('three')), ...sendOf('p4', 'tab-3', null, text('four'))];
  const left = withoutEnded(sends, ['s1'], (tab) => (tab === 'tab-1' ? 's1' : null));
  expect(ids(left)).toEqual(['p3', 'p4']);
  expect(withoutEnded(left, ['s9'], () => null)).toBe(left);
  expect(sendsIn(left, 'tab-2', 's2').map((row) => row.id)).toEqual(['p3']);
});
