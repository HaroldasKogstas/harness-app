import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { createCommandList } from './commands.ts';

const command = (name: string) => ({ name, description: `Run ${name}`, argumentHint: '' });

test('the last command list of an Engine stays in the data folder, so the next start of the engine server knows it before an Engine runs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-commands-'));
  try {
    expect(createCommandList(dir).all()).toEqual([]);
    createCommandList(dir).set('C:\\work\\demo', [{ name: 'harness:overseer', description: 'Watch the agents', argumentHint: '', extra: true } as never]);
    expect(createCommandList(dir).all()).toEqual([{ name: 'harness:overseer', description: 'Watch the agents', argumentHint: '' }]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the command list of a folder that only incognito Sessions use stays in memory, until a normal Session uses the folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-commands-'));
  try {
    const list = createCommandList(dir);
    const stored = () => createCommandList(dir);
    list.set('C:\\work\\demo', [command('code-review')], 'session');
    list.set('C:\\work\\secret-form', [command('own-step')]);
    expect(stored().all()).toEqual([command('own-step')]);
    list.hide('C:/work/secret-form');
    expect(Object.keys(stored().folders())).toEqual(['c:\\work\\demo']);
    expect(stored().all()).toEqual([command('code-review')]);
    list.hide('C:\\work\\secret-late');
    list.set('C:\\work\\secret-late', [command('late-step')]);
    list.set('C:\\work\\secret-session', [command('session-step')], 'incognito');
    list.set('C:\\work\\demo', [command('other')], 'incognito');
    expect(list.folders()['c:\\work\\secret-session']).toEqual([command('session-step')]);
    expect(list.has('C:\\work\\secret-late')).toBe(true);
    expect(list.all()).toEqual([command('code-review')]);
    expect(fs.readdirSync(dir).map((name) => fs.readFileSync(path.join(dir, name), 'utf8')).join('')).not.toContain('secret');
    expect(stored().folders()).toEqual({ 'c:\\work\\demo': [command('code-review')] });
    list.set('C:\\work\\secret-session', [command('session-step')], 'session');
    expect(Object.keys(stored().folders())).toEqual(['c:\\work\\demo', 'c:\\work\\secret-session']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('each folder keeps the command list of its own Engine, also after a restart, so the menu of a Session shows the commands of its Project', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-commands-'));
  try {
    const list = createCommandList(dir);
    list.set('C:\\work\\demo', [command('code-review')]);
    list.set('C:/work/demo-game/', [command('code-review'), command('prepare-for-merge')]);
    const next = createCommandList(dir);
    expect(next.has('c:\\WORK\\Demo-Game')).toBe(true);
    expect(next.folders()).toEqual({ 'c:\\work\\demo': [command('code-review')], 'c:\\work\\demo-game': [command('code-review'), command('prepare-for-merge')] });
    expect(next.all()).toEqual([command('code-review'), command('prepare-for-merge')]);
    for (let index = 0; index < 20; index += 1) next.set(`C:\\work\\demo-${index}`, [command('code-review')]);
    expect(next.has('C:\\work\\demo')).toBe(false);
    expect(createCommandList(dir).has('C:\\work\\demo-19')).toBe(true);
    expect(Object.keys(createCommandList(dir).folders())).toHaveLength(20);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
