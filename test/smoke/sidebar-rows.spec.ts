import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { expectItemsVisible } from '../helpers/popups.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessionId = '5e55a0f1-0000-4000-8000-0000000000b2';

test('at each Sidebar width and zoom, a row with a long name and a long worktree label shows the name, the Worktree Flair, the whole Origin Flair, and the age, the Worktree Flair gives up its width before the name, the page buttons fit, and the View menu shows whole', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const root = path.dirname(instance.dataDir);
    const linked = path.join(root, 'repo', '.git', 'worktrees', 'build');
    const worktree = path.join(root, 'repo', '.claude', 'worktrees', 'build-54-session-list-18-with-a-long-made-up-tail');
    fs.mkdirSync(linked, { recursive: true });
    fs.mkdirSync(worktree, { recursive: true });
    fs.writeFileSync(path.join(linked, 'commondir'), '../..\n');
    fs.writeFileSync(path.join(worktree, '.git'), `gitdir: ${linked}\n`);
    const project = path.join(instance.claudeDir, 'projects', worktree.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const line = { type: 'user', uuid: 'w-p1', parentUuid: null, sessionId, entrypoint: 'cli', cwd: worktree, timestamp: new Date().toISOString(), message: { role: 'user', content: 'Build the made-up Session list with a long made-up name for the row' }, origin: { kind: 'human' } };
    fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), `${JSON.stringify(line)}\n`);
    instance.build();
    harness = await launchWindow(instance);
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    const row = page.getByTestId('sidebar-list').locator(`[data-session="${sessionId}"]`);
    await expect(row.getByTestId('flair-worktree')).toHaveText('build-54-session-list-18-with-a-long-made-up-tail', { timeout: 15000 });

    for (const [zoom, width] of [100, 150, 67].flatMap((zoom) => [260, 320, 480].map((width) => [zoom, width] as const))) {
      if (width === 260) {
        await sendToServer(instance, { type: 'settings-change', key: 'panelZoom', value: zoom === 100 ? {} : { sidebar: zoom } });
        await expect.poll(() => page.locator('[data-panel="sidebar"]').evaluate((element) => Math.round((element.currentCSSZoom ?? 1) * 100))).toBe(zoom);
      }
      const at = `${width} px and ${zoom} %`;
      await sendToServer(instance, { type: 'rail', sidebarWidth: width });
      await expect.poll(async () => Math.round((await page.getByTestId('sidebar').boundingBox())?.width ?? 0)).toBe(width);
      if (width === 320 && zoom === 100) await page.screenshot({ path: path.join(repo, 'test-results', 'ux2-sidebar-rows.png') });
      if (width === 320 && zoom === 150) await page.screenshot({ path: path.join(repo, 'test-results', 'ux2-sidebar-rows-150.png') });
      const facts = await row.evaluate((element) => {
        const part = (testId: string): HTMLElement => element.querySelector<HTMLElement>(`[data-testid="${testId}"]`) as HTMLElement;
        const name = part('row-name');
        const flair = part('flair-worktree');
        const origin = part('flair-origin');
        const ago = part('row-ago');
        return {
          order: [name, flair, origin, ago].map((item) => Math.round(item.getBoundingClientRect().left)),
          originWhole: origin.scrollWidth <= origin.clientWidth + 1,
          agoWhole: ago.scrollWidth <= ago.clientWidth + 1,
          nameCut: name.scrollWidth > name.clientWidth + 1,
          flairWidth: flair.getBoundingClientRect().width,
          flairMin: parseFloat(getComputedStyle(flair).minWidth) * (flair.currentCSSZoom ?? 1),
          inside: element.getBoundingClientRect().right <= (element.closest('[data-testid="sidebar"]')?.getBoundingClientRect().right ?? 0),
        };
      });
      expect(facts.order, `order at ${at}`).toEqual([...facts.order].sort((a, b) => a - b));
      expect(facts.originWhole, `Origin Flair at ${at}`).toBe(true);
      expect(facts.agoWhole, `age at ${at}`).toBe(true);
      expect(facts.inside, `row inside the Sidebar at ${at}`).toBe(true);
      if (facts.nameCut) expect(facts.flairWidth, `Worktree Flair at ${at}`).toBeLessThanOrEqual(facts.flairMin + 1);

      const buttons = await page.getByTestId('page-buttons').evaluate((element) => {
        const right = element.getBoundingClientRect().right;
        return [...element.querySelectorAll<HTMLElement>('button')].map((button) => {
          const count = button.querySelector<HTMLElement>('.count');
          return {
            label: button.getAttribute('aria-label') ?? button.textContent ?? '',
            fits: button.scrollWidth <= button.clientWidth + 1 && button.getBoundingClientRect().right <= right + 1,
            countWhole: count === null || (count.getBoundingClientRect().right <= button.getBoundingClientRect().right && count.scrollWidth <= count.clientWidth + 1),
          };
        });
      });
      for (const button of buttons) expect(button, `page button ${button.label} at ${at}`).toMatchObject({ fits: true, countWhole: true });

      if (width === 320) {
        await page.getByRole('button', { name: 'View menu' }).click();
        await expectItemsVisible(page.getByRole('dialog', { name: 'View menu' }), `View menu at ${at}`);
        await page.keyboard.press('Escape');
      }
    }
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
