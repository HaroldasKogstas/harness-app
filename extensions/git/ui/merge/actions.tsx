import type { RegionProps } from '../Page.tsx';
import { confirm, confirmLosses, plans } from '../confirm.tsx';
import { openDialog } from '../dialog/host.tsx';
import { plans3 } from '../dialog/plans.ts';
import { waitTexts } from '../dialog/texts.ts';
import { CheckoutCommitDialog, CherryPickDialog, MergeDialog, RebaseDialog, ResetDialog, RevertDialog } from './dialogs.tsx';
import { localBranch, repoFacts } from './facts.ts';

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function withRepo(region: RegionProps, open: (repo: string) => void): void {
  if (region.page.repo !== null) open(region.page.repo);
}

export function openMerge(region: RegionProps, ref: string, into: string | null = null): void {
  withRepo(region, (repo) => openDialog((close) => <MergeDialog api={region.api} repo={repo} close={close} ref={ref} into={into} />));
}

export function openRebase(region: RegionProps, onto: string, branch: string | null = null): void {
  withRepo(region, (repo) => openDialog((close) => <RebaseDialog api={region.api} repo={repo} close={close} onto={onto} branch={branch} />));
}

export function openCherryPick(region: RegionProps, shas: readonly string[]): void {
  withRepo(region, (repo) => openDialog((close) => <CherryPickDialog api={region.api} repo={repo} close={close} shas={shas} />));
}

export function openRevert(region: RegionProps, sha: string): void {
  withRepo(region, (repo) => openDialog((close) => <RevertDialog api={region.api} repo={repo} close={close} sha={sha} />));
}

export function openReset(region: RegionProps, sha: string): void {
  withRepo(region, (repo) => openDialog((close) => <ResetDialog api={region.api} repo={repo} close={close} sha={sha} />));
}

export function checkoutCommit(region: RegionProps, sha: string): void {
  withRepo(region, (repo) => openDialog((close) => <CheckoutCommitDialog api={region.api} repo={repo} close={close} sha={sha} />));
}

export async function undoCommit(region: RegionProps): Promise<void> {
  const { api, page } = region;
  const repo = page.repo;
  if (repo === null) return;
  const head = repoFacts(repo)?.head.sha ?? null;
  try {
    const plan = await api.call('resetPlan', { repo, to: 'HEAD~1' });
    if (plan.pushed && !(await confirm(plans.rewritePushed(plan.remote ?? 'the remote', plan.commits, 'Undo the commit')))) return;
    await api.call('undoCommit', { repo, expect: head === null ? {} : { head } });
  } catch (error) {
    api.notice(errorText(error));
  }
}

export function dropRefMenu(region: RegionProps, from: string, onto: string, at: { x: number; y: number }): void {
  const repo = region.page.repo;
  if (repo === null || from === onto) return;
  const current = repoFacts(repo)?.head.branch ?? null;
  const groups = [
    [
      ...(localBranch(repo, onto) ? [{ id: 'merge', label: `Merge ${from} into ${onto}…`, run: () => openMerge(region, from, onto === current ? null : onto) }] : []),
      ...(localBranch(repo, from) ? [{ id: 'rebase', label: `Rebase ${from} on ${onto}…`, run: () => openRebase(region, onto, from === current ? null : from) }] : []),
    ],
  ];
  if (groups[0]?.length === 0) return;
  region.api.openMenu({ label: 'Drop menu', at, groups });
}

export async function stepState(region: RegionProps, step: 'continue' | 'skip' | 'abort', phone = false): Promise<void> {
  const { api, page } = region;
  const repo = page.repo;
  if (repo === null) return;
  const kind = repoFacts(repo)?.state?.kind;
  try {
    if (step !== 'continue' && kind !== undefined && kind !== 'bisect') {
      const { title, confirm: label } = step === 'abort' ? plans3.abort(kind, 0) : plans3.skip(kind, null);
      const yes = await confirmLosses({
        loading: { title, wait: waitTexts.losses, confirm: label },
        load: async () => {
          const [names, lost] = await Promise.all([api.call('stateNames', { repo }), api.call('stepLosses', { repo, step })]);
          return { names, lost };
        },
        lost: ({ lost }) => lost,
        plan: ({ names, lost }) => (step === 'abort' ? plans3.abort(kind, names.done, lost, phone) : plans3.skip(kind, names.commit, lost)),
      });
      if (yes === null) return;
    }
    await api.call('progress', { repo, step });
  } catch (error) {
    api.notice(errorText(error));
  }
}
