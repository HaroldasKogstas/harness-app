import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { findRider } from './rider.ts';

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-rider-'));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

function rider(root: string, version?: string): string {
  const exe = path.join(root, 'bin', 'rider64.exe');
  fs.mkdirSync(path.dirname(exe), { recursive: true });
  fs.writeFileSync(exe, '');
  if (version !== undefined) fs.writeFileSync(path.join(root, 'product-info.json'), JSON.stringify({ name: 'JetBrains Rider', version }));
  return exe;
}

test('the newest rider64.exe of the JetBrains folders of Program Files and of Toolbox wins, by the version of its product-info.json', () => {
  const programFiles = path.join(tmp, 'Program Files');
  const localAppData = path.join(tmp, 'Local');
  rider(path.join(programFiles, 'JetBrains', 'JetBrains Rider 2024.3.2'), '2024.3.2');
  const newest = rider(path.join(programFiles, 'JetBrains', 'JetBrains Rider 2025.1.4'), '2025.1.5');
  rider(path.join(localAppData, 'JetBrains', 'Toolbox', 'apps', 'Rider', 'ch-0', '243.22562.250'), '2024.3.6');
  fs.mkdirSync(path.join(programFiles, 'JetBrains', 'IntelliJ IDEA 2025.1'), { recursive: true });

  expect(findRider({ programFiles: [programFiles], localAppData })).toBe(newest);
});

test('a Toolbox Rider wins when it is newer, a Rider with no product-info.json counts by its folder name, and no Rider gives null', () => {
  const programFiles = path.join(tmp, 'Program Files');
  const localAppData = path.join(tmp, 'Local');
  rider(path.join(programFiles, 'JetBrains', 'JetBrains Rider 2024.1'));
  const toolbox = rider(path.join(localAppData, 'Programs', 'Rider'), '2025.2.1');

  expect(findRider({ programFiles: [programFiles, path.join(tmp, 'Program Files (x86)')], localAppData })).toBe(toolbox);
  expect(findRider({ programFiles: [path.join(tmp, 'none')], localAppData: path.join(tmp, 'none') })).toBeNull();
});
