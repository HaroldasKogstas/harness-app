import { expect, test, vi } from 'vitest';
import { fileMenuGroups, relativePath, type FileMenuRun } from './fileMenu.ts';

const run = (): FileMenuRun => ({ copyImage: vi.fn(() => null), saveImage: vi.fn(() => null), saveFile: vi.fn(() => null), open: vi.fn(() => null), editor: vi.fn(() => null), attach: vi.fn(), copy: vi.fn(), copyFile: vi.fn(() => null), show: vi.fn(() => null) });

const labels = (groups: ReturnType<typeof fileMenuGroups>): string[][] => groups.map((group) => group.map((item) => (item.items === undefined ? item.label : `${item.label} ▸ ${item.items.map((sub) => sub.label).join(', ')}`)));

const copy = 'Copy ▸ File, Absolute path, Relative path, File name';

test('an image preview has Copy image and Save image, then Attach as context and Copy, then Open in, then Show in Explorer', () => {
  const groups = fileMenuGroups({ path: 'C:\\work\\out\\a.png', image: true, preview: true, sessionId: 's1', folder: 'C:\\work' }, run());

  expect(labels(groups)).toEqual([['Copy image', 'Save image'], ['Attach as context', copy], ['Open in ▸ Default app, Rider'], ['Show in Explorer']]);
});

test('a file link, also a link to an image, has Attach as context and Copy, then Open in, then Show in Explorer', () => {
  const expected = [['Attach as context', copy], ['Open in ▸ Default app, Rider'], ['Show in Explorer']];

  expect(labels(fileMenuGroups({ path: 'C:\\work\\notes.md', image: false, preview: false, sessionId: 's1', folder: 'C:\\work' }, run()))).toEqual(expected);
  expect(labels(fileMenuGroups({ path: 'C:\\work\\a.png', image: true, preview: false, sessionId: 's1', folder: 'C:\\work' }, run()))).toEqual(expected);
});

test('the items run their action with the path: Copy and File copy the file, and the other Copy items give the absolute path, the path from the Session folder, and the file name', () => {
  const calls = run();
  const groups = fileMenuGroups({ path: 'C:\\work\\out\\a.png', image: true, preview: false, sessionId: 's1', folder: 'C:\\work\\demo' }, calls);
  const items = groups.flat().flatMap((item) => [item, ...(item.items ?? [])]);
  for (const item of items) void item.run({ ctrlKey: false });

  expect(vi.mocked(calls.attach).mock.calls).toEqual([['s1', 'C:\\work\\out\\a.png']]);
  expect(vi.mocked(calls.copy).mock.calls).toEqual([['C:\\work\\out\\a.png'], ['..\\out\\a.png'], ['a.png']]);
  expect(vi.mocked(calls.copyFile).mock.calls).toEqual([['C:\\work\\out\\a.png'], ['C:\\work\\out\\a.png']]);
  expect(groups.flat().find((item) => item.id === 'file.copy')?.clickRuns).toBe(true);
  expect(vi.mocked(calls.open).mock.calls).toEqual([['C:\\work\\out\\a.png']]);
  expect(vi.mocked(calls.editor).mock.calls).toEqual([['C:\\work\\out\\a.png', null]]);
  expect(vi.mocked(calls.show).mock.calls).toEqual([['C:\\work\\out\\a.png']]);
  expect(vi.mocked(calls.copyImage)).not.toHaveBeenCalled();
});

test('a file with a line opens Rider at the line, and a folder has no Rider item', () => {
  const calls = run();
  const lined = fileMenuGroups({ path: 'C:\\work\\a.ts', image: false, preview: false, sessionId: 's1', folder: 'C:\\work', line: 42 }, calls);
  void lined.flat().flatMap((item) => item.items ?? []).find((item) => item.id === 'file.editor')?.run({ ctrlKey: false });

  expect(vi.mocked(calls.editor).mock.calls).toEqual([['C:\\work\\a.ts', 42]]);
  expect(labels(fileMenuGroups({ path: 'C:\\work\\.playwright-mcp', image: false, preview: false, sessionId: 's1', folder: 'C:\\work', isFolder: true }, calls))).toEqual([['Attach as context', 'Copy ▸ Folder, Absolute path, Relative path, File name'], ['Open in ▸ Default app'], ['Show in Explorer']]);
});

test('a relative path needs the same drive', () => {
  expect(relativePath('C:\\work\\out\\a.png', 'C:\\work')).toBe('out\\a.png');
  expect(relativePath('c:/WORK/a.png', 'C:\\work')).toBe('a.png');
  expect(relativePath('D:\\a.png', 'C:\\work')).toBeNull();
  expect(relativePath('C:\\a.png', null)).toBeNull();
});

test('a file in a shared folder of another PC opens and shows as a local one, and Copy copies its path', () => {
  const calls = run();
  const file = '\\\\desk-pc\\work\\a.png';
  const groups = fileMenuGroups({ path: file, image: true, preview: true, sessionId: 's1', folder: 'C:\\work' }, calls);
  void groups.flat().find((item) => item.id === 'file.copy')?.run({ ctrlKey: false });

  expect(labels(groups)).toEqual([['Copy image', 'Save image'], ['Attach as context', 'Copy ▸ Absolute path, Relative path, File name'], ['Open in ▸ Default app, Rider'], ['Show in Explorer']]);
  expect(vi.mocked(calls.copy).mock.calls).toEqual([[file]]);
  expect(vi.mocked(calls.copyFile)).not.toHaveBeenCalled();
});

test('in a remote Tab of a window that opens files, a file has Save file and each item of a local file but Copy the file', () => {
  const calls = run();
  const groups = fileMenuGroups({ path: 'C:\\work\\notes.md', image: false, preview: false, sessionId: 's1', folder: 'C:\\work' }, calls, 'desk-pc', true);
  void groups.flat().find((item) => item.id === 'file.explorer')?.run({ ctrlKey: false });

  expect(labels(groups)).toEqual([['Save file'], ['Attach as context', 'Copy ▸ Absolute path, Relative path, File name'], ['Open in ▸ Default app, Rider'], ['Show in Explorer']]);
  expect(vi.mocked(calls.show).mock.calls).toEqual([['C:\\work\\notes.md']]);
});

test('in a remote window, Copy copies the path, and one line names the PC that can open the file', () => {
  const calls = run();
  const groups = fileMenuGroups({ path: 'C:\\work\\a.png', image: true, preview: true, sessionId: 's1', folder: 'C:\\work' }, calls, 'desk-pc');
  void groups.flat().find((item) => item.id === 'file.copy')?.run({ ctrlKey: false });

  expect(labels(groups)).toEqual([['Copy image', 'Save image'], ['Attach as context', 'Copy ▸ Absolute path, Relative path, File name'], ['Opens only on desk-pc']]);
  expect(vi.mocked(calls.copy).mock.calls).toEqual([['C:\\work\\a.png']]);
  expect(vi.mocked(calls.copyFile)).not.toHaveBeenCalled();

  const report = fileMenuGroups({ path: 'C:\\work\\report.pdf', image: false, preview: false, sessionId: 's1', folder: 'C:\\work' }, calls, 'desk-pc');
  void report.flat().find((item) => item.id === 'file.save')?.run({ ctrlKey: false });
  expect(labels(report)[0]).toEqual(['Save file']);
  expect(vi.mocked(calls.saveFile).mock.calls).toEqual([['s1', 'C:\\work\\report.pdf']]);
});
