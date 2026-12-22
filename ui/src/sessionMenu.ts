export type MenuItem = { id: string; label: string; off?: string; checked?: boolean; items?: MenuItem[]; clickRuns?: boolean; run(event: { ctrlKey: boolean }): Promise<string | null> | null };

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

const slots: ReadonlyArray<ReadonlyArray<string | Sub>> = [
  ['open-new-tab', 'rename', 'pin'],
  ['mark-read', 'mark-completed', 'stop-turn', 'keep-going', 'admin-mode', 'keep-warm'],
  [forkMenu, openMenu, copyMenu, 'export', 'run-start', 'info'],
  ['unimportant', 'archive', 'move-to-project'],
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
