import { defineServer } from '@harness/extension-api';
import { shared } from './shared.ts';

export const leaseMs = 6000;
const beatMs = 2000;

export default defineServer(shared, (api) => {
  const system = api.core.system;
  let leave: (() => void) | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let readAt = 0;

  function hold(): void {
    readAt = Date.now();
    if (leave !== null) return;
    leave = system.subscribe(() => api.changed('state'));
    timer = setInterval(() => {
      if (Date.now() - readAt <= leaseMs) {
        api.changed('state');
        return;
      }
      leave?.();
      leave = null;
      if (timer !== null) clearInterval(timer);
      timer = null;
    }, beatMs);
    timer.unref?.();
  }

  return {
    data: {
      state: () => {
        hold();
        return system.state();
      },
    },
    actions: {
      history: (request) => {
        hold();
        return system.history(request);
      },
    },
  };
});
