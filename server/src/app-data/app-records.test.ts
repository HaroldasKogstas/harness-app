import fs from 'node:fs';
import type { NewHarnessEvent } from '../harness-events.ts';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openAppRecords, type AppRecords } from './app-records.ts';

const id = (n: number): string => `a99da7a0-0000-4000-8000-${String(n).padStart(12, '0')}`;
const t = (n: number): number => Date.UTC(2026, 9, 20, 12, 0, n);

let tmp: string;
let env: { LOCALAPPDATA: string; APPDATA: string };
let events: Array<NewHarnessEvent>;
const opened: AppRecords[] = [];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-app-records-'));
  env = { LOCALAPPDATA: path.join(tmp, 'Local'), APPDATA: path.join(tmp, 'Roaming') };
  events = [];
});

afterEach(async () => {
  for (const records of opened.splice(0)) await records.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

const store = (): string => path.join(env.LOCALAPPDATA, 'Claude-Data', 'claude_test', 'claude-code-sessions');
const org = (account = 'account-1', organization = 'org-1'): string => path.join(store(), account, organization);

function writeRecord(record: string, fields: Record<string, unknown>, folder = org()): string {
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `${record}.json`);
  fs.writeFileSync(file, JSON.stringify(fields));
  return file;
}

async function open(): Promise<AppRecords> {
  const records = openAppRecords({ env, events: { emit: (event) => events.push(event) } });
  opened.push(records);
  await records.ready;
  return records;
}

test('the reader reads the records of every account and org folder, keys them by cliSessionId, and gives only the fields of the spec', async () => {
  writeRecord('local_aaaa0001', {
    sessionId: 'local_aaaa0001',
    cliSessionId: id(1),
    title: 'Name from the app',
    titleSource: 'user',
    isArchived: true,
    lastActivityAt: t(9),
    lastFocusedAt: t(1),
    lastTurnEdgeAt: t(2),
    newKeyOfTheApp: { nested: [1, 2] },
  });
  writeRecord('local_bbbb0001', { cliSessionId: id(2), lastFocusedAt: t(3) }, org('account-2', 'org-2'));
  fs.writeFileSync(path.join(org(), 'deleted_cccc0001'), JSON.stringify({ cliSessionId: id(3), lastFocusedAt: t(4) }));
  fs.writeFileSync(path.join(org(), 'scheduled-tasks.json'), JSON.stringify({ cliSessionId: id(4) }));

  const records = await open();

  expect(records.facts(id(1))).toEqual({ lastFocusedAt: t(1), lastTurnEdgeAt: t(2), link: null, priorCliSessionIds: [], rewindEdges: [] });
  expect(records.facts(id(2))).toEqual({ lastFocusedAt: t(3), lastTurnEdgeAt: null, link: null, priorCliSessionIds: [], rewindEdges: [] });
  expect(records.facts(id(3))).toBeNull();
  expect(records.facts(id(4))).toBeNull();
  expect(events).toEqual([]);
});

test('the app links name transcripts: forkedFromSessionId and spawnedFrom map each local_ record ID through the cliSessionId of that record', async () => {
  writeRecord('local_source', { cliSessionId: id(1) });
  writeRecord('local_fork', { cliSessionId: id(2), forkedFromSessionId: 'local_source' });
  writeRecord('local_child', { cliSessionId: id(3), spawnedFrom: { sessionId: 'local_source', taskId: 'task_1', title: 'A side task', sideSession: true, name: 'side' } });
  writeRecord('local_orphan', { cliSessionId: id(4), forkedFromSessionId: 'local_gone' }, org('account-2', 'org-2'));

  const records = await open();

  expect(records.facts(id(1))?.link).toBeNull();
  expect(records.facts(id(2))?.link).toEqual({ kind: 'fork', source: id(1), forkPoint: null });
  expect(records.facts(id(3))?.link).toEqual({ kind: 'child', parent: id(1) });
  expect(records.facts(id(4))?.link).toBeNull();
});

const forkFacts = {
  lastFocusedAt: t(1),
  lastTurnEdgeAt: t(2),
  link: { kind: 'fork', source: id(1), forkPoint: null },
  priorCliSessionIds: [id(8)],
  rewindEdges: [{ parent: id(8), child: id(2), forkPoint: 'u5' }],
};
const childFacts = { lastFocusedAt: t(3), lastTurnEdgeAt: t(4), link: { kind: 'child', parent: id(1) }, priorCliSessionIds: [], rewindEdges: [] };

function writeGoodRecords(): void {
  writeRecord('local_source', { cliSessionId: id(1) });
  writeRecord('local_fork', {
    cliSessionId: id(2),
    lastFocusedAt: t(1),
    lastTurnEdgeAt: t(2),
    forkedFromSessionId: 'local_source',
    priorCliSessionIds: [id(8)],
    rewindEdges: [{ id: 'edge-1', parent: id(8), child: id(2), forkPoint: 'u5', at: t(0), cwd: 'C:\\work\\demo' }],
  });
  writeRecord('local_child', { cliSessionId: id(3), lastFocusedAt: t(3), lastTurnEdgeAt: t(4), spawnedFrom: { sessionId: 'local_source' } });
}

test.each([
  ['lastFocusedAt', '2026-10-20T12:00:00.000Z', { lastFocusedAt: null }, { lastFocusedAt: null }],
  ['lastFocusedAt', 1792900000, { lastFocusedAt: null }, { lastFocusedAt: null }],
  ['lastTurnEdgeAt', true, { lastTurnEdgeAt: null }, { lastTurnEdgeAt: null }],
  ['forkedFromSessionId', id(1), { link: null }, {}],
  ['spawnedFrom', 'local_source', {}, { link: null }],
  ['priorCliSessionIds', id(8), { priorCliSessionIds: [] }, {}],
  ['rewindEdges', [{ parent: id(8), child: id(2) }], { rewindEdges: [] }, {}],
])('a new format of %s in one record turns that field off in every record, with one format notice', async (field, value, forkOff, childOff) => {
  writeGoodRecords();
  writeRecord('local_changed', { cliSessionId: id(4), [field]: value });

  const records = await open();

  expect(records.facts(id(2))).toEqual({ ...forkFacts, ...forkOff });
  expect(records.facts(id(3))).toEqual({ ...childFacts, ...childOff });
  expect(events).toEqual([{ kind: 'format-changed', format: 'app-record', detail: field }]);
});

test('a new format of cliSessionId, the key, turns off every record, with one format notice', async () => {
  writeGoodRecords();
  writeRecord('local_changed', { cliSessionId: 42, lastFocusedAt: t(5) });

  const records = await open();

  expect([records.facts(id(1)), records.facts(id(2)), records.facts(id(3))]).toEqual([null, null, null]);
  expect(events).toEqual([{ kind: 'format-changed', format: 'app-record', detail: 'cliSessionId' }]);
});

test('two fields with a new format give one format notice that names both, and null is the same as no key', async () => {
  writeGoodRecords();
  writeRecord('local_nulls', { cliSessionId: id(5), lastFocusedAt: null, lastTurnEdgeAt: null, forkedFromSessionId: null, spawnedFrom: null, priorCliSessionIds: null, rewindEdges: null });
  writeRecord('local_changed', { cliSessionId: id(4), lastTurnEdgeAt: 'now', spawnedFrom: { sessionId: 7 } });

  const records = await open();

  expect(records.facts(id(5))).toEqual({ lastFocusedAt: null, lastTurnEdgeAt: null, link: null, priorCliSessionIds: [], rewindEdges: [] });
  expect(records.facts(id(2))).toEqual({ ...forkFacts, lastTurnEdgeAt: null });
  expect(events).toEqual([{ kind: 'format-changed', format: 'app-record', detail: 'lastTurnEdgeAt, spawnedFrom' }]);
});

function watchChanges(records: AppRecords): string[][] {
  const changes: string[][] = [];
  records.subscribe((sessionIds) => changes.push([...sessionIds].sort()));
  return changes;
}

test('a new lastFocusedAt, a new lastTurnEdgeAt, a new record, and a removed record reach the subscribers with no restart, and a change of other keys sends nothing', async () => {
  const first = writeRecord('local_first', { cliSessionId: id(1), lastFocusedAt: t(1), title: 'Old name' });
  const records = await open();
  const changes = watchChanges(records);

  fs.writeFileSync(first, JSON.stringify({ cliSessionId: id(1), lastFocusedAt: t(1), title: 'New name in the app', lastActivityAt: t(30) }));
  const second = writeRecord('local_second', { cliSessionId: id(2), lastTurnEdgeAt: t(2) });
  await vi.waitFor(() => expect(changes).toEqual([[id(2)]]));

  fs.writeFileSync(first, JSON.stringify({ cliSessionId: id(1), lastFocusedAt: t(10) }));
  await vi.waitFor(() => expect(records.facts(id(1))?.lastFocusedAt).toBe(t(10)));
  fs.writeFileSync(second, JSON.stringify({ cliSessionId: id(2), lastTurnEdgeAt: t(20) }));
  await vi.waitFor(() => expect(records.facts(id(2))?.lastTurnEdgeAt).toBe(t(20)));
  fs.rmSync(second);
  await vi.waitFor(() => expect(records.facts(id(2))).toBeNull());

  expect(changes).toEqual([[id(2)], [id(1)], [id(2)], [id(2)]]);
  expect(events).toEqual([]);
});

test('a Fork follows an app rewind of its source, because the link maps through the cliSessionId that the source record has now', async () => {
  const source = writeRecord('local_source', { cliSessionId: id(1) });
  writeRecord('local_fork', { cliSessionId: id(2), forkedFromSessionId: 'local_source' });
  const records = await open();
  const changes = watchChanges(records);

  fs.writeFileSync(source, JSON.stringify({ cliSessionId: id(3), priorCliSessionIds: [id(1)] }));

  await vi.waitFor(() => expect(records.facts(id(2))?.link).toEqual({ kind: 'fork', source: id(3), forkPoint: null }));
  expect(changes).toEqual([[id(1), id(2), id(3)]]);
});

test('a field that turned off gives no second notice while it stays off, and a new format of another field gives its own notice', async () => {
  writeGoodRecords();
  const changed = writeRecord('local_changed', { cliSessionId: id(4), lastFocusedAt: 'yesterday' });
  const records = await open();

  fs.writeFileSync(changed, JSON.stringify({ cliSessionId: id(4), lastFocusedAt: 'today' }));
  writeRecord('local_more', { cliSessionId: id(5), lastFocusedAt: t(9), rewindEdges: {} });
  await vi.waitFor(() => expect(events).toHaveLength(2));

  expect(events).toEqual([
    { kind: 'format-changed', format: 'app-record', detail: 'lastFocusedAt' },
    { kind: 'format-changed', format: 'app-record', detail: 'rewindEdges' },
  ]);
  expect(records.facts(id(2))).toEqual({ ...forkFacts, lastFocusedAt: null, rewindEdges: [] });
});

test('a missing app folder turns off only the app signals: no facts, no notice, and the reader finds the folder when it comes', async () => {
  const records = openAppRecords({ env, events: { emit: (event) => events.push(event) }, statPassMs: 50 });
  opened.push(records);
  await records.ready;
  expect(records.facts(id(1))).toBeNull();

  writeRecord('local_first', { cliSessionId: id(1), lastFocusedAt: t(1) });

  await vi.waitFor(() => expect(records.facts(id(1))?.lastFocusedAt).toBe(t(1)));
  expect(events).toEqual([]);
});

test('when the store moves while the Harness runs, a .user-data-left file sends the reader to the next place', async () => {
  writeRecord('local_first', { cliSessionId: id(1), lastFocusedAt: t(1) });
  const records = openAppRecords({ env, events: { emit: (event) => events.push(event) }, statPassMs: 50 });
  opened.push(records);
  await records.ready;
  const moved = path.join(env.APPDATA, 'Claude', 'claude-code-sessions', 'account-1', 'org-1');
  writeRecord('local_first', { cliSessionId: id(1), lastFocusedAt: t(2) }, moved);

  fs.writeFileSync(path.join(env.LOCALAPPDATA, 'Claude-Data', 'claude_test', '.user-data-left.claude_test'), '');

  await vi.waitFor(() => expect(records.facts(id(1))?.lastFocusedAt).toBe(t(2)));
});

test('a record that the Claude app rewound gives its older transcript IDs and its rewind edges', async () => {
  writeRecord('local_rewound', {
    cliSessionId: id(3),
    priorCliSessionIds: [id(1), id(2)],
    rewindEdges: [
      { id: 'edge-1', parent: id(1), child: id(2), forkPoint: 'u4', at: t(1), cwd: 'C:\\work\\demo' },
      { id: 'edge-2', parent: id(2), child: id(3), forkPoint: 'u7', at: t(2), cwd: 'C:\\work\\demo' },
    ],
  });

  const records = await open();

  expect(records.facts(id(3))?.priorCliSessionIds).toEqual([id(1), id(2)]);
  expect(records.facts(id(3))?.rewindEdges).toEqual([
    { parent: id(1), child: id(2), forkPoint: 'u4' },
    { parent: id(2), child: id(3), forkPoint: 'u7' },
  ]);
});

test('an older transcript of an app rewind names the transcript of its Session, and a new rewind reaches the subscribers for each transcript of the chain', async () => {
  const file = writeRecord('local_rewound', { cliSessionId: id(2), priorCliSessionIds: [id(1)] });
  const records = await open();
  expect([records.newestOf(id(1)), records.newestOf(id(2))]).toEqual([id(2), null]);
  const changes = watchChanges(records);

  fs.writeFileSync(file, JSON.stringify({ cliSessionId: id(3), priorCliSessionIds: [id(1), id(2)] }));

  await vi.waitFor(() => expect(records.newestOf(id(2))).toBe(id(3)));
  expect(records.newestOf(id(1))).toBe(id(3));
  expect(changes).toEqual([[id(1), id(2), id(3)]]);
});
