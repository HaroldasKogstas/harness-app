import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';
import { openBudgets, type Budgets } from './budgets.ts';

type Reading = { limit: string; percent: number; resetsAt: number | null; asOf: number };

const hour = 3_600_000;
const start = new Date(2026, 0, 30, 22, 0).getTime();

function setup(first: Reading[]) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE budgets (session_id TEXT PRIMARY KEY, data TEXT NOT NULL, set_at INTEGER NOT NULL)');
  const state = { now: start, readings: first, active: true, told: [] as string[], notices: [] as string[], held: false };
  const budgets: Budgets = openBudgets({
    db,
    now: () => state.now,
    readings: () => state.readings,
    active: () => state.active,
    tell: (_sessionId, text) => (state.told.push(text), true),
    notice: (_sessionId, text) => void state.notices.push(text),
    hold: (on) => void (state.held = on),
    texts: () => ({ role: 'ROLE', rules: 'RULES' }),
  });
  const read = (limit: string, percent: number, resetsAt = start + 100 * hour): void => {
    state.readings = [...state.readings.filter((reading) => reading.limit !== limit), { limit, percent, resetsAt, asOf: state.now }];
    budgets.check();
  };
  return { state, budgets, read };
}

const weekly = (percent: number, asOf = start): Reading => ({ limit: 'seven_day', percent, resetsAt: start + 100 * hour, asOf });

test('a Prompt with budget lines sets the marks from the reading of that moment, and the note holds them', () => {
  const { state, budgets } = setup([weekly(42)]);
  expect(budgets.prompt('s1', 'Fix the build')).toBeNull();
  const note = budgets.prompt('s1', 'Fix the build\n/overseer\n/weekly 20/35\n/by 09:00') ?? '';
  expect(note).toContain('ROLE');
  expect(note).toContain('RULES');
  expect(note).toContain('Weekly limit: 42% now. Start 42%, aim 62%, cap 77%.');
  expect(note).toContain('Time: aim to finish by 2026-01-31 09:00.');
  expect(state.notices).toEqual(['Budget set. Weekly limit: 42% now, aim 62%, cap 77%. Finish by 2026-01-31 09:00.']);
  expect(state.held).toBe(true);
  expect(budgets.request({ action: 'status', sessionId: 's1' })).toContain('/weekly 20/35\n/by 2026-01-31 09:00');
});

test('the Harness tells each step one time, and only the highest step that is reached', () => {
  const { state, budgets, read } = setup([weekly(42)]);
  budgets.prompt('s1', '/weekly 20/30');
  read('seven_day', 51);
  expect(state.told).toEqual([]);
  read('seven_day', 52);
  expect(state.told).toHaveLength(1);
  expect(state.told[0]).toContain('Half of the aim of the Weekly limit is spent.');
  read('seven_day', 53);
  expect(state.told).toHaveLength(1);
  read('seven_day', 68);
  expect(state.told).toHaveLength(2);
  expect(state.told[1]).toContain('Half of the room between the aim and the cap of the Weekly limit is spent.');
  expect(state.told[1]).not.toContain('The aim of the Weekly limit is passed.');
  read('seven_day', 70);
  expect(state.told).toHaveLength(3);
  expect(state.told[2]).toContain('Stop now');
  read('seven_day', 75);
  expect(state.told).toHaveLength(3);
  expect(budgets.request({ action: 'status', sessionId: 's1' })).toContain('/weekly 0.1/0.1');
});

test('a message waits while the Session does not work', () => {
  const { state, budgets, read } = setup([weekly(42)]);
  budgets.prompt('s1', '/weekly 20/30');
  state.active = false;
  read('seven_day', 55);
  expect(state.told).toEqual([]);
  state.active = true;
  budgets.check();
  expect(state.told).toHaveLength(1);
});

test('the spend counts on through a reset of the limit, and a lower reading with no reset changes nothing', () => {
  const { state, budgets, read } = setup([weekly(90)]);
  budgets.prompt('s1', '/weekly 20/30');
  read('seven_day', 96);
  read('seven_day', 95.4);
  expect(budgets.request({ action: 'status', sessionId: 's1' })).toContain('Spent 6 of 20 points to the aim');
  read('seven_day', 3, start + 268 * hour);
  expect(budgets.request({ action: 'status', sessionId: 's1' })).toContain('Spent 9 of 20 points to the aim');
  read('seven_day', 5, start + 268 * hour);
  expect(state.told.at(-1)).toContain('Half of the aim of the Weekly limit is spent.');
  expect(budgets.request({ action: 'status', sessionId: 's1' })).toContain('after a reset of the limit');
});

test('an old reading does not set the start, a mark below the reading sets no budget, and done ends the budget', () => {
  const { state, budgets, read } = setup([weekly(42, start - hour)]);
  const note = budgets.prompt('s1', '/weekly @62/@77') ?? '';
  expect(note).toContain('the Harness has no reading yet');
  budgets.check();
  expect(budgets.request({ action: 'status', sessionId: 's1' })).toContain('no reading yet');
  read('seven_day', 47);
  expect(budgets.request({ action: 'status', sessionId: 's1' })).toContain('Start 47%, aim 62%, cap 77%.');
  expect(budgets.request({ action: 'done', sessionId: 's1' })).toContain('ended');
  expect(budgets.request({ action: 'status', sessionId: 's1' })).toContain('no budget');
  expect(state.held).toBe(false);
  const late = budgets.prompt('s2', '/weekly @40') ?? '';
  expect(late).toContain('at or above the cap');
  expect(budgets.request({ action: 'status', sessionId: 's2' })).toContain('no budget');
});

test('a time to aim for gives one message at half of the time and one at the time', () => {
  const { state, budgets } = setup([]);
  budgets.prompt('s1', '/by 10h');
  state.now = start + 4 * hour;
  budgets.check();
  expect(state.told).toEqual([]);
  state.now = start + 5 * hour;
  budgets.check();
  budgets.check();
  expect(state.told).toHaveLength(1);
  expect(state.told[0]).toContain('Half of the time is used.');
  state.now = start + 10 * hour;
  budgets.check();
  expect(state.told[1]).toContain('The time to aim for has passed.');
});
