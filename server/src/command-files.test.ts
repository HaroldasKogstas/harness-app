import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { findCommandFile, nameParts, type CommandPlaces } from './command-files.ts';

let tmp: string;
let places: CommandPlaces;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-command-files-'));
  const home = path.join(tmp, 'home');
  const project = path.join(home, 'work', 'demo-game');
  fs.mkdirSync(path.join(project, '.git'), { recursive: true });
  places = { claudeFolder: path.join(home, '.claude'), home, cwd: path.join(project, 'src'), plugins: [{ name: 'demo-plugin', path: path.join(tmp, 'plugins', 'demo') }] };
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

const write = (file: string, text: string): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

const project = (...parts: string[]): string => path.join(tmp, 'home', 'work', 'demo-game', ...parts);

const found = async (name: string) => {
  const file = await findCommandFile(name, places);
  return file === null ? null : { source: file.source, plugin: file.plugin, kind: file.kind, path: path.relative(tmp, file.path), text: file.text };
};

test('the lookup finds a Project skill in a parent folder up to the repo, a user skill, a plugin skill, and a command in a subfolder, and a built-in name finds nothing', async () => {
  write(project('.claude', 'skills', 'fix-build', 'SKILL.md'), '---\nname: fix-build\n---\nFix the build.');
  write(path.join(places.claudeFolder, 'skills', 'notes', 'SKILL.md'), 'Write notes.');
  write(path.join(tmp, 'plugins', 'demo', 'skills', 'review', 'SKILL.md'), 'Review the change.');
  write(project('.claude', 'commands', 'frontend', 'component.md'), 'Make a component.');
  write(path.join(tmp, 'home', 'work', '.claude', 'skills', 'outside', 'SKILL.md'), 'Above the repo.');
  expect(await found('fix-build')).toEqual({ source: 'project', plugin: undefined, kind: 'skill', path: path.join('home', 'work', 'demo-game', '.claude', 'skills', 'fix-build', 'SKILL.md'), text: '---\nname: fix-build\n---\nFix the build.' });
  expect(await found('notes')).toMatchObject({ source: 'user', kind: 'skill', text: 'Write notes.' });
  expect(await found('demo-plugin:review')).toMatchObject({ source: 'plugin', plugin: 'demo-plugin', kind: 'skill', text: 'Review the change.' });
  expect(await found('frontend:component')).toMatchObject({ source: 'project', kind: 'command', path: path.join('home', 'work', 'demo-game', '.claude', 'commands', 'frontend', 'component.md') });
  expect(await found('outside')).toBeNull();
  expect(await found('compact')).toBeNull();
});

test('the user skill comes before the Project skill, a skill comes before a command, and the name field of a skill names it', async () => {
  write(project('.claude', 'skills', 'deploy', 'SKILL.md'), 'Project deploy.');
  write(path.join(places.claudeFolder, 'skills', 'deploy', 'SKILL.md'), 'User deploy.');
  write(path.join(places.claudeFolder, 'commands', 'deploy.md'), 'User command deploy.');
  write(project('.claude', 'commands', 'ship.md'), 'Command ship.');
  write(project('.claude', 'skills', 'ship-it', 'SKILL.md'), '---\nname: ship\ndescription: "Ship it"\n---\nSkill ship.');
  write(path.join(tmp, 'plugins', 'demo', 'commands', 'deploy.md'), 'Plugin command deploy.');
  expect(await found('deploy')).toMatchObject({ source: 'user', kind: 'skill', text: 'User deploy.' });
  expect(await found('ship')).toMatchObject({ source: 'project', kind: 'skill', text: '---\nname: ship\ndescription: "Ship it"\n---\nSkill ship.' });
  expect(await found('demo-plugin:deploy')).toMatchObject({ source: 'plugin', kind: 'command', text: 'Plugin command deploy.' });
});

test('a name with .., a slash, a backslash, or a drive letter finds nothing, also when a file is there', async () => {
  write(path.join(places.claudeFolder, 'secret.md'), 'Not a command.');
  write(path.join(places.claudeFolder, 'commands', 'C', 'x.md'), 'Drive.');
  for (const name of ['..', '../secret', 'commands/../secret', 'a\\b', 'C:\\x', 'C:x', 'c:/x', 'demo-plugin:..', 'x/y', '..:secret']) {
    expect(nameParts(name)).toBeNull();
    expect(await findCommandFile(name, places)).toBeNull();
  }
});

test('a plugin finds only files inside its own folder: a manifest path with .. or an absolute path, and a link in its skills folder, find nothing', async () => {
  const outside = path.join(tmp, 'elsewhere');
  write(path.join(outside, 'notes', 'SKILL.md'), '---\nname: notes\n---\nOutside the plugin.');
  write(path.join(outside, 'private.md'), 'Outside the plugin.');
  write(path.join(tmp, 'plugins', 'demo', '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'demo-plugin', skills: ['../../elsewhere', outside], commands: ['../../elsewhere/private.md'] }));
  fs.mkdirSync(path.join(tmp, 'plugins', 'demo', 'skills'), { recursive: true });
  fs.symlinkSync(path.join(outside, 'notes'), path.join(tmp, 'plugins', 'demo', 'skills', 'linked'), 'junction');
  write(path.join(tmp, 'plugins', 'demo', 'skills', 'review', 'SKILL.md'), 'Review the change.');
  expect(await found('demo-plugin:notes')).toBeNull();
  expect(await found('demo-plugin:linked')).toBeNull();
  expect(await found('demo-plugin:private')).toBeNull();
  expect(await found('demo-plugin:review')).toMatchObject({ source: 'plugin', text: 'Review the change.' });
});
