import { expect, test } from 'vitest';
import type { ChatRow } from '@harness/protocol/chat';
import { stillSending } from './sending.ts';

const at = Date.parse('2026-12-01T10:00:00.000Z');

const sent = (id: string, text: string) => ({ id, parts: [{ kind: 'text' as const, text }], at });

const prompt = (id: string, text: string, time = '2026-12-01T10:00:01.000Z'): ChatRow => ({ kind: 'prompt', id, text, time, pastes: [] });

test('a sent Prompt shows until the transcript has it, by its ID or by its text', () => {
  expect(stillSending([], [sent('p1', 'Fix the build')])).toEqual([{ kind: 'prompt', id: 'p1', text: 'Fix the build', time: '2026-12-01T10:00:00.000Z', pastes: [], sending: true }]);
  expect(stillSending([prompt('p1', 'Fix the build')], [sent('p1', 'Fix the build')])).toEqual([]);
  expect(stillSending([prompt('other', 'Fix  the build\n')], [sent('p1', 'Fix the build')])).toEqual([]);
});

test('an older Prompt with the same text does not hide the new one, and one row counts for one Prompt', () => {
  expect(stillSending([prompt('old', 'go on', '2026-12-01T09:00:00.000Z')], [sent('p1', 'go on')])).toHaveLength(1);
  expect(stillSending([prompt('other', 'go on')], [sent('p1', 'go on'), sent('p2', 'go on')]).map((row) => row.id)).toEqual(['p2']);
});

test('a slash command waits as a command row', () => {
  expect(stillSending([], [sent('c1', '/model opus')])).toMatchObject([{ kind: 'command', id: 'c1', command: '/model opus', sending: true }]);
});

test('a /compact says no more that it is on its way while Claude Code compacts, and it keeps its time', () => {
  expect(stillSending([], [sent('c1', '/compact Keep the jump')], true)).toEqual([{ kind: 'command', id: 'c1', command: '/compact Keep the jump', output: '', time: '2026-12-01T10:00:00.000Z' }]);
  expect(stillSending([], [sent('c1', '/compact')], false)).toMatchObject([{ sending: true }]);
  expect(stillSending([], [sent('p1', 'Go on')], true)).toMatchObject([{ sending: true }]);
});
