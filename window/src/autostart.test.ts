import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { autostartState, stubAutostart } from './autostart.ts';

test('the Autostart state agrees with Task Manager: on, off, or turned off in Task Manager', () => {
  expect(autostartState({ openAtLogin: true, executableWillLaunchAtLogin: true })).toBe('on');
  expect(autostartState({ openAtLogin: true, executableWillLaunchAtLogin: false })).toBe('off-in-task-manager');
  expect(autostartState({ openAtLogin: false, executableWillLaunchAtLogin: false })).toBe('off');
});

test('a test instance keeps its Autostart in a stub file of its data folder and never in Windows', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-autostart-'));
  try {
    const stub = stubAutostart(path.join(dir, 'autostart-stub.json'));
    expect(stub.get()).toBe('on');
    expect(stub.set(false)).toBe('off');
    expect(stubAutostart(path.join(dir, 'autostart-stub.json')).get()).toBe('off');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
