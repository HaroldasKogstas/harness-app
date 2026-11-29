import { defineServer } from '@harness/extension-api';
import { Choices, shared } from './shared.ts';

const page = 'search.main';

export default defineServer(shared, (api) => {
  const { search, pageStates } = api.core;
  let changes = 0;
  search.subscribe(() => api.changed('progress'));
  search.onChange(() => {
    changes++;
    api.changed('changes');
  });
  return {
    data: {
      progress: () => search.progress(),
      changes: () => changes,
      last: async () => {
        const parsed = Choices.safeParse(await pageStates.get(page));
        return parsed.success ? parsed.data : null;
      },
    },
    actions: {
      list: (request) => search.list(request),
      remember: async (choices) => {
        await pageStates.set(page, choices);
        api.changed('last');
        return {};
      },
    },
  };
});
