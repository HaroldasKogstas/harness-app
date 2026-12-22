import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, repo, type TestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';
import { choose } from '../helpers/controls.ts';

function seedProject(instance: TestInstance, sessionId: string, folder: string): void {
  const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(project, { recursive: true });
  const line = { type: 'user', uuid: `${sessionId}-p1`, parentUuid: null, sessionId, entrypoint: 'cli', cwd: folder, timestamp: '2026-10-04T10:00:00.000Z', message: { role: 'user', content: 'The made-up start.' }, origin: { kind: 'human' } };
  fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), `${JSON.stringify(line)}\n`);
}

async function send(page: Page, text: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Prompt' }).fill(text);
  await page.getByRole('button', { name: 'Send' }).click();
}

test('with Worktree on, the first send starts the fake Engine in a new worktree of the fixture repo; in a folder with .mcp.json, Cancel keeps the Draft, and Trust starts the Engine with the allow rules of the Project', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const root = path.dirname(instance.dataDir);
    const gitRepo = path.join(root, 'git-repo');
    fs.mkdirSync(gitRepo);
    const git = (...args: string[]): void => void execFileSync('git', args, { cwd: gitRepo, env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_'))), windowsHide: true });
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'made-up@example.invalid');
    git('config', 'user.name', 'Made Up');
    fs.writeFileSync(path.join(gitRepo, 'a.txt'), 'made up');
    git('add', '-A');
    git('commit', '-q', '-m', 'Add a.txt');
    const mcpFolder = path.join(root, 'mcp-project');
    fs.mkdirSync(mcpFolder);
    fs.writeFileSync(path.join(mcpFolder, '.mcp.json'), '{}');
    fs.mkdirSync(path.join(mcpFolder, '.claude'));
    fs.writeFileSync(path.join(mcpFolder, '.claude', 'settings.json'), JSON.stringify({ permissions: { allow: ['Bash(npm run made-up)'] } }));
    seedProject(instance, '5e55a0f1-0000-4000-8000-0000000000a1', gitRepo);
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const options = page.getByRole('region', { name: 'Launch options' });
    const chat = page.getByTestId('chat-column');

    await page.getByRole('button', { name: 'New Tab' }).click();
    await choose(options.getByRole('combobox', { name: 'Folder' }), gitRepo);
    await options.getByRole('combobox', { name: 'Worktree' }).click();
    await page.getByRole('listbox', { name: 'Worktrees' }).getByRole('option', { name: /New worktree and branch/ }).click();
    await send(page, 'Fix the made-up bug');
    await expect(chat.getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });
    const worktrees = fs.readdirSync(path.join(gitRepo, '.claude', 'worktrees'));
    expect(worktrees).toHaveLength(1);
    expect(worktrees[0]).toMatch(/^fix-the-made-up-[0-9a-f]{6}$/);
    expect(fs.readdirSync(path.join(instance.claudeDir, 'projects')).some((name) => name.endsWith(`worktrees-${worktrees[0]}`))).toBe(true);

    await sendToServer(instance, { type: 'tab-new-session', newTab: true, folder: mcpFolder });
    await expect(page.getByRole('tab')).toHaveCount(3);
    await expect(options.getByRole('combobox', { name: 'Folder' })).toHaveAttribute('data-value', mcpFolder);
    await send(page, 'Hello');
    const card = page.getByRole('region', { name: 'Trust this folder?' });
    await expect(card).toContainText('mcp-project');
    await card.getByRole('button', { name: 'Cancel' }).click();
    await expect(card).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Prompt' })).toHaveText('Hello');
    await page.getByRole('button', { name: 'Send' }).click();
    await card.getByRole('button', { name: 'Trust' }).click();
    await expect(chat.getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });
    expect(fs.readdirSync(path.join(instance.claudeDir, 'projects')).some((name) => name.endsWith('mcp-project'))).toBe(true);
    const starts = fs.readFileSync(path.join(instance.claudeDir, 'fake-engine-starts.jsonl'), 'utf8').trim().split('\n');
    expect(starts.filter((start) => start.includes('Bash(npm run made-up)'))).toEqual([starts.at(-1)]);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
