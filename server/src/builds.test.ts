import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { noUpdate } from '@harness/protocol/update';
import { readWhatsNewRecord } from '@harness/protocol/changelog';
import { readBuilds, recordOlderUpdate, watchBuilds } from './builds.ts';

let dataDir: string;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-builds-list-'));
  fs.mkdirSync(path.join(dataDir, 'builds'));
});

afterEach(() => {
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const versions = { node: '26.13.0', electron: '45.2.1', sdk: '0.3.316', engine: '2.1.316' };

function writeBuild(number: number, branch = 'master'): void {
  const dir = path.join(dataDir, 'builds', String(number));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'build.json'), JSON.stringify({ number, time: `2026-11-0${number}T10:00:00.000Z`, branch, commit: `c0ffee${number}`, uncommitted: number === 3, versions }));
}

const write = (name: string, value: unknown): void => fs.writeFileSync(path.join(dataDir, 'builds', name), typeof value === 'string' ? value : JSON.stringify(value));

test('an engine server that starts in the switch of an update of an older Session host records the version that ran before, one time', () => {
  writeBuild(1);
  writeBuild(2);
  const old = { commit: 'c0ffee1', date: '2026-11-01T10:00:00.000Z', number: '0.3.0' };
  write('current.json', { current: 2, lastGood: 1 });
  write('update.json', { available: true, running: true, checkedAt: null, last: null, version: old, step: 'build' });
  recordOlderUpdate(dataDir);
  expect(readWhatsNewRecord(dataDir)).toBeNull();
  write('update.json', { available: true, running: true, checkedAt: null, last: null, version: old, step: 'switch' });
  recordOlderUpdate(dataDir);
  expect(readWhatsNewRecord(dataDir)).toEqual({ from: { commit: 'c0ffee1', number: '0.3.0' }, build: 2 });
  write('update.json', { available: true, running: true, checkedAt: null, last: null, version: { ...old, number: '0.2.0' }, step: 'switch' });
  recordOlderUpdate(dataDir);
  expect(readWhatsNewRecord(dataDir)?.from.number).toBe('0.3.0');
  fs.rmSync(path.join(dataDir, 'builds', 'whats-new.json'));
  write('update.json', { available: false, running: false, checkedAt: null, last: { ok: true, text: 'Updated to build 2.', time: '2026-11-02T10:00:00.000Z' }, version: old });
  recordOlderUpdate(dataDir);
  expect(readWhatsNewRecord(dataDir)).toBeNull();
  write('update.json', { available: true, running: true, checkedAt: null, last: null, version: { ...old, commit: 'c0ffee2' }, step: 'switch' });
  recordOlderUpdate(dataDir);
  expect(readWhatsNewRecord(dataDir)).toBeNull();
});

const result = (build: number, ok: boolean, running: number) => ({ build, ok, running, parts: ['server'], error: ok ? null : 'The new build did not answer in time.', log: ok ? '' : 'tail', time: '2026-11-03T10:00:00.000Z' });

test('the Builds list gives each build newest first, with its branch, commit, time, and state, and marks the current and the last good build', () => {
  writeBuild(1);
  writeBuild(2, 'claude/build-94');
  writeBuild(3);
  writeBuild(4);
  fs.mkdirSync(path.join(dataDir, 'builds', '5'));
  write('current.json', { current: 2, lastGood: 2 });
  write('applies.json', [result(4, false, 2), result(3, false, 2), result(3, true, 3)]);
  const update = { available: true, running: false, checkedAt: '2026-11-04T11:00:00.000Z', last: null };
  write('update.json', update);

  expect(readBuilds(dataDir)).toEqual({
    builds: [
      { number: 4, time: '2026-11-04T10:00:00.000Z', branch: 'master', commit: 'c0ffee4', uncommitted: false, state: 'failed', current: false, lastGood: false },
      { number: 3, time: '2026-11-03T10:00:00.000Z', branch: 'master', commit: 'c0ffee3', uncommitted: true, state: 'good', current: false, lastGood: false },
      { number: 2, time: '2026-11-02T10:00:00.000Z', branch: 'claude/build-94', commit: 'c0ffee2', uncommitted: false, state: 'good', current: true, lastGood: true },
      { number: 1, time: '2026-11-01T10:00:00.000Z', branch: 'master', commit: 'c0ffee1', uncommitted: false, state: 'good', current: false, lastGood: false },
    ],
    last: result(3, true, 3),
    update,
    whatsNew: null,
  });
});

test('a missing current.json and a broken apply record give a list with no marks and no last result, and a broken current.json marks the build that runs instead', () => {
  writeBuild(1);
  write('applies.json', 'also broken');

  expect(readBuilds(dataDir)).toEqual({ builds: [expect.objectContaining({ number: 1, state: 'good', current: false, lastGood: false })], last: null, update: noUpdate, whatsNew: null });
  write('current.json', '{ broken');
  expect(readBuilds(dataDir).builds).toEqual([expect.objectContaining({ number: 1, current: true, lastGood: true })]);
  fs.rmSync(path.join(dataDir, 'builds'), { recursive: true });
  expect(readBuilds(dataDir)).toEqual({ builds: [], last: null, update: noUpdate, whatsNew: null });
});

test('a new build, a new current.json, and a new apply result each tell the watcher', async () => {
  writeBuild(1);
  write('current.json', { current: 1, lastGood: 1 });
  const changed = vi.fn();
  const stop = watchBuilds(dataDir, changed);
  try {
    writeBuild(2);
    await vi.waitFor(() => expect(changed).toHaveBeenCalled());
    changed.mockClear();
    write('current.json', { current: 2, lastGood: 2 });
    await vi.waitFor(() => expect(changed).toHaveBeenCalled());
    changed.mockClear();
    write('applies.json', [result(2, true, 2)]);
    await vi.waitFor(() => expect(changed).toHaveBeenCalled());
  } finally {
    stop();
  }
});
