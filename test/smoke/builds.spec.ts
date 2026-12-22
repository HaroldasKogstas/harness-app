import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

test('the Builds section lists a new build with no reload, and Roll back goes to the Session host of the test instance and shows its result', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);

    await page.getByTestId('top-module').getByRole('button', { name: 'Settings' }).click();
    const settings = page.getByTestId('page');
    await settings.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Builds' }).click();
    const rows = settings.getByRole('table', { name: 'Builds' }).getByRole('row');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText('Current');

    const builds = path.join(instance.dataDir, 'builds');
    const info = JSON.parse(fs.readFileSync(path.join(builds, '1', 'build.json'), 'utf8')) as Record<string, unknown>;
    const failed = { build: 2, ok: false, running: 1, parts: ['server'], error: 'The engine server did not answer in time.', log: 'The made-up server fails.', time: new Date().toISOString() };
    fs.writeFileSync(path.join(builds, 'applies.json'), JSON.stringify([failed]));
    fs.mkdirSync(path.join(builds, '2'));
    fs.writeFileSync(path.join(builds, '2', 'build.json'), JSON.stringify({ ...info, number: 2, branch: 'claude/fixture-build' }));
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(1)).toContainText('claude/fixture-build');
    await expect(rows.nth(1)).toContainText('Failed');
    await expect(settings.getByRole('region', { name: 'Last apply' })).toContainText('Build 2 failed: The engine server did not answer in time. Build 1 runs again.');

    await expect(settings.getByRole('button', { name: /^Roll back/ })).toHaveCount(0);
    fs.renameSync(path.join(builds, '2'), path.join(builds, '3'));
    fs.cpSync(path.join(builds, '1'), path.join(builds, '2'), { recursive: true });
    fs.writeFileSync(path.join(builds, '2', 'build.json'), JSON.stringify({ ...info, number: 2 }));
    fs.writeFileSync(path.join(builds, 'current.json'), JSON.stringify({ current: 1, lastGood: 2 }));
    await settings.getByRole('button', { name: 'Roll back to build 2' }).click();
    await expect(settings.getByRole('region', { name: 'Last apply' })).toContainText('Build 2 runs.', { timeout: 60000 });
    const applies = JSON.parse(fs.readFileSync(path.join(builds, 'applies.json'), 'utf8')) as { build: number; ok: boolean }[];
    expect(applies.map(({ build, ok }) => ({ build, ok }))).toEqual([
      { build: 2, ok: false },
      { build: 2, ok: true },
    ]);
    await page.screenshot({ path: path.join(repo, 'test-results', 'builds.png') });
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
