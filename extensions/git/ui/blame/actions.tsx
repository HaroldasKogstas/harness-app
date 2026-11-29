import type { RegionProps } from '../Page.tsx';
import { openFileView } from '../history/views.ts';

export function openBlame(region: RegionProps, path: string, rev?: string | null): void {
  if (region.page.repo !== null) openFileView({ repo: region.page.repo, kind: 'blame', path, rev: rev ?? 'HEAD' });
}
