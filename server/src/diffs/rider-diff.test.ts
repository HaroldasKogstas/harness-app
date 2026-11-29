import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { runProgram } from '@harness/protocol/programs';
import { diffTempDir, emptyDiffTemp, noRider, openRiderDiff, riderDiffArgs } from './rider-diff.ts';

let data: string;

beforeEach(() => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-rider-diff-'));
});

afterEach(() => {
  for (const file of fs.readdirSync(data, { recursive: true, withFileTypes: true })) if (file.isFile()) fs.chmodSync(path.join(file.parentPath, file.name), 0o666);
  fs.rmSync(data, { recursive: true, force: true });
});

test('a text side becomes a read-only temp copy in tmp\diff of the data folder, a file side stays the real file, and a start empties the folder', () => {
  const real = path.join(data, 'a.ts');
  const [command, left, right] = riderDiffArgs(data, real, { text: 'old\n' }, { file: real });

  expect(command).toBe('diff');
  expect(right).toBe(real);
  expect(path.dirname(path.dirname(left as string))).toBe(diffTempDir(data));
  expect(path.basename(left as string)).toBe('old a.ts');
  expect(fs.readFileSync(left as string, 'utf8')).toBe('old\n');
  expect(() => fs.writeFileSync(left as string, 'x')).toThrow();

  emptyDiffTemp(data);
  expect(fs.existsSync(diffTempDir(data))).toBe(false);
});

test('Open in Rider runs rider64.exe diff with the old copy and the real file, and with no Rider it says so', async () => {
  const record = path.join(data, 'record.json');
  const script = path.join(data, 'fake-rider.mjs');
  fs.writeFileSync(script, `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(record)}, JSON.stringify(process.argv.slice(2)));\n`);
  const real = path.join(data, 'a.ts');
  const env = { Path: process.env.Path ?? process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '' };

  expect(await openRiderDiff({ command: process.execPath, args: [script] }, data, real, { text: 'old\n' }, { file: real }, env, runProgram)).toBeNull();
  const args = JSON.parse(fs.readFileSync(record, 'utf8')) as string[];
  expect(args[0]).toBe('diff');
  expect(fs.readFileSync(args[1] as string, 'utf8')).toBe('old\n');
  expect(args[2]).toBe(real);
  expect(await openRiderDiff(null, data, real, { text: '' }, { file: real }, env, runProgram)).toBe(noRider);
});
