import { expect, test } from 'vitest';
import { launchScore, type LaunchItem } from './launch-rank.ts';

const branch = (label: string): LaunchItem => ({ kind: 'Branch', label, detail: '1a2b3c4d' });
const command = (label: string): LaunchItem => ({ kind: 'Command', label, detail: '' });

const ranked = (query: string, items: readonly LaunchItem[]): string[] =>
  items
    .map((item) => ({ item, score: launchScore(query, item) }))
    .filter((entry): entry is { item: LaunchItem; score: number } => entry.score !== null)
    .sort((one, two) => two.score - one.score)
    .map((entry) => entry.item.label);

test('a command whose name starts with the text comes before a branch or a file that only holds its letters', () => {
  const items = [branch('fix/newest-models'), { kind: 'File', label: 'MenuView.cs', detail: 'src/ui/MenuView.cs' }, branch('newest-models'), command('New tag'), command('New branch'), command('Select stale local branches')];
  expect(ranked('new', items)).toEqual(['New tag', 'New branch', 'newest-models', 'fix/newest-models']);
});

test('the branch with the exact name comes first, then the branch of a remote with that name', () => {
  const items = [branch('main-menu'), { kind: 'Remote', label: 'origin/main', detail: '1a2b3c4d' }, branch('fix/main-loop'), branch('main')];
  expect(ranked('main', items)).toEqual(['main', 'origin/main', 'main-menu', 'fix/main-loop']);
});

test('words match in any order, the first letters of words match, and a loose set of letters does not', () => {
  expect(launchScore('branch new', command('New branch'))).not.toBeNull();
  expect(launchScore('nb', command('New branch'))).not.toBeNull();
  expect(launchScore('mv', { kind: 'File', label: 'MenuView.cs', detail: '' })).not.toBeNull();
  expect(launchScore('ncd', branch('newest-models-of-cards'))).toBeNull();
  expect(launchScore('1a2b', branch('main'))).not.toBeNull();
});
