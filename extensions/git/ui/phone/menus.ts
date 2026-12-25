import type { MenuEntry } from '@harness/extension-api';
import type { GitUi } from '../Page.tsx';

const opens = new Set(['open', 'diff-tool', 'merge-tool', 'show-in-explorer', 'explorer', 'open-version', 'open-editor']);
const copies = new Set(['copy-path', 'copy-full-path', 'copy-patch', 'copy-id', 'copy-info']);
const saves = new Set(['save-as', 'save-patch']);
const joined = 5;
const moreFrom = 3;

export type First = readonly (readonly string[])[];

export const commitFirst: First = [['whole', 'blame', 'reset-file'], ['ref:', 'refs'], ['checkout-commit', 'new-branch', 'new-tag', 'cherry-pick', 'revert', 'reset', 'undo-commit']];
export const repoFirst: First = [['console', 'rename', 'color', 'move'], ['close']];
export const fileFirst: First = [['resolve-ours', 'resolve-theirs', 'mark-resolved', 'stage', 'unstage', 'discard'], ['blame', 'history', 'show-in-tree', 'reset-file'], ['ignore', 'stash']];

const nonEmpty = (group: MenuEntry[]): boolean => group.length > 0;

const joinSmall = (groups: MenuEntry[][]): MenuEntry[][] =>
  groups.reduce<MenuEntry[][]>((all, group) => {
    const before = all.at(-1);
    if (before === undefined || before.length + group.length > joined || group.some((entry) => entry.heading === true)) return [...all, group];
    return [...all.slice(0, -1), [...before, ...group]];
  }, []);

export function chosenFirst(groups: MenuEntry[][], first: First, beside: readonly string[] = [], fits: (entry: MenuEntry) => boolean = () => true): MenuEntry[][] {
  const all = groups.flat();
  const pick = (ids: readonly string[]): MenuEntry[] => ids.flatMap((id) => all.filter((entry) => (id.endsWith(':') ? entry.id.startsWith(id) : entry.id === id) && fits(entry)));
  const mine = first.map(pick);
  const last = pick(beside);
  const taken = new Set([...mine.flat(), ...last]);
  const rest = groups.map((group) => group.filter((entry) => !taken.has(entry))).filter(nonEmpty);
  const ends = rest.flat().length < moreFrom ? [...rest, last] : [[...last, { id: 'more', label: 'More', groups: joinSmall(rest) }]];
  return [...mine, ...ends].filter(nonEmpty);
}

const spread = (groups: MenuEntry[][]): MenuEntry[][] => [...groups.map((group) => group.filter((entry) => entry.id !== 'more')), ...groups.flat().flatMap((entry) => (entry.id === 'more' ? (entry.groups ?? []) : []))];

export function phoneMenu(api: GitUi, given: MenuEntry[][], first: First = []): MenuEntry[][] {
  const local = api.opensPaths();
  const groups = spread(given);
  const all = groups.flat();
  const under = (id: string, label: string, ids: ReadonlySet<string>): MenuEntry[] => {
    const items = all.filter((entry) => ids.has(entry.id));
    return items.length < 2 ? items : [{ id, label, items }];
  };
  const rest = groups.map((group) => group.filter((entry) => !opens.has(entry.id) && !copies.has(entry.id) && (local || !saves.has(entry.id)))).filter(nonEmpty);
  const kept = [...under('copies', 'Copy', copies), ...(local ? under('opens', 'Open', opens) : [])];
  if (first.length === 0) return [...joinSmall(rest), kept].filter(nonEmpty);
  return chosenFirst([...rest, kept], first, ['copies', 'opens'], (entry) => entry.off === undefined);
}
