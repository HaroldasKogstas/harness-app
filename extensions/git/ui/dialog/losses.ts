import type { GitUi } from '../Page.tsx';
import { confirmLosses } from '../confirm.tsx';
import { plans3 } from './plans.ts';

export async function confirmCheckoutDiscard(api: GitUi, repo: string, to: string): Promise<boolean> {
  const load = () => api.call('checkoutLosses', { repo, to });
  if ((await load()).total === 0) return true;
  return (await confirmLosses({ load, lost: (lost) => lost, plan: plans3.checkoutDiscard })) !== null;
}
