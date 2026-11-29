export const tables = [
  'CREATE TABLE ext_git_repos (repo TEXT PRIMARY KEY, path TEXT NOT NULL, common TEXT, position INTEGER NOT NULL DEFAULT 0, open INTEGER NOT NULL DEFAULT 1, closed_at INTEGER, name TEXT, color TEXT, workspace TEXT, view TEXT, used_at INTEGER)',
  'CREATE TABLE ext_git_commons (common TEXT PRIMARY KEY, state TEXT)',
  'CREATE TABLE ext_git_state (name TEXT PRIMARY KEY, value TEXT)',
  'CREATE TABLE ext_git_searches (repo TEXT NOT NULL, kind TEXT NOT NULL, query TEXT NOT NULL, used_at INTEGER NOT NULL, PRIMARY KEY (repo, kind, query))',
  'CREATE TABLE ext_git_messages (common TEXT NOT NULL, message TEXT NOT NULL, used_at INTEGER NOT NULL, PRIMARY KEY (common, message))',
  "CREATE TABLE ext_git_drafts (repo TEXT PRIMARY KEY, subject TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', amend INTEGER NOT NULL DEFAULT 0)",
  'CREATE TABLE ext_git_commands (id TEXT PRIMARY KEY, common TEXT, position INTEGER NOT NULL, record TEXT NOT NULL)',
  'CREATE TABLE ext_git_workspaces (name TEXT PRIMARY KEY, position INTEGER NOT NULL, repos TEXT NOT NULL, active TEXT)',
  'CREATE TABLE ext_git_shared_commands (common TEXT NOT NULL, hash TEXT NOT NULL, allowed_at INTEGER NOT NULL, PRIMARY KEY (common, hash))',
];
