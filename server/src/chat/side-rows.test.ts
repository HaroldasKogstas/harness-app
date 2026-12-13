import { expect, test } from 'vitest';
import type { ChatRow } from '@harness/protocol/chat';
import type { SideChatEntry } from '@harness/protocol/side-chat';
import { withSideQuestions } from './side-rows.ts';

const at = (minute: number): number => Date.UTC(2026, 0, 1, 10, minute);
const iso = (minute: number): string => new Date(at(minute)).toISOString();

const prompt = (id: string, minute: number): ChatRow => ({ kind: 'prompt', id, text: id, time: iso(minute), pastes: [] });
const turn = (id: string, started: number, finished: number | null): ChatRow => ({
  kind: 'turn',
  id,
  work: [],
  counts: { tools: 0, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 },
  reply: '',
  end: finished === null ? null : 'reply',
  ms: null,
  started: iso(started),
  model: null,
  finished: finished === null ? null : iso(finished),
  outputTokens: null,
});
const entry = (id: number, minute: number): SideChatEntry => ({ id, question: `q${id}`, answer: `a${id}`, error: null, at: at(minute), model: 'Demo', effort: 'high' });

const placed = (rows: readonly ChatRow[], entries: SideChatEntry[], running: { question: string; since: number } | null = null): Array<[string, string | null]> =>
  withSideQuestions(rows, { entries, running }).map((row) => [row.id, row.kind === 'side-question' ? row.turn : null]);

test('a side question goes in at its time: before the first row, between Turns, or inside the Turn that ran at that time', () => {
  const rows = [prompt('a', 1), turn('ta', 2, 4), prompt('b', 6), turn('tb', 7, 9)];
  expect(placed(rows, [])).toEqual([['a', null], ['ta', null], ['b', null], ['tb', null]]);
  expect(placed(rows, [entry(1, 0), entry(2, 3), entry(3, 5), entry(4, 10)])).toEqual([
    ['side-question-1', null],
    ['a', null],
    ['ta', null],
    ['side-question-2', 'ta'],
    ['side-question-3', null],
    ['b', null],
    ['tb', null],
    ['side-question-4', null],
  ]);
});

test('a side question during the running Turn sits inside that Turn, also while it waits for its answer', () => {
  const rows = [prompt('a', 1), turn('ta', 2, 4), prompt('b', 6), turn('tb', 7, null)];
  expect(placed(rows, [entry(1, 8)], { question: 'now?', since: at(9) })).toEqual([
    ['a', null],
    ['ta', null],
    ['b', null],
    ['tb', null],
    ['side-question-1', 'tb'],
    ['side-question-running', 'tb'],
  ]);
});

test('a Turn with no end that is not the last Turn holds no side question', () => {
  const rows = [prompt('a', 1), turn('ta', 2, null), prompt('b', 6), turn('tb', 7, 9)];
  expect(placed(rows, [entry(1, 3)])).toEqual([['a', null], ['ta', null], ['side-question-1', null], ['b', null], ['tb', null]]);
});
