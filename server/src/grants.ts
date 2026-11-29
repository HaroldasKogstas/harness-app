import type { DatabaseSync } from 'node:sqlite';
import type { PermissionUpdate } from '@anthropic-ai/claude-agent-sdk/core';

export type Grants = {
  add(sessionId: string, rules: readonly PermissionUpdate[]): void;
  of(sessionId: string): PermissionUpdate[];
};

export function createGrants(db: DatabaseSync): Grants {
  const insert = db.prepare('INSERT INTO session_grants (session_id, rule) VALUES (?, ?) ON CONFLICT DO NOTHING');
  const select = db.prepare('SELECT rule FROM session_grants WHERE session_id = ? ORDER BY rowid');
  return {
    add(sessionId, rules) {
      for (const rule of rules) insert.run(sessionId, JSON.stringify(rule));
    },
    of: (sessionId) => select.all(sessionId).map((row) => JSON.parse(String(row.rule)) as PermissionUpdate),
  };
}

export function allowedToolsOf(updates: readonly PermissionUpdate[]): string[] {
  return updates.flatMap((update) =>
    update.type === 'addRules' && update.behavior === 'allow' ? update.rules.map((rule) => (rule.ruleContent === undefined || rule.ruleContent === '' ? rule.toolName : `${rule.toolName}(${rule.ruleContent})`)) : [],
  );
}
