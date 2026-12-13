import { expect, test } from 'vitest';
import { goingFace } from './goingFace.ts';

const now = Date.parse('2026-12-13T10:00:00Z');

test('the Keep going toggle shows no text while it is off, while the Session works, and while a block holds it, and a countdown to the next keep-going Prompt while the Session is idle', () => {
  expect(goingFace(false, undefined, now, 10)).toEqual({ lead: '', tone: 'off', hover: 'Keep going: the Harness sends a Prompt after 10 idle minutes. Click to turn it on.', wait: null });
  expect(goingFace(true, undefined, now, 1)).toMatchObject({ lead: '', tone: 'on', hover: 'Keep going is on: the Harness sends a Prompt after 1 idle minute.' });
  expect(goingFace(true, { next: null, limit: null, blocked: null }, now, 10)).toMatchObject({ lead: '', tone: 'on', wait: null });
  expect(goingFace(true, { next: null, limit: null, blocked: 'the quit waits' }, now, 10)).toMatchObject({ lead: '', tone: 'blocked', wait: null });
  expect(goingFace(true, { next: now + 9 * 60_000 + 42_000, limit: null, blocked: null }, now, 10)).toMatchObject({ lead: 'in 9:42', tone: 'on', wait: 1000 });
  expect(goingFace(true, { next: now + 2 * 3_600_000, limit: '5-hour limit', blocked: null }, now, 10)).toMatchObject({ lead: 'in 2h 00m', tone: 'blocked', wait: 60_000 });
});
