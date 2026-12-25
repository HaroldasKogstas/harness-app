import type { GitOperationView, z } from '@harness/extension-api';
import type { Deleted } from '../../shared.ts';
import type { GitUi } from '../Page.tsx';
import { errorText } from '../FileList.tsx';

export function offerUndo(api: GitUi, repo: string, text: string, { operation, deleted }: { operation: GitOperationView; deleted: z.infer<typeof Deleted> }): void {
  if (operation.state !== 'done') return;
  api.notice(text, [{ label: 'Undo', brief: true, run: () => void api.call('restoreDeleted', { repo, deleted }).catch((error: unknown) => api.notice(errorText(error))) }]);
}
