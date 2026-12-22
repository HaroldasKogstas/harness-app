import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, vi } from 'vitest';
import { copiedLines, createModelCache, takeNext } from './worker-parts.ts';

const taken = (queue: Array<{ type: string; id: number; lane?: string; query?: string; sessions?: string[] }>) => {
  const steps = [];
  while (queue.length > 0) steps.push(takeNext(queue));
  return steps.map((step) => [step.next?.id ?? null, step.dropped.map((item) => item.id)]);
};

test('the worker drops a request when the same page waits for the same kind of answer to a newer query, and runs every other request', () => {
  expect(
    taken([
      { type: 'rank', id: 1, lane: 'page', query: 'alp' },
      { type: 'refresh', id: 2 },
      { type: 'rank', id: 3, lane: 'page', query: 'alpha' },
      { type: 'snippets', id: 4, lane: 'page', query: 'alpha' },
    ]),
  ).toEqual([
    [null, [1]],
    [2, []],
    [3, []],
    [4, []],
  ]);
});

test('the worker never gives an empty answer to another page, to an agent, or to two parts of one query', () => {
  expect(
    taken([
      { type: 'rank', id: 1, lane: 'page 1', query: 'alpha' },
      { type: 'rank', id: 2, lane: 'page 2', query: 'beta' },
      { type: 'rank', id: 3, query: 'gamma' },
      { type: 'rank', id: 4, query: 'delta' },
      { type: 'snippets', id: 5, lane: 'page 1', query: 'alpha', sessions: ['s1'] },
      { type: 'snippets', id: 6, lane: 'page 1', query: 'alpha', sessions: ['s2'] },
    ]).map(([next]) => next),
  ).toEqual([1, 2, 3, 4, 5, 6]);
});

test('the copied lines of a Fork come from reads of whole lines in chunks, never from a read of the whole file, also past a line longer than one chunk', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-copied-'));
  const whole = vi.spyOn(fs, 'readFileSync');
  try {
    const file = path.join(folder, 'fork.jsonl');
    const line = (uuid: string, extra: object = {}): string => `${JSON.stringify({ uuid, ...extra })}\n`;
    fs.writeFileSync(file, [line('a', { forkedFrom: { sessionId: 's' } }), line('long', { text: 'x'.repeat(5 * 1024 * 1024) }), line('b'), line('c', { forkedFrom: { sessionId: 's' } }), '{"uuid":"partial","forkedFrom":{}'].join(''));

    expect([...copiedLines(file)]).toEqual(['a', 'c']);
    expect(whole).not.toHaveBeenCalled();
  } finally {
    whole.mockRestore();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the model of a Session is built once while its file does not change, and again after a change', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-model-cache-'));
  try {
    const file = path.join(folder, 's1.jsonl');
    fs.writeFileSync(file, 'one\n');
    let builds = 0;
    const modelOf = createModelCache((name: string) => ({ name, build: ++builds }));
    expect(modelOf(file)).toEqual({ name: file, build: 1 });
    expect(modelOf(file)).toEqual({ name: file, build: 1 });
    expect(modelOf(file, 'rewound')).toEqual({ name: file, build: 2 });
    fs.appendFileSync(file, 'two\n');
    expect(modelOf(file)).toEqual({ name: file, build: 3 });
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the kept models stay under a byte limit of their transcripts, the newest model always stays, and a Session keeps one model for all its keys', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-model-cache-'));
  try {
    const [a, b, c] = ['a', 'b', 'c'].map((name) => {
      const file = path.join(folder, `${name}.jsonl`);
      fs.writeFileSync(file, 'x'.repeat(10));
      return file;
    }) as [string, string, string];
    const built: string[] = [];
    const modelOf = createModelCache((name: string, key: string) => built.push(`${path.basename(name, '.jsonl')}${key}`), 20);
    for (const file of [a, b, c, b, a]) modelOf(file);
    expect(built).toEqual(['a', 'b', 'c', 'a']);

    modelOf(a, '1');
    modelOf(a, '2');
    modelOf(b);
    expect(built.slice(4)).toEqual(['a1', 'a2']);

    const tiny = createModelCache((name: string) => built.push(path.basename(name, '.jsonl')), 1);
    tiny(c);
    tiny(c);
    expect(built.slice(6)).toEqual(['c']);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
