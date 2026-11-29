import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo as repoRoot } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';
import { makeRepo } from '../helpers/git-repo.ts';

test('Local Changes stages a file and some lines, commits, amends a pushed commit after its confirm, stashes and pops, and discards only after its confirm', async () => {
  test.setTimeout(240_000);
  const instance = await createTestInstance();
  const fixture = makeRepo({ commits: 2, remote: true });
  const folder = fixture.path;
  const git = (...args: string[]): string => fixture.git(...args);
  const write = (file: string, text: string): void => fs.writeFileSync(path.join(folder, file), text);
  const read = (file: string): string => fs.readFileSync(path.join(folder, file), 'utf8');
  git('config', 'core.autocrlf', 'false');
  const numbered = Array.from({ length: 30 }, (_, index) => `line ${index + 1}`);
  write('long.txt', `${numbered.join('\n')}\n`);
  git('add', 'long.txt');
  git('commit', '-q', '-m', 'Add long.txt');
  git('push', '-q', 'origin', 'main');
  write('long.txt', `${numbered.map((line, index) => (index === 2 || index === 24 ? `${line} changed` : line)).join('\n')}\n`);
  write('new file.txt', 'new\n');
  write('keep.txt', 'keep me\n');
  let harness: HarnessWindow | undefined;
  try {
    instance.build();
    harness = await launchWindow(instance, { HARNESS_RECYCLE_BIN_HELPER: path.join(repoRoot, 'tools', 'fake-recycle-bin.ts'), GCM_INTERACTIVE: 'never' });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByTestId('page-buttons').getByRole('button', { name: 'Git', exact: true }).click();
    const gitPage = page.getByTestId('git-page');
    const box = gitPage.getByLabel('Filter the repositories, or type the path of a folder');
    await box.fill(folder);
    await box.press('Enter');
    const sidebar = gitPage.getByRole('region', { name: 'Git sidebar' });
    await sidebar.getByText('Local Changes').click();
    const changes = gitPage.getByTestId('local-changes');
    await changes.getByRole('button', { name: 'File list settings' }).click();
    await page.getByRole('menuitemcheckbox', { name: 'View as list' }).click();
    const unstaged = changes.getByTestId('unstaged-files');
    const row = (file: string) => unstaged.getByRole('listitem', { name: file, exact: true });
    const staged = (): string => git('diff', '--cached', '--name-only');

    await row('new file.txt').dblclick();
    await expect.poll(staged).toContain('new file.txt');

    await row('long.txt').click();
    await changes.getByTestId('diff-view').locator('[data-kind="+"]').filter({ hasText: 'line 3 changed' }).click();
    await changes.getByRole('toolbar', { name: 'Actions of the selected lines' }).getByRole('button', { name: 'Stage' }).click();
    await expect.poll(() => git('diff', '--cached', '--', 'long.txt')).toContain('+line 3 changed');
    expect(git('diff', '--cached', '--', 'long.txt')).not.toContain('line 25 changed');
    expect(git('diff', '--', 'long.txt')).toContain('+line 25 changed');

    const subject = changes.getByLabel('Commit subject');
    await subject.fill('Stage a file and a line');
    await subject.press('Control+Enter');
    await expect.poll(() => git('log', '-1', '--format=%s').trim()).toBe('Stage a file and a line');
    expect(git('show', '--name-only', '--format=', 'HEAD').trim().split('\n').sort()).toEqual(['long.txt', 'new file.txt']);
    await expect(subject).toHaveValue('');

    git('push', '-q', 'origin', 'main');
    await page.keyboard.press('F5');
    await row('keep.txt').dblclick();
    await expect.poll(staged).toContain('keep.txt');
    await changes.getByText('Amend', { exact: true }).click();
    await expect(subject).toHaveValue('Stage a file and a line');
    await expect(changes.getByText('This commit is pushed. An amend needs a force push.')).toBeVisible();
    const pushed = git('rev-parse', 'HEAD').trim();
    await changes.getByRole('button', { name: 'Amend with 1 File' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Rewrite pushed commits?');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    expect(git('rev-parse', 'HEAD').trim()).toBe(pushed);
    await changes.getByRole('button', { name: 'Amend with 1 File' }).click();
    await dialog.getByRole('button', { name: 'Amend' }).click();
    await expect.poll(() => git('rev-parse', 'HEAD').trim()).not.toBe(pushed);
    expect(git('rev-parse', 'HEAD~1').trim()).toBe(git('rev-parse', `${pushed}~1`).trim());
    expect(git('show', '--name-only', '--format=', 'HEAD')).toContain('keep.txt');

    await gitPage.getByRole('toolbar', { name: 'Git toolbar' }).getByRole('button', { name: /^Stash/ }).first().click();
    await dialog.getByRole('textbox').first().fill('Stashed line');
    await dialog.getByRole('button', { name: 'Save stash' }).click();
    await expect.poll(() => git('stash', 'list')).toContain('Stashed line');
    expect(read('long.txt')).not.toContain('line 25 changed');
    await sidebar.getByText('Stashed line').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Apply and delete the stash' }).click();
    await expect.poll(() => git('for-each-ref', 'refs/stash')).toBe('');
    expect(read('long.txt')).toContain('line 25 changed');

    await sidebar.getByText('Local Changes').click();
    await row('long.txt').click();
    await page.keyboard.press('Backspace');
    await expect(dialog).toContainText('Discard the changes of long.txt?');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    expect(read('long.txt')).toContain('line 25 changed');
    await row('long.txt').click();
    await page.keyboard.press('Backspace');
    await dialog.getByRole('button', { name: 'Discard' }).click();
    await expect.poll(() => read('long.txt')).not.toContain('line 25 changed');
    expect(read('long.txt')).toContain('line 3 changed');
    expect(git('status', '--porcelain')).toBe('');
  } finally {
    await harness?.close();
    instance.dispose();
    fixture.dispose();
  }
});
