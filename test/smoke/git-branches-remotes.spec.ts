import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { expect, test, type Locator } from '@playwright/test';
import { createTestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';
import { fixtureEnv, makeRepo } from '../helpers/git-repo.ts';

test('a new branch, a checkout, a push to a folder remote, a fetch and a pull from it, a merge, and a hard reset that asks first all change the Repo as they say', async () => {
  test.setTimeout(240_000);
  const instance = await createTestInstance();
  const repo = makeRepo({ commits: 3, remote: { ahead: 1, behind: 1 } });
  const env = fixtureEnv(repo.root);
  repo.git('config', 'core.autocrlf', 'false');
  const git = (...args: string[]): string => repo.git(...args).trim();
  const remote = (...args: string[]): string => execFileSync('git', ['--git-dir', repo.remote ?? '', ...args], { env, encoding: 'utf8', windowsHide: true }).trim();
  const other = path.join(repo.root, 'other');
  const inOther = (...args: string[]): string => execFileSync('git', args, { cwd: other, env, encoding: 'utf8', windowsHide: true }).trim();
  const branchNow = (): string => git('rev-parse', '--abbrev-ref', 'HEAD');
  let harness: HarnessWindow | undefined;
  try {
    instance.build();
    harness = await launchWindow(instance);
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByTestId('page-buttons').getByRole('button', { name: 'Git', exact: true }).click();
    const page$ = page.getByTestId('git-page');
    const box = page$.getByLabel('Filter the repositories, or type the path of a folder');
    await box.fill(repo.path);
    await box.press('Enter');
    await expect(page$.getByTestId('commit-row').first()).toBeVisible();
    const toolbar = page$.getByRole('toolbar', { name: 'Git toolbar' });
    const tree = page$.getByRole('tree', { name: 'Refs' });
    const item = (name: string): Locator => tree.getByRole('treeitem').filter({ has: page.locator('span.flex-1', { hasText: new RegExp(`^${name}$`) }) }).first();
    const rightClick = async (target: Locator): Promise<void> => {
      await expect(target).toBeVisible();
      await page.waitForTimeout(400);
      await target.click({ button: 'right' });
    };
    const dialog = (name: string | RegExp): Locator => page.getByRole('dialog', { name });

    await page$.getByTestId('commit-row').first().click();
    await page.keyboard.press('Control+Shift+B');
    const create = dialog('New branch');
    await create.getByLabel('Branch name').pressSequentially('topic one');
    await expect(create.getByLabel('Branch name')).toHaveValue('topic-one');
    if (!(await create.getByRole('button', { name: 'Create and check out' }).isVisible())) await create.getByText('Check out after create').click();
    await create.getByRole('button', { name: 'Create and check out' }).click();
    await expect(create).toBeHidden({ timeout: 30000 });
    expect(branchNow()).toBe('topic-one');

    fs.writeFileSync(path.join(repo.path, 'topic.txt'), 'topic\n');
    git('add', 'topic.txt');
    git('commit', '-q', '-m', 'Topic commit');
    await expect(page$.getByTestId('commit-row').filter({ hasText: 'Topic commit' })).toBeVisible({ timeout: 15000 });

    await toolbar.getByRole('button', { name: /^Push/ }).first().click();
    const push = dialog('Push');
    await expect(push.getByRole('combobox', { name: 'Remote branch' })).toHaveValue('topic-one');
    await push.getByRole('button', { name: 'Push', exact: true }).click();
    await expect(push).toBeHidden({ timeout: 30000 });
    expect(remote('rev-parse', 'topic-one')).toBe(git('rev-parse', 'HEAD'));
    expect(git('config', 'branch.topic-one.remote')).toBe('origin');

    await item('main').dblclick();
    await expect.poll(branchNow, { timeout: 15000 }).toBe('main');

    inOther('pull', '-q');
    fs.writeFileSync(path.join(other, 'remote.txt'), 'remote\n');
    inOther('add', 'remote.txt');
    inOther('commit', '-q', '-m', 'Remote work');
    inOther('push', '-q', 'origin', 'HEAD:main');
    await toolbar.getByRole('button', { name: /^Fetch/ }).first().click();
    const fetch = dialog('Fetch');
    await fetch.getByRole('button', { name: 'Fetch', exact: true }).click();
    await expect(fetch).toBeHidden({ timeout: 30000 });
    expect(git('rev-parse', 'origin/main')).toBe(remote('rev-parse', 'main'));
    await expect(toolbar.getByRole('button', { name: /^Pull/ }).first()).toHaveAccessibleName(/2/);

    await toolbar.getByRole('button', { name: /^Pull/ }).first().click();
    const pull = dialog('Pull');
    await expect(pull.getByTestId('git-command')).toContainText('origin main');
    await pull.getByRole('button', { name: 'Pull', exact: true }).click();
    await expect(pull).toBeHidden({ timeout: 30000 });
    expect(git('merge-base', '--is-ancestor', 'origin/main', 'HEAD')).toBe('');
    const afterPull = git('rev-parse', 'HEAD');

    await rightClick(item('topic-one'));
    await page.getByRole('menu', { name: 'Ref menu' }).getByRole('menuitem', { name: /^Merge into 'main'/ }).click();
    const merge = dialog('Merge');
    await merge.getByText('Always make a merge commit').click();
    await expect(merge.getByTestId('git-forecast')).toHaveText('No conflicts.', { timeout: 15000 });
    await merge.getByRole('button', { name: 'Merge', exact: true }).click();
    await expect(merge).toBeHidden({ timeout: 30000 });
    expect(git('rev-parse', 'HEAD^1')).toBe(afterPull);
    expect(git('rev-parse', 'HEAD^2')).toBe(git('rev-parse', 'topic-one'));
    const merged = git('rev-parse', 'HEAD');

    fs.appendFileSync(path.join(repo.path, 'README.md'), 'Not committed\n');
    const target = page$.getByTestId('commit-row').filter({ hasText: git('log', '-1', '--format=%s', afterPull) }).first();
    await rightClick(target);
    await page.getByRole('menu', { name: 'Commit menu' }).getByRole('menuitem', { name: /^Reset 'main' to Here/ }).click();
    const reset = dialog('Reset main');
    await reset.getByText('Hard', { exact: true }).click();
    await expect(reset).toContainText('2 commits leave the branch');
    await reset.getByRole('button', { name: 'Reset hard' }).click();
    const ask = dialog('Reset main hard?');
    await expect(ask).toContainText('README.md');
    await expect(ask).toContainText('The changes of 1 file are lost.');
    await expect(ask).toContainText('Topic commit');
    await expect(ask.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await ask.getByRole('button', { name: 'Cancel' }).click();
    await expect(ask).toBeHidden();
    expect(git('rev-parse', 'HEAD')).toBe(merged);
    expect(fs.readFileSync(path.join(repo.path, 'README.md'), 'utf8')).toContain('Not committed');

    await reset.getByRole('button', { name: 'Reset hard' }).click();
    await ask.getByRole('button', { name: 'Reset hard' }).click();
    await expect(reset).toBeHidden({ timeout: 30000 });
    expect(git('rev-parse', 'HEAD')).toBe(afterPull);
    expect(git('status', '--porcelain')).toBe('');
    expect(git('rev-parse', 'topic-one')).toBe(remote('rev-parse', 'topic-one'));
  } finally {
    await harness?.close();
    instance.dispose();
    repo.dispose();
  }
});
