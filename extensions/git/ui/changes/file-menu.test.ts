import { expect, test } from 'vitest';
import type { MenuEntry } from '@harness/extension-api';
import type { RegionProps } from '../Page.tsx';
import type { Changed } from '../FileList.tsx';
import { localFileMenu } from './file-menu.ts';

const copied: string[] = [];
const region = { page: { repo: 'c:\\repo' }, api: { name: 'git', copy: (text: string) => copied.push(text), call: async () => ({}) } } as unknown as RegionProps;
const place = { region, top: 'C:\\work\\repo' };
const file = (path: string, status: Changed['status']): Changed => ({ path, oldPath: null, status, submodule: false, mode: null });
const labels = (groups: MenuEntry[][]): string[][] => groups.filter((group) => group.length > 0).map((group) => group.map((entry) => entry.label));

test('the file menus of Local Changes have the entries, the order, and the groups of the Fork app', () => {
  expect(labels(localFileMenu(place, 'unstaged', [file('Assets/a.cs', 'M')], new Set())).slice(0, 7)).toEqual([
    ['Open', 'External Diff', 'Show in File Explorer'],
    ['Blame/Timeline…', 'History…'],
    ['Stage', 'Discard changes…'],
    ['Stage All'],
    ['Ignore'],
    ['Stash 1 File…', 'Save as Patch…'],
    ['Copy Path', 'Copy Full Path'],
  ]);
  expect(labels(localFileMenu(place, 'staged', [file('Assets/a.cs', 'M')], new Set())).slice(0, 6)).toEqual([
    ['Open', 'External Diff', 'Show in File Explorer'],
    ['Blame/Timeline…', 'History…'],
    ['Unstage'],
    ['Unstage All'],
    ['Stash 1 File…', 'Save as Patch…'],
    ['Copy Path', 'Copy Full Path'],
  ]);
});

test('Copy Full Path copies the Windows paths of all selected files, and Copy Path the paths in the Repo', () => {
  const copy = localFileMenu(place, 'unstaged', [file('Assets/a.cs', 'M'), file('b.txt', '?')], new Set()).flat();
  copy.find((entry) => entry.id === 'copy-full-path')?.run?.();
  copy.find((entry) => entry.id === 'copy-path')?.run?.();
  expect(copied).toEqual(['C:\\work\\repo\\Assets\\a.cs\nC:\\work\\repo\\b.txt', 'Assets/a.cs\nb.txt']);
  expect(copy.find((entry) => entry.id === 'stash')?.label).toBe('Stash 2 Files…');
  expect(copy.find((entry) => entry.id === 'open')?.off).toBe('Select one file.');
});
