import { z } from 'zod';

export type SplitDir = 'row' | 'column';

export type TabGroup = { kind: 'group'; id: string; tabs: string[]; active: string };

export type TabSplit = { kind: 'split'; id: string; dir: SplitDir; ratio: number; first: SplitNode; second: SplitNode };

export type SplitNode = TabGroup | TabSplit;

export type DropSide = 'left' | 'right' | 'top' | 'bottom';

export type DropZone = DropSide | 'center';

export type GroupTarget = { group: string; index?: number } | { group: string; side: DropSide };

export const TabPlace = z.object({ group: z.string().min(1), index: z.number().int().min(0).optional(), side: z.enum(['left', 'right', 'top', 'bottom']).optional() });

export type TabPlace = z.infer<typeof TabPlace>;

export const NewTabId = z.string().min(1).max(80);

export const targetOf = ({ group, index, side }: TabPlace): GroupTarget => (side !== undefined ? { group, side } : { group, ...(index === undefined ? {} : { index }) });

export type Rect = { x: number; y: number; w: number; h: number };

export const SplitNode: z.ZodType<SplitNode> = z.lazy(() =>
  z.union([
    z.object({ kind: z.literal('group'), id: z.string().min(1), tabs: z.array(z.string()), active: z.string() }),
    z.object({ kind: z.literal('split'), id: z.string().min(1), dir: z.enum(['row', 'column']), ratio: z.number(), first: SplitNode, second: SplitNode }),
  ]),
);

export const groupGap = 10;

export const groupMin: Record<SplitDir, number> = { row: 360, column: 160 };

export const splitFits = (side: DropSide, width: number, height: number): boolean => (side === 'left' || side === 'right' ? width >= 2 * groupMin.row + groupGap : height >= 2 * groupMin.column + groupGap);

export function groupsOf(node: SplitNode): TabGroup[] {
  return node.kind === 'group' ? [node] : [...groupsOf(node.first), ...groupsOf(node.second)];
}

export const groupOf = (node: SplitNode, tabId: string): TabGroup | undefined => groupsOf(node).find((group) => group.tabs.includes(tabId));

export const tabOrder = (node: SplitNode): string[] => groupsOf(node).flatMap((group) => group.tabs);

function mapGroups(node: SplitNode, change: (group: TabGroup) => SplitNode | null): SplitNode | null {
  if (node.kind === 'group') return change(node);
  const first = mapGroups(node.first, change);
  const second = mapGroups(node.second, change);
  if (first === null) return second;
  if (second === null) return first;
  return { ...node, first, second };
}

const withGroups = (node: SplitNode, change: (group: TabGroup) => SplitNode): SplitNode => mapGroups(node, change) ?? node;

function mapSplits(node: SplitNode, change: (split: TabSplit) => TabSplit): SplitNode {
  if (node.kind === 'group') return node;
  return change({ ...node, first: mapSplits(node.first, change), second: mapSplits(node.second, change) });
}

const fitRatio = (ratio: number): number => (Number.isFinite(ratio) ? Math.min(0.95, Math.max(0.05, ratio)) : 0.5);

export function normalize(node: SplitNode | null | undefined, tabIds: readonly string[], active: string, home: string | undefined, newId: () => string): SplitNode {
  const open = new Set(tabIds);
  const seen = new Set<string>();
  const kept =
    node == null
      ? null
      : mapGroups(mapSplits(node, (split) => ({ ...split, ratio: fitRatio(split.ratio) })), (group) => {
          const tabs = group.tabs.filter((id) => open.has(id) && !seen.has(id));
          for (const id of tabs) seen.add(id);
          const first = tabs[0];
          return first === undefined ? null : { ...group, tabs, active: tabs.includes(group.active) ? group.active : first };
        });
  let root: SplitNode = kept ?? { kind: 'group', id: newId(), tabs: [], active: '' };
  const missing = tabIds.filter((id) => !seen.has(id));
  const groups = groupsOf(root);
  const target = groups.find((group) => group.id === home)?.id ?? groups[0]?.id;
  if (missing.length > 0) root = withGroups(root, (group) => (group.id === target ? { ...group, tabs: [...group.tabs, ...missing], active: group.tabs.length === 0 ? (missing[0] ?? '') : group.active } : group));
  return withActive(root, active);
}

export const withActive = (node: SplitNode, active: string): SplitNode => withGroups(node, (group) => (group.tabs.includes(active) && group.active !== active ? { ...group, active } : group));

export function arrange<T extends { id: string }>(tabs: readonly T[], active: string, layout: SplitNode | null | undefined, home: string | undefined, newId: () => string): { tabs: T[]; active: string; layout: SplitNode } {
  const next = tabs.some((tab) => tab.id === active) ? active : (tabs[0]?.id ?? '');
  const tree = normalize(layout, tabs.map((tab) => tab.id), next, home, newId);
  const order = new Map(tabOrder(tree).map((id, index) => [id, index]));
  return { tabs: [...tabs].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)), active: next, layout: tree };
}

export const mainGroup = 'main';

export const layoutOf = (state: { tabs: ReadonlyArray<{ id: string }>; active: string; layout?: SplitNode | undefined }): SplitNode =>
  state.layout ??
  normalize(
    null,
    state.tabs.map((tab) => tab.id),
    state.active,
    undefined,
    () => mainGroup,
  );

function neighborOf(node: SplitNode, groupId: string): TabGroup | undefined {
  if (node.kind === 'group') return undefined;
  if (node.first.kind === 'group' && node.first.id === groupId) return groupsOf(node.second)[0];
  if (node.second.kind === 'group' && node.second.id === groupId) return groupsOf(node.first).at(-1);
  return neighborOf(node.first, groupId) ?? neighborOf(node.second, groupId);
}

export function removeTab(node: SplitNode, tabId: string, wanted?: string): { node: SplitNode | null; next: string | null } {
  const group = groupOf(node, tabId);
  if (group === undefined) return { node, next: null };
  const index = group.tabs.indexOf(tabId);
  const rest = group.tabs.filter((id) => id !== tabId);
  if (rest.length > 0) {
    const active = group.active === tabId ? (rest.find((id) => id === wanted) ?? rest[Math.min(index, rest.length - 1)] ?? '') : group.active;
    return { node: withGroups(node, (item) => (item.id === group.id ? { ...item, tabs: rest, active } : item)), next: active };
  }
  return { node: mapGroups(node, (item) => (item.id === group.id ? null : item)), next: neighborOf(node, group.id)?.active ?? null };
}

export function canPlace(node: SplitNode, tabId: string, target: GroupTarget): boolean {
  const from = groupOf(node, tabId);
  if (from === undefined || !groupsOf(node).some((group) => group.id === target.group)) return false;
  return !('side' in target) || from.id !== target.group || from.tabs.length > 1;
}

const at = (tabs: string[], tabId: string, index: number | undefined): string[] => {
  const rest = tabs.filter((id) => id !== tabId);
  rest.splice(Math.max(0, Math.min(index ?? rest.length, rest.length)), 0, tabId);
  return rest;
};

export function insert(node: SplitNode, tabId: string, target: GroupTarget, newId: () => string): SplitNode {
  if (groupOf(node, tabId) !== undefined || !groupsOf(node).some((group) => group.id === target.group)) return node;
  if (!('side' in target)) return withGroups(node, (group) => (group.id === target.group ? { ...group, tabs: at(group.tabs, tabId, target.index), active: tabId } : group));
  const fresh: TabGroup = { kind: 'group', id: newId(), tabs: [tabId], active: tabId };
  const before = target.side === 'left' || target.side === 'top';
  const dir: SplitDir = target.side === 'left' || target.side === 'right' ? 'row' : 'column';
  return withGroups(node, (group) => (group.id === target.group ? { kind: 'split', id: newId(), dir, ratio: 0.5, first: before ? fresh : group, second: before ? group : fresh } : group));
}

export function place(node: SplitNode, tabId: string, target: GroupTarget, newId: () => string, wanted?: string): SplitNode {
  const from = groupOf(node, tabId);
  if (from === undefined || !canPlace(node, tabId, target)) return node;
  if (!('side' in target) && from.id === target.group) return withGroups(node, (group) => (group.id === from.id ? { ...group, tabs: at(group.tabs, tabId, target.index), active: tabId } : group));
  return insert(removeTab(node, tabId, wanted).node ?? node, tabId, target, newId);
}

export function renamed(node: SplitNode, tabIds: ReadonlyMap<string, string>, newId: () => string): SplitNode {
  if (node.kind === 'split') return { ...node, id: newId(), first: renamed(node.first, tabIds, newId), second: renamed(node.second, tabIds, newId) };
  const tabs = node.tabs.flatMap((id) => tabIds.get(id) ?? []);
  return { ...node, id: newId(), tabs, active: tabIds.get(node.active) ?? tabs[0] ?? '' };
}

export const resize = (node: SplitNode, splitId: string, ratio: number): SplitNode => mapSplits(node, (split) => (split.id === splitId ? { ...split, ratio: fitRatio(ratio) } : split));

export function nextGroup(node: SplitNode, groupId: string): TabGroup | undefined {
  const groups = groupsOf(node);
  const index = groups.findIndex((group) => group.id === groupId);
  return groups.length < 2 || index < 0 ? undefined : groups[(index + 1) % groups.length];
}

export function dropZone(x: number, y: number): DropZone {
  const edges: Array<[DropSide, number]> = [
    ['left', x],
    ['right', 1 - x],
    ['top', y],
    ['bottom', 1 - y],
  ];
  const [side, distance] = edges.reduce((best, edge) => (edge[1] < best[1] ? edge : best));
  return distance > 0.25 ? 'center' : side;
}

export type Box = { left: number; top: number; right: number; bottom: number };

export type DropGroup = { group: string; box: Box; strip: Box; body: Box; tabs: ReadonlyArray<{ left: number; right: number }> };

export const stripTolerance = 8;

export const dropDeadBand = 6;

export const homeOf = (node: SplitNode, tabId: string): { group: string; index: number } | null => {
  const from = groupOf(node, tabId);
  return from === undefined ? null : { group: from.id, index: from.tabs.indexOf(tabId) };
};

export const isSlot = (target: GroupTarget): target is { group: string; index: number } => 'index' in target && target.index !== undefined;

export const shownFirst = (node: SplitNode, shown: ReadonlySet<string>): SplitNode => withGroups(node, (group) => ({ ...group, tabs: [...group.tabs.filter((id) => shown.has(id)), ...group.tabs.filter((id) => !shown.has(id))] }));

export function amongAll(node: SplitNode, shown: ReadonlySet<string>, tabId: string, target: GroupTarget): GroupTarget {
  if (!isSlot(target)) return target;
  const others = (groupsOf(node).find((group) => group.id === target.group)?.tabs ?? []).filter((id) => id !== tabId);
  const seen = others.filter((id) => shown.has(id));
  const next = seen[target.index];
  return { group: target.group, index: next === undefined ? others.indexOf(seen.at(-1) ?? '') + 1 : others.indexOf(next) };
}

export const sameTarget = (a: GroupTarget | null, b: GroupTarget | null): boolean =>
  a === b || (a !== null && b !== null && a.group === b.group && ('side' in a ? a.side : null) === ('side' in b ? b.side : null) && ('index' in a ? a.index : null) === ('index' in b ? b.index : null));

const contains = (box: Box, x: number, y: number): boolean => x >= box.left && x < box.right && y >= box.top && y < box.bottom;

const distance = (box: Box, x: number, y: number): number => Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom));

const fraction = (value: number, start: number, end: number): number => (end > start ? Math.min(1, Math.max(0, (value - start) / (end - start))) : 0.5);

function dropAt(node: SplitNode, groups: readonly DropGroup[], tabId: string, x: number, y: number): GroupTarget | null {
  const home = homeOf(node, tabId);
  const strip = (group: DropGroup): GroupTarget => {
    const index = group.tabs.findIndex((tab) => (tab.left + tab.right) / 2 > x);
    return { group: group.group, index: index < 0 ? group.tabs.length : index };
  };
  const settle = (group: DropGroup, zone: DropZone): GroupTarget | null => {
    const side = zone !== 'center' && splitFits(zone, group.box.right - group.box.left, group.box.bottom - group.box.top) ? zone : 'center';
    if (side === 'center') return home?.group === group.group ? home : { group: group.group };
    return home === null || canPlace(node, tabId, { group: group.group, side }) ? { group: group.group, side } : home;
  };
  const top = Math.min(...groups.map((group) => group.strip.top));
  const half = groupGap / 2;
  for (const group of groups) {
    const band = { left: group.strip.left - half, right: group.strip.right + half, top: group.strip.top <= top + 1 ? -Infinity : group.strip.top, bottom: group.strip.bottom + stripTolerance };
    if (contains(band, x, y)) return strip(group);
  }
  for (const group of groups) {
    const { body } = group;
    if (contains({ left: body.left - half, right: body.right + half, top: body.top, bottom: body.bottom + half }, x, y)) return settle(group, dropZone(fraction(x, body.left, body.right), fraction(y, body.top, body.bottom)));
  }
  const away = ({ strip: a, body: b }: DropGroup): number => distance({ left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) }, x, y);
  const near = groups.reduce<DropGroup | undefined>((best, group) => (best === undefined || away(group) < away(best) ? group : best), undefined);
  if (near === undefined) return null;
  if (y < near.body.top) return strip(near);
  const left = near.body.left - x;
  const right = x - near.body.right;
  const below = y - near.body.bottom;
  return settle(near, left >= right && left >= below ? 'left' : right >= below ? 'right' : 'bottom');
}

export function dropTarget(node: SplitNode, groups: readonly DropGroup[], tabId: string, x: number, y: number, last: GroupTarget | null = null): GroupTarget | null {
  const next = dropAt(node, groups, tabId, x, y);
  if (last === null || sameTarget(next, last)) return next;
  const near: Array<[number, number]> = [
    [x - dropDeadBand, y],
    [x + dropDeadBand, y],
    [x, y - dropDeadBand],
    [x, y + dropDeadBand],
  ];
  return near.some(([nearX, nearY]) => sameTarget(dropAt(node, groups, tabId, nearX, nearY), last)) ? last : next;
}

export type Placed = { groups: Array<{ group: TabGroup; rect: Rect }>; splits: Array<{ split: TabSplit; rect: Rect }> };

export function rects(node: SplitNode, rect: Rect = { x: 0, y: 0, w: 1, h: 1 }): Placed {
  if (node.kind === 'group') return { groups: [{ group: node, rect }], splits: [] };
  const firstRect = node.dir === 'row' ? { ...rect, w: rect.w * node.ratio } : { ...rect, h: rect.h * node.ratio };
  const secondRect = node.dir === 'row' ? { ...rect, x: rect.x + firstRect.w, w: rect.w - firstRect.w } : { ...rect, y: rect.y + firstRect.h, h: rect.h - firstRect.h };
  const first = rects(node.first, firstRect);
  const second = rects(node.second, secondRect);
  return { groups: [...first.groups, ...second.groups], splits: [{ split: node, rect }, ...first.splits, ...second.splits] };
}

export function minSize(node: SplitNode, dir: SplitDir, least = groupMin[dir]): number {
  if (node.kind === 'group') return least;
  const first = minSize(node.first, dir, least);
  const second = minSize(node.second, dir, least);
  return node.dir === dir ? first + second + groupGap : Math.max(first, second);
}

export function fitRatios(node: SplitNode, width: number, height: number): SplitNode {
  if (node.kind === 'group') return node;
  const row = node.dir === 'row';
  const size = row ? width : height;
  const first = minSize(node.first, node.dir) + groupGap / 2;
  const second = minSize(node.second, node.dir) + groupGap / 2;
  const ratio = first + second > size ? first / (first + second) : Math.min(1 - second / size, Math.max(first / size, node.ratio));
  const part = size * ratio;
  return { ...node, ratio, first: fitRatios(node.first, row ? part : width, row ? height : part), second: fitRatios(node.second, row ? size - part : width, row ? height : size - part) };
}

export function clampRatio(split: TabSplit, ratio: number, size: number): number {
  const low = (minSize(split.first, split.dir) + groupGap / 2) / size;
  const high = 1 - (minSize(split.second, split.dir) + groupGap / 2) / size;
  return low > high ? 0.5 : Math.min(high, Math.max(low, ratio));
}
