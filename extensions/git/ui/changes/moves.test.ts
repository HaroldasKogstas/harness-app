import { expect, test } from 'vitest';
import type { Changed } from '../FileList.tsx';
import { withMoves } from './moves.ts';

const file = (path: string, status: Changed['status'], oldPath: string | null = null): Changed => ({ path, oldPath, status, submodule: false, mode: null });
const names = (files: readonly Changed[]): string[] => files.map((item) => `${item.status} ${item.path}`);

test('a file that moves shows on the other side at once, in the place and with the letter that git gives it', () => {
  const lists = { unstaged: [file('b.ts', 'M'), file('a-new.ts', '?')], staged: [file('a.ts', 'M'), file('d.ts', 'A'), file('new.ts', 'R', 'old.ts')] };
  const go = (path: string, to: 'staged' | 'unstaged') => withMoves(lists, new Map([[path, { to, turn: 1 }]]));
  expect(names(go('b.ts', 'staged').staged)).toEqual(['M a.ts', 'M b.ts', 'A d.ts', 'R new.ts']);
  expect(names(go('a-new.ts', 'staged').staged)).toEqual(['A a-new.ts', 'M a.ts', 'A d.ts', 'R new.ts']);
  expect(names(go('d.ts', 'unstaged').unstaged)).toEqual(['M b.ts', '? a-new.ts', '? d.ts']);
  expect(names(go('new.ts', 'unstaged').unstaged)).toEqual(['M b.ts', 'D old.ts', '? a-new.ts', '? new.ts']);
  expect(go('a.ts', 'staged')).toEqual(lists);
});

test('a file with changes on the two sides keeps the row of the other side, and a conflicted file never moves', () => {
  const lists = { unstaged: [file('a.ts', 'M'), file('c.ts', 'U')], staged: [file('a.ts', 'A')] };
  const after = withMoves(lists, new Map([['a.ts', { to: 'staged' as const, turn: 1 }], ['c.ts', { to: 'staged' as const, turn: 1 }]]));
  expect(names(after.staged)).toEqual(['A a.ts']);
  expect(names(after.unstaged)).toEqual(['U c.ts']);
});
