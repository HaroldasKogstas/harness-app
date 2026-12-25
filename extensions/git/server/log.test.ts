import { Worker } from 'node:worker_threads';
import { expect, test } from 'vitest';
import { createSearchParser, planLog, searchArgs, type LogQuery, type Ref } from './log.ts';
import { bisectStepsLeft, parseBisectRefs } from './ops/bisect.ts';

const ref = (name: string, kind: Ref['kind'], current = false): Ref => ({ name, short: name.replace(/^refs\/(heads|remotes|tags)\//, ''), kind, sha: name, current, upstream: null });

const refs = [ref('refs/heads/main', 'branch', true), ref('refs/heads/feature/a', 'branch'), ref('refs/heads/feature/b', 'branch'), ref('refs/heads/featured', 'branch'), ref('refs/remotes/origin/main', 'remote')];

const query = (patch: Partial<LogQuery>): LogQuery => ({ order: 'date', max: 100, hidden: [], solo: [], activeBranch: false, remotes: true, tags: true, stashes: true, collapsed: [], reflog: false, refs: 0, force: 0, ...patch });

test('the log reads the folder patterns and HEAD of the Git sidebar as ref patterns', () => {
  expect(planLog(refs, 'main', query({ hidden: ['refs/heads/feature/*'] })).tips.sort()).toEqual(['HEAD', 'refs/heads/featured', 'refs/heads/main', 'refs/remotes/origin/main']);
  expect(planLog(refs, 'main', query({ solo: ['refs/heads/feature/*'] })).tips.sort()).toEqual(['refs/heads/feature/a', 'refs/heads/feature/b']);
  expect(planLog(refs, 'main', query({ solo: ['HEAD'] })).tips.sort()).toEqual(['HEAD', 'refs/heads/main']);
});

test('a search by path or in diffs escapes the text, so git reads it as plain text', () => {
  expect(searchArgs('path', ' a[1]*.cs ', 10).slice(-2)).toEqual(['--', ':(icase)*a\\[1\\]\\*.cs*']);
  expect(searchArgs('diff', 'f(x) + $y.z', 10).slice(-2)).toEqual(['-i', '-Gf\\(x\\) \\+ \\$y\\.z']);
});

test('the search parser gives each hit with its files when the output comes in parts', () => {
  const hits: Array<[string, string[]]> = [];
  const parser = createSearchParser((sha, files) => hits.push([sha, files]));
  const text = `\x01${'a'.repeat(40)}\n\nsrc/One.cs\nsrc/Two Words.cs\n\x01${'b'.repeat(40)}\n\nREADME.md\n\x01${'c'.repeat(40)}\n`;
  for (let index = 0; index < text.length; index += 5) parser.push(text.slice(index, index + 5));
  parser.end();
  expect(hits).toEqual([
    ['a'.repeat(40), ['src/One.cs', 'src/Two Words.cs']],
    ['b'.repeat(40), ['README.md']],
    ['c'.repeat(40), []],
  ]);
});

test('a message search also finds a commit by the names of its branches, remote branches, and tags', async () => {
  const sha = (char: string): string => char.repeat(40);
  const shaRefs: Ref[] = [
    { name: 'refs/heads/main', short: 'main', kind: 'branch', sha: sha('a'), current: true, upstream: null },
    { name: 'refs/heads/dev', short: 'dev', kind: 'branch', sha: sha('b'), current: false, upstream: 'refs/remotes/origin/dev' },
    { name: 'refs/remotes/origin/dev', short: 'origin/dev', kind: 'remote', sha: sha('b'), current: false, upstream: null },
    { name: 'refs/tags/v1-devkit', short: 'v1-devkit', kind: 'tag', sha: sha('c'), current: false, upstream: null },
  ];
  const plan = planLog(shaRefs, sha('a'), query({}));
  const commit = (id: string, parent: string, subject: string): string => [sha(id), parent === '' ? '' : sha(parent), 'Demo', 'demo@example.com', '1700000000', subject, ''].join('\0') + '\0';
  const worker = new Worker(new URL('./log-worker.ts', import.meta.url));
  try {
    const answers = new Map<number, (value: unknown) => void>();
    worker.on('message', (message: { type: string; ask?: number; value?: unknown }) => {
      if (message.type === 'answer' && message.ask !== undefined) answers.get(message.ask)?.(message.value);
    });
    const ask = (ask: number, text: string, scope: 'all' | 'branch' = 'all'): Promise<unknown> =>
      new Promise((resolve) => {
        answers.set(ask, resolve);
        worker.postMessage({ type: 'search', id: 'log', ask, kind: 'message', text, scope });
      });
    worker.postMessage({ type: 'start', id: 'log', head: plan.head, upstream: plan.upstream, stashes: [], labels: plan.labels, tips: plan.shas, collapsed: [], lost: false });
    worker.postMessage({ type: 'text', id: 'log', text: commit('a', 'b', 'Fix the build') + commit('b', 'c', 'Add the menu') + commit('c', 'd', 'Add devices') + commit('d', '', 'Start') });
    worker.postMessage({ type: 'end', id: 'log' });
    expect(await ask(1, 'DEV')).toEqual({ rows: [1, 2], shas: [sha('b'), sha('c')] });
    expect(await ask(2, 'origin/')).toEqual({ rows: [1], shas: [sha('b')] });
    expect(await ask(3, 'dev', 'branch')).toEqual({ rows: [1, 2], shas: [sha('b'), sha('c')] });
  } finally {
    await worker.terminate();
  }
});

test('a commit that a collapsed merge hides has no row, and the answer names the merge to open', async () => {
  const sha = (char: string): string => char.repeat(40);
  const commit = (id: string, parents: string, subject: string): string => [sha(id), [...parents].map(sha).join(' '), 'Demo', 'demo@example.com', '1700000000', subject, ''].join('\0') + '\0';
  const worker = new Worker(new URL('./log-worker.ts', import.meta.url));
  try {
    const answers = new Map<number, (value: unknown) => void>();
    worker.on('message', (message: { type: string; ask?: number; value?: unknown }) => {
      if (message.type === 'answer' && message.ask !== undefined) answers.get(message.ask)?.(message.value);
    });
    const find = (ask: number, id: string): Promise<unknown> =>
      new Promise((resolve) => {
        answers.set(ask, resolve);
        worker.postMessage({ type: 'find', id: 'log', ask, sha: id });
      });
    worker.postMessage({ type: 'start', id: 'log', head: sha('a'), upstream: null, stashes: [], labels: {}, tips: [sha('a')], collapsed: ['*'], lost: false });
    worker.postMessage({ type: 'text', id: 'log', text: commit('a', 'b', 'Fix the build') + commit('b', 'dc', 'Merge the menu') + commit('c', 'de', 'Merge the icons') + commit('e', 'd', 'Add the icons') + commit('d', '', 'Start') });
    worker.postMessage({ type: 'end', id: 'log' });
    expect(await find(1, sha('d'))).toEqual({ row: 2, merge: null });
    expect(await find(2, sha('c'))).toEqual({ row: null, merge: sha('b') });
    expect(await find(3, sha('e'))).toEqual({ row: null, merge: sha('b') });
    expect(await find(4, 'eeeeeee')).toEqual({ row: null, merge: sha('b') });
    expect(await find(5, sha('f'))).toEqual({ row: null, merge: null });
  } finally {
    await worker.terminate();
  }
});

test('the bisect state reads the bisect refs and the steps that are left', () => {
  expect(parseBisectRefs('refs/bisect/bad\0bbb\nrefs/bisect/good-aaa\0aaa\nrefs/bisect/good-ccc\0ccc\nrefs/bisect/skip-ddd\0ddd\n')).toEqual({ good: ['aaa', 'ccc'], bad: ['bbb'], skipped: ['ddd'] });
  expect(bisectStepsLeft("bisect_rev='eee'\nbisect_nr=6\nbisect_good=3\nbisect_bad=2\nbisect_all=13\nbisect_steps=3\n")).toBe(4);
  expect(bisectStepsLeft("bisect_rev='fff'\nbisect_nr=0\nbisect_good=0\nbisect_bad=0\nbisect_all=2\nbisect_steps=0\n")).toBe(1);
  expect(bisectStepsLeft("bisect_rev='bbb'\nbisect_nr=0\nbisect_good=0\nbisect_bad=0\nbisect_all=1\nbisect_steps=0\n")).toBe(0);
  expect(bisectStepsLeft('')).toBeNull();
});
