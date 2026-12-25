import type { GitOperationView } from '@harness/extension-api';
import type { ConfirmPlan } from '../confirm.tsx';
import { plans3 } from '../dialog/plans.ts';

export type PushTarget = { local: string; remote: string; name: string; seen?: string | null };

export type PushInput = { repo: string; branches: PushTarget[]; tags: boolean; force: boolean; track: boolean; refspec: string | null; upTo: string | null };

type PlanRow = PushTarget & { seen: string | null; behind: number; removes: ReadonlyArray<{ sha: string; subject: string }> };

export type PushSteps = {
  plan(branches: PushTarget[]): Promise<{ rows: readonly PlanRow[] }>;
  ask(plan: ConfirmPlan): Promise<boolean>;
  push(input: PushInput): Promise<{ operation: GitOperationView }>;
};

const shownName = (row: PushTarget): string => (row.local === row.name ? row.name : `${row.local} → ${row.name}`);

export async function pushWithConfirm(steps: PushSteps, input: PushInput): Promise<{ operation: GitOperationView } | false> {
  if (input.force) {
    const { rows } = await steps.plan(input.branches);
    for (const row of rows) if (!(await steps.ask(plans3.forcePush(shownName(row), row.remote, row.removes, row.behind - row.removes.length)))) return false;
    return steps.push({ ...input, branches: input.branches.map((branch, at) => ({ ...branch, seen: rows[at]?.seen ?? null })) });
  }
  return steps.push(input);
}
