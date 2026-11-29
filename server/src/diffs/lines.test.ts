import { expect, test, vi } from 'vitest';
import { applyHunks, diffHunks, lineCounts } from './lines.ts';

const text = (count: number, change: Record<number, string> = {}): string => Array.from({ length: count }, (_, index) => change[index + 1] ?? `line ${index + 1}`).join('\n') + '\n';

test('a diff of two texts gives unified hunks with three lines of context, and applying them gives the new text', () => {
  const before = text(20);
  const after = text(20, { 5: 'changed 5', 15: 'changed 15' });
  const hunks = diffHunks(before, after);
  expect(hunks).toEqual([
    { oldStart: 2, oldLines: 7, newStart: 2, newLines: 7, lines: [' line 2', ' line 3', ' line 4', '-line 5', '+changed 5', ' line 6', ' line 7', ' line 8'] },
    { oldStart: 12, oldLines: 7, newStart: 12, newLines: 7, lines: [' line 12', ' line 13', ' line 14', '-line 15', '+changed 15', ' line 16', ' line 17', ' line 18'] },
  ]);
  expect(applyHunks(before, hunks)).toBe(after);
  expect(lineCounts(hunks)).toEqual({ added: 2, removed: 2 });
});

test('changes close together share one hunk, and added and removed lines count apart', () => {
  const before = 'a\nb\nc\nd\ne\nf\ng\nh\n';
  const after = 'a\nB\nc\nd\ne\nf\nG\nh\nnew\n';
  const hunks = diffHunks(before, after);
  expect(hunks).toHaveLength(1);
  expect(lineCounts(hunks)).toEqual({ added: 3, removed: 2 });
  expect(applyHunks(before, hunks)).toBe(after);
});

test('a new file is all added lines, the same text gives no hunks, and CRLF and LF lines are equal', () => {
  expect(diffHunks('', 'x\ny\n')).toEqual([{ oldStart: 1, oldLines: 0, newStart: 1, newLines: 2, lines: ['+x', '+y'] }]);
  expect(diffHunks('a\r\nb\r\n', 'a\nb\n')).toEqual([]);
});

test('applying a patch keeps the CRLF line ends of the text', () => {
  expect(applyHunks('a\r\nb\r\nc\r\n', [{ oldStart: 2, oldLines: 1, newStart: 2, newLines: 1, lines: ['-b', '+B'] }])).toBe('a\r\nB\r\nc\r\n');
});

const memoryLimit = 100 * 1024 * 1024;

function measured<T>(work: () => T): { value: T; bytes: number } {
  const before = process.memoryUsage().arrayBuffers;
  let copied = 0;
  const slice = Int32Array.prototype.slice;
  const spy = vi.spyOn(Int32Array.prototype, 'slice').mockImplementation(function (this: Int32Array, ...args: Parameters<Int32Array['slice']>) {
    const copy = slice.apply(this, args);
    copied += copy.byteLength;
    return copy;
  });
  try {
    const value = work();
    return { value, bytes: Math.max(copied, process.memoryUsage().arrayBuffers - before) };
  } finally {
    spy.mockRestore();
  }
}

test('a new file of 50,000 lines gives one hunk at once, with no large buffers', () => {
  const after = text(50_000);
  const { value: hunks, bytes } = measured(() => diffHunks('', after));
  expect(bytes).toBeLessThan(memoryLimit);
  expect(hunks).toHaveLength(1);
  expect(hunks[0]).toMatchObject({ oldStart: 1, oldLines: 0, newStart: 1, newLines: 50_000 });
  expect(lineCounts(hunks)).toEqual({ added: 50_000, removed: 0 });
});

test('two texts of 20,000 lines that all differ stay under the memory limit and give the whole replace', () => {
  const before = text(20_000);
  const after = Array.from({ length: 20_000 }, (_, index) => `other ${index}`).join('\n') + '\n';
  const { value: hunks, bytes } = measured(() => diffHunks(before, after));
  expect(bytes).toBeLessThan(memoryLimit);
  expect(lineCounts(hunks)).toEqual({ added: 20_000, removed: 20_000 });
  expect(applyHunks(before, hunks)).toBe(after);
});

test.each([10_000, 20_000])('a file of %i lines with 300 one-line edits gives +300 −300, not a whole replace', (count) => {
  const change: Record<number, string> = {};
  for (let edit = 0; edit < 300; edit++) change[1 + edit * Math.floor(count / 300)] = `edited ${edit}`;
  const before = text(count);
  const after = text(count, change);
  const { value: hunks, bytes } = measured(() => diffHunks(before, after));
  expect(bytes).toBeLessThan(memoryLimit);
  expect(lineCounts(hunks)).toEqual({ added: 300, removed: 300 });
  expect(applyHunks(before, hunks)).toBe(after);
});
