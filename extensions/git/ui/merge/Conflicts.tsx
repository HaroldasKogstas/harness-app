import { useEffect, useState } from 'react';
import type { RegionProps } from '../Page.tsx';
import { repoFacts } from './facts.ts';

type Sides = { ours: string; theirs: string };

const sidesOf = new Map<string, Sides>();

export function useConflictSides(region: RegionProps, count: number): Sides | null {
  const { api, page } = region;
  const repo = page.repo;
  const kind = api.useData('repo', repo)?.state?.kind ?? null;
  const [sides, setSides] = useState<Sides | null>(repo === null ? null : (sidesOf.get(repo) ?? null));
  useEffect(() => {
    if (repo === null || count === 0) return;
    let live = true;
    api.call('stateNames', { repo }).then(
      (names) => {
        const found = { ours: names.ours ?? 'ours', theirs: names.theirs ?? 'theirs' };
        sidesOf.set(repo, found);
        if (live) setSides(found);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [api, repo, kind, count]);
  return sides;
}

export const conflictNames = (repo: string | null): Sides => (repo === null ? undefined : sidesOf.get(repo)) ?? { ours: repoFacts(repo)?.head.branch ?? 'ours', theirs: 'theirs' };
