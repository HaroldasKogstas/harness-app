import { expect, test } from 'vitest';
import { byTime, directiveNote, microManage, parseDirectives, withNote, withoutNote } from './directives.ts';

test('a Prompt with no directive line gives null, and a directive counts only at the start of a line', () => {
  expect(parseDirectives('Fix the build')).toBeNull();
  expect(parseDirectives('Read /weekly 20/30 in the docs')).toBeNull();
  expect(parseDirectives('/weeklyx 20/30')).toBeNull();
  expect(parseDirectives('Fix the build\n  /weekly 20/30')?.weekly).toEqual({ aim: { value: 20, absolute: false }, cap: { value: 30, absolute: false } });
});

test('the default Prompt template parses with no error', () => {
  const found = parseDirectives(`Rewrite the physics.\n${microManage}`);
  expect(found?.errors).toEqual([]);
  expect(found?.overseer).toBe(true);
  expect(found?.weekly).toEqual({ aim: { value: 20, absolute: false }, cap: { value: 30, absolute: false } });
  expect(found?.weeklyFable).toEqual({ aim: { value: 25, absolute: false }, cap: { value: 40, absolute: false } });
  expect(found?.by).toEqual({ kind: 'clock', date: null, tomorrow: false, hours: 9, minutes: 0 });
  expect(found?.subagents).toEqual([{ model: 'opus', efforts: ['high', 'xhigh', 'max'] }]);
  expect(found?.overseers).toEqual([{ model: 'fable', efforts: ['xhigh', 'max'] }]);
  expect(found?.lines).toHaveLength(8);
});

test('a budget line takes points, marks, a mix, and one number for the cap', () => {
  expect(parseDirectives('/weekly @62/@77')?.weekly).toEqual({ aim: { value: 62, absolute: true }, cap: { value: 77, absolute: true } });
  expect(parseDirectives('/weekly 20/@77')?.weekly).toEqual({ aim: { value: 20, absolute: false }, cap: { value: 77, absolute: true } });
  expect(parseDirectives('/weekly-fable 20%')?.weeklyFable).toEqual({ aim: null, cap: { value: 20, absolute: false } });
  for (const bad of ['/weekly', '/weekly abc', '/weekly 30/20', '/weekly 0/10', '/weekly 20/30/40', '/weekly 120']) {
    const found = parseDirectives(bad);
    expect(found?.weekly, bad).toBeNull();
    expect(found?.errors.map((error) => error.line), bad).toEqual([bad]);
  }
});

test('each range line counts for its own model, and a missing side is open', () => {
  const found = parseDirectives('/sub-max opus xhigh\n/sub-min opus medium\n/overseer-min fable xhigh\n/overseer-max fable max\n/overseer-min opus max\n/sub-min sonnet high');
  expect(found?.subagents).toEqual([
    { model: 'opus', efforts: ['medium', 'high', 'xhigh'] },
    { model: 'sonnet', efforts: ['high', 'xhigh', 'max'] },
  ]);
  expect(found?.overseers).toEqual([
    { model: 'fable', efforts: ['xhigh', 'max'] },
    { model: 'opus', efforts: ['max'] },
  ]);
  const crossed = parseDirectives('/sub-min opus max\n/sub-max opus high');
  expect(crossed?.subagents).toEqual([]);
  expect(crossed?.errors).toHaveLength(1);
  expect(parseDirectives('/sub-min opus')?.errors).toHaveLength(1);
  expect(parseDirectives('/sub-min high')?.errors).toHaveLength(1);
});

test('the count lines take whole numbers, and the fewest cannot be above the most', () => {
  expect(parseDirectives('/min-agents 2\n/max-agents 6')).toMatchObject({ minAgents: 2, maxAgents: 6, errors: [] });
  expect(parseDirectives('/max-agents 0')?.errors).toHaveLength(1);
  expect(parseDirectives('/min-agents 8\n/max-agents 6')).toMatchObject({ minAgents: null, maxAgents: 6 });
});

test('a time is the next such time of the clock, a day, or a span', () => {
  const now = new Date(2026, 0, 30, 22, 0).getTime();
  const at = (text: string): number | null => {
    const by = parseDirectives(`/by ${text}`)?.by ?? null;
    return by === null ? null : byTime(by, now);
  };
  expect(at('09:00')).toBe(new Date(2026, 0, 31, 9, 0).getTime());
  expect(at('23:30')).toBe(new Date(2026, 0, 30, 23, 30).getTime());
  expect(at('tomorrow 23:30')).toBe(new Date(2026, 0, 31, 23, 30).getTime());
  expect(at('2026-02-02 09:00')).toBe(new Date(2026, 1, 2, 9, 0).getTime());
  expect(at('12h')).toBe(now + 12 * 3_600_000);
  expect(at('1h30m')).toBe(now + 90 * 60_000);
  expect(at('25:00')).toBeNull();
  expect(at('soon')).toBeNull();
});

test('the note goes after the Prompt, or before a Prompt that starts with a directive, and the chat text has no note', () => {
  const found = parseDirectives('/overseer\n/weekly abc');
  const note = directiveNote(found ?? ({} as never), { role: 'You are the overseer.', rules: 'Rules.', budget: [] });
  expect(note).toContain('You are the overseer.');
  expect(note).toContain('/weekly abc');
  expect(note).not.toContain('Rules.');
  const first = withNote('/overseer\nFix the build', note);
  expect(first.startsWith('<harness-directives>')).toBe(true);
  expect(withoutNote(first)).toBe('/overseer\nFix the build');
  const last = withNote('/harness:crew opus\nFix the build\n/max-agents 3', note);
  expect(last.startsWith('/harness:crew opus')).toBe(true);
  expect(withoutNote(last)).toBe('/harness:crew opus\nFix the build\n/max-agents 3');
  expect(withNote('Fix the build\n/max-agents 3', note).startsWith('Fix the build\n/max-agents 3\n\n<harness-directives>')).toBe(true);
});
