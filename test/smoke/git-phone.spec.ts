import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { makeRepo } from '../helpers/git-repo.ts';
import { createTestInstance, oldLook } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

test('at the size of a phone, the Git page opens a Repo, shows a changed file, commits it, and pushes the commit', async () => {
  test.setTimeout(240_000);
  const instance = await createTestInstance({ settings: oldLook });
  const fixture = makeRepo({ commits: 2, remote: true });
  fs.writeFileSync(path.join(fixture.path, 'notes.md'), 'A new note\n');
  let harness: HarnessWindow | undefined;
  try {
    instance.build();
    harness = await launchWindow(instance, { GCM_INTERACTIVE: 'never' });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByTestId('page-buttons').getByRole('button', { name: 'Git', exact: true }).click();
    await app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      window?.setMinimumSize(360, 480);
      window?.setContentSize(360, 800);
    });
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(360);
    const find = page.getByRole('textbox', { name: 'Find a repository' });
    await find.fill(fixture.path);
    await find.press('Enter');
    const gitPage = page.getByTestId('phone-git');
    await gitPage.getByTestId('phone-file').click();
    await expect(gitPage.getByTestId('phone-diff')).toContainText('A new note');
    await page.getByTestId('phone-bar').getByRole('button', { name: 'Back' }).click();
    await gitPage.getByRole('button', { name: 'Stage notes.md' }).click();
    await gitPage.getByLabel('Commit subject').fill('Add a note');
    await gitPage.getByTestId('phone-commit').click();
    await expect.poll(() => fixture.git('log', '-1', '--format=%s').trim()).toBe('Add a note');
    await expect(page.getByTestId('phone-sync')).toHaveAccessibleName('Push 1 commit');
    await page.getByTestId('phone-sync').click();
    await page.getByTestId('sheet').getByRole('button', { name: 'Push' }).click();
    await expect.poll(() => fixture.git('rev-parse', 'origin/main')).toBe(fixture.git('rev-parse', 'HEAD'));
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  } finally {
    await harness?.close();
    instance.dispose();
    fixture.dispose();
  }
});
