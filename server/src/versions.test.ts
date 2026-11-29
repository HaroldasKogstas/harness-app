import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';
import { checkVersions, versionUrls } from './versions.ts';

const day = 24 * 60 * 60 * 1000;

function registry(sdk: string, electron: string, node: string) {
  const asked: string[] = [];
  const answers: Record<string, unknown> = {
    [versionUrls.sdk]: { name: '@anthropic-ai/claude-agent-sdk', version: sdk },
    [versionUrls.electron]: { name: 'electron', version: electron },
    [versionUrls.node]: [{ version: 'v27.1.0' }, { version: `v${node}` }, { version: 'v26.0.0' }],
  };
  return { asked, fetchJson: async (url: string) => (asked.push(url), answers[url]) };
}

test('the daily check keeps its time and the versions, reports each new version one time with its changelog, and asks again only after a day', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE version_checks (name TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const events: unknown[] = [];
  let now = Date.UTC(2026, 10, 8, 9);
  let answers = registry('0.3.312', '44.7.0', '26.13.0');
  const run = () => checkVersions({ db, fetchJson: answers.fetchJson, emit: (event) => events.push(event), now: () => now });

  await run().check();
  expect(answers.asked).toEqual([versionUrls.sdk, versionUrls.electron, versionUrls.node]);
  expect(events).toEqual([]);

  answers = registry('0.3.320', '44.7.0', '26.14.0');
  now += day / 2;
  await run().check();
  expect(answers.asked).toEqual([]);

  now += day;
  await run().check();
  expect(events).toEqual([
    { kind: 'version', product: 'Agent SDK', version: '0.3.320', url: 'https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md' },
    { kind: 'version', product: 'Node', version: '26.14.0', url: 'https://github.com/nodejs/node/blob/main/doc/changelogs/CHANGELOG_V26.md#26.14.0' },
  ]);

  now += day;
  await run().check();
  expect(events).toHaveLength(2);
  expect(db.prepare('SELECT name, value FROM version_checks ORDER BY name').all()).toEqual([
    { name: 'checked_at', value: String(now) },
    { name: 'reported:Agent SDK', value: '0.3.320' },
    { name: 'reported:Electron', value: '44.7.0' },
    { name: 'reported:Node', value: '26.14.0' },
  ]);
});

test('a failed check keeps the last time, so the next pass asks again', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE version_checks (name TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const logged: string[] = [];
  const check = checkVersions({ db, fetchJson: async () => Promise.reject(new Error('offline')), emit: () => {}, log: (event) => logged.push(event) });
  await check.check();
  check.stop();
  expect(logged).toEqual(['version-check-failed']);
  expect(db.prepare('SELECT COUNT(*) AS n FROM version_checks').get()).toEqual({ n: 0 });
});
