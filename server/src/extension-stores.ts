import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { ExtensionStore } from '@harness/extension-api';

export type ExtensionStores = { migrate(extension: string, steps: readonly string[]): void; store(extension: string): ExtensionStore };

export const tablePrefix = (extension: string): string => `ext_${extension.replace(/-/g, '_')}_`;

function names(step: string): string[] | null {
  const table = /^\s*CREATE TABLE (\w+) \(/i.exec(step);
  if (table !== null) return [table[1] as string];
  const index = /^\s*CREATE (?:UNIQUE )?INDEX (\w+) ON (\w+) \(/i.exec(step);
  if (index !== null) return [index[1] as string, index[2] as string];
  const column = /^\s*ALTER TABLE (\w+) ADD COLUMN /i.exec(step);
  return column === null ? null : [column[1] as string];
}

export function checkStep(extension: string, step: string): void {
  const found = names(step);
  if (found === null || step.replace(/;\s*$/, '').includes(';')) throw new Error(`A table step only adds: CREATE TABLE, CREATE INDEX, or ALTER TABLE ... ADD COLUMN, one for each step: ${step}`);
  const prefix = tablePrefix(extension);
  const foreign = found.find((name) => !name.toLowerCase().startsWith(prefix));
  if (foreign !== undefined) throw new Error(`The name ${foreign} does not start with ${prefix}.`);
}

export function openExtensionStores(db: DatabaseSync, beforeMigration: () => void = () => {}): ExtensionStores {
  return {
    migrate(extension, steps) {
      for (const step of steps) checkStep(extension, step);
      const done = Number(db.prepare('SELECT number FROM extension_migrations WHERE extension = ?').get(extension)?.number ?? 0);
      if (steps.length <= done) return;
      beforeMigration();
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const step of steps.slice(done)) db.exec(step);
        db.prepare('INSERT INTO extension_migrations (extension, number) VALUES (?, ?) ON CONFLICT (extension) DO UPDATE SET number = excluded.number').run(extension, steps.length);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    store: () => ({
      run: async (sql, params = []) => {
        db.prepare(sql).run(...(params as SQLInputValue[]));
      },
      all: async <T>(sql: string, params: readonly unknown[] = []) => db.prepare(sql).all(...(params as SQLInputValue[])) as T[],
    }),
  };
}
