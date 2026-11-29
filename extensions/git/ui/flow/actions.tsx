import type { MenuEntry, z } from '@harness/extension-api';
import type { FlowKind } from '../../shared.ts';
import type { RegionProps } from '../Page.tsx';
import { cache } from '../commands/actions.tsx';
import { openDialog } from '../dialog/host.tsx';
import { FlowFinishDialog, FlowInitDialog, FlowStartDialog, LeanDialog, type LeanStep } from './dialogs.tsx';

type Kind = z.infer<typeof FlowKind>;

const kinds: readonly Kind[] = ['feature', 'release', 'hotfix'];

export function openFlowInit(region: RegionProps): void {
  openDialog((close) => <FlowInitDialog region={region} onClose={close} />);
}

export function openFlowStart(region: RegionProps, kind: Kind): void {
  openDialog((close) => <FlowStartDialog region={region} kind={kind} onClose={close} />);
}

export function openFlowFinish(region: RegionProps, kind: Kind, name?: string | null): void {
  openDialog((close) => <FlowFinishDialog region={region} kind={kind} name={name ?? null} onClose={close} />);
}

export function openFlowDialog(region: RegionProps): void {
  const repo = region.page.repo;
  if (repo === null) return;
  const state = cache.flow.get(repo);
  if (state?.on !== true) openFlowInit(region);
  else if (state.current !== null) openFlowFinish(region, state.current.kind, state.current.name);
  else openFlowStart(region, 'feature');
}

export function openLeanDialog(region: RegionProps, step: LeanStep): void {
  if (region.page.repo === null) return;
  openDialog((close) => <LeanDialog region={region} step={step} onClose={close} />);
}

async function removeFlow(region: RegionProps): Promise<void> {
  const { api, page } = region;
  if (page.repo === null) return;
  try {
    await api.call('flow', { repo: page.repo, step: 'remove', kind: null, name: null });
  } catch (error) {
    api.notice(error instanceof Error ? error.message : String(error));
  }
}

export function flowMenu(region: RegionProps): MenuEntry[][] {
  const repo = region.page.repo;
  if (repo === null) return [];
  const state = cache.flow.get(repo);
  const current = state?.current ?? null;
  const flowItems: MenuEntry[] =
    state?.on === true
      ? [
          ...kinds.map((kind) => ({ id: `start-${kind}`, label: `Start ${kind}…`, run: () => openFlowStart(region, kind) })),
          ...(current === null ? [] : [{ id: 'finish-current', label: `Finish ${current.kind} ${current.name}…`, run: () => openFlowFinish(region, current.kind, current.name) }]),
          ...kinds.filter((kind) => kind !== current?.kind).map((kind) => ({ id: `finish-${kind}`, label: `Finish a ${kind}…`, run: () => openFlowFinish(region, kind) })),
          { id: 'remove', label: 'Remove Git flow', run: () => void removeFlow(region) },
        ]
      : [{ id: 'init', label: 'Initialize Git flow…', run: () => openFlowInit(region) }];
  const target = cache.settings.get(repo)?.leanTarget ?? null;
  const leanItems: MenuEntry[] = [
    { id: 'lean-start', label: 'Start a branch…', run: () => openLeanDialog(region, 'start') },
    { id: 'lean-sync', label: target === null ? 'Sync with the main branch…' : `Sync with ${target}…`, run: () => openLeanDialog(region, 'sync') },
    { id: 'lean-finish', label: target === null ? 'Finish into the main branch…' : `Finish into ${target}…`, run: () => openLeanDialog(region, 'finish') },
  ];
  return [
    [
      { id: 'git-flow', label: 'Git flow', items: flowItems },
      { id: 'lean', label: 'Lean branching', items: leanItems },
    ],
  ];
}
