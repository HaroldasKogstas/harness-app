import { afterEach, expect, test, vi } from 'vitest';
import type { CoreServices, ExtensionStore, PromptRecord } from '@harness/extension-api';
import definition, { freshMs } from './server.ts';
import { defaultFilters, defaultSort, type ListRequest } from './shared.ts';

afterEach(() => {
  vi.useRealTimers();
});

const noStore: ExtensionStore = { run: async () => {}, all: async () => [] };

const record = (key: string, time: number): PromptRecord => ({ key, place: 'sent', text: `Prompt ${key}`, sessionId: 's1', uuid: key, project: 'C:\\work\\demo', time, first: false });

async function setup(records: PromptRecord[]) {
  let listener = (): void => {};
  const list = vi.fn(async () => records);
  const changed = vi.fn();
  const core = {
    prompts: {
      list,
      subscribe: (next: () => void) => {
        listener = next;
        return () => {};
      },
    },
    sessions: { get: () => undefined },
  } as unknown as CoreServices;
  const half = await definition.setup({ name: 'prompts', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed });
  const ask = (fields: Partial<ListRequest> = {}) => half.actions.list({ filters: defaultFilters, sort: defaultSort, from: 0, count: 2, fresh: false, ...fields });
  return { half, list, changed, ask, change: () => listener() };
}

test('the list gives one page of rows with the total and the version, and it reads the records once for all pages', async () => {
  const { list, ask } = await setup([record('a', 1), record('b', 3), record('c', 2)]);
  const first = await ask({ fresh: true });
  expect([first.version, first.total, first.sent, first.drafts, first.rows.map((row) => row.key)]).toEqual([1, 3, 3, 0, ['b', 'c']]);
  const second = await ask({ from: 2 });
  expect([second.version, second.from, second.rows.map((row) => row.key)]).toEqual([1, 2, ['a']]);
  expect(second.projects).toEqual([{ path: 'C:\\work\\demo', name: 'demo', sessions: 3 }]);
  expect(list).toHaveBeenCalledTimes(1);
});

test('a change marks the snapshot old and tells the page, a page fetch keeps the old snapshot, and a fresh fetch reads the records again', async () => {
  const records = [record('a', 1)];
  const { half, list, changed, ask, change } = await setup(records);
  await ask({ fresh: true });
  records.push(record('b', 2));
  change();
  expect(changed).toHaveBeenCalledWith('changes');
  expect(half.data.changes()).toBe(1);
  expect((await ask()).total).toBe(1);
  const fresh = await ask({ fresh: true });
  expect([fresh.version, fresh.total]).toEqual([2, 2]);
  expect(list).toHaveBeenCalledTimes(2);
});

test('a fresh fetch reads the records again only when the snapshot is older than the fresh time', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const { list, ask } = await setup([record('a', 1)]);
  await ask({ fresh: true });
  await ask({ fresh: true });
  expect(list).toHaveBeenCalledTimes(1);
  vi.setSystemTime(Date.now() + freshMs + 1);
  await ask({ fresh: true });
  expect(list).toHaveBeenCalledTimes(2);
});
