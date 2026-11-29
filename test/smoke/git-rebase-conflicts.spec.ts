import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';
import { makeRepo } from '../helpers/git-repo.ts';

test('an interactive rebase rewords, squashes, and drops commits as planned, and the conflict resolver resolves a merge conflict and writes only that file', async () => {
  test.setTimeout(240_000);
  const instance = await createTestInstance();
  const repo = makeRepo({ commits: 5 });
  repo.git('config', 'core.autocrlf', 'true');
  const git = (...args: string[]): string => repo.git(...args);
  let harness: HarnessWindow | undefined;
  try {
    instance.build();
    harness = await launchWindow(instance);
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByTestId('page-buttons').getByRole('button', { name: 'Git', exact: true }).click();
    const gitPage = page.getByTestId('git-page');
    const box = gitPage.getByLabel('Filter the repositories, or type the path of a folder');
    await box.fill(repo.path);
    await box.press('Enter');
    const rowOf = (subject: string) => gitPage.getByTestId('commit-row').filter({ hasText: subject }).first();
    await expect(rowOf('Commit 1')).toBeVisible();

    await rowOf('Commit 1').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Interactive Rebase', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Interactively Rebase .* to Here/ }).click();
    const list = page.getByTestId('rebase-list');
    const planRow = (subject: string) => list.getByTestId('rebase-row').filter({ hasText: subject });
    await expect(list.getByTestId('rebase-row')).toHaveCount(3);
    await planRow('Commit 2').click();
    await page.keyboard.press('r');
    await page.getByTestId('rebase-message').fill('Commit 2 reworded');
    await planRow('Commit 3').click();
    await page.keyboard.press('s');
    await page.getByTestId('rebase-message').fill('Two and three\n\nJoined in the Harness');
    await planRow('Commit 4').click();
    await page.keyboard.press('d');
    const rebase = page.getByRole('dialog', { name: /Interactive rebase/ });
    await expect(rebase).toContainText('1 commit joins the commit below. 1 commit is removed.');
    await rebase.getByRole('button', { name: 'Rebase' }).click();
    await expect(rebase).toHaveCount(0, { timeout: 30_000 });

    expect(git('log', '--reverse', '--format=%s', 'main').trim().split('\n')).toEqual(['First commit', 'Commit 1', 'Two and three']);
    expect(git('log', '-1', '--format=%b', 'main').trim()).toBe('Joined in the Harness');
    expect(git('log', '--format=%an', 'main').trim().split('\n')).toEqual(['Fixture Author', 'Fixture Author', 'Fixture Author']);
    expect(git('ls-tree', '--name-only', 'main', 'files/').trim().split('\n')).toEqual(['files/file-1.txt', 'files/file-2.txt', 'files/file-3.txt']);
    expect(git('status', '--porcelain')).toBe('');

    const change = (text: string, subject: string): void => {
      fs.writeFileSync(path.join(repo.path, 'shared.txt'), text);
      git('add', 'shared.txt');
      git('commit', '-q', '-m', subject);
    };
    change('base\n', 'Base of shared');
    git('checkout', '-q', '-b', 'feature');
    change('feature\n', 'Change on feature');
    git('checkout', '-q', 'main');
    change('main\n', 'Change on main');
    fs.writeFileSync(path.join(repo.path, 'untouched.txt'), 'untracked and untouched\n');
    expect(() => git('merge', 'feature')).toThrow();
    expect(git('status', '--porcelain')).toBe('UU shared.txt\n?? untouched.txt\n');

    await gitPage.getByText('Local Changes').first().click();
    await expect(gitPage.getByTestId('git-banner')).toContainText("Merging 'feature' into 'main'. Fix 1 conflict and then continue.");
    await expect(gitPage.getByRole('textbox', { name: 'Commit subject' })).toHaveValue("Merge branch 'feature'");
    await expect(gitPage.getByRole('textbox', { name: 'Commit description' })).toHaveValue('# Conflicts:\n#\tshared.txt');
    const panel = gitPage.getByTestId('conflict-panel');
    await expect(panel.getByRole('region', { name: 'Changes of feature' })).toContainText('Change on feature');
    await expect(panel.getByRole('region', { name: 'Changes of main' })).toContainText('Change on main');
    await gitPage.getByText('shared.txt').first().dblclick();
    const resolver = page.getByRole('dialog', { name: 'Conflict resolver' });
    await expect(resolver).toContainText('1 of 1 conflict left');
    await expect(resolver.getByRole('button', { name: 'Resolve', exact: true })).toBeDisabled();
    await resolver.getByRole('button', { name: 'main, then feature' }).click();
    await resolver.getByRole('button', { name: 'Resolve', exact: true }).click();
    await expect(resolver).toHaveCount(0);
    await expect.poll(() => git('status', '--porcelain')).toBe('M  shared.txt\n?? untouched.txt\n');
    expect(git('show', ':shared.txt')).toBe('main\nfeature\n');

    await expect(gitPage.getByTestId('git-banner')).toContainText('All conflicts fixed.');
    await gitPage.getByRole('button', { name: 'Commit 1 File' }).click();
    await expect.poll(() => git('log', '-1', '--format=%p', 'main').trim().split(' ').length).toBe(2);
    expect(git('log', '-1', '--format=%B', 'main').trim()).toBe("Merge branch 'feature'\n\n# Conflicts:\n#\tshared.txt");
    expect(git('show', 'main:shared.txt')).toBe('main\nfeature\n');
    expect(git('status', '--porcelain')).toBe('?? untouched.txt\n');
    expect(fs.readFileSync(path.join(repo.path, 'untouched.txt'), 'utf8')).toBe('untracked and untouched\n');
  } finally {
    await harness?.close();
    instance.dispose();
    repo.dispose();
  }
});
