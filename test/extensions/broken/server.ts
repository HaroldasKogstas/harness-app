import { defineServer } from '@harness/extension-api';
import { shared } from './shared.ts';

export default defineServer(shared, () => {
  throw new Error('The broken sample fails at start.');
});
