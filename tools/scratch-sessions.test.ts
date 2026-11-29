import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { removeScratchSessions, scratchSessionFolder } from './scratch-sessions.ts';

const claude = 'C:\\Users\\me\\.claude';
const root = 'C:\\Users\\me\\AppData\\Local\\Temp\\harness-live-queue-a1B2c3';

test('the Session folder of a scratch folder is its exact project name in the Claude projects folder', () => {
  expect(scratchSessionFolder(claude, root, path.join(root, 'project'))).toBe(path.join(claude, 'projects', 'C--Users-me-AppData-Local-Temp-harness-live-queue-a1B2c3-project'));
  expect(scratchSessionFolder(claude, 'C:\\Temp\\harness-instance-Zz9yX8', 'C:\\Temp\\harness-instance-Zz9yX8\\temp\\harness-scratch')).toBe(path.join(claude, 'projects', 'C--Temp-harness-instance-Zz9yX8-temp-harness-scratch'));
});

test.each([
  ['a folder outside the mkdtemp folder', root, 'C:\\Users\\me\\AppData\\Local\\Temp\\harness-scratch'],
  ['the real scratch folder under a root with no mkdtemp suffix', 'C:\\Users\\me\\AppData\\Local\\Temp', 'C:\\Users\\me\\AppData\\Local\\Temp\\harness-scratch'],
  ['a root that is no Harness mkdtemp folder', 'C:\\work\\project', 'C:\\work\\project\\sub'],
  ['a sibling with the same prefix', root, `${root}x\\project`],
])('gives no Session folder for %s', (_case, scratchRoot, scratch) => {
  expect(() => scratchSessionFolder(claude, scratchRoot, scratch)).toThrow(/is not a scratch folder/);
});

let tmp: string | undefined;

afterEach(() => {
  if (tmp !== undefined) fs.rmSync(tmp, { recursive: true, force: true });
  tmp = undefined;
});

test('the cleanup removes only the Session folders of the given scratch folders', () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-scratch-sessions-'));
  const claudeFolder = path.join(tmp, 'claude');
  const scratchRoot = path.join(tmp, 'harness-live-cut-Ab12Cd');
  const mine = scratchSessionFolder(claudeFolder, scratchRoot, path.join(scratchRoot, 'project'));
  const other = path.join(claudeFolder, 'projects', `${path.basename(mine)}-other`);
  const real = path.join(claudeFolder, 'projects', 'C--Users-me-AppData-Local-Temp-harness-scratch');
  for (const folder of [mine, other, real]) fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(mine, 'made-up.jsonl'), '{}\n');

  removeScratchSessions(claudeFolder, scratchRoot, [path.join(scratchRoot, 'project'), path.join(scratchRoot, 'never-ran')]);

  expect(fs.readdirSync(path.join(claudeFolder, 'projects')).sort()).toEqual([path.basename(other), path.basename(real)].sort());
});
