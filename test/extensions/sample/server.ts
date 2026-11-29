import { defineServer } from '@harness/extension-api';
import { shared } from './shared.ts';

export default defineServer(shared, (api) => {
  let count = 0;
  return {
    data: {
      count: () => count,
      greeting: (sessionId) => ({ text: `Hello from Session ${sessionId}` }),
    },
    actions: {
      bump: ({ by }) => {
        count += by;
        api.changed('count');
        return { count };
      },
    },
  };
});
