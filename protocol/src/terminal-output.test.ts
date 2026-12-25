import { describe, expect, it, test } from 'vitest';
import { createOutputTail, outputFolderName, terminalChars } from './terminal-output.ts';

describe('the output tail of a Terminal', () => {
  it('keeps all output up to the line limit', () => {
    const tail = createOutputTail(3);
    tail.append('one\r\ntwo\r\n');
    tail.append('thr');
    expect(tail.text()).toBe('one\r\ntwo\r\nthr');
  });

  it('drops the oldest lines past the limit, also inside one chunk', () => {
    const tail = createOutputTail(3);
    tail.append('a\r\nb\r\nc\r\n');
    tail.append('d\r\ne\r\nf');
    expect(tail.text()).toBe('d\r\ne\r\nf');
  });

  it('keeps a long line with no line end whole', () => {
    const tail = createOutputTail(2);
    tail.append('x'.repeat(10_000));
    expect(tail.text()).toHaveLength(10_000);
  });
});

test('a tail with few line ends keeps at most 2 MB of text, the end of it', () => {
  const tail = createOutputTail();
  for (let index = 0; index < 10; index++) tail.append(`${String(index)}${'x'.repeat(1024 * 1024 - 1)}`);
  expect(tail.text().length).toBe(terminalChars);
  expect(tail.text().endsWith('x')).toBe(true);
  expect(tail.text().startsWith('8')).toBe(true);
});

test('the tail holds the newest lines at each moment of a flood of small pieces, and the flood costs next to nothing', () => {
  const small = createOutputTail(4);
  const all: string[] = [];
  for (let index = 0; index < 40; index++) {
    all.push(`line ${index}`);
    small.append(`line ${index}\n`);
    expect(small.text()).toBe(`${all.slice(-3).join('\n')}\n`);
  }
  const tail = createOutputTail();
  const from = performance.now();
  for (let index = 0; index < 60_000; index++) tail.append(`[${index}] ${'x'.repeat(90)}\r\n`);
  expect(performance.now() - from).toBeLessThan(2000);
  expect(tail.text().split('\n')).toHaveLength(5000);
  expect(tail.text().startsWith('[55001] ')).toBe(true);
});

test('the saved output of a Terminal of the New Session page goes to a folder name that Windows takes', () => {
  expect(outputFolderName('tab:abc')).toBe('new-abc');
  expect(outputFolderName('run:abc')).toBe('run-abc');
  expect(outputFolderName('5e55a0f1-0000-4000-8000-0000000000d9')).toBe('5e55a0f1-0000-4000-8000-0000000000d9');
});
