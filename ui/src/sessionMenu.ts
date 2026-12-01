export type MenuItem = { id: string; label: string; off?: string; checked?: boolean; items?: MenuItem[]; clickRuns?: boolean; run(event: { ctrlKey: boolean }): Promise<string | null> | null };

const slots = [
  ['open-new-tab', 'rename'],
  ['pin', 'unimportant', 'archive'],
  ['mark-read', 'mark-completed', 'stop-turn', 'keep-going', 'keep-warm'],
  ['fork', 'fork-worktree', 'show-in-fork-tree', 'move-to-terminal', 'move-to-project'],
  ['copy-id', 'copy-resume', 'copy-path', 'show-in-explorer', 'open-in-app', 'open-session', 'run-start'],
  ['export', 'info'],
  ['delete'],
];

export function resumeCommand(folder: string, sessionId: string): string {
  return `cmd /c "cd /d ${folder} && claude -r ${sessionId}"`;
}

const slotOf = (item: MenuItem): string => item.id.slice(item.id.indexOf('.') + 1);

export function menuGroups(core: readonly MenuItem[], extension: readonly MenuItem[]): MenuItem[][] {
  const all = [...core, ...extension];
  const placed = slots.map((group) => group.flatMap((slot) => all.filter((item) => slotOf(item) === slot)));
  const rest = extension.filter((item) => !slots.flat().includes(slotOf(item)));
  return [...placed.slice(0, -1), rest, ...placed.slice(-1)].filter((group) => group.length > 0);
}
