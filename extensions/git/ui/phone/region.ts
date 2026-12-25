import { useEffect, useRef } from 'react';
import type { PageState } from '../../shared.ts';
import type { RegionProps } from '../Page.tsx';
import { knownOf } from '../branch/state.ts';
import { targetOf } from '../Details.tsx';
import { stopCompare } from '../patch/actions.tsx';
import { followPage, goHome, goToList, goToRepo, leaveRepo, push, usePlace } from './stack.ts';

const pickOf = (page: PageState): string | null => (page.commits.length === 2 ? page.commits.join('..') : page.commit);

function showPicked(page: PageState): void {
  const target = targetOf(page, null, knownOf(page.repo).refs?.stashes);
  stopCompare();
  if (target !== null) push({ kind: 'commit', target });
}

const show = (view: PageState['view']): void => (view === 'open' ? goToList() : goHome(false));

export function usePhoneRegion(phone: boolean, raw: RegionProps): RegionProps {
  const { api, page } = raw;
  const place = usePlace();
  const seen = useRef<{ view: PageState['view']; pick: string | null }>({ view: page.view, pick: pickOf(page) });

  useEffect(() => {
    const pick = pickOf(page);
    if (!phone) {
      seen.current = { view: page.view, pick };
      return;
    }
    const moved = place.repo !== page.repo;
    if (moved) followPage(page.repo);
    else if (page.view !== seen.current.view) show(page.view);
    if (pick !== null && pick !== seen.current.pick) {
      showPicked(page);
      raw.setPage({ commit: null, commits: [] });
    }
    seen.current = { view: page.view, pick };
  }, [phone, page.repo, page.view, pickOf(page), place.repo]);

  if (!phone) return raw;
  const setPage = (patch: Partial<PageState>): void => {
    const next = { ...page, commit: null, commits: [], ...patch };
    const moves = next.repo !== page.repo;
    if (moves && next.repo !== null && page.repo !== null && page.repo === place.repo && page.view !== 'open' && next.view !== 'open') leaveRepo({ name: page.name, view: page.view }, next.repo);
    else if (moves) goToRepo(next.repo);
    const picked = pickOf(next) !== null;
    if (picked) showPicked(next);
    else if (patch.view !== undefined && !moves) show(next.view);
    const view = picked && !moves && page.view !== 'open' ? page.view : next.view;
    seen.current = { view, pick: null };
    if (moves || view !== page.view || next.name !== page.name || pickOf(page) !== null) raw.setPage({ ...patch, view, commit: null, commits: [] });
  };
  return { api, page, phone: true, setPage };
}
