import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { migrations } from './migrations.ts';
import { openProjectSettings } from './project-settings.ts';
import { openSideStore, type SideStore } from './side-store.ts';

const none = { defaultModel: null, defaultEffort: null, defaultPermissionMode: null };

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-project-settings-'));
  store = openSideStore(tmp, migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('a Project has no Start command at first; a saved one is trimmed, kept for the Project in any path form, and survives a restart', () => {
  const settings = openProjectSettings(store.db);
  expect(settings.get('C:\\work\\the-motor')).toEqual({ startCommand: null, startOnResume: false, ...none });

  expect(settings.set('C:\\work\\the-motor', { startCommand: '  powershell -File .claude\\tools\\start-demo.ps1 -NoWait  ', startOnResume: true, ...none })).toEqual({ startCommand: 'powershell -File .claude\\tools\\start-demo.ps1 -NoWait', startOnResume: true, ...none });
  expect(settings.get('c:/work/the-motor/')).toEqual({ startCommand: 'powershell -File .claude\\tools\\start-demo.ps1 -NoWait', startOnResume: true, ...none });
  expect(settings.get('C:\\work\\demo')).toEqual({ startCommand: null, startOnResume: false, ...none });

  store.close();
  store = openSideStore(tmp, migrations);
  const again = openProjectSettings(store.db);
  expect(again.get('C:\\work\\the-motor')).toEqual({ startCommand: 'powershell -File .claude\\tools\\start-demo.ps1 -NoWait', startOnResume: true, ...none });

  expect(again.set('C:\\work\\the-motor', { startCommand: '   ', startOnResume: false, ...none })).toEqual({ startCommand: null, startOnResume: false, ...none });
  expect(again.get('C:\\work\\the-motor')).toEqual({ startCommand: null, startOnResume: false, ...none });
});

test('the defaults of a Project are kept with its Start command, and a save writes all of them', () => {
  const settings = openProjectSettings(store.db);
  const saved = { startCommand: 'go', startOnResume: false, defaultModel: 'claude-sonnet-5-5', defaultEffort: 'last-used', defaultPermissionMode: null };
  expect(settings.set('C:/work/the-motor', saved)).toEqual(saved);
  expect(settings.get('c:/work/the-motor')).toEqual(saved);
  expect(settings.set('C:/work/the-motor', { ...saved, defaultModel: null })).toEqual({ ...saved, defaultModel: null });
  expect(settings.get('C:/work/the-motor').defaultModel).toBeNull();
});
