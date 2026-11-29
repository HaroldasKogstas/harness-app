import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { openChildList, startMs } from './child-list.ts';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-child-list-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the child list keeps the PID and start time of each child, and ends only a listed process that still runs with the same start time', () => {
  const file = path.join(dir, 'child-list.json');
  let clock = 1_000_000;
  const list = openChildList(file, () => clock);
  list.add(11);
  clock += 5;
  list.add(12);
  list.add(13);
  list.remove(13);
  expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual([{ pid: 11, at: 1_000_000 }, { pid: 12, at: 1_000_005 }]);

  const killed: number[] = [];
  const starts = new Map([[11, 1_000_400], [12, 1_000_005 + 60_000]]);
  expect(list.endLeftovers(starts, (pid) => killed.push(pid))).toEqual([11]);
  expect(killed).toEqual([11]);
  expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual([]);
});

test('a child list that another process holds open logs the failed write and does not throw', () => {
  const file = path.join(dir, 'child-list.json');
  fs.writeFileSync(file, '[]');
  const logged: string[] = [];
  const list = openChildList(file, Date.now, (event) => logged.push(event));
  const held = fs.openSync(file, (fs.constants as unknown as { UV_FS_O_EXLOCK: number }).UV_FS_O_EXLOCK | fs.constants.O_RDWR);
  try {
    expect(() => list.add(11)).not.toThrow();
    expect(logged).toEqual(['child-list-failed']);
  } finally {
    fs.closeSync(held);
  }
  list.add(12);
  expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual([{ pid: 12, at: expect.any(Number) }]);
});

test('a FILETIME start becomes milliseconds since 1970', () => {
  expect(startMs('134110944000000000')).toBe(Date.UTC(2025, 11, 25));
});
