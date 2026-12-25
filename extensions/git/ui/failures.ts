import type { GitOperationView } from '@harness/extension-api';
import type { GitUi } from './Page.tsx';

const shown = new Set<string>();

let pages = 0;

let line: BroadcastChannel | null = null;

export const failureShown = (id: string): boolean => shown.has(id);

export const markFailureShown = (id: string): void => void shown.add(id);

export function watchFailures(): () => void {
  pages++;
  line ??= new BroadcastChannel('harness-git-failures');
  line.onmessage = ({ data }) => markFailureShown(String(data));
  return () => void pages--;
}

export function claimsFailures(api: GitUi): GitUi {
  const call = async (...given: Parameters<GitUi['call']>): Promise<unknown> => {
    const answer = await api.call(...given);
    const operation = (answer as { operation?: GitOperationView | null } | undefined)?.operation;
    if (pages > 0 && operation?.state === 'failed') line?.postMessage(operation.id);
    return answer;
  };
  return { ...api, call: call as GitUi['call'] };
}
