import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { entries, wholeLinesAt } from './chunks.ts';

const source = path.join(import.meta.dirname, '..');

function files(folder: string): string[] {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) return files(full);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [full] : [];
  });
}

test('the file reader helpers have one definition, in transcript/chunks.ts', () => {
  const copies = files(source)
    .filter((file) => path.basename(file) !== 'chunks.ts')
    .flatMap((file) => {
      const text = fs.readFileSync(file, 'utf8');
      return [/^function entries\(/m, /^(?:export )?function wholeLines\w*\(fd/m, /^(?:export )?const chunkBytes\b/m].filter((pattern) => pattern.test(text)).map((pattern) => `${path.relative(source, file)} ${pattern.source}`);
    });
  expect(copies).toEqual([]);
});

test('a read gives whole lines only, also when a line is longer than the first chunk', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-chunks-'));
  try {
    const file = path.join(folder, 'a.jsonl');
    fs.writeFileSync(file, `one\n${'x'.repeat(10)}\nhalf`);
    const fd = fs.openSync(file, 'r');
    try {
      expect(wholeLinesAt(fd, 0, fs.fstatSync(fd).size).toString()).toBe(`one\n${'x'.repeat(10)}\n`);
      expect(wholeLinesAt(fd, 15, fs.fstatSync(fd).size).toString()).toBe('');
    } finally {
      fs.closeSync(fd);
    }
    expect(entries(folder).map((entry) => entry.name)).toEqual(['a.jsonl']);
    expect(entries(path.join(folder, 'missing'))).toEqual([]);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
