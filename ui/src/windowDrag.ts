import { useEffect, useRef, useState, type RefObject } from 'react';
import { amongAll, dropTarget, groupsOf, homeOf, sameTarget, shownFirst, tabOrder, type Box, type DropGroup, type GroupTarget, type SplitNode } from '@harness/protocol/tab-groups';
import { bridge } from './bridge.ts';
import { draggedTab, dragLost, dragRegions, tabDrag, tabDragType, tabDrop } from './TabStrip.tsx';

const foreignTab = '\u0000foreign-tab';

const foreignWidth = 160;

const outsideCheckMs = 150;

const overList = (event: DragEvent): boolean => tabDrag.row === true && event.target instanceof Element && event.target.closest('[data-testid="sidebar"], [data-testid="sidebar-overlay"]') !== null;

const boxOf = (element: Element): Box => {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  return { left, top, right, bottom };
};

const shownTabs = (): ReadonlySet<string> => new Set([...document.querySelectorAll<HTMLElement>('[data-tab-strip] [data-tab]')].map((tab) => tab.dataset.tab ?? ''));

export function dropGroups(area: HTMLElement, layout: SplitNode, tabId: string): DropGroup[] {
  const alone = layout.kind === 'group';
  return groupsOf(layout).flatMap((group) => {
    const element = area.querySelector(`[data-group="${CSS.escape(group.id)}"]`);
    const content = element?.querySelector('[data-testid="group-content"]');
    if (element == null || content == null) return [];
    const list = (alone ? document : element).querySelector('[data-tab-strip]');
    const band = list?.closest('[data-testid="group-strip"], header');
    const inner = boxOf(content);
    const rail = content.querySelector('[data-testid="rail"]');
    const body = rail === null ? inner : { ...inner, right: Math.max(inner.left, Math.min(inner.right, boxOf(rail).left)) };
    const shown = list == null ? null : boxOf(list);
    const fit = (value: number): number => (shown === null ? value : Math.min(Math.max(value, shown.left), shown.right));
    const tabs = list == null ? [] : [...list.querySelectorAll<HTMLElement>('[data-tab]')].filter((tab) => tab.dataset.tab !== tabId).map((tab) => boxOf(tab)).map((tab) => ({ left: fit(tab.left), right: fit(tab.right) }));
    return [{ group: group.id, box: boxOf(element), strip: band == null ? { ...inner, bottom: inner.top } : boxOf(band), body, tabs }];
  });
}

export function useTabDrops(area: RefObject<HTMLElement | null>, layout: SplitNode, onPlace: (tab: string, target: GroupTarget) => void): string | null {
  const [hint, setHint] = useState<string | null>(null);
  const now = useRef({ layout, onPlace });
  now.current = { layout, onPlace };
  useEffect(() => {
    let last: GroupTarget | null = null;
    let check: ReturnType<typeof setInterval> | undefined;
    let away = false;
    const settle = (): void => {
      away = false;
      clearInterval(check);
      check = undefined;
      setHint(null);
    };
    const endForeign = (): void => {
      if (tabDrag.foreign !== true) return;
      tabDrag.id = null;
      tabDrag.foreign = false;
      dragRegions(false);
      if (tabDrop.get()?.landing !== true) tabDrop.set(null);
    };
    const tabOf = (event: DragEvent): string | null => {
      if (tabDrag.id !== null) return tabDrag.id;
      if (event.dataTransfer?.types.includes(tabDragType) !== true) return null;
      tabDrag.id = foreignTab;
      tabDrag.foreign = true;
      tabDrag.width = foreignWidth;
      dragRegions(true);
      return foreignTab;
    };
    const targetAt = (event: DragEvent, tab: string): GroupTarget | null => {
      const element = area.current;
      last = element === null ? null : dropTarget(shownFirst(now.current.layout, shownTabs()), dropGroups(element, now.current.layout, tab), tab, event.clientX, event.clientY, last);
      return last;
    };
    const over = (event: DragEvent): void => {
      const tab = tabOf(event);
      if (tab === null) return;
      if (overList(event)) return tabDrop.set(null);
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer !== null) event.dataTransfer.dropEffect = 'move';
      if (away) settle();
      tabDrop.set({ tab, width: tabDrag.width ?? foreignWidth, target: targetAt(event, tab) });
    };
    const leave = (event: DragEvent): void => {
      const tab = tabDrag.id;
      if (tab === null || event.relatedTarget !== null) return;
      last = null;
      if (tabDrag.foreign === true) return endForeign();
      if (tabDrag.row === true) return tabDrop.set(null);
      const alone = tabOrder(now.current.layout).length < 2;
      tabDrop.set({ tab, width: tabDrag.width ?? foreignWidth, target: alone ? homeOf(now.current.layout, tab) : null });
      const text = alone ? 'This is the only Tab of the window, so it stays here.' : 'Release outside the Harness to open the Tab in a new window. Esc stops the drag.';
      settle();
      away = true;
      if (bridge()?.pointer === undefined) return setHint(text);
      const read = (): void => void bridge()?.pointer?.().then((point) => away && setHint(point.inside ? null : text), () => {});
      check = setInterval(read, outsideCheckMs);
      read();
    };
    const drop = (event: DragEvent): void => {
      const id = tabOf(event);
      if (id === null || overList(event)) return;
      event.preventDefault();
      event.stopPropagation();
      tabDrag.dropped = true;
      const target = targetAt(event, id);
      const tab = draggedTab(event);
      last = null;
      const shown = shownTabs();
      const home = tab === null || !shown.has(tab) ? null : homeOf(shownFirst(now.current.layout, shown), tab);
      const moves = tab !== null && target !== null && !sameTarget(target, home);
      if (moves) {
        tabDrop.set({ tab, width: tabDrag.width ?? foreignWidth, target, landing: true });
        now.current.onPlace(tab, amongAll(now.current.layout, shown, tab, target));
      } else tabDrop.set(null);
      endForeign();
    };
    const end = (): void => {
      last = null;
      settle();
    };
    const lost = (event: PointerEvent): void => {
      if (event.buttons === 0 && dragLost()) end();
    };
    window.addEventListener('pointermove', lost, true);
    window.addEventListener('dragover', over, true);
    window.addEventListener('dragenter', over, true);
    window.addEventListener('dragleave', leave, true);
    window.addEventListener('drop', drop, true);
    window.addEventListener('dragend', end, true);
    const unlisten = bridge()?.onTabDrag?.((on) => {
      if (on) dragRegions(true);
      else if (tabDrag.id === null || tabDrag.foreign === true) {
        dragRegions(false);
        endForeign();
      }
    });
    return () => {
      window.removeEventListener('pointermove', lost, true);
      window.removeEventListener('dragover', over, true);
      window.removeEventListener('dragenter', over, true);
      window.removeEventListener('dragleave', leave, true);
      window.removeEventListener('drop', drop, true);
      window.removeEventListener('dragend', end, true);
      unlisten?.();
      settle();
    };
  }, [area]);
  return hint;
}

export function useStrayFiles(): void {
  useEffect(() => {
    const refuse = (event: DragEvent): void => {
      if (event.defaultPrevented || event.dataTransfer?.types.includes('Files') !== true) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'none';
    };
    window.addEventListener('dragover', refuse);
    window.addEventListener('drop', refuse);
    return () => {
      window.removeEventListener('dragover', refuse);
      window.removeEventListener('drop', refuse);
    };
  }, []);
}
