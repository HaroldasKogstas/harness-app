import type { Page } from '@playwright/test';

export async function reconnects(page: Page, act: () => unknown, count = 1, host = ''): Promise<void> {
  let seen = 0;
  const all = new Promise<void>((resolve) => {
    page.on('websocket', (socket) => {
      if (!socket.url().includes(host)) return;
      socket.once('framereceived', () => {
        seen += 1;
        if (seen === count) resolve();
      });
    });
  });
  await act();
  await all;
}
