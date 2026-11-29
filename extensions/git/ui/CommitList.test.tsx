import { expect, test } from 'vitest';
import { foldList, isFolded, shownColumns, subjectParts } from './CommitList.tsx';

test('the subject shows a muted prefix and a link for each issue ID of the tracker rules', () => {
  const trackers = [
    { pattern: '#(\\d+)', url: 'https://example.com/issues/$1' },
    { pattern: 'JIRA-\\d+', url: 'https://jira.example.com/browse/$0' },
    { pattern: '(', url: 'broken' },
  ];
  expect(subjectParts('feat(ui): close #12 and JIRA-7', trackers)).toEqual([
    { text: 'feat(ui):', kind: 'prefix' },
    { text: ' close ', kind: 'text' },
    { text: '#12', kind: 'link', url: 'https://example.com/issues/12' },
    { text: ' and ', kind: 'text' },
    { text: 'JIRA-7', kind: 'link', url: 'https://jira.example.com/browse/JIRA-7' },
  ]);
  expect(subjectParts('Fix: no prefix for a capital word', [])).toEqual([{ text: 'Fix: no prefix for a capital word', kind: 'text' }]);
});

test('Collapse all merges folds each merge, and a merge that you open again stays open', () => {
  expect(isFolded(foldList([], 'm', true), 'm')).toBe(true);
  expect(foldList(['m'], 'm', false)).toEqual([]);
  const all = foldList(['*'], 'm', false);
  expect(all).toEqual(['*', '!m']);
  expect(isFolded(all, 'm')).toBe(false);
  expect(isFolded(all, 'n')).toBe(true);
  expect(foldList(all, 'm', true)).toEqual(['*']);
});

test('a narrow commit list drops the Date, then the ID, then the Author column, so the Subject column keeps its least width, also next to a column that was made wide by hand', () => {
  const widths = { author: 170, sha: 72, date: 132 };
  expect(shownColumns(1200, widths)).toEqual(['author', 'sha', 'date']);
  expect(shownColumns(934, widths)).toEqual(['author', 'sha', 'date']);
  expect(shownColumns(933, widths)).toEqual(['author', 'sha']);
  expect(shownColumns(800, widths)).toEqual(['author']);
  expect(shownColumns(700, widths)).toEqual([]);
  expect(shownColumns(1000, { author: 480, sha: 72, date: 132 })).toEqual([]);
  expect(shownColumns(0, widths)).toEqual([]);
});
