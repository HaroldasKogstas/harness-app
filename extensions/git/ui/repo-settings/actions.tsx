import type { RegionProps } from '../Page.tsx';
import { openDialog } from '../dialog/host.tsx';
import { GitignoreDialog, noDraft, RepoSettingsDialog, type SettingsDraft } from './Dialog.tsx';

export function openRepoSettings(region: RegionProps, kept: { current: SettingsDraft } = { current: noDraft }): void {
  if (region.page.repo === null) return;
  openDialog((close) => <RepoSettingsDialog region={region} kept={kept} onClose={close} />);
}

export function openGitignoreTemplates(region: RegionProps): void {
  if (region.page.repo === null) return;
  openDialog((close) => <GitignoreDialog region={region} onClose={close} />);
}
