import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessionId = '5e55a0f1-0000-4000-8000-000000000106';

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    windowsHide: true,
    stdio: 'ignore',
    env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_'))),
  });
}

test('the status line shows the name and the folder of the Session of the active Tab, the Git counts follow a file edit, and a new Tab shows dashes', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const folder = path.join(path.dirname(instance.claudeDir), 'status-demo');
    fs.mkdirSync(folder, { recursive: true });
    git(folder, 'init', '--quiet', '--initial-branch=main');
    fs.writeFileSync(path.join(folder, 'a.txt'), 'one\n');
    git(folder, 'add', '.');
    git(folder, 'commit', '--quiet', '-m', 'first');
    const transcript = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`);
    fs.mkdirSync(path.dirname(transcript), { recursive: true });
    const base = { isSidechain: false, timestamp: '2026-10-20T12:00:00.000Z', entrypoint: 'cli', cwd: folder, version: '2.1.316', sessionId };
    fs.writeFileSync(
      transcript,
      [
        { ...base, type: 'user', uuid: 'p1', parentUuid: null, message: { role: 'user', content: 'Plan the status line.' }, origin: { kind: 'human' }, promptSource: 'typed' },
        { ...base, type: 'assistant', uuid: 'r1', parentUuid: 'p1', message: { id: 'msg-1', model: 'claude-opus-5-5', role: 'assistant', content: [{ type: 'text', text: 'Planned.' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } } },
      ]
        .map((line) => `${JSON.stringify(line)}\n`)
        .join(''),
    );
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const statusLine = page.getByTestId('status-line');
    const session = statusLine.getByRole('region', { name: 'Session', exact: true });
    const gitModule = statusLine.getByRole('region', { name: 'Git' });

    await page.getByTestId('sidebar-list').locator(`[data-session="${sessionId}"]`).click();
    await expect(session).toContainText('Plan the status line.');
    await expect(session).toContainText(`Session · ${folder}`);
    await expect(gitModule).toContainText(/main\s*\+0 −0/);
    await expect(gitModule.locator('[data-hover*="Git · worktree main"]')).toHaveCount(1);
    await expect(statusLine.getByRole('region', { name: 'Memory' })).toContainText(/\d+\.\dG \/ \d+\.\dG/);
    await expect(statusLine.getByRole('region', { name: 'Model' })).toContainText('Opus 5.5');
    await expect(statusLine.getByRole('region', { name: 'Context' })).toContainText('/ 1M');
    await expect(statusLine.getByRole('button', { name: 'Add a module' })).toHaveCount(6);

    fs.writeFileSync(path.join(folder, 'a.txt'), 'ONE\ntwo\nthree\n');
    await expect(gitModule).toContainText(/main\s*\+3 −1/, { timeout: 15000 });
    await page.screenshot({ path: path.join(repo, 'test-results', 'status-line.png') });

    await page.getByRole('button', { name: 'New Tab' }).click();
    await expect(page.getByRole('tab')).toHaveCount(2);
    await expect(session).toContainText('—');
    await expect(gitModule).toContainText('—');
    await expect(statusLine.getByRole('region', { name: 'Memory' })).toContainText(/\d+\.\dG/);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
