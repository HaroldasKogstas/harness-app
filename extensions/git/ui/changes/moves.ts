import { useSyncExternalStore } from 'react';
import type { Changed } from '../FileList.tsx';

export type MoveSide = 'unstaged' | 'staged';

type Lists = { unstaged: readonly Changed[]; staged: readonly Changed[] };
type Moves = ReadonlyMap<string, { to: MoveSide; turn: number }>;

const settleMs = 200;
const none: Moves = new Map();
const byRepo = new Map<string, Moves>();
const listeners = new Set<() => void>();
let turns = 0;

function put(repo: string, moves: Moves): void {
  if (moves.size === 0) byRepo.delete(repo);
  else byRepo.set(repo, moves);
  for (const listener of [...listeners]) listener();
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useMoves = (repo: string): Moves => useSyncExternalStore(subscribe, () => byRepo.get(repo) ?? none);

const inOrder = (a: Changed, b: Changed): number => Number(a.status === '?') - Number(b.status === '?') || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

const landed = (file: Changed, to: MoveSide): Changed[] => {
  if (to === 'staged') return [{ ...file, status: file.status === '?' ? 'A' : file.status }];
  if (file.status === 'R' && file.oldPath !== null) return [{ ...file, oldPath: null, status: '?' }, { ...file, path: file.oldPath, oldPath: null, status: 'D' }];
  return [{ ...file, status: file.status === 'A' ? '?' : file.status }];
};

export function withMoves(lists: Lists, moves: Moves): Lists {
  if (moves.size === 0) return lists;
  const leaving = (side: MoveSide): Changed[] => lists[side].filter((file) => (moves.get(file.path)?.to ?? side) !== side && file.status !== '!' && file.status !== 'U');
  const after = (side: MoveSide): readonly Changed[] => {
    const goes = new Set(leaving(side));
    const comes = leaving(side === 'staged' ? 'unstaged' : 'staged').flatMap((file) => landed(file, side));
    const stays = lists[side].filter((file) => !goes.has(file));
    const there = new Set(stays.map((file) => file.path));
    const fresh = comes.filter((file) => !there.has(file.path));
    return goes.size === 0 && fresh.length === 0 ? lists[side] : fresh.length === 0 ? stays : [...stays, ...fresh].sort(inOrder);
  };
  return { unstaged: after('unstaged'), staged: after('staged') };
}

export async function moving(repo: string, from: MoveSide, paths: readonly string[], work: () => Promise<void>): Promise<void> {
  const turn = ++turns;
  const next = new Map(byRepo.get(repo) ?? none);
  for (const path of paths) next.set(path, { to: from === 'staged' ? 'unstaged' : 'staged', turn });
  put(repo, next);
  await work();
  setTimeout(() => put(repo, new Map([...(byRepo.get(repo) ?? none)].filter(([, move]) => move.turn !== turn))), settleMs);
}
