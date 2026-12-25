import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, vi } from 'vitest';
import type { PcNetwork } from '@harness/protocol/network-paths';
import { foldersOf, openSharedFolders, readSharesFile } from './shared-folders.ts';

const row = (name: string, values: Record<string, string>): string => `    ${name}    REG_MULTI_SZ    ${Object.entries(values).map(([key, value]) => `${key}=${value}`).join('\\0')}`;

test('the list of Windows gives the shared folders with their paths, and no admin share, printer, or broken row', () => {
  const output = [
    '',
    'HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Shares',
    row('My files', { CSCFlags: '0', MaxUses: '4294967295', Path: 'D:\\My files\\05 old', Permissions: '0', Remark: 'a=b', ShareName: 'My files', Type: '0' }),
    row('C', { CATimeout: '0', Path: 'C:\\', ShareName: 'C', Type: '0' }),
    row('C$', { Path: 'C:\\', ShareName: 'C$', Type: '0' }),
    row('Printer', { Path: 'Printer,LocalsplOnly', ShareName: 'Printer', Type: '1' }),
    '    (Default)    REG_SZ    x',
    '',
  ].join('\r\n');
  expect(foldersOf(output)).toEqual([{ name: 'My files', path: 'D:\\My files\\05 old' }, { name: 'C', path: 'C:\\' }]);
  expect(foldersOf('')).toEqual([]);
});

test('a change of the shared folders reaches the listeners one time, and a read that fails keeps the old list', async () => {
  const first: PcNetwork = { computer: 'desk-pc', folders: [{ name: 'C', path: 'C:\\' }] };
  const read = vi.fn<() => Promise<PcNetwork | null>>(async () => first);
  const folders = openSharedFolders({ read });
  const changed = vi.fn();
  folders.subscribe(changed);
  expect(folders.own()).toBeNull();
  await folders.refresh();
  await folders.refresh();
  expect(folders.own()).toEqual(first);
  read.mockRejectedValueOnce(new Error('made up'));
  await folders.refresh();
  expect(folders.own()).toEqual(first);
  expect(changed).toHaveBeenCalledTimes(1);
  folders.close();
});

test('the test file of the shared folders counts only in its right form', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-shared-folders-'));
  const file = path.join(folder, 'shared-folders.json');
  expect(readSharesFile(file)).toBeNull();
  fs.writeFileSync(file, JSON.stringify({ computer: 'desk-pc', folders: [{ name: 'C', path: 'C:\\' }] }));
  expect(readSharesFile(file)).toEqual({ computer: 'desk-pc', folders: [{ name: 'C', path: 'C:\\' }] });
  fs.writeFileSync(file, JSON.stringify({ computer: 'desk-pc.example.com', folders: [] }));
  expect(readSharesFile(file)).toBeNull();
  fs.rmSync(folder, { recursive: true, force: true });
});
