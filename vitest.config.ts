import path from 'node:path';
import { playwright } from '@vitest/browser-playwright';
import { configDefaults, defineConfig } from 'vitest/config';
import type { BrowserCommand } from 'vitest/node';

const reduceMotion: BrowserCommand<[reduce: boolean]> = async (context, reduce) => {
  if (context.provider.name !== 'playwright') throw new Error('reduceMotion needs the Playwright provider.');
  await context.page.emulateMedia({ reducedMotion: reduce ? 'reduce' : null });
};

const underLoad = { maxWorkers: '50%', setupFiles: [path.join(import.meta.dirname, 'test', 'helpers', 'wait-limits.ts')], expect: { poll: { timeout: 10_000 } } };

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          include: ['{protocol,extension-api,host,server,window,extensions,tools}/**/*.test.ts'],
          exclude: ['**/node_modules/**'],
          ...underLoad,
          testTimeout: 60000,
          hookTimeout: 120_000,
        },
      },
      {
        extends: './ui/vite.config.ts',
        root: './ui',
        test: {
          name: 'ui',
          ...underLoad,
          testTimeout: 30_000,
          environment: 'jsdom',
          include: ['src/**/*.test.{ts,tsx}'],
          exclude: [...configDefaults.exclude, 'src/**/*.browser.test.tsx'],
        },
      },
      {
        extends: './ui/vite.config.ts',
        test: {
          name: 'extensions-ui',
          ...underLoad,
          testTimeout: 30_000,
          environment: 'jsdom',
          include: ['extensions/**/*.test.tsx'],
          exclude: [...configDefaults.exclude, 'extensions/**/*.browser.test.tsx'],
        },
      },
      {
        extends: './ui/vite.config.ts',
        root: './ui',
        test: {
          name: 'ui-browser',
          ...underLoad,
          testTimeout: 30_000,
          include: ['src/**/*.browser.test.tsx', '../extensions/**/*.browser.test.tsx'],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({ launchOptions: { channel: 'msedge' } }),
            instances: [{ browser: 'chromium' }],
            commands: { reduceMotion },
          },
        },
      },
    ],
  },
});
