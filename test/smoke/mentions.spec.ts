import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow } from '../helpers/window.ts';

test('@ lists the files of the folder of the Session, Tab puts the mention in the box as a pill, the Prompt reaches the Engine with @path, and a Draft with a budget value keeps the same pills after Up and Down', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
  try {
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    const input = path.join(instance.claudeDir, 'fake-engine-input.jsonl');
    const reached = (text: string): boolean => fs.existsSync(input) && fs.readFileSync(input, 'utf8').includes(JSON.stringify(text));
    await box.fill('Alpha');
    await box.press('Enter');
    await expect.poll(() => reached('Alpha'), { timeout: 15000 }).toBe(true);
    await expect(page.getByRole('button', { name: 'Send' })).toBeVisible({ timeout: 15000 });

    const scratch = path.join(instance.env.TEMP ?? '', 'harness-scratch');
    fs.mkdirSync(path.join(scratch, 'src'), { recursive: true });
    fs.writeFileSync(path.join(scratch, 'src', 'hello.ts'), 'export {};\n');
    await box.pressSequentially('Read @hel');
    await expect(page.getByRole('listbox', { name: 'Files and folders' }).getByRole('option')).toHaveText(['filesrc/hello.ts']);
    await box.press('Tab');
    await expect(box.locator('[data-mention]')).toHaveText('@src/hello.ts');
    await box.press('Enter');
    await expect.poll(() => fs.readFileSync(input, 'utf8').includes('Read @src/hello.ts'), { timeout: 15000 }).toBe(true);

    await box.pressSequentially('/weekly @40/@50');
    await box.press('Shift+Enter');
    await box.pressSequentially('Look at @src/hello.ts and @40/@50 again');
    await expect(box.locator('[data-mention]')).toHaveText(['@src/hello.ts']);
    await box.press('ArrowUp');
    await box.press('ArrowUp');
    await expect.poll(() => box.textContent()).toMatch(/^Read @src\/hello\.ts\s*$/);
    await expect(box.locator('[data-mention]')).toHaveText(['@src/hello.ts']);
    await box.press('ArrowDown');
    await expect.poll(() => box.textContent()).toBe('/weekly @40/@50\nLook at @src/hello.ts and @40/@50 again');
    await expect(box.locator('[data-mention]')).toHaveText(['@src/hello.ts']);
  } finally {
    await harness.close();
    instance.dispose();
  }
});
