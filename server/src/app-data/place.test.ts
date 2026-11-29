import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { appDataFolder } from './place.ts';

let tmp: string;
let env: { LOCALAPPDATA: string; APPDATA: string };

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-app-place-'));
  env = { LOCALAPPDATA: path.join(tmp, 'Local'), APPDATA: path.join(tmp, 'Roaming') };
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

function place(folder: string, { records = true, left = false } = {}): string {
  fs.mkdirSync(folder, { recursive: true });
  if (records) fs.mkdirSync(path.join(folder, 'claude-code-sessions'));
  if (left) fs.writeFileSync(path.join(folder, '.user-data-left.claude_test'), '');
  return folder;
}

const dataPlace = (name = 'claude_test'): string => path.join(env.LOCALAPPDATA, 'Claude-Data', name);
const packagePlace = (name = 'Claude_test'): string => path.join(env.LOCALAPPDATA, 'Packages', name, 'LocalCache', 'Roaming', 'Claude');
const roamingPlace = (): string => path.join(env.APPDATA, 'Claude');

test('the lookup takes the first place that holds claude-code-sessions: Claude-Data, then the Claude package, then APPDATA', () => {
  const roaming = place(roamingPlace());
  expect(appDataFolder(env)).toBe(roaming);

  const packaged = place(packagePlace());
  expect(appDataFolder(env)).toBe(packaged);

  const data = place(dataPlace());
  expect(appDataFolder(env)).toBe(data);
});

test('a .user-data-left file sends the lookup to the next place, also when that place still holds records', () => {
  place(dataPlace(), { left: true });
  place(packagePlace(), { records: false, left: true });
  const roaming = place(roamingPlace());

  expect(appDataFolder(env)).toBe(roaming);
});

test('the lookup finds no place when no place of the Claude app holds claude-code-sessions', () => {
  place(dataPlace(), { records: false });
  place(packagePlace('Other_app'));
  place(path.join(env.APPDATA, 'Other'));

  expect(appDataFolder(env)).toBeNull();
});
