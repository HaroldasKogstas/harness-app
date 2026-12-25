import type { MenuEntry, z } from '@harness/extension-api';
import type { BisectState } from '../../shared.ts';
import type { RegionProps } from '../Page.tsx';
import { confirm } from '../confirm.tsx';
import { plans3 } from '../dialog/plans.ts';

export type BisectStep = 'start' | 'good' | 'bad' | 'skip' | 'end';

const states = new Map<string, z.infer<typeof BisectState> | null>();

export const foundBy = (state: z.infer<typeof BisectState>): string | null => (state.left === 0 ? (state.bad[0] ?? null) : null);

export function noteBisect(repo: string, state: z.infer<typeof BisectState> | null | undefined): void {
  if (state === undefined) return;
  states.set(repo, state);
}

export function forgetBisect(repo: string): void {
  states.delete(repo);
}

export async function runBisect(region: RegionProps, step: BisectStep, sha?: string): Promise<void> {
  const { api, page } = region;
  const repo = page.repo;
  if (repo === null) return;
  if (step === 'end') {
    const state = states.get(repo) ?? null;
    if (state === null || foundBy(state) === null) {
      const done = state === null ? 0 : state.good.length + state.bad.length + state.skipped.length;
      const yes = await confirm({ ...plans3.abort('bisect', done), title: 'End the bisect?', note: 'The work of this bisect is lost. git checks out the branch where the bisect started.', confirm: 'End bisect' });
      if (!yes) return;
    }
  }
  await api.call('bisect', { repo, step, ...(sha === undefined ? {} : { sha }) });
}

export function bisectMenu(region: RegionProps, sha: string): MenuEntry[] {
  const repo = region.page.repo;
  if (repo === null) return [];
  const active = states.has(repo);
  const off = active ? {} : { off: 'No bisect runs' };
  return [
    {
      id: 'bisect',
      label: 'Bisect',
      items: [
        { id: 'good', label: active ? 'Mark as Good' : 'Start Bisect: This Commit Is Good', run: () => runBisect(region, 'good', sha) },
        { id: 'bad', label: active ? 'Mark as Bad' : 'Start Bisect: This Commit Is Bad', run: () => runBisect(region, 'bad', sha) },
        { id: 'skip', label: 'Skip This Commit', ...off, run: () => runBisect(region, 'skip', sha) },
        { id: 'end', label: 'End Bisect', ...off, run: () => runBisect(region, 'end') },
      ],
    },
  ];
}
