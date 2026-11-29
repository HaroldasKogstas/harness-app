import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

test('a Turn that fails with a sign-in error offers Sign in: the sign-in Terminal shows the link, takes the code, closes on success, and the last Prompt goes out again', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'sign-in-error.jsonl'), path.join(instance.claudeDir, 'fake-engine-run.jsonl'));
  fs.writeFileSync(path.join(instance.claudeDir, 'fake-login-code.txt'), 'CODE-1234');
  instance.build();
  let harness: HarnessWindow | undefined;
  try {
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByRole('textbox', { name: 'Prompt' }).fill('Usmod etdo tco aboree orin mpor.');
    await page.getByRole('button', { name: 'Send' }).click();

    const chat = page.getByTestId('chat-column');
    const notice = chat.getByRole('note').filter({ hasText: 'Failed to authenticate' });
    await expect(notice).toContainText('API Error: 403 Attention Required! | Cloudflare', { timeout: 15000 });
    const pane = page.getByTestId('terminal-pane');
    await notice.getByRole('button', { name: 'Sign in' }).click();

    await expect(pane.getByRole('tab', { name: 'Sign in' })).toHaveCount(1);
    const screen = page.locator('[data-testid="terminal"]:visible .xterm-rows');
    await expect(screen).toContainText('Paste code here if prompted', { timeout: 15000 });
    await expect(pane.getByRole('button', { name: 'Open the sign-in page' })).toHaveAttribute('title', 'https://claude.example.test/cai/oauth/authorize?code=true&client_id=fake-client&response_type=code&state=fake-state');

    await notice.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForTimeout(500);
    await expect(pane.getByRole('tab')).toHaveCount(1);
    const logins = (): number => fs.readFileSync(path.join(instance.claudeDir, 'fake-cli-calls.jsonl'), 'utf8').split('\n').filter((line) => line.includes('"login"')).length;
    expect(logins()).toBe(1);

    await page.locator('[data-testid="terminal"]:visible').click();
    await page.keyboard.type('CODE-1234');
    await page.keyboard.press('Enter');
    await expect(pane.getByRole('tab')).toHaveCount(0, { timeout: 15000 });
    await expect(notice).toContainText('The sign-in worked.');

    await notice.getByRole('button', { name: 'Send the last Prompt again' }).click();
    await expect(chat.getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });
    await expect(notice.getByRole('button')).toHaveCount(0);
    const prompts = fs
      .readFileSync(path.join(instance.claudeDir, 'fake-engine-input.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { type: string; message?: { content?: unknown } })
      .filter((line) => line.type === 'user')
      .map((line) => line.message?.content);
    expect(prompts).toEqual(['Usmod etdo tco aboree orin mpor.', 'Usmod etdo tco aboree orin mpor.']);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('a wrong code leaves the sign-in Terminal open with its output, and the notice keeps Sign in', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'sign-in-error.jsonl'), path.join(instance.claudeDir, 'fake-engine-run.jsonl'));
  fs.writeFileSync(path.join(instance.claudeDir, 'fake-login-code.txt'), 'CODE-1234');
  instance.build();
  let harness: HarnessWindow | undefined;
  try {
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByRole('textbox', { name: 'Prompt' }).fill('Usmod etdo tco aboree orin mpor.');
    await page.getByRole('button', { name: 'Send' }).click();
    const notice = page.getByTestId('chat-column').getByRole('note').filter({ hasText: 'Failed to authenticate' });
    await notice.getByRole('button', { name: 'Sign in' }).click({ timeout: 15000 });
    const pane = page.getByTestId('terminal-pane');
    const screen = page.locator('[data-testid="terminal"]:visible .xterm-rows');
    await expect(screen).toContainText('Paste code here if prompted', { timeout: 15000 });

    await page.locator('[data-testid="terminal"]:visible').click();
    await page.keyboard.type('WRONG');
    await page.keyboard.press('Enter');

    await expect(pane.getByRole('status')).toHaveText('The program ended with code 1.', { timeout: 15000 });
    await expect(screen).toContainText('Login failed');
    await expect(notice.getByRole('button', { name: 'Sign in' })).toBeVisible();
    await expect(notice).not.toContainText('The sign-in worked.');
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
