import type { RegionProps } from '../Page.tsx';
import { openDialog } from '../dialog/host.tsx';
import { StatsDialog } from './StatsDialog.tsx';

export function openStats(region: RegionProps): void {
  const repo = region.page.repo;
  if (repo === null) return;
  openDialog((close) => <StatsDialog api={region.api} repo={repo} name={region.page.name ?? repo} onClose={close} />);
}
