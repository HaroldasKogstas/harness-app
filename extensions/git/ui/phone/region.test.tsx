import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { expect, test } from 'vitest';
import type { PageState } from '../../shared.ts';
import type { RegionProps } from '../Page.tsx';
import { usePhoneRegion } from './region.ts';
import { goHome, goToRepo, push, usePlace } from './stack.ts';

const raw = (repo: string): RegionProps => ({ api: {}, page: { repo, name: null, view: 'commits', commit: null, commits: [] }, setPage: () => {} }) as unknown as RegionProps;

test('Back knows that another view opened the Repo, also when the open page still showed another Repo, and a Repo that you pick in the list goes back to the list', () => {
  const { result, rerender } = renderHook(
    ({ repo }) => {
      usePhoneRegion(true, raw(repo));
      return usePlace();
    },
    { initialProps: { repo: 'c:\\work\\one' } },
  );
  act(() => goToRepo('c:\\work\\two', true));
  expect(result.current).toMatchObject({ repo: 'c:\\work\\one', first: false });
  rerender({ repo: 'c:\\work\\two' });
  expect(result.current).toMatchObject({ repo: 'c:\\work\\two', first: true });
  act(() => goToRepo('c:\\work\\one'));
  rerender({ repo: 'c:\\work\\one' });
  expect(result.current).toMatchObject({ repo: 'c:\\work\\one', first: false });
});

test('a worktree that you open from a Repo knows that Repo and its screens, a Repo from the list knows none', () => {
  const [one, two] = ['c:\\work\\one', 'c:\\work\\two'];
  const { result } = renderHook(() => {
    const [page, set] = useState<PageState>({ repo: one, name: 'one', view: 'changes', commit: null, commits: [] });
    const region = usePhoneRegion(true, { api: {}, page, setPage: (patch: Partial<PageState>) => set((old) => ({ ...old, ...patch })) } as unknown as RegionProps);
    return { place: usePlace(), region };
  });
  act(() => goHome(true));
  act(() => push({ kind: 'tree', rev: 'HEAD', path: '', file: false }));
  act(() => result.current.region.setPage({ repo: two, name: 'two', view: 'commits' }));
  expect(result.current.place).toMatchObject({ repo: two, screens: [], branches: false, from: { repo: one, name: 'one', view: 'changes' } });
  act(() => result.current.region.setPage({ repo: one, name: 'one', view: 'changes' }));
  expect(result.current.region.page).toMatchObject({ repo: one, view: 'changes' });
  expect(result.current.place).toMatchObject({ repo: one, screens: [{ kind: 'tree' }], branches: true, from: null });
  act(() => result.current.region.setPage({ repo: two, name: 'two', view: 'commits' }));
  act(() => result.current.region.setPage({ view: 'open' }));
  act(() => result.current.region.setPage({ repo: two, name: 'two', view: 'commits' }));
  expect(result.current.place).toMatchObject({ repo: two, from: null });
  act(() => result.current.region.setPage({ view: 'open' }));
  act(() => result.current.region.setPage({ repo: one, name: 'one', view: 'changes' }));
  expect(result.current.place).toMatchObject({ repo: one, screens: [], branches: false, from: null });
});
