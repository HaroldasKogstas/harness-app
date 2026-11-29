import { expect, test } from 'vitest';
import { flatLines, floatTop, linesOfRows, rowsOfLines, sideBySide, wordMarks } from './model.ts';

const file = (...hunks: string[][]) => ({ path: 'a.ts', binary: false, hunks: hunks.map((lines) => ({ oldStart: 1, oldLines: 0, newStart: 1, newLines: 0, lines })) });

test('side by side pairs each removed line with the added line at the same place of its change, and context lines with themselves', () => {
  const lines = flatLines(file([' a', '-b', '-c', '+B', ' d', '+e', ' f', '-g'], ['-h', '+H', '+I', '-j', '+J']));
  expect(sideBySide(lines)).toEqual([
    { left: 0, right: 0 },
    { left: 1, right: 3 },
    { left: 2, right: null },
    { left: 4, right: 4 },
    { left: null, right: 5 },
    { left: 6, right: 6 },
    { left: 7, right: null },
    { left: 8, right: 9 },
    { left: null, right: 10 },
    { left: 11, right: 12 },
  ]);
});

test('word marks cover the changed words of a pair, join words that only white space separates, and give up on lines that share too little', () => {
  expect(wordMarks('const a = 1;', 'const a = 2;')).toEqual({ before: [[10, 11]], after: [[10, 11]] });
  expect(wordMarks('call(one)', 'call(one, two)')).toEqual({ before: [], after: [[8, 13]] });
  expect(wordMarks('let old value = x', 'let new thing = x')).toEqual({ before: [[4, 13]], after: [[4, 13]] });
  expect(wordMarks('same', 'same')).toEqual({ before: [], after: [] });
  expect(wordMarks('alpha beta gamma', 'delta(epsilon)')).toBeNull();
});

test('the buttons of a change sit at its top, follow the top of the view down a long change, stop at its end, and hide when it is out of view', () => {
  const view = { top: 100, bottom: 500 };
  expect(floatTop({ top: 200, bottom: 400 }, view, 22)).toBe(200);
  expect(floatTop({ top: 20, bottom: 900 }, view, 22)).toBe(104);
  expect(floatTop({ top: 20, bottom: 150 }, view, 22)).toBe(104);
  expect(floatTop({ top: 20, bottom: 115 }, view, 22)).toBe(104);
  expect(floatTop({ top: 480, bottom: 800 }, view, 22)).toBe(474);
  expect(floatTop({ top: 10, bottom: 90 }, view, 22)).toBeNull();
  expect(floatTop({ top: 520, bottom: 600 }, view, 22)).toBeNull();
});

test('the selected lines give the rows from the first to the last of them, and a span of rows gives its changed lines', () => {
  const lines = flatLines(file([' a', '-b', '+B', ' c', '+d']));
  const rows = [null, ...sideBySide(lines)];
  expect(rowsOfLines(rows, new Set([2, 4]))).toEqual({ start: 2, end: 5 });
  expect(rowsOfLines(rows, new Set())).toBeNull();
  expect(linesOfRows(rows, lines, { start: 0, end: 5 })).toEqual([1, 2, 4]);
});
