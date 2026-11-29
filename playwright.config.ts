import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'test/smoke',
  timeout: 90_000,
  workers: 1,
  outputDir: 'test-results/playwright',
  reporter: 'list',
});
