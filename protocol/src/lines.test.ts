import { expect, test } from 'vitest';
import { createLineSplitter } from './lines.ts';

function collect(chunks: Array<string | Buffer>): string[] {
  const lines: string[] = [];
  const split = createLineSplitter((line) => lines.push(line));
  for (const chunk of chunks) split(chunk);
  return lines;
}

test('gives each whole line once its end arrives', () => {
  expect(collect(['{"a":1}\n{"b"', ':2}\r\n', '{"c":3}\n'])).toEqual(['{"a":1}', '{"b":2}', '{"c":3}']);
});

test('never gives a line that has no end', () => {
  expect(collect(['{"a":1}\n{"half":'])).toEqual(['{"a":1}']);
});

test('keeps a character whole when its bytes arrive in two chunks', () => {
  const bytes = Buffer.from('{"t":"ąžuolas"}\n', 'utf8');
  const cut = bytes.indexOf(Buffer.from('ž', 'utf8')) + 1;

  expect(collect([bytes.subarray(0, cut), bytes.subarray(cut)])).toEqual(['{"t":"ąžuolas"}']);
});
