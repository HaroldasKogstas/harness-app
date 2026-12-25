export type MenuItem = { id: string; label: string; value?: string; hint?: string; off?: string; checked?: boolean; toggle?: boolean; danger?: boolean; items?: MenuItem[]; groups?: MenuItem[][]; clickRuns?: boolean; run(event: { ctrlKey: boolean }): Promise<string | null> | null };

type Sub = { id: string; label: string; of: ReadonlyArray<readonly [string, string]> };

const forkMenu: Sub = {
  id: 'fork-menu',
  label: 'Fork',
  of: [
    ['fork', 'Fork in the same folder'],
    ['fork-worktree', 'Fork into a new worktree'],
  ],
};

const openMenu: Sub = {
  id: 'open-in',
  label: 'Open in',
  of: [
    ['open-session', 'Git'],
    ['show-in-fork-tree', 'Fork tree'],
    ['show-in-explorer', 'Explorer'],
    ['open-in-app', 'Claude app'],
    ['move-to-terminal', 'Terminal pane'],
  ],
};

const copyMenu: Sub = {
  id: 'copy-menu',
  label: 'Copy',
  of: [
    ['copy-id', 'Session ID'],
    ['copy-resume', 'Resume command'],
    ['copy-path', 'File path'],
  ],
};

const modesMenu: Sub = {
  id: 'modes',
  label: 'Modes',
  of: [
    ['keep-going', 'Keep going'],
    ['keep-warm', 'Keep warm'],
    ['admin-mode', 'Admin mode'],
  ],
};

const slots: ReadonlyArray<ReadonlyArray<string | Sub>> = [
  ['open-new-tab', 'rename', 'pin'],
  ['mark-read', 'mark-completed', 'stop-turn', modesMenu],
  [forkMenu, openMenu, copyMenu, 'export', 'run-start', 'info'],
  ['mute', 'unimportant', 'archive', 'move-to-project'],
  ['delete'],
];

const slotIds = new Set(slots.flat().flatMap((slot) => (typeof slot === 'string' ? [slot] : slot.of.map(([id]) => id))));

export function resumeCommand(folder: string, sessionId: string): string {
  return `cmd /c "cd /d ${folder} && claude -r ${sessionId}"`;
}

const slotOf = (item: MenuItem): string => item.id.slice(item.id.indexOf('.') + 1);

export function menuGroups(core: readonly MenuItem[], extension: readonly MenuItem[]): MenuItem[][] {
  const all = [...core, ...extension];
  const inSlot = (slot: string): MenuItem[] => all.filter((item) => slotOf(item) === slot);
  const place = (slot: string | Sub): MenuItem[] => {
    if (typeof slot === 'string') return inSlot(slot);
    const items = slot.of.flatMap(([id, label]) => inSlot(id).map((item) => ({ ...item, label })));
    return items.length === 0 ? [] : [{ id: slot.id, label: slot.label, items, run: () => null }];
  };
  const placed = slots.map((group) => group.flatMap(place));
  const rest = extension.filter((item) => !slotIds.has(slotOf(item)));
  return [...placed.slice(0, -1), rest, ...placed.slice(-1)].filter((group) => group.length > 0);
}

const tabFirst: ReadonlyArray<ReadonlySet<string>> = [new Set(['rename', 'pin', 'mark-read', 'mark-completed', 'stop-turn', 'mute']), new Set(['fork-menu', 'open-in', 'copy-menu'])];

export function tabMenuGroups(groups: readonly MenuItem[][]): MenuItem[][] {
  const first = tabFirst.map((ids) => groups.flat().filter((item) => ids.has(item.id)));
  const more = groups.map((group) => group.filter((item) => item.id !== 'open-new-tab' && !tabFirst.some((ids) => ids.has(item.id)))).filter((group) => group.length > 0);
  const menu = more.length === 0 ? [] : [{ id: 'session-more', label: 'More', groups: more, run: () => null }];
  return [...first.slice(0, -1), [...(first.at(-1) ?? []), ...menu]].filter((group) => group.length > 0);
}
