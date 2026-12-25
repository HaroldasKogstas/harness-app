import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { migrations } from './migrations.ts';
import { openSideStore, type SideStore } from './side-store.ts';
import { createTurnRecords, cutOffRule, maxCutAgeMs, type OpenTurn } from './turn-records.ts';

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-turns-'));
  store = openSideStore(tmp, migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('the side store records a running turn and the state of each open tool call, and the end of the turn clears it', () => {
  let now = 1000;
  const records = createTurnRecords(store.db, () => now);
  records.start('s1');
  records.tool('s1', 't1', 'runs');
  records.tool('s1', 't2', 'waits');
  now = 2000;
  records.tool('s1', 't1', null);
  records.start('s2');

  expect(createTurnRecords(store.db).open()).toEqual([
    { sessionId: 's1', tools: { t2: 'waits' }, updatedAt: 2000, cutAt: null },
    { sessionId: 's2', tools: {}, updatedAt: 2000, cutAt: null },
  ]);

  records.cut('s2');
  records.end('s1');
  expect(records.open()).toEqual([{ sessionId: 's2', tools: {}, updatedAt: 2000, cutAt: 2000 }]);
  records.start('s2');
  expect(records.open()).toEqual([{ sessionId: 's2', tools: {}, updatedAt: 2000, cutAt: null }]);
});

test('the cut-off rule continues a turn by itself only with no running tool call and a cut less than 1 hour old, and never after a cut that showed the banner, which is told already', () => {
  const now = 10 * maxCutAgeMs;
  const open: OpenTurn[] = [
    { sessionId: 'quiet', tools: {}, updatedAt: now - 60_000, cutAt: null },
    { sessionId: 'waiting', tools: { t1: 'waits' as const }, updatedAt: now - 60_000, cutAt: null },
    { sessionId: 'running', tools: { t1: 'runs' as const }, updatedAt: now - 60_000, cutAt: null },
    { sessionId: 'old', tools: {}, updatedAt: now - maxCutAgeMs - 1, cutAt: null },
    { sessionId: 'shown', tools: {}, updatedAt: now - 60_000, cutAt: now - 60_000 },
    { sessionId: 'attached', tools: {}, updatedAt: now - 60_000, cutAt: null },
  ];

  expect(cutOffRule(open, new Set(['attached']), now)).toEqual({
    continue: ['quiet', 'waiting'],
    banner: [
      { sessionId: 'running', cutAt: now - 60_000, told: false },
      { sessionId: 'old', cutAt: now - maxCutAgeMs - 1, told: false },
      { sessionId: 'shown', cutAt: now - 60_000, told: true },
    ],
  });
  expect(maxCutAgeMs).toBe(3_600_000);
});
