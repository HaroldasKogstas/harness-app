import { expect, test, vi } from 'vitest';
import type { GitOperationView } from '@harness/extension-api';
import type { ConfirmPlan } from '../confirm.tsx';
import { pushWithConfirm, type PushInput } from './push.ts';

const operation = { id: 'op', state: 'done' } as GitOperationView;
const input: PushInput = { repo: 'repo', branches: [{ local: 'main', remote: 'origin', name: 'main' }], tags: false, force: true, track: false, refspec: null, upTo: null };
const removes = [{ sha: 'a'.repeat(40), subject: 'Remote work' }];

test('a force push asks first and names the commits that the remote loses; with no yes it does not push', async () => {
  const asked: ConfirmPlan[] = [];
  const push = vi.fn(async () => ({ operation }));
  const steps = { plan: async () => ({ rows: [{ ...input.branches[0]!, exists: true, removes }] }), push };

  expect(await pushWithConfirm({ ...steps, ask: async (plan) => (asked.push(plan), false) }, input)).toBe(false);
  expect(push).not.toHaveBeenCalled();
  expect(asked[0]).toMatchObject({ title: 'Force push main?', items: [{ text: 'Remote work', detail: 'aaaaaaa' }], confirm: 'Force push' });

  expect(await pushWithConfirm({ ...steps, ask: async () => true }, input)).toEqual({ operation });
  expect(push).toHaveBeenCalledWith(input);
});

test('a push with no force asks nothing', async () => {
  const ask = vi.fn(async () => true);
  await pushWithConfirm({ plan: async () => ({ rows: [] }), ask, push: async () => ({ operation }) }, { ...input, force: false });
  expect(ask).not.toHaveBeenCalled();
});
