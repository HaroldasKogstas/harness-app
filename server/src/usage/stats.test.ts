import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { migrations } from '../migrations.ts';
import { openSideStore, type SideStore } from '../side-store.ts';
import { createUsageReads } from './reads.ts';
import { createHeatmap, createRanks, createStats } from './stats.ts';

const day = 24 * 60 * 60 * 1000;
const now = Date.parse('2026-11-10T12:00:00Z');

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-stats-'));
  store = openSideStore(path.join(tmp, 'data'), migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

function fill(db: DatabaseSync, replies: number): void {
  const reply = db.prepare(
    "INSERT INTO usage_replies (message_id, session_id, device, time, model, effort, input_tokens, output_tokens, cache_read_tokens, cache_write_5m_tokens, cache_write_1h_tokens, web_searches) VALUES (?, ?, 'PC-1', ?, 'claude-opus-5-5', 'high', 10, 20, 30, 0, 0, 0)",
  );
  const call = db.prepare("INSERT INTO usage_tool_calls (tool_use_id, message_id, name, device, lines_added) VALUES (?, ?, 'Edit', 'PC-1', 1)");
  const session = db.prepare("INSERT INTO usage_sessions (session_id, name, project, origin, started) VALUES (?, ?, 'C:\\work\\demo', 'cli', ?)");
  const turn = db.prepare("INSERT INTO usage_turns (start_uuid, session_id, device, started, ended, last_line) VALUES (?, ?, 'PC-1', ?, ?, ?)");
  const prompt = db.prepare("INSERT INTO usage_prompts (uuid, session_id, device, time, words, chars) VALUES (?, ?, 'PC-1', ?, 2, 10)");
  db.exec('BEGIN');
  for (let index = 0; index < replies; index++) {
    const time = now - 365 * day + Math.floor((index * 365 * day) / replies);
    const sessionId = `s-${Math.floor(index / 100)}`;
    if (index % 100 === 0) session.run(sessionId, `Session ${index / 100}`, time);
    if (index % 20 === 0) {
      turn.run(`t-${index}`, sessionId, time, time + 60_000, time + 60_000);
      prompt.run(`p-${index}`, sessionId, time);
    }
    reply.run(`m-${index}`, sessionId, time);
    call.run(`c-${index}`, `m-${index}`);
  }
  db.exec('COMMIT');
}

function spied(db: DatabaseSync): { db: DatabaseSync; reads: Map<string, number> } {
  const reads = new Map<string, number>();
  const prepare = (sql: string) => {
    reads.set(sql, 0);
    const statement = db.prepare(sql);
    const count = <T,>(read: T): T => {
      reads.set(sql, (reads.get(sql) ?? 0) + 1);
      return read;
    };
    return { all: (...args: never[]) => count(statement.all(...args)), get: (...args: never[]) => count(statement.get(...args)) };
  };
  return { db: { prepare } as unknown as DatabaseSync, reads };
}

test('on 69,000 replies, each range query of the stats and the heatmap searches an index and scans no table', () => {
  fill(store.db, 69_000);
  const { db, reads } = spied(store.db);
  const heatmap = createHeatmap(db, () => 1);
  const stats = createStats(db, heatmap, () => 1)({ from: now - 30 * day, to: now }, now);
  const inRange = Number(store.db.prepare('SELECT COUNT(*) AS n FROM usage_replies WHERE time >= ? AND time < ?').get(now - 30 * day, now)?.n);

  expect(inRange).toBeGreaterThan(5000);
  expect(stats.tools).toEqual([{ name: 'Edit', calls: inRange }]);
  expect(stats.models).toEqual([{ model: 'claude-opus-5-5', tokens: inRange * 60, share: 1 }]);
  expect(stats.averageContext).toBe(40);
  const ranged = [...reads.keys()].filter((sql) => sql.includes('?'));
  expect(ranged.length).toBeGreaterThan(10);
  for (const sql of ranged) {
    const plan = store.db
      .prepare(`EXPLAIN QUERY PLAN ${sql}`)
      .all(...sql.split('?').slice(1).map(() => 0))
      .map((row) => String(row.detail));
    expect({ sql, scans: plan.filter((detail) => detail.startsWith('SCAN')) }).toEqual({ sql, scans: [] });
  }
});

test('the ranks list the models and the Projects by all-time tokens, most first, with ties by name, read the replies only through an index, and compute once per data version', () => {
  const reply = store.db.prepare(
    "INSERT INTO usage_replies (message_id, session_id, device, time, model, input_tokens, output_tokens, cache_read_tokens, cache_write_5m_tokens, cache_write_1h_tokens, web_searches) VALUES (?, ?, 'PC-1', ?, ?, ?, 0, 0, 0, 0, 0)",
  );
  store.db.prepare("INSERT INTO usage_sessions (session_id, name, project, origin, started) VALUES ('s-a', 'A', 'C:\\work\\alpha', 'cli', 0), ('s-b', 'B', 'C:\\work\\beta', 'app', 0)").run();
  reply.run('m-1', 's-a', now - 100 * day, 'claude-opus-5-5', 900);
  reply.run('m-2', 's-b', now, 'claude-sonnet-5-5', 500);
  reply.run('m-3', 's-b', now, 'claude-haiku-5-5', 200);
  reply.run('m-4', 's-c', now, 'claude-fable-5', 200);
  reply.run('m-5', 's-c', now, null, 1);
  const { db, reads } = spied(store.db);
  let version = 1;
  const ranks = createRanks(db, () => version);

  expect(ranks()).toEqual({ models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-fable-5', 'claude-haiku-5-5', 'unknown'], projects: ['C:\\work\\alpha', 'C:\\work\\beta', 'unknown'] });
  ranks();
  expect([...reads.values()]).toEqual([1]);
  version = 2;
  ranks();
  expect([...reads.values()]).toEqual([2]);

  const [sql = ''] = reads.keys();
  const plan = store.db
    .prepare(`EXPLAIN QUERY PLAN ${sql}`)
    .all()
    .map((row) => String(row.detail));
  expect(plan.filter((detail) => /^SCAN usage_/.test(detail) && !detail.includes('COVERING INDEX'))).toEqual([]);
  expect(plan).toContain('SCAN usage_replies USING COVERING INDEX usage_replies_ranks');
});

test('one data version computes the all-time records and the heatmap once for all callers, and a new version computes them again', () => {
  fill(store.db, 1000);
  const { db, reads } = spied(store.db);
  let version = 1;
  const heatmap = createHeatmap(db, () => version);
  const stats = createStats(db, heatmap, () => version);
  const allTime = (): number[] => [...reads].filter(([sql]) => !sql.includes('?')).map(([, count]) => count);
  const heat = (): number => [...reads].find(([sql]) => sql.includes('time %'))?.[1] ?? 0;

  stats({ from: now - day, to: now }, now);
  stats({ from: now - 30 * day, to: now }, now);
  heatmap(now);

  expect(allTime()).toEqual([1, 1]);
  expect(heat()).toBe(1);

  version = 2;
  const latest = stats({ from: now - 30 * day, to: now }, now);
  heatmap(now);

  expect(allTime()).toEqual([2, 2]);
  expect(heat()).toBe(2);
  expect(latest.records.longestSession).toMatchObject({ name: 'Session 0', workMs: 5 * 60_000 });
});

test('the limit history has one row for each Limit window, newest first, also when a reading of 0% comes between two readings of the window', () => {
  const reading = store.db.prepare("INSERT INTO usage_limit_readings (limit_kind, as_of, source, device, percent, resets_at) VALUES ('five_hour', ?, 'usage-run', 'PC-1', ?, ?)");
  const end = now - 2 * day;
  const minute = 60_000;
  reading.run(end - 60 * minute, 35, end - 1000);
  reading.run(end - 50 * minute, 0, null);
  reading.run(end - 40 * minute, 34, end);
  reading.run(end + 10 * minute, 0, null);
  reading.run(end + 20 * minute, 3, end + 300 * minute);
  const stats = createStats(store.db, createHeatmap(store.db, () => 1), () => 1)({ from: 0, to: now }, now);

  expect(stats.limitHistory.map((row) => [row.end, row.percent])).toEqual([
    [end + 300 * minute, 3],
    [end, 35],
  ]);
});

test('the Cost of the heatmap keeps the price of short prompts, also when their sum is longer than a long prompt', () => {
  const reply = store.db.prepare(
    "INSERT INTO usage_replies (message_id, session_id, device, time, model, input_tokens, output_tokens, cache_read_tokens, cache_write_5m_tokens, cache_write_1h_tokens, web_searches) VALUES (?, 's-a', 'PC-1', ?, 'claude-haiku-5-5', ?, 0, 0, 0, 0, 0)",
  );
  for (let index = 0; index < 10; index++) reply.run(`short-${index}`, now, 50_000);
  reply.run('long', now, 200_000);
  const [today] = createHeatmap(store.db, () => 1)(now);
  const { buckets } = createUsageReads(store.db, () => 1).sums({ from: 0, to: now + day, per: 'day', stackBy: 'model' });

  expect(today?.cost).toBeCloseTo((500_000 * 0.1 + 200_000 * 0.5) / 1_000_000, 10);
  expect(buckets.map((bucket) => bucket.cost)).toEqual([today?.cost]);
});
