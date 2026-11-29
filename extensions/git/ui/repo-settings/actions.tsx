import type { RegionProps } from '../Page.tsx';
import { openDialog } from '../dialog/host.tsx';
import { GitignoreDialog, RepoSettingsDialog } from './Dialog.tsx';

export function openRepoSettings(region: RegionProps): void {
  if (region.page.repo === null) return;
  openDialog((close) => <RepoSettingsDialog region={region} onClose={close} />);
}

export function openGitignoreTemplates(region: RegionProps): void {
  if (region.page.repo === null) return;
  openDialog((close) => <GitignoreDialog region={region} onClose={close} />);
}
