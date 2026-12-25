import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { expectItemsVisible } from '../helpers/popups.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const shots = path.join(repo, 'test-results', 'round3');

test('the model menu shows the newest model of each family, More models opens the others in place, a pick sends the plain model ID, and the menu stays on screen in the chat view and on the New Session page at each panel zoom', async () => {
  test.setTimeout(240_000);
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const size = (width: number, height: number) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]?.setContentSize(w ?? 0, h ?? 0), [width, height]);
    const settingsFile = path.join(instance.dataDir, 'settings.json');
    const zoom = async (percent: number): Promise<void> => {
      const current = JSON.parse(fs.readFileSync(settingsFile, 'utf8')) as Record<string, unknown>;
      fs.writeFileSync(settingsFile, JSON.stringify({ ...current, panelZoom: percent === 100 ? {} : { main: percent } }));
      await expect.poll(() => page.locator('[data-panel="main"]').first().evaluate((element) => parseFloat((element as HTMLElement).style.zoom || '1'))).toBeCloseTo(percent / 100, 1);
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))));
    };
    await size(1400, 800);
    const chip = page.getByRole('button', { name: /^Model:/ });
    const models = page.getByRole('listbox', { name: 'Models' });
    const menu = models.locator('xpath=..');
    const options = page.getByRole('button', { name: /^Options:/ });
    const openMore = async (): Promise<void> => {
      await expect(chip.or(options)).toBeVisible();
      if (await chip.isVisible()) await chip.click();
      else {
        await options.click();
        await page.getByRole('menuitem', { name: /^Model:/ }).click();
      }
      const more = models.getByRole('option', { name: /^More models/ });
      if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click();
      await expect(models.getByRole('option', { name: 'Fable 5.1' })).toHaveCount(1);
    };
    const check = async (place: string): Promise<void> => {
      for (const percent of [67, 100, 150]) {
        await zoom(percent);
        await openMore();
        await expectItemsVisible(menu, `Model menu with More models in the ${place} at ${percent} %`);
        await page.screenshot({ path: path.join(shots, `b8-model-menu-${place.replace(/ /g, '-').toLowerCase()}-zoom${percent}.png`) });
        await page.keyboard.press('Escape');
        await expect(models).toBeHidden();
        if (await page.getByRole('menu', { name: 'Agent options' }).isVisible()) await page.keyboard.press('Escape');
        await expect(page.getByRole('menu', { name: 'Agent options' })).toBeHidden();
      }
      await zoom(100);
    };

    await page.getByRole('button', { name: 'New Session', exact: true }).click();
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Hello');
    await box.press('Enter');
    await expect(page.getByTestId('chat-column').getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });

    await chip.click();
    await expect(models.getByRole('option').filter({ hasText: /tasks$|answers$|^More models|^Other/ })).toHaveText(['Fable 5.2Most capable for your hardest and longest-running tasks', 'Opus 5.6Best for everyday, complex tasks', 'Sonnet 5.6Efficient for routine tasks', 'Haiku 5.5Fastest for quick answers', /^More models/, 'Other…']);
    await expect(models.getByRole('option', { selected: true })).toHaveAccessibleName('Opus 5.5');
    await expectItemsVisible(menu, 'Model menu in the chat view');
    await page.screenshot({ path: path.join(shots, 'b8-model-menu.png') });
    await expect(models.getByRole('option', { name: /^More models/ })).toHaveAttribute('aria-expanded', 'true');
    await models.getByRole('option', { name: 'Haiku 4.5' }).scrollIntoViewIfNeeded();
    await expectItemsVisible(menu, 'Model menu with More models in the chat view');
    await page.screenshot({ path: path.join(shots, 'b8-model-menu-more.png') });
    await models.getByRole('option', { name: 'Fable 5.1' }).click();
    await expect(chip).toHaveText('Fable 5.1');
    await expect.poll(() => fs.readFileSync(path.join(instance.claudeDir, 'fake-engine-input.jsonl'), 'utf8')).toContain('"model":"claude-fable-5-1"');
    await chip.click();
    await expect(models.getByRole('option', { name: /^More models/ })).toHaveAttribute('aria-expanded', 'true');
    await expect(models.getByRole('option', { selected: true })).toHaveAccessibleName('Fable 5.1');
    await page.keyboard.press('Escape');
    await check('chat view');

    await size(900, 600);
    await check('chat view 900x600');
    await openMore();
    await menu.evaluate((element) => (element.scrollTop = 120));
    expect(await menu.evaluate((element) => element.scrollTop)).toBe(120);
    await sendToServer(instance, { type: 'settings-change', key: 'projectSort', value: 'drag' });
    await expect.poll(() => (JSON.parse(fs.readFileSync(settingsFile, 'utf8')) as { projectSort?: string }).projectSort).toBe('drag');
    await page.waitForTimeout(300);
    expect(await menu.evaluate((element) => element.scrollTop), 'the scroll position after a new render').toBe(120);
    await models.getByRole('option', { name: 'Haiku 4.5' }).click();
    await expect(chip).toHaveText('Haiku 4.5');
    await chip.click();
    await expect(models.getByRole('option', { selected: true })).toHaveAccessibleName('Haiku 4.5');
    await expect(models.getByRole('option', { selected: true })).toBeInViewport({ ratio: 0.95 });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'New Session', exact: true }).click();
    await expect(chip).toHaveText('Opus 5.5');
    await openMore();
    await expectItemsVisible(menu, 'Model menu with More models on the New Session page at 900x600');
    await page.screenshot({ path: path.join(shots, 'b8-model-menu-new-session.png') });
    await page.keyboard.press('Escape');
    await check('New Session page 900x600');
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
