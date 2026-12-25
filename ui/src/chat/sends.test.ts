import { expect, test } from 'vitest';
import { queuedIn, sendOf, sendsIn, withoutEnded, withoutQueued, withSends, type Send } from './sends.ts';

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

test('a Prompt that goes to the queue of a Session shows only there, until the PC has it', () => {
  const going = sendOf('p1', 'tab-1', 's1', [{ kind: 'text', text: 'run the tests' }, { kind: 'file', text: '', name: 'clock.png', path: 'C:\\work\\demo\\clock.png', size: 1, mime: 'image/png' }]).map((send) => ({ ...send, queue: true as const }));
  const sends = [...going, ...sendOf('p2', 'tab-1', 's1', text('two'))];
  expect(queuedIn(sends, 's1')).toEqual([{ uuid: 'p1', text: 'run the tests', files: 'clock.png', later: false, sending: true }]);
  expect(queuedIn(sends, 's2')).toEqual([]);
  expect(sendsIn(sends, 'tab-1', 's1').map((row) => row.id)).toEqual(['p2']);
  expect(withoutQueued(sends, () => true)).toBe(sends);
  expect(ids(withoutQueued(sends, () => false))).toEqual(['p2']);
});

test('the end of a Turn takes the Prompts of its Session that never came back, also of the Tab that started it', () => {
  const sends = [...sendOf('p1', 'tab-1', null, text('one')), ...sendOf('p2', 'tab-1', 's1', text('two')), ...sendOf('p3', 'tab-2', 's2', text('three')), ...sendOf('p4', 'tab-3', null, text('four'))];
  const left = withoutEnded(sends, ['s1'], (tab) => (tab === 'tab-1' ? 's1' : null));
  expect(ids(left)).toEqual(['p3', 'p4']);
  expect(withoutEnded(left, ['s9'], () => null)).toBe(left);
  expect(withoutEnded(left, ['s2'], () => null, (id) => id === 'p3')).toBe(left);
  expect(sendsIn(left, 'tab-2', 's2').map((row) => row.id)).toEqual(['p3']);
});
