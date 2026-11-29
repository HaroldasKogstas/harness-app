import { defineShared, z } from '@harness/extension-api';

export const shared = defineShared({
  data: {
    state: { scope: 'all', schema: z.string() },
  },
});
