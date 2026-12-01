import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { keepWarmPing } from '@harness/protocol/keep-warm';
import { coldText, fullText, openKeepWarm, stoppedText, warmStep, workText, type KeepWarmOptions, type WarmFacts } from './keep-warm.ts';
import { migrations } from './migrations.ts';
import { openSideStore, type SideStore } from './side-store.ts';

const minute = 60_000;
const hour = 60 * minute;
const id = 'w1';

let tmp: string;
let store: SideStore;
let clock: number;
let cacheAt: number | null;
let sent: Array<[string, string]>;
let stopped: string[];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-keep-warm-'));
  store = openSideStore(path.join(tmp, 'data'), migrations);
  clock = 10 * hour;
  cacheAt = clock;
  sent = [];
  stopped = [];
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

function open(extra: Partial<KeepWarmOptions> = {}) {
  return openKeepWarm({
    db: store.db,
    now: () => clock,
    settings: () => ({ hours: 10, minutes: 55 }),
    readings: () => [],
    idle: () => true,
    blocked: () => null,
    cache: async () => ({ at: cacheAt, full: false }),
    send: (sessionId, text) => void sent.push([sessionId, text]),
    onStopped: (sessionId) => void stopped.push(sessionId),
    ...extra,
  });
}

const facts = (change: Partial<WarmFacts> = {}): WarmFacts => ({ at: 0, until: 10 * hour, minutes: 55, cacheAt: 0, idle: true, blocked: null, full: false, ...change });

test('the ping rule: a ping is due when the interval has passed on the cache clock, and never on a cold cache', () => {
  expect(warmStep(facts({ at: 54 * minute }))).toEqual({ next: 55 * minute, blocked: null, send: false });
  expect(warmStep(facts({ at: 55 * minute }))).toEqual({ next: 55 * minute, blocked: null, send: true });
  expect(warmStep(facts({ at: 59 * minute + 29_000 }))).toEqual({ next: 55 * minute, blocked: null, send: true });
  expect(warmStep(facts({ at: 59 * minute + 30_000 }))).toEqual({ next: null, blocked: coldText, send: false });
  expect(warmStep(facts({ at: 59 * minute + 59_000 }))).toEqual({ next: null, blocked: coldText, send: false });
  expect(warmStep(facts({ at: 59 * minute, minutes: 59 }))).toEqual({ next: 59 * minute, blocked: null, send: true });
  expect(warmStep(facts({ at: 60 * minute }))).toEqual({ next: null, blocked: coldText, send: false });
  expect(warmStep(facts({ at: 5 * hour }))).toEqual({ next: null, blocked: coldText, send: false });
  expect(warmStep(facts({ at: 0, cacheAt: null }))).toEqual({ next: null, blocked: coldText, send: false });
  expect(warmStep(facts({ at: 56 * minute, idle: false }))).toEqual({ next: null, blocked: workText, send: false });
  expect(warmStep(facts({ at: 56 * minute, blocked: 'A CLI has this Session open' }))).toEqual({ next: null, blocked: 'A CLI has this Session open', send: false });
  expect(warmStep(facts({ at: 56 * minute, full: true }))).toEqual({ next: null, blocked: fullText, send: false });
  expect(warmStep(facts({ at: 56 * minute, until: 50 * minute }))).toEqual({ next: null, blocked: null, send: false });
  expect(warmStep(facts({ at: 20 * minute, minutes: 20 }))).toEqual({ next: 20 * minute, blocked: null, send: true });
});

test('Keep warm sends one ping when it is due, holds over a restart, and turns off at its end time', async () => {
  const warm = open();
  warm.set(id, true, 2);
  await warm.tick();
  expect(warm.views()[id]).toMatchObject({ until: clock + 2 * hour, minutes: 55, next: clock + 55 * minute, blocked: null });
  clock += 55 * minute;
  await warm.tick();
  await warm.tick();
  expect(sent).toEqual([[id, keepWarmPing]]);
  expect(warm.quiet(id)).toBe(true);
  warm.edge(id, 'end');
  expect(warm.quiet(id)).toBe(false);
  cacheAt = clock;

  const again = open();
  expect(again.on(id)).toBe(true);
  clock += 55 * minute;
  await again.tick();
  expect(sent).toHaveLength(2);
  again.edge(id, 'end');
  cacheAt = clock;
  clock += 10 * minute;
  await again.tick();
  expect(again.on(id)).toBe(false);
  expect(again.views()[id]).toBeUndefined();
});

test('a Limit at the mark of Keep going holds the ping', async () => {
  const warm = open({ readings: () => [{ limit: 'five_hour', name: '5-hour limit', percent: 96, resetsAt: clock + hour }] });
  warm.set(id, true);
  clock += 56 * minute;
  await warm.tick();
  expect(sent).toEqual([]);
  expect(warm.views()[id]?.blocked).toBe('the 5-hour limit is at 95 % or more');
});

test('two pings in a row that write most of the context to the cache turn Keep warm off with a notice', async () => {
  const warm = open();
  warm.set(id, true);
  const ping = async (read: number, write: number): Promise<void> => {
    clock += 55 * minute;
    await warm.tick();
    warm.result(id, { cache_read_input_tokens: read, cache_creation_input_tokens: write });
    warm.edge(id, 'end');
    cacheAt = clock;
  };
  await ping(0, 300_000);
  await ping(300_000, 40);
  await ping(0, 300_000);
  expect(warm.on(id)).toBe(true);
  expect(stopped).toEqual([]);
  await ping(10, 300_000);
  expect(warm.on(id)).toBe(false);
  expect(stopped).toEqual([id]);
  expect(sent).toHaveLength(4);
  clock += 55 * minute;
  await warm.tick();
  expect(sent).toHaveLength(4);
  expect(stoppedText).toContain('cache cold');
});

test('a ping Turn that ends with no real reply does not send the next ping at once', async () => {
  const warm = open();
  warm.set(id, true);
  clock += 55 * minute;
  await warm.tick();
  expect(sent).toHaveLength(1);
  warm.result(id, { cache_read_input_tokens: 0, cache_creation_input_tokens: 0 });
  warm.edge(id, 'end');
  clock += 15_000;
  await warm.tick();
  clock += 4 * minute;
  await warm.tick();
  expect(sent).toHaveLength(1);
});

test('the usage of a Turn that is not a ping does not count', async () => {
  const warm = open();
  warm.set(id, true);
  warm.result(id, { cache_read_input_tokens: 0, cache_creation_input_tokens: 300_000 });
  warm.result(id, { cache_read_input_tokens: 0, cache_creation_input_tokens: 300_000 });
  expect(warm.on(id)).toBe(true);
});
