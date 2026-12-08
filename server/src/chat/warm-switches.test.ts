import { expect, test } from 'vitest';
import type { ChatRow } from '@harness/protocol/chat';
import type { WarmSwitch } from '@harness/protocol/keep-warm';
import { withWarmSwitches } from './warm-switches.ts';

const at = (minute: number): number => Date.UTC(2026, 0, 1, 10, minute);
const iso = (minute: number): string => new Date(at(minute)).toISOString();

const prompt = (id: string, minute: number): ChatRow => ({ kind: 'prompt', id, text: id, time: iso(minute), pastes: [] });
const turn = (id: string, minute: number | null): ChatRow => ({
  kind: 'turn',
  id,
  work: [],
  counts: { tools: 0, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 },
  reply: '',
  end: 'reply',
  ms: null,
  started: minute === null ? null : iso(minute),
  model: null,
  finished: null,
  outputTokens: null,
});
const warm = (id: number, minute: number, on = true): WarmSwitch => ({ id, at: at(minute), on, until: null, minutes: null, cause: 'you' });

const order = (rows: readonly ChatRow[], switches: readonly WarmSwitch[]): string[] => withWarmSwitches(rows, switches).map((row) => row.id);

test('a switch row goes after the last row that is not newer than it', () => {
  const rows = [prompt('a', 1), turn('ta', 2), { kind: 'forks', id: 'forks', forks: [] } as ChatRow, prompt('b', 5), turn('tb', 6)];
  expect(order(rows, [])).toEqual(['a', 'ta', 'forks', 'b', 'tb']);
  expect(order(rows, [warm(1, 0)])).toEqual(['warm-switch-1', 'a', 'ta', 'forks', 'b', 'tb']);
  expect(order(rows, [warm(1, 3)])).toEqual(['a', 'ta', 'warm-switch-1', 'forks', 'b', 'tb']);
  expect(order(rows, [warm(1, 5)])).toEqual(['a', 'ta', 'forks', 'b', 'warm-switch-1', 'tb']);
  expect(order(rows, [warm(2, 9, false), warm(1, 7)])).toEqual(['a', 'ta', 'forks', 'b', 'tb', 'warm-switch-1', 'warm-switch-2']);
  expect(order(rows, [warm(2, 3, false), warm(1, 3)])).toEqual(['a', 'ta', 'warm-switch-1', 'warm-switch-2', 'forks', 'b', 'tb']);
});

test('a row with no time does not move the place, and the place holds deep in a long chat', () => {
  expect(order([prompt('a', 1), turn('ta', null), prompt('b', 8)], [warm(1, 4)])).toEqual(['a', 'warm-switch-1', 'ta', 'b']);
  const rows = Array.from({ length: 50 }, (_, index) => [prompt(`p${index}`, index), turn(`t${index}`, index)]).flat();
  const placed = order(rows, [warm(1, 40)]);
  expect(placed.slice(placed.indexOf('warm-switch-1') - 1, placed.indexOf('warm-switch-1') + 2)).toEqual(['t40', 'warm-switch-1', 'p41']);
  expect(order([], [warm(1, 4)])).toEqual(['warm-switch-1']);
});
