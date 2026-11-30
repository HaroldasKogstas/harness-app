import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessionId = '5e55a0f1-0000-4000-8000-0000000000d1';

test('the + on a Project line stays whole on that line at each Sidebar width and zoom, and a click opens a New Session in that Project without a fold', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const folder = path.join(path.dirname(instance.dataDir), 'a-long-made-up-project-name-that-does-not-fit-the-line');
    fs.mkdirSync(folder);
    const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const line = { type: 'user', uuid: 'pp-p1', parentUuid: null, sessionId, entrypoint: 'cli', cwd: folder, timestamp: new Date().toISOString(), message: { role: 'user', content: 'Make the made-up thing' }, origin: { kind: 'human' } };
    fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), `${JSON.stringify(line)}\n`);
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    const region = page.getByTestId('sidebar-list').getByRole('region', { name: path.basename(folder) });
    const plus = region.getByRole('button', { name: 'New Session here' });
    await expect(plus).toBeVisible({ timeout: 15000 });

    for (const [zoom, width] of [67, 100, 150].flatMap((zoom) => [220, 320].map((width) => [zoom, width] as const))) {
      if (width === 220) {
        await sendToServer(instance, { type: 'settings-change', key: 'panelZoom', value: zoom === 100 ? {} : { sidebar: zoom } });
        await expect.poll(() => page.locator('[data-panel="sidebar"]').evaluate((element) => Math.round((element.currentCSSZoom ?? 1) * 100))).toBe(zoom);
      }
      await sendToServer(instance, { type: 'rail', sidebarWidth: width });
      await expect.poll(async () => Math.round((await page.getByTestId('sidebar').boundingBox())?.width ?? 0)).toBeGreaterThanOrEqual(width - 1);
      const at = `${width} px and ${zoom} %`;
      const facts = await region.evaluate((element) => {
        const fold = element.querySelector<HTMLElement>('button[aria-expanded]') as HTMLElement;
        const parts = [...fold.children].map((child) => child as HTMLElement);
        const add = element.querySelector<HTMLElement>('button[aria-label="New Session here"]') as HTMLElement;
        const boxes = [...parts, add].map((part) => part.getBoundingClientRect());
        const centers = boxes.map((box) => Math.round(box.top + box.height / 2));
        const whole = (part: HTMLElement): boolean => part.scrollWidth <= part.clientWidth + 1 || part.clientWidth === 0;
        return {
          order: boxes.map((box, index) => (index === 0 ? true : box.left >= (boxes[index - 1]?.right ?? 0) - 0.5)),
          sameLine: Math.max(...centers) - Math.min(...centers) <= 1,
          inside: (boxes.at(-1)?.right ?? Infinity) <= element.getBoundingClientRect().right,
          plusWidth: add.getBoundingClientRect().width / (add.currentCSSZoom ?? 1),
          countWhole: whole(parts[2] as HTMLElement),
          nameCut: (parts[1] as HTMLElement).scrollWidth > (parts[1] as HTMLElement).clientWidth + 1,
        };
      });
      expect(facts.order, `order at ${at}`).toEqual([true, true, true, true, true]);
      expect(facts.sameLine, `one line at ${at}`).toBe(true);
      expect(facts.inside, `inside at ${at}`).toBe(true);
      expect(Math.round(facts.plusWidth), `+ width at ${at}`).toBe(22);
      expect(facts.countWhole, `count at ${at}`).toBe(true);
      if (width === 220) expect(facts.nameCut, `name cut at ${at}`).toBe(true);
      if (width === 320 && zoom === 100) {
        await plus.hover();
        await page.getByTestId('sidebar').screenshot({ path: path.join(repo, 'test-results', 'a3-project-plus.png') });
      }
      if (width === 220 && zoom === 150) await page.getByTestId('sidebar').screenshot({ path: path.join(repo, 'test-results', 'a3-project-plus-220-150.png') });
    }

    await sendToServer(instance, { type: 'settings-change', key: 'panelZoom', value: {} });
    await region.getByRole('button', { expanded: true }).waitFor();
    await plus.click();
    await expect(page.getByRole('region', { name: 'Launch options' }).getByRole('combobox', { name: 'Folder' })).toHaveAttribute('data-value', folder);
    await expect(region.getByRole('button', { expanded: true })).toHaveCount(1);
    await expect(region.locator(`[data-session="${sessionId}"]`)).toBeVisible();
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
