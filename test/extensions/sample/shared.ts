import { defineShared, z } from '@harness/extension-api';

export const shared = defineShared({
  data: {
    count: { scope: 'all', schema: z.number().int() },
    greeting: { scope: 'session', schema: z.object({ text: z.string() }) },
  },
  actions: {
    bump: { input: z.object({ by: z.number().int() }), output: z.object({ count: z.number().int() }) },
  },
});
