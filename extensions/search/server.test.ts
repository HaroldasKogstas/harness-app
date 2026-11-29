import { expect, test, vi } from 'vitest';
import type { CoreServices, SearchListRequest, ExtensionStore } from '@harness/extension-api';
import definition from './server.ts';
import { defaultChoices } from './shared.ts';

const noStore: ExtensionStore = { run: async () => {}, all: async () => [] };

test('the server half calls the core search call, gives the index progress, and keeps the last choices in the page state row', async () => {
  const stored = new Map<string, unknown>();
  const asked: SearchListRequest[] = [];
  let progressListener: (() => void) | undefined;
  const core = {
    search: {
      list: async (request: SearchListRequest) => (asked.push(request), { results: [], total: 0, resultProjects: 0, part: request.part, projects: [] }),
      progress: () => ({ building: true, done: 3, total: 9 }),
      subscribe: (listener: () => void) => ((progressListener = listener), () => {}),
      onChange: () => () => {},
    },
    pageStates: { get: async (page: string) => stored.get(page) ?? null, set: async (page: string, state: unknown) => void stored.set(page, state) },
  } as unknown as CoreServices;
  const changed = vi.fn();
  const half = await definition.setup({ name: 'search', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed });
  const request: SearchListRequest = { query: { main: 'alpha', name: '', scope: ['reply'] }, filters: defaultChoices.filters, sort: 'activity', reversed: false, part: 2 };
  expect(await half.actions.list(request)).toMatchObject({ part: 2 });
  expect(asked).toEqual([request]);
  expect(await half.data.progress()).toEqual({ building: true, done: 3, total: 9 });
  progressListener?.();
  expect(changed).toHaveBeenCalledWith('progress');
  expect(await half.data.last()).toBeNull();
  await half.actions.remember({ ...defaultChoices, scope: ['name'] });
  expect(await half.data.last()).toEqual({ ...defaultChoices, scope: ['name'] });
});
