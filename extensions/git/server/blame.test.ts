import { expect, test } from 'vitest';
import { bandsOf, createBlameParser, fileLines, parseBlame } from './blame.ts';
import { historyArgs, parseHistory } from './history.ts';

const one = '033912bcd2617df0b5e8e783c9c97d50c84e58f8';
const two = 'a60519d56186287bba6710f52ade1ccaf06cb489';
const four = '59f94b1e82be74a3260329b7079d36028f2a9df2';
const renamed = 'e887b116873e6edd78d6243666781e4a6d5fa51c';

const details = (summary: string, time: number) => ['author A B', 'author-mail <a@b>', `author-time ${time}`, 'author-tz +0200', 'committer A B', 'committer-mail <a@b>', `committer-time ${time}`, 'committer-tz +0200', `summary ${summary}`];

const porcelain = [
  `${one} 1 1 1`,
  ...details('one', 100),
  'boundary',
  'filename f.txt',
  '\ta',
  `${two} 2 2 2`,
  ...details('two', 200),
  `previous ${one} f.txt`,
  'filename f.txt',
  '\tB',
  `${two} 3 3`,
  '\tsummary in the text',
  `${four} 3 4 1`,
  ...details('four: a subject with spaces', 400),
  `previous ${renamed} g.txt`,
  'filename g.txt',
  '\t\tC',
  `${one} 5 5 1`,
  '\td',
  '',
].join('\n');

const incremental = [`${four} 3 3 1`, ...details('four', 400), `previous ${renamed} g.txt`, 'filename g.txt', `${two} 2 2 1`, ...details('two', 200), `previous ${one} f.txt`, 'filename f.txt', `${two} 4 4 1`, `previous ${one} f.txt`, 'filename f.txt', `${one} 1 1 1`, ...details('one', 100), 'boundary', 'filename f.txt', ''].join('\n');

test('the blame parser reads the porcelain form: the groups, the commit facts, and the text', () => {
  const state = parseBlame(porcelain);
  expect(state.text).toEqual(['a', 'B', 'summary in the text', '\tC', 'd']);
  expect(state.entries).toEqual([
    { sha: one, final: 1, count: 1 },
    { sha: two, final: 2, count: 2 },
    { sha: four, final: 4, count: 1 },
    { sha: one, final: 5, count: 1 },
  ]);
  expect(state.commits.get(four)).toEqual({ author: 'A B', time: 400_000, subject: 'four: a subject with spaces', previous: { sha: renamed, path: 'g.txt' } });
  expect(state.commits.get(one)?.previous).toBeNull();
  expect(bandsOf(state, state.text.length).map((band) => [band.sha, band.from, band.count, band.subject])).toEqual([
    [one, 1, 1, 'one'],
    [two, 2, 2, 'two'],
    [four, 4, 1, 'four: a subject with spaces'],
    [one, 5, 1, 'one'],
  ]);
});

test('the blame parser reads the incremental form in parts that split lines, and joins the runs of one commit', () => {
  const parser = createBlameParser();
  for (let at = 0; at < incremental.length; at += 7) parser.push(incremental.slice(at, at + 7).replaceAll('\n', '\r\n'));
  const state = parser.end();
  expect(state.text).toEqual([]);
  expect(bandsOf(state, 5).map((band) => [band.sha, band.from, band.count, band.author, band.time])).toEqual([
    [one, 1, 1, 'A B', 100_000],
    [two, 2, 1, 'A B', 200_000],
    [four, 3, 1, 'A B', 400_000],
    [two, 4, 1, 'A B', 200_000],
  ]);
  const joined = { entries: [{ sha: two, final: 3, count: 2 }, { sha: two, final: 1, count: 2 }], commits: state.commits };
  expect(bandsOf(joined, 4).map((band) => [band.from, band.count])).toEqual([[1, 4]]);
});

test('the blame text keeps empty lines and drops the last line end and CR', () => {
  expect(fileLines('a\r\n\r\nb\n')).toEqual(['a', '', 'b']);
  expect(fileLines('a')).toEqual(['a']);
});

test('the history parser gives the path at each commit across a rename, and the path of a line history', () => {
  const follow = [`\x1e${four}\x1fA B\x1f400\x1ffour`, '', 'M\tg.txt', `\x1e${renamed}\x1fA B\x1f300\x1fthree rename`, '', 'R100\tf.txt\tg.txt', `\x1e${two}\x1fA B\x1f200\x1ftwo`, '', 'M\tf.txt', `\x1e${one}\x1fA B\x1f100\x1fone`, '', 'A\tf.txt', ''].join('\n');
  expect(parseHistory(follow, 'g.txt')).toEqual([
    { sha: four, author: 'A B', time: 400_000, subject: 'four', path: 'g.txt' },
    { sha: renamed, author: 'A B', time: 300_000, subject: 'three rename', path: 'g.txt' },
    { sha: two, author: 'A B', time: 200_000, subject: 'two', path: 'f.txt' },
    { sha: one, author: 'A B', time: 100_000, subject: 'one', path: 'f.txt' },
  ]);
  const lines = [`\x1e${two}\x1fA B\x1f200\x1ftwo`, '', 'diff --git a/f.txt b/f.txt', '--- a/f.txt', '+++ b/f.txt', '@@ -2,2 +2,2 @@', '-b', '++++ b/not a header', `\x1e${one}\x1fA B\x1f100\x1fone`, '', 'diff --git a/f.txt b/f.txt', '--- /dev/null', '+++ b/f.txt'].join('\n');
  expect(parseHistory(lines, 'g.txt').map((row) => row.path)).toEqual(['f.txt', 'f.txt']);
  expect(parseHistory(`\x1e${one}\x1fA B\x1f100\x1fone\n`, 'src').map((row) => row.path)).toEqual(['src']);
});

test('the history reads a line range in order and a folder with no rename follow', () => {
  expect(historyArgs('a.ts', 'HEAD', 'lines', [9, 4]).slice(0, 3)).toEqual(['log', '-L', '4,9:a.ts']);
  expect(historyArgs('src', 'main', 'folder', null)).not.toContain('--follow');
  expect(historyArgs('', 'main', 'folder', null).at(-1)).toBe('.');
  expect(historyArgs('a.ts', 'main', 'file', null)).toContain('--follow');
});
