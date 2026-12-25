import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { incognitoFolder, makeOwnFolder, removeOwnFolder, sweepOwnFolders } from './incognito-folder.ts';

const made: string[] = [];

function places() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-incognito-'));
  made.push(root);
  const claudeFolder = path.join(root, 'real', '.claude');
  fs.mkdirSync(path.join(claudeFolder, 'skills', 'demo'), { recursive: true });
  fs.mkdirSync(path.join(claudeFolder, 'projects', 'C--work-demo'), { recursive: true });
  fs.writeFileSync(path.join(claudeFolder, 'skills', 'demo', 'SKILL.md'), 'A skill.');
  fs.writeFileSync(path.join(claudeFolder, 'projects', 'C--work-demo', 'one.jsonl'), '{}\n');
  fs.writeFileSync(path.join(claudeFolder, 'history.jsonl'), '{}\n');
  fs.writeFileSync(path.join(claudeFolder, 'settings.json'), '{"model":"opus"}');
  fs.writeFileSync(path.join(claudeFolder, 'CLAUDE.md'), 'Rules.');
  const configFile = path.join(root, 'real', '.claude.json');
  fs.writeFileSync(configFile, '{"numStartups":3}');
  return { dataDir: path.join(root, 'data'), claudeFolder, configFile };
}

const filesIn = (folder: string): string[] => fs.readdirSync(folder, { recursive: true }).map(String).sort();

afterEach(() => {
  for (const folder of made.splice(0)) fs.rmSync(folder, { recursive: true, force: true });
});

test('an incognito Engine gets its settings and skills in a folder of its own, and none of the history', () => {
  const where = places();
  const { root, env } = makeOwnFolder(where, 'session-1');
  const claude = path.join(root, 'claude');
  expect(filesIn(claude)).toEqual(['.claude.json', 'CLAUDE.md', 'settings.json', 'skills', path.join('skills', 'demo'), path.join('skills', 'demo', 'SKILL.md')]);
  expect(env.CLAUDE_CONFIG_DIR).toBe(claude);
  expect(env.CLAUDE_SECURESTORAGE_CONFIG_DIR).toBe(where.claudeFolder);
});

test('an incognito Engine reads the plugins of the user, and what it writes into their store stays in its own folder', () => {
  const where = places();
  const plugins = path.join(where.claudeFolder, 'plugins');
  fs.mkdirSync(path.join(plugins, 'cache', 'demo'), { recursive: true });
  fs.mkdirSync(path.join(plugins, 'store'));
  fs.writeFileSync(path.join(plugins, 'cache', 'demo', 'plugin.json'), '{}');
  fs.writeFileSync(path.join(plugins, 'installed_plugins.json'), '{"plugins":{}}');
  fs.writeFileSync(path.join(plugins, 'store', 'demo.json'), '{"last":"old"}');
  const { root } = makeOwnFolder(where, 'session-1');
  const own = path.join(root, 'claude', 'plugins');
  expect(filesIn(own)).toEqual(['cache', path.join('cache', 'demo'), path.join('cache', 'demo', 'plugin.json'), 'installed_plugins.json', 'store', path.join('store', 'demo.json')]);
  fs.writeFileSync(path.join(own, 'store', 'demo.json'), '{"last":"session-1"}');
  fs.writeFileSync(path.join(own, 'installed_plugins.json'), '{}');
  expect(fs.readFileSync(path.join(plugins, 'store', 'demo.json'), 'utf8')).toBe('{"last":"old"}');
  expect(fs.readFileSync(path.join(plugins, 'installed_plugins.json'), 'utf8')).toBe('{"plugins":{}}');
  expect(removeOwnFolder(where.dataDir, 'session-1')).toBe(true);
  expect(fs.existsSync(path.join(plugins, 'cache', 'demo', 'plugin.json'))).toBe(true);
});

test('the end of an incognito Session removes its folder and never a file behind a junction', () => {
  const where = places();
  const before = filesIn(path.dirname(where.claudeFolder));
  const { root } = makeOwnFolder(where, 'session-1');
  fs.mkdirSync(path.join(root, 'temp', 'deep'), { recursive: true });
  fs.symlinkSync(path.join(where.claudeFolder, 'projects'), path.join(root, 'temp', 'deep', 'projects'), 'junction');
  expect(removeOwnFolder(where.dataDir, 'session-1')).toBe(true);
  expect(fs.existsSync(root)).toBe(false);
  expect(filesIn(path.dirname(where.claudeFolder))).toEqual(before);
  expect(fs.readFileSync(path.join(where.claudeFolder, 'skills', 'demo', 'SKILL.md'), 'utf8')).toBe('A skill.');
});

test('the sweep keeps the folder of a Session that runs and refuses a name that leaves the folder', () => {
  const where = places();
  makeOwnFolder(where, 'runs');
  makeOwnFolder(where, 'crashed');
  expect(sweepOwnFolders(where.dataDir, new Set(['runs']))).toEqual([]);
  expect(fs.existsSync(incognitoFolder(where.dataDir, 'runs'))).toBe(true);
  expect(fs.existsSync(incognitoFolder(where.dataDir, 'crashed'))).toBe(false);
  expect(removeOwnFolder(where.dataDir, '..')).toBe(false);
  expect(fs.existsSync(where.dataDir)).toBe(true);
});
