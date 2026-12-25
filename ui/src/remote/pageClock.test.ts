import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ago, stamp } from '@harness/protocol/when';

const real = Date;
const noon = new Date(2026, 11, 25, 12).getTime();
const hour = 60 * 60_000;
let trip = 0;

beforeEach(() => {
  vi.resetModules();
  trip = 0;
  let asked = false;
  vi.spyOn(performance, 'now').mockImplementation(() => ((asked = !asked) ? 0 : trip));
});

afterEach(() => {
  globalThis.Date = real;
  vi.restoreAllMocks();
});

async function page() {
  const { asksClock, hearsClock } = await import('./pageClock.ts');
  return (pcNow: number, ms = 40): void => {
    trip = ms;
    asksClock(true);
    hearsClock(pcNow);
  };
}

test('a page of another PC reads the clock of that PC, so its times are right while the clock of this PC is two hours ahead', async () => {
  const here = vi.spyOn(real, 'now').mockReturnValue(noon + 2 * hour);
  const hears = await page();
  expect(ago(noon - 60_000)).toBe('2h');
  hears(noon, 0);
  expect([Date.now(), new Date().getTime(), ago(noon - 60_000), stamp(noon - 60_000)]).toEqual([noon, noon, '1m', '11:59']);
  here.mockReturnValue(noon + 2 * hour + 1000);
  expect(Date.now()).toBe(noon + 1000);
  const day = new Date(2026, 0, 2);
  expect([day instanceof Date, day instanceof real, new real(0) instanceof Date, day.getDate(), Date.parse('2026-01-02T00:00:00Z'), Date.UTC(2026, 0, 2)]).toEqual([true, true, true, 2, 1767312000000, 1767312000000]);
});

test('a small difference and a slow answer change nothing, and the page goes back to its own clock when the clocks are the same again', async () => {
  const here = vi.spyOn(real, 'now').mockReturnValue(noon);
  const hears = await page();
  hears(noon - 900);
  expect(globalThis.Date).toBe(real);
  hears(noon - 20_000, 20_000);
  expect(globalThis.Date).toBe(real);
  hears(noon - hour, 0);
  hears(noon - hour - 400);
  expect(Date.now()).toBe(noon - hour);
  here.mockReturnValue(noon - hour);
  hears(noon - hour);
  expect(globalThis.Date).toBe(real);
});
