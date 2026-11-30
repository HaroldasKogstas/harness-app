import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

function win32(script: string): string {
  const signatures = '[DllImport("user32.dll")] public static extern System.IntPtr SendMessage(System.IntPtr h, uint m, System.IntPtr w, System.IntPtr l); [DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr h, uint m, System.IntPtr w, System.IntPtr l);';
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Add-Type -Namespace Win -Name User -MemberDefinition '${signatures}'; ${script}`], { encoding: 'utf8', windowsHide: true }).trim();
}

async function titleBarSpot(harness: HarnessWindow): Promise<{ hwnd: string; lParam: number; hooked: boolean }> {
  const spot = await harness.app.evaluate(({ BrowserWindow, screen }) => {
    const window = BrowserWindow.fromId(1);
    if (window === null) throw new Error('The window is gone.');
    const bounds = window.getContentBounds();
    const point = screen.dipToScreenPoint({ x: bounds.x + Math.round(bounds.width / 2), y: bounds.y + 20 });
    return { hwnd: window.getNativeWindowHandle().readBigUInt64LE(0).toString(), x: point.x, y: point.y, hooked: window.isWindowMessageHooked(0x00a1) && window.isWindowMessageHooked(0x00a4) };
  });
  return { hwnd: spot.hwnd, lParam: ((spot.y & 0xffff) << 16) | (spot.x & 0xffff), hooked: spot.hooked };
}

const look = (page: Page) =>
  page.getByTestId('prompt-box').evaluate((frame) => ({
    border: getComputedStyle(frame).borderTopColor,
    moving: document.getAnimations().filter((animation) => ['prompt-breathe', 'prompt-sweep'].includes((animation as CSSAnimation).animationName)).length,
  }));

const blur = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

test('the Prompt box glows only with the caret and text in it, each menu of the Prompt row closes on a press in the box, a focus move, Esc, and a press on the title bar, and Up in a wrapped Draft moves the caret first', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  instance.seedFakeEngine();
  instance.build();
  const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
  try {
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    const effort = page.getByRole('button', { name: /^Effort:/ });
    const efforts = page.getByRole('listbox', { name: 'Effort levels' });
    const pressText = async (): Promise<void> => box.click({ position: { x: ((await box.boundingBox())?.width ?? 20) - 12, y: 12 } });

    await box.click();
    await expect.poll(() => look(page)).toEqual({ border: 'rgb(58, 58, 56)', moving: 0 });
    await box.fill('Draft');
    await expect.poll(() => look(page)).toEqual({ border: 'rgba(0, 0, 0, 0)', moving: 2 });
    await blur(page);
    await expect.poll(() => look(page)).toEqual({ border: 'rgb(44, 44, 44)', moving: 0 });
    await box.fill('');

    await box.click();
    await effort.click();
    await expect(efforts).toBeVisible();
    await pressText();
    await expect(efforts).toBeHidden();

    await effort.click();
    await expect(efforts).toBeVisible();
    await page.getByRole('button', { name: /^Model:/ }).focus();
    await expect(efforts).toBeHidden();

    await box.click();
    await effort.click();
    await expect(efforts).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(efforts).toBeHidden();
    await expect(box).toBeFocused();

    const spot = await titleBarSpot(harness);
    expect(spot.hooked).toBe(true);
    expect(win32(`[Win.User]::SendMessage([System.IntPtr][long]${spot.hwnd}, 0x84, [System.IntPtr]::Zero, [System.IntPtr]${spot.lParam})`)).toBe('2');
    await effort.click();
    await expect(efforts).toBeVisible();
    win32(`[void][Win.User]::PostMessage([System.IntPtr][long]${spot.hwnd}, 0xA4, [System.IntPtr]::Zero, [System.IntPtr]${spot.lParam})`);
    await expect(efforts).toBeHidden();

    await box.fill('Hello');
    await box.press('Enter');
    await expect(page.getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });
    await box.click();
    await expect.poll(() => look(page)).toEqual({ border: 'rgb(58, 58, 56)', moving: 0 });
    await box.fill('Draft');
    await expect.poll(() => look(page)).toEqual({ border: 'rgba(0, 0, 0, 0)', moving: 2 });
    await blur(page);
    await expect.poll(() => look(page)).toEqual({ border: 'rgb(44, 44, 44)', moving: 0 });
    await box.fill('');

    const models = page.getByRole('listbox', { name: 'Models' });
    await box.click();
    await page.getByRole('button', { name: /^Model:/ }).click();
    await expect(models).toBeVisible();
    await pressText();
    await expect(models).toBeHidden();

    const long = Array.from({ length: 60 }, (_, index) => `word${index}`).join(' ');
    await box.fill(long);
    expect(await box.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThan(60);
    await box.press('ArrowUp');
    await expect(box).toHaveText(long);
    await box.press('Control+Home');
    await box.press('ArrowUp');
    await expect(box).toHaveText('Hello');
    await box.press('ArrowDown');
    await expect(box).toHaveText(long);
  } finally {
    await harness.close();
    instance.dispose();
  }
});
