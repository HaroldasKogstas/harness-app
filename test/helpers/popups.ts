import { expect, type Locator } from '@playwright/test';

const itemSelector = '[role^="menuitem"], [role="option"], [role="switch"], [role="checkbox"], [role="tab"], button, select, input, textarea';

export async function hiddenItems(popup: Locator, selector = itemSelector): Promise<string[]> {
  await expect(popup).toBeVisible();
  return popup.evaluate((root, items) => {
    const name = (element: Element): string => (element.getAttribute('aria-label') ?? element.textContent ?? element.tagName).trim().slice(0, 40);
    const scrolledAway = (element: Element, box: DOMRect): boolean => {
      for (let parent = element.parentElement; parent !== null && root.contains(parent); parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        if (!/(auto|scroll)/.test(style.overflowY + style.overflowX)) continue;
        const view = parent.getBoundingClientRect();
        const edge = parseFloat(style.borderTopWidth) + 1;
        const x = box.left + box.width / 2;
        const y = box.top + box.height / 2;
        const top = Math.max(view.top, ...[...parent.children].filter((child) => getComputedStyle(child).position === 'sticky').map((child) => child.getBoundingClientRect().bottom));
        if (y < top + edge || y > view.bottom - edge || x < view.left || x > view.right) return true;
      }
      return false;
    };
    const found = [...root.querySelectorAll(items)].filter((element) => element.getClientRects().length > 0);
    if (found.length === 0) return ['the popup has no items'];
    return found.flatMap((element) => {
      const box = element.getBoundingClientRect();
      if (scrolledAway(element, box)) return [];
      const view = { top: box.top, bottom: box.bottom };
      for (let parent = element.parentElement; parent !== null && root.contains(parent); parent = parent.parentElement) {
        if (!/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) continue;
        const clip = parent.getBoundingClientRect();
        view.top = Math.max(view.top, clip.top);
        view.bottom = Math.min(view.bottom, clip.bottom);
      }
      if (box.left < 0 || view.top < 0 || box.right > window.innerWidth || view.bottom > window.innerHeight) return [`"${name(element)}" lies outside the window at ${Math.round(box.left)},${Math.round(box.top)}`];
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return hit !== null && element.contains(hit) ? [] : [`"${name(element)}" is covered by ${hit === null ? 'nothing' : `${hit.tagName.toLowerCase()}${hit.getAttribute('data-testid') === null ? '' : `[data-testid=${hit.getAttribute('data-testid')}]`}`}`];
    });
  }, selector);
}

export async function expectItemsVisible(popup: Locator, name: string, selector?: string): Promise<void> {
  expect.soft(await hiddenItems(popup, selector), name).toEqual([]);
}
