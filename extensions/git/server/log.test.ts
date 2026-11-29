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

test('the bisect state reads the bisect refs and the steps that are left', () => {
  expect(parseBisectRefs('refs/bisect/bad\0bbb\nrefs/bisect/good-aaa\0aaa\nrefs/bisect/good-ccc\0ccc\nrefs/bisect/skip-ddd\0ddd\n')).toEqual({ good: ['aaa', 'ccc'], bad: ['bbb'], skipped: ['ddd'] });
  expect(bisectStepsLeft("bisect_rev='eee'\nbisect_nr=6\nbisect_good=3\nbisect_bad=2\nbisect_all=13\nbisect_steps=3\n")).toBe(4);
  expect(bisectStepsLeft("bisect_rev='fff'\nbisect_nr=0\nbisect_good=0\nbisect_bad=0\nbisect_all=2\nbisect_steps=0\n")).toBe(1);
  expect(bisectStepsLeft("bisect_rev='bbb'\nbisect_nr=0\nbisect_good=0\nbisect_bad=0\nbisect_all=1\nbisect_steps=0\n")).toBe(0);
  expect(bisectStepsLeft('')).toBeNull();
});
