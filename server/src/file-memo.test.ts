import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { fileMemo } from './file-memo.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'file-memo-'));

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('a second ask for an unchanged file does not read it again, a changed file is read again, and the oldest file goes first past the limit', async () => {
  fs.mkdirSync(tmp, { recursive: true });
  const reads: string[] = [];
  const memo = fileMemo<string>(2, '');
  const ask = (name: string): Promise<string> => {
    const file = path.join(tmp, name);
    return memo(file, async () => {
      reads.push(name);
      return fs.readFileSync(file, 'utf8');
    });
  };
  for (const name of ['a', 'b', 'c']) fs.writeFileSync(path.join(tmp, name), name);

  expect(await ask('a')).toBe('a');
  expect(await ask('a')).toBe('a');
  expect(reads).toEqual(['a']);

  fs.writeFileSync(path.join(tmp, 'a'), 'a changed');
  expect(await ask('a')).toBe('a changed');
  expect(reads).toEqual(['a', 'a']);

  await ask('b');
  await ask('c');
  await ask('b');
  await ask('a');
  expect(reads).toEqual(['a', 'a', 'b', 'c', 'a']);
  expect(await ask('missing')).toBe('');
});
