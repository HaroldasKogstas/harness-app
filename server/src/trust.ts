import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { parseJson } from '@harness/protocol/files';
import { projectOf } from './sessions/places.ts';

export type FolderTrust = {
  needsAsk(folder: string, project: string): boolean;
  trust(project: string, kept?: boolean): void;
  allowRules(folder: string): string[];
};

const ruleFiles = [path.join('.claude', 'settings.json'), path.join('.claude', 'settings.local.json')];
const settingsFiles = [...ruleFiles, '.mcp.json'];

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

function allowRulesIn(file: string): string[] {
  try {
    const allow = (parseJson(fs.readFileSync(file, 'utf8')) as { permissions?: { allow?: unknown } }).permissions?.allow;
    return Array.isArray(allow) ? allow.filter((rule) => typeof rule === 'string') : [];
  } catch {
    return [];
  }
}

export function openFolderTrust(options: { db: DatabaseSync; configFile: string; now?: () => number }): FolderTrust {
  const select = options.db.prepare('SELECT project FROM trusted_projects WHERE project = ?');
  const upsert = options.db.prepare('INSERT INTO trusted_projects (project, trusted_at) VALUES (?, ?) ON CONFLICT (project) DO NOTHING');
  let claude = new Set<string>();
  const forNow = new Set<string>();
  const trusted = (project: string): boolean => forNow.has(keyOf(project)) || select.get(keyOf(project)) !== undefined;
  return {
    needsAsk(folder, project) {
      if (!settingsFiles.some((file) => fs.existsSync(path.join(folder, file)))) return false;
      claude = trustedByClaude(options.configFile, claude);
      if (claude.has(keyOf(folder)) || claude.has(keyOf(project))) return false;
      return !trusted(project);
    },
    allowRules(folder) {
      const rules = ruleFiles.flatMap((file) => allowRulesIn(path.join(folder, file)));
      const project = projectOf(folder);
      if (rules.length === 0 || !trusted(project)) return [];
      claude = trustedByClaude(options.configFile, claude);
      return claude.has(keyOf(folder)) || claude.has(keyOf(project)) ? [] : [...new Set(rules)];
    },
    trust(project, kept = true) {
      if (kept) upsert.run(keyOf(project), (options.now ?? Date.now)());
      else forNow.add(keyOf(project));
    },
  };
}
