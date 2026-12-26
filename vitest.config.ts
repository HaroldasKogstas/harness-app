import net from 'node:net';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { playwright } from '@vitest/browser-playwright';
import { configDefaults, defineConfig } from 'vitest/config';
import type { BrowserCommand } from 'vitest/node';

const reduceMotion: BrowserCommand<[reduce: boolean]> = async (context, reduce) => {
  if (context.provider.name !== 'playwright') throw new Error('reduceMotion needs the Playwright provider.');
  await context.page.emulateMedia({ reducedMotion: reduce ? 'reduce' : 'no-preference' });
};

const frameReady: BrowserCommand<[]> = async (context) => {
  if (context.provider.name !== 'playwright') throw new Error('frameReady needs the Playwright provider.');
  for (const end = Date.now() + 60_000; context.page.frame('vitest-iframe') === null; await pause(50)) if (Date.now() > end) throw new Error('The test frame did not come.');
};

type MouseStep = { kind: 'move' | 'down' | 'up'; x: number; y: number; steps?: number };

const mouse: BrowserCommand<[steps: MouseStep[]]> = async (context, steps) => {
  if (context.provider.name !== 'playwright') throw new Error('mouse needs the Playwright provider.');
  const frame = await context.frame();
  const place = await (await frame.frameElement()).boundingBox();
  const width = await frame.evaluate(() => window.innerWidth);
  if (place === null) throw new Error('The test frame has no box.');
  const scale = place.width / width;
  for (const step of steps) {
    const x = place.x + step.x * scale;
    const y = place.y + step.y * scale;
    if (step.kind === 'move') await context.page.mouse.move(x, y, { steps: step.steps ?? 1 });
    else {
      await context.page.mouse.move(x, y);
      await context.page.mouse[step.kind]();
    }
  }
};

const open = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', () => resolve(false));
    probe.listen(port, () => probe.close(() => resolve(true)));
  });

async function freePort(from: number): Promise<number> {
  for (let port = from; port < 65536; port++) if (await open(port)) return port;
  throw new Error(`No free port from ${from}.`);
}

const browserPort = await freePort(63315);

const underLoad = { maxWorkers: '50%', setupFiles: [path.join(import.meta.dirname, 'test', 'helpers', 'wait-limits.ts')], expect: { poll: { timeout: 30_000 } } };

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
          setupFiles: [...underLoad.setupFiles, path.join(import.meta.dirname, 'test', 'helpers', 'patient-rm.ts')],
          testTimeout: 180_000,
          hookTimeout: 120_000,
        },
      },
      {
        extends: './ui/vite.config.ts',
        root: './ui',
        test: {
          name: 'ui',
          ...underLoad,
          testTimeout: 90_000,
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
          testTimeout: 90_000,
          environment: 'jsdom',
          include: ['extensions/**/*.test.tsx'],
          exclude: [...configDefaults.exclude, 'extensions/**/*.browser.test.tsx'],
        },
      },
      {
        extends: './ui/vite.config.ts',
        root: './ui',
        optimizeDeps: { include: ['react-dom/client', 'qrcode-generator'] },
        test: {
          name: 'ui-browser',
          ...underLoad,
          setupFiles: [...underLoad.setupFiles, path.join(import.meta.dirname, 'test', 'helpers', 'frame-ready.ts')],
          api: { port: browserPort },
          testTimeout: 90_000,
          include: ['src/**/*.browser.test.tsx', '../extensions/**/*.browser.test.tsx'],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({ launchOptions: { channel: 'msedge' } }),
            instances: [{ browser: 'chromium' }],
            commands: { reduceMotion, mouse, frameReady },
          },
        },
      },
    ],
  },
});
