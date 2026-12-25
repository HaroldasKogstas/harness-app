import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { migrations } from './migrations.ts';
import { openSideStore, type SideStore } from './side-store.ts';
import { claudeConfigFile, openFolderTrust } from './trust.ts';

let tmp: string;
let store: SideStore;

const home = path.join(os.homedir(), '.claude');
const slash = (folder: string): string => folder.split(path.sep).join('/');

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-trust-'));
  store = openSideStore(path.join(tmp, 'data'), migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

function folderWith(name: string, file: string | null): string {
  const folder = path.join(tmp, name);
  fs.mkdirSync(path.join(folder, '.claude'), { recursive: true });
  if (file !== null) fs.writeFileSync(path.join(folder, file), '{}');
  return folder;
}

test('the Claude config file is ~/.claude.json for the default Claude folder, and inside another Claude folder', () => {
  expect(claudeConfigFile(home, home)).toBe(path.join(path.dirname(home), '.claude.json'));
  expect(claudeConfigFile(path.join(tmp, 'claude'), home)).toBe(path.join(tmp, 'claude', '.claude.json'));
});

test('a folder with project settings or project MCP servers asks, a folder with neither does not', () => {
  const trust = openFolderTrust({ db: store.db, configFile: path.join(tmp, '.claude.json') });
  expect(trust.needsAsk(folderWith('plain', null), path.join(tmp, 'plain'))).toBe(false);
  for (const [name, file] of [['settings', path.join('.claude', 'settings.json')], ['local', path.join('.claude', 'settings.local.json')], ['mcp', '.mcp.json']] as const) {
    expect(trust.needsAsk(folderWith(name, file), path.join(tmp, name))).toBe(true);
  }
});

test('the Harness gives the Engine the allow rules of a Project only when you trusted the Project in the Harness and Claude Code itself does not trust it', () => {
  const configFile = path.join(tmp, '.claude.json');
  const repo = folderWith('rules', null);
  const worktree = path.join(tmp, 'one');
  const link = path.join(repo, '.git', 'worktrees', 'one');
  fs.mkdirSync(link, { recursive: true });
  fs.writeFileSync(path.join(link, 'commondir'), '../..\n');
  fs.mkdirSync(path.join(worktree, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(worktree, '.git'), `gitdir: ${link}\n`);
  const trust = openFolderTrust({ db: store.db, configFile });
  for (const folder of [repo, worktree]) {
    fs.writeFileSync(path.join(folder, '.claude', 'settings.json'), JSON.stringify({ permissions: { allow: ['Bash(git push:*)', 7], deny: ['Bash(rm:*)'] } }));
    fs.writeFileSync(path.join(folder, '.claude', 'settings.local.json'), JSON.stringify({ permissions: { allow: ['Bash(npm test:*)', 'Bash(git push:*)'] } }));
    expect(trust.allowRules(folder)).toEqual([]);
  }

  trust.trust(repo);
  for (const folder of [repo, worktree]) expect(trust.allowRules(folder)).toEqual(['Bash(git push:*)', 'Bash(npm test:*)']);
  expect(trust.allowRules(folderWith('other', path.join('.claude', 'settings.json')))).toEqual([]);

  fs.writeFileSync(configFile, JSON.stringify({ projects: { [slash(repo)]: { hasTrustDialogAccepted: true } } }));
  for (const folder of [repo, worktree]) expect(trust.allowRules(folder)).toEqual([]);
});

test('the trust that you give in an incognito Session holds until the engine server ends, and no file keeps it', () => {
  const configFile = path.join(tmp, '.claude.json');
  const folder = folderWith('secret', path.join('.claude', 'settings.json'));
  fs.writeFileSync(path.join(folder, '.claude', 'settings.json'), JSON.stringify({ permissions: { allow: ['Bash(npm test:*)'] } }));
  const trust = openFolderTrust({ db: store.db, configFile });
  trust.trust(folder, false);
  expect(trust.needsAsk(folder, folder)).toBe(false);
  expect(trust.allowRules(folder)).toEqual(['Bash(npm test:*)']);
  expect(store.db.prepare('SELECT * FROM trusted_projects').all()).toEqual([]);
  expect(openFolderTrust({ db: store.db, configFile }).needsAsk(folder, folder)).toBe(true);
});

test('no question when .claude.json trusts the folder or its main repo folder, or when the side store trusts the Project, also after a restart', () => {
  const configFile = path.join(tmp, '.claude.json');
  const repo = folderWith('repo', '.mcp.json');
  const worktree = folderWith(path.join('repo', '.claude', 'worktrees', 'one'), '.mcp.json');
  const other = folderWith('other', '.mcp.json');
  fs.writeFileSync(configFile, JSON.stringify({ projects: { [slash(repo)]: { hasTrustDialogAccepted: true }, [slash(other)]: { hasTrustDialogAccepted: false } } }));
  const trust = openFolderTrust({ db: store.db, configFile });
  expect(trust.needsAsk(repo, repo)).toBe(false);
  expect(trust.needsAsk(worktree, repo)).toBe(false);
  expect(trust.needsAsk(other, other)).toBe(true);
  trust.trust(other);
  expect(trust.needsAsk(other, other)).toBe(false);
  store.close();
  store = openSideStore(path.join(tmp, 'data'), migrations);
  expect(openFolderTrust({ db: store.db, configFile }).needsAsk(other, other)).toBe(false);
  expect(JSON.parse(fs.readFileSync(configFile, 'utf8')).projects[slash(other)]).toEqual({ hasTrustDialogAccepted: false });
});
