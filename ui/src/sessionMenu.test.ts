import { expect, test } from 'vitest';
import { menuGroups, resumeCommand, tabMenuGroups, type MenuItem } from './sessionMenu.ts';

const item = (id: string, off?: string): MenuItem => ({ id, label: id, run: () => null, ...(off === undefined ? {} : { off }) });

test('the resume command has the folder and the ID, with no inner quotes, also for a folder with spaces', () => {
  expect(resumeCommand('C:\\work\\my demo', '5e55a0f1-0000-4000-8000-000000000001')).toBe('cmd /c "cd /d C:\\work\\my demo && claude -r 5e55a0f1-0000-4000-8000-000000000001"');
  expect(resumeCommand('D:\\Imported Sessions\\demo', 'abc')).toBe('cmd /c "cd /d D:\\Imported Sessions\\demo && claude -r abc"');
});

test('the items show in the order of the table, in groups, and an item with no command does not show', () => {
  const core = [item('info'), item('copy-path'), item('open-new-tab'), item('copy-id'), item('open-in-app'), item('copy-resume'), item('show-in-explorer')];
  expect(menuGroups(core, []).map((group) => group.map((entry) => entry.id))).toEqual([['open-new-tab'], ['open-in', 'copy-menu', 'info']]);
  const [open, copy] = menuGroups(core, [item('git.open-session')])[1] ?? [];
  expect(open?.items?.map((entry) => [entry.id, entry.label])).toEqual([['git.open-session', 'Git'], ['show-in-explorer', 'Explorer'], ['open-in-app', 'Claude app']]);
  expect(copy?.items?.map((entry) => [entry.id, entry.label])).toEqual([['copy-id', 'Session ID'], ['copy-resume', 'Resume command'], ['copy-path', 'File path']]);
});

test('an Extension item takes its place by its command name, an off item keeps its reason, and the other Extension items come before Delete', () => {
  const core = [item('open-new-tab'), item('info'), item('delete', 'The Session is Busy')];
  const extension = [item('fork-tree.show-in-fork-tree'), item('sample.open')];
  const groups = menuGroups(core, extension);
  expect(groups.map((group) => group.map((entry) => entry.id))).toEqual([['open-new-tab'], ['open-in', 'info'], ['sample.open'], ['delete']]);
  expect(groups.at(-1)?.[0]?.off).toBe('The Session is Busy');
});

test('the Tab menu keeps the short list of Session items and holds each other one under More, with Delete last', () => {
  const core = ['open-new-tab', 'rename', 'pin', 'mark-read', 'stop-turn', 'keep-going', 'admin-mode', 'fork', 'copy-id', 'info', 'archive', 'move-to-project', 'delete'].map((id) => item(id));
  const extension = [item('export-import.export'), item('sample.open')];
  const groups = tabMenuGroups(menuGroups(core, extension));
  expect(groups.map((group) => group.map((entry) => entry.id))).toEqual([['rename', 'pin', 'mark-read', 'stop-turn'], ['fork-menu', 'copy-menu', 'session-more']]);
  expect(groups.at(-1)?.at(-1)?.groups?.map((group) => group.map((entry) => entry.id))).toEqual([['modes'], ['export-import.export', 'info'], ['archive', 'move-to-project'], ['sample.open'], ['delete']]);
});
