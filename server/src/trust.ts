import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

export type FolderTrust = {
  needsAsk(folder: string, project: string): boolean;
  trust(project: string): void;
};

const settingsFiles = [path.join('.claude', 'settings.json'), path.join('.claude', 'settings.local.json'), '.mcp.json'];

export const keyOf = (folder: string): string => path.resolve(folder).split(path.sep).join('/').replace(/\/+$/, '').toLowerCase();

export function claudeConfigFile(claudeFolder: string, defaultClaudeFolder: string): string {
  return keyOf(claudeFolder) === keyOf(defaultClaudeFolder) ? path.join(path.dirname(defaultClaudeFolder), '.claude.json') : path.join(claudeFolder, '.claude.json');
}

function trustedByClaude(configFile: string): Set<string> {
  try {
    const projects = (JSON.parse(fs.readFileSync(configFile, 'utf8')) as { projects?: Record<string, { hasTrustDialogAccepted?: unknown }> }).projects ?? {};
    return new Set(Object.entries(projects).flatMap(([folder, entry]) => (entry?.hasTrustDialogAccepted === true ? [keyOf(folder)] : [])));
  } catch {
    return new Set();
  }
}

export function openFolderTrust(options: { db: DatabaseSync; configFile: string; now?: () => number }): FolderTrust {
  const select = options.db.prepare('SELECT project FROM trusted_projects WHERE project = ?');
  const upsert = options.db.prepare('INSERT INTO trusted_projects (project, trusted_at) VALUES (?, ?) ON CONFLICT (project) DO NOTHING');
  return {
    needsAsk(folder, project) {
      if (!settingsFiles.some((file) => fs.existsSync(path.join(folder, file)))) return false;
      const claude = trustedByClaude(options.configFile);
      if (claude.has(keyOf(folder)) || claude.has(keyOf(project))) return false;
      return select.get(keyOf(project)) === undefined;
    },
    trust(project) {
      upsert.run(keyOf(project), (options.now ?? Date.now)());
    },
  };
}
