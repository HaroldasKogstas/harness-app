import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { parseJson } from '@harness/protocol/files';

export type FolderTrust = {
  needsAsk(folder: string, project: string): boolean;
  trust(project: string): void;
  ignoredRules(folder: string, project: string): number;
};

const settingsFiles = [path.join('.claude', 'settings.json'), path.join('.claude', 'settings.local.json'), '.mcp.json'];

export const keyOf = (folder: string): string => path.resolve(folder).split(path.sep).join('/').replace(/\/+$/, '').toLowerCase();

export function claudeConfigFile(claudeFolder: string, defaultClaudeFolder: string): string {
  return keyOf(claudeFolder) === keyOf(defaultClaudeFolder) ? path.join(path.dirname(defaultClaudeFolder), '.claude.json') : path.join(claudeFolder, '.claude.json');
}

function trustedByClaude(configFile: string, last: Set<string>): Set<string> {
  try {
    const projects = (JSON.parse(fs.readFileSync(configFile, 'utf8')) as { projects?: Record<string, { hasTrustDialogAccepted?: unknown }> }).projects ?? {};
    return new Set(Object.entries(projects).flatMap(([folder, entry]) => (entry?.hasTrustDialogAccepted === true ? [keyOf(folder)] : [])));
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? new Set() : last;
  }
}

function allowRulesOf(file: string): number {
  try {
    const allow = (parseJson(fs.readFileSync(file, 'utf8')) as { permissions?: { allow?: unknown } }).permissions?.allow;
    return Array.isArray(allow) ? allow.length : 0;
  } catch {
    return 0;
  }
}

export const ignoredText = (count: number): string => `Claude Code does not use ${count === 1 ? 'the allow rule' : `the ${count} allow rules`} of this Project ("Always allow"), because it does not trust the folder itself. To use them, open a Terminal here, run claude one time, and accept its trust question.`;

export function openFolderTrust(options: { db: DatabaseSync; configFile: string; now?: () => number }): FolderTrust {
  const select = options.db.prepare('SELECT project FROM trusted_projects WHERE project = ?');
  const upsert = options.db.prepare('INSERT INTO trusted_projects (project, trusted_at) VALUES (?, ?) ON CONFLICT (project) DO NOTHING');
  let claude = new Set<string>();
  return {
    needsAsk(folder, project) {
      if (!settingsFiles.some((file) => fs.existsSync(path.join(folder, file)))) return false;
      claude = trustedByClaude(options.configFile, claude);
      if (claude.has(keyOf(folder)) || claude.has(keyOf(project))) return false;
      return select.get(keyOf(project)) === undefined;
    },
    ignoredRules(folder, project) {
      const count = [path.join('.claude', 'settings.json'), path.join('.claude', 'settings.local.json')].reduce((sum, file) => sum + allowRulesOf(path.join(folder, file)), 0);
      if (count === 0) return 0;
      claude = trustedByClaude(options.configFile, claude);
      return claude.has(keyOf(folder)) || claude.has(keyOf(project)) ? 0 : count;
    },
    trust(project) {
      upsert.run(keyOf(project), (options.now ?? Date.now)());
    },
  };
}
