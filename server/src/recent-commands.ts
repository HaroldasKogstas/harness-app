import type { DatabaseSync } from 'node:sqlite';
import { keyOf } from './trust.ts';

export type RecentCommands = {
  list(project: string): string[];
  add(project: string, command: string): void;
  remove(project: string, command: string): void;
};

export const recentCommandsKept = 10;

export function openRecentCommands(db: DatabaseSync, now: () => number = Date.now): RecentCommands {
  const select = db.prepare('SELECT command FROM recent_commands WHERE project = ? ORDER BY ran_at DESC LIMIT ?');
  const upsert = db.prepare('INSERT INTO recent_commands (project, command, ran_at) VALUES (?, ?, ?) ON CONFLICT (project, command) DO UPDATE SET ran_at = excluded.ran_at');
  const prune = db.prepare('DELETE FROM recent_commands WHERE project = ? AND command NOT IN (SELECT command FROM recent_commands WHERE project = ? ORDER BY ran_at DESC LIMIT ?)');
  const remove = db.prepare('DELETE FROM recent_commands WHERE project = ? AND command = ?');
  let last = 0;
  return {
    list: (project) => select.all(keyOf(project), recentCommandsKept).map((row) => String(row.command)),
    add(project, command) {
      const clean = command.trim();
      if (clean === '') return;
      last = Math.max(now(), last + 1);
      upsert.run(keyOf(project), clean, last);
      prune.run(keyOf(project), keyOf(project), recentCommandsKept);
    },
    remove: (project, command) => void remove.run(keyOf(project), command),
  };
}
