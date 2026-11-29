import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { moveToRecycleBin, type RecycleBinHelper } from './recycle-bin.ts';

const fakeHelper = path.join(import.meta.dirname, '..', '..', 'tools', 'fake-recycle-bin.ts');

let tmp: string;
let bin: string;
let noBin: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-recycle-bin-'));
  bin = path.join(tmp, 'bin');
  noBin = path.join(tmp, 'no-bin');
  fs.mkdirSync(noBin);
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

const helper = (): RecycleBinHelper => ({ command: process.execPath, args: [fakeHelper, bin, noBin] });

function file(name: string, folder = tmp): string {
  const full = path.join(folder, name);
  fs.writeFileSync(full, name);
  return full;
}

test('the helper moves each path to the bin and gives a result for each path, in order', async () => {
  const first = file('pirmas ąčęėįšųūž 日本.jsonl');
  const gone = path.join(tmp, 'gone.jsonl');
  const last = file('last.jsonl');

  const results = await moveToRecycleBin(helper(), [first, gone, last]);

  expect(results).toEqual([
    { path: first, result: 'recycled' },
    { path: gone, result: 'missing' },
    { path: last, result: 'recycled' },
  ]);
  expect(fs.existsSync(first)).toBe(false);
  expect(fs.existsSync(last)).toBe(false);
  expect(fs.readdirSync(bin)).toHaveLength(2);
});

test('a path that the bin cannot take stays where it is, and its result says stopped', async () => {
  const kept = file('kept.jsonl', noBin);
  const moved = file('moved.jsonl');

  const results = await moveToRecycleBin(helper(), [kept, moved]);

  expect(results).toEqual([
    { path: kept, result: 'stopped' },
    { path: moved, result: 'recycled' },
  ]);
  expect(fs.readFileSync(kept, 'utf8')).toBe('kept.jsonl');
});

const inlineHelper = (code: string): RecycleBinHelper => ({ command: process.execPath, args: ['-e', code] });

const answering = (result: Record<string, string>): RecycleBinHelper =>
  inlineHelper(
    `require('fs').readFileSync(0, 'utf8').split('\\n').filter(Boolean).forEach((path) => process.stdout.write(JSON.stringify({ path, ...${JSON.stringify(result)} }) + '\\n'));`,
  );

test.each<Record<string, string>>([
  { result: 'failed', error: '0x80070020: The process cannot access the file because it is being used by another process' },
  { result: 'gone' },
  { result: 'skipped' },
])('a $result result of the helper reaches the caller as it is', async (result) => {
  const target = file('a.jsonl');

  expect(await moveToRecycleBin(answering(result), [target])).toEqual([{ path: target, ...result }]);
});

test('a helper that ends with an error rejects with its error text', async () => {
  const failing = inlineHelper("process.stderr.write('Cannot start the Shell file operation.'); process.exit(2);");

  await expect(moveToRecycleBin(failing, [file('a.jsonl')])).rejects.toThrow(/code 2: Cannot start the Shell file operation\./);
});

test('a helper that ends before it reads all paths rejects with its error text', async () => {
  const early = inlineHelper("process.stderr.write('No Shell.'); process.exit(3);");
  const paths = Array.from({ length: 20000 }, (_, index) => path.join(tmp, `${'session-'.repeat(10)}${index}.jsonl`));

  await expect(moveToRecycleBin(early, paths)).rejects.toThrow(/code 3: No Shell\./);
});

test('a helper that is not there rejects', async () => {
  await expect(moveToRecycleBin({ command: path.join(tmp, 'recycle-bin.exe'), args: [] }, [file('a.jsonl')])).rejects.toThrow(/ENOENT/);
});

test.each([
  ['no result', "process.stdin.resume();"],
  ['a result for another path', "process.stdout.write(JSON.stringify({ path: 'C:/other.jsonl', result: 'recycled' }) + '\\n');"],
  ['a line that is not a result', "process.stdout.write('done\\n');"],
  [
    'a result for each path and one more',
    "require('fs').readFileSync(0, 'utf8').split('\\n').filter(Boolean).concat('C:/extra.jsonl').forEach((path) => process.stdout.write(JSON.stringify({ path, result: 'recycled' }) + '\\n'));",
  ],
])('a helper that gives %s rejects, so that no path counts as recycled by mistake', async (_case, code) => {
  await expect(moveToRecycleBin(inlineHelper(code), [file('a.jsonl')])).rejects.toThrow(/The Recycle Bin helper gave/);
});
