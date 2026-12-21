import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from 'vitest';
import { extensionSettingAccess, extensionSettingPicks } from '@harness/protocol/remote-access';

const root = path.join(import.meta.dirname, '..', 'extensions');

test('each settings key of each built-in Extension has a row for a change from a remote window, and each row names a key that exists', async () => {
  const keys: string[] = [];
  for (const name of fs.readdirSync(root).filter((entry) => fs.existsSync(path.join(root, entry, 'shared.ts')))) {
    const { shared } = (await import(pathToFileURL(path.join(root, name, 'shared.ts')).href)) as { shared: { settings?: Record<string, unknown> } };
    for (const key of Object.keys(shared.settings ?? {})) keys.push(`${name}.${key}`);
  }
  const rows = Object.entries(extensionSettingAccess).flatMap(([name, table]) => Object.keys(table).map((key) => `${name}.${key}`));
  const picks = Object.entries(extensionSettingPicks).flatMap(([name, list]) => list.map((key) => `${name}.${key}`));
  expect(keys.length).toBeGreaterThan(0);
  expect(keys.filter((key) => !rows.includes(key))).toEqual([]);
  expect(rows.filter((row) => !keys.includes(row))).toEqual([]);
  expect(picks.filter((pick) => !rows.includes(pick))).toEqual([]);
});
