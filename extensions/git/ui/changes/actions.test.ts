import { beforeEach, expect, test, vi } from 'vitest';
import type { ConfirmPlan } from '../confirm.tsx';
import type { RegionProps } from '../Page.tsx';
import type { Changed } from '../FileList.tsx';

const asked: ConfirmPlan[] = [];
let answer = false;

vi.mock('../confirm.tsx', async (original) => ({
  ...(await original<typeof import('../confirm.tsx')>()),
  confirm: async (plan: ConfirmPlan) => {
    asked.push(plan);
    return answer;
  },
}));

const { discardAll, discardFiles } = await import('./actions.tsx');

const calls: Array<[string, unknown]> = [];
const planFiles = [
  { path: 'a.txt', added: 2, removed: 1, untracked: false },
  { path: 'new.txt', added: 0, removed: 0, untracked: true },
];

const region = {
  page: { repo: 'c:\\repo' },
  api: {
    call: async (name: string, input: unknown) => {
      calls.push([name, input]);
      if (name === 'discardPlan') return { files: planFiles };
      if (name === 'sessionsHere') return { names: ['Busy Session'] };
      return { operation: null, refused: [] };
    },
    notice: () => undefined,
  },
} as unknown as RegionProps;

const file = (path: string, status: Changed['status'], oldPath: string | null = null): Changed => ({ path, oldPath, status, submodule: false, mode: null });

beforeEach(() => {
  asked.length = 0;
  calls.length = 0;
});

test('a discard runs only after a yes, and only on the files of the plan that the confirm named', async () => {
  answer = false;
  await discardFiles(region, 'unstaged', [file('a.txt', 'M'), file('new.txt', '?'), file('ignored.log', '!')]);
  expect(calls.map(([name]) => name).sort()).toEqual(['discardPlan', 'sessionsHere']);
  expect(calls.find(([name]) => name === 'discardPlan')?.[1]).toEqual({ repo: 'c:\\repo', paths: ['a.txt', 'new.txt'], staged: false });
  expect(asked[0]?.items.map((item) => item.text)).toEqual(['a.txt', 'new.txt']);
  expect(asked[0]?.sessions).toEqual(['Busy Session']);

  answer = true;
  await discardFiles(region, 'staged', [file('b.txt', 'R', 'a.txt')]);
  expect(calls.find(([name, input]) => name === 'discardPlan' && (input as { staged: boolean }).staged)?.[1]).toEqual({ repo: 'c:\\repo', paths: ['b.txt', 'a.txt'], staged: true });
  expect(calls.filter(([name]) => name === 'discard')).toEqual([['discard', { repo: 'c:\\repo', paths: ['a.txt', 'new.txt'], staged: true }]]);
});

test('Discard all names each file with the counts, and sends the named list, not "all"', async () => {
  answer = true;
  await discardAll(region);
  expect(asked[0]?.items.map((item) => item.text)).toEqual(['1 changed file', '1 untracked file', 'a.txt', 'new.txt']);
  expect(calls.filter(([name]) => name === 'discard')).toEqual([['discard', { repo: 'c:\\repo', paths: ['a.txt', 'new.txt'], staged: false }]]);
});
