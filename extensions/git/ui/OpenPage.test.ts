import { expect, test } from 'vitest';
import { looksLikeFolder, openRows, plainFolder } from './OpenPage.tsx';

const project = (name: string) => ({ path: `C:\\work\\${name}`, source: 'project' as const, parent: null });
const worktrees = (parent: string, count: number) => Array.from({ length: count }, (_, index) => ({ path: `C:\\work\\${parent}-wt${index + 1}`, source: 'worktree' as const, parent: `C:\\work\\${parent}` }));
const shown = (rows: ReturnType<typeof openRows>): string[] => rows.map((row) => (row.kind === 'fold' ? `${row.open ? 'open' : 'closed'} ${row.count}` : (row.offer.path.split('\\').pop() ?? '')));

test('a Project with more than five worktrees folds them under one row with the count, and a filter shows each match', () => {
  const offers = [project('demo'), ...worktrees('demo', 6), project('tools'), ...worktrees('tools', 2)];
  expect(shown(openRows(offers, new Set(), false))).toEqual(['demo', 'closed 6', 'tools', 'tools-wt1', 'tools-wt2']);
  expect(shown(openRows(offers, new Set(['C:\\work\\demo']), false)).slice(0, 4)).toEqual(['demo', 'open 6', 'demo-wt1', 'demo-wt2']);
  expect(shown(openRows(offers, new Set(), true))).toHaveLength(10);
});

test('a path in quotes, as "Copy as path" of Windows gives it, is a folder', () => {
  expect(looksLikeFolder('"C:\\work\\demo app"')).toBe(true);
  expect(plainFolder(' "C:\\work\\demo app" ')).toBe('C:\\work\\demo app');
  expect(looksLikeFolder('demo')).toBe(false);
});
