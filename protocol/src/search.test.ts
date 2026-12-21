import { expect, test } from 'vitest';
import { formSpans, keyTerms, queryTerms, rangeBounds, stemOf, withoutTerms } from './search.ts';

test('the date ranges give the bounds of the Stats graph in local days, all time gives none, and custom gives its own days', () => {
  const now = new Date(2026, 10, 8, 15, 30).getTime();
  const day = (month: number, date: number): number => new Date(2026, month, date).getTime();
  expect(rangeBounds({ range: 'today', from: null, to: null }, now)).toEqual({ from: day(10, 8), to: day(10, 9) });
  expect(rangeBounds({ range: '7d', from: null, to: null }, now)).toEqual({ from: day(10, 2), to: day(10, 9) });
  expect(rangeBounds({ range: 'month', from: null, to: null }, now)).toEqual({ from: day(10, 1), to: day(10, 9) });
  expect(rangeBounds({ range: 'year', from: null, to: null }, now)).toEqual({ from: day(0, 1), to: day(10, 9) });
  expect(rangeBounds({ range: 'all', from: 1, to: 2 }, now)).toEqual({ from: null, to: null });
  expect(rangeBounds({ range: 'custom', from: 1, to: 2 }, now)).toEqual({ from: 1, to: 2 });
});

test('a plain word gets a stem by its common English ending: a plural keeps at least four letters, the other endings at least five, and other words match only as typed', () => {
  const stems = Object.fromEntries(['renaming', 'renamed', 'rename', 'checking', 'anchors', 'duplicate', 'animated', 'flickering', 'stopped', 'matches', 'fixes', 'files', 'installed'].map((word) => [word, stemOf(word)]));
  expect(stems).toEqual({ renaming: 'renam', renamed: 'renam', rename: 'renam', checking: 'check', anchors: 'anchor', duplicate: 'duplicat', animated: 'animat', flickering: 'flicker', stopped: 'stopp', matches: 'match', fixes: 'fixe', files: 'file', installed: 'install' });
  const short = ['theme', 'store', 'state', 'there', 'plane', 'paste', 'these', 'close', 'image', 'share', 'cause', 'missing', 'pending', 'reading', 'evening', 'indeed', 'nothing', 'running'];
  expect(short.map(stemOf)).toEqual(Array(short.length).fill(null));
  expect(['boat', 'file', 'anchor', 'audio', 'status', 'class', 'this', 'need', 'thing', 'uses'].map(stemOf)).toEqual(Array(10).fill(null));
  expect(['v2-build', 'C:\\work', 'café', '--resume', 'Rename42'].map(stemOf)).toEqual(Array(5).fill(null));
  expect(stemOf('Renaming')).toBe('renam');
});

test('another form of a word matches only at the start of a word, and the longest mark wins', () => {
  const lighting = { text: 'lighting', stem: 'light' };
  expect(formSpans('A highlight, the lights, and slightly more Lighting', [lighting])).toEqual([[17, 23], [43, 51]]);
  expect(formSpans('the_lights (lightbox)', [lighting])).toEqual([[4, 10], [12, 20]]);
  expect(formSpans('unrenamed files', [{ text: 'renaming', stem: 'renam' }])).toEqual([]);
  expect(formSpans('the unrenaming', [{ text: 'renaming', stem: 'renam' }])).toEqual([[6, 14]]);
});

test('a term in quotes matches only as typed, and an exclude term has no stem', () => {
  expect(queryTerms('renaming "checking" -anchors')).toEqual({
    include: [
      { text: 'renaming', stem: 'renam', quoted: false },
      { text: 'checking', stem: null, quoted: true },
    ],
    exclude: ['anchors'],
  });
});

test('the query skips its stop words and its one-letter words, unless they are in quotes or all that it holds', () => {
  const kept = (query: string): string[] => keyTerms(queryTerms(query).include).map((term) => term.text);
  expect(kept('notes for a demo')).toEqual(['notes', 'demo']);
  expect(kept('fix x scale')).toEqual(['fix', 'scale']);
  expect(kept('"the" boat')).toEqual(['the', 'boat']);
  expect(kept('to be or not')).toEqual(['to', 'be', 'or', 'not']);
});

test('a near match opens with only the terms that it holds, in the order of the query, with quoted and exclude terms as typed', () => {
  expect(withoutTerms('level file loading "exact phrase" -noise checking', ['file', 'checking'])).toBe('level loading "exact phrase" -noise');
  expect(withoutTerms('boat anchor', ['boat'])).toBe('anchor');
  expect(withoutTerms('boat boat anchor', ['boat'])).toBe('boat anchor');
});
