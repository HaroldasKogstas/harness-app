import path from 'node:path';
import { expect, test, vi } from 'vitest';
import { defineServer, defineShared, z, type CoreServices, type ServerOptions, type TranscriptEvent } from '@harness/extension-api';
import { rereadMs, startExtensions, startMs, type ExtensionHost, type ExtensionResult, type ServerExtensionEntry } from './extensions.ts';
import { DatabaseSync } from 'node:sqlite';
import { openExtensionStores } from './extension-stores.ts';
import { migrations } from './migrations.ts';
import { deleteSessionRows, moveSessionRows, sessionTables } from './side-store.ts';
import { callEach } from './listeners.ts';
import { readSession } from './transcript/reader.ts';
import { noSeen } from '../../test/helpers/no-seen.ts';

const sample = { name: 'sample', load: () => import('../../test/extensions/sample/server.ts') };
const broken = { name: 'broken', load: () => import('../../test/extensions/broken/server.ts') };
const core: CoreServices = {
  transcripts: { readSession, subscribe: () => () => {} },
  sessions: { list: () => [], get: () => undefined, links: (sessionId) => ({ link: null, forks: [], children: [], chain: [sessionId], newest: sessionId }), subscribe: () => () => {} },
  registry: { processes: () => [], subscribe: () => () => {} },
  harnessEvents: { list: () => [], subscribe: () => () => {} },
  states: { state: () => ({ state: 'idle', needs: null, tasks: false, busy: false, turnEnd: null }), all: () => ({}), subscribe: () => () => {} },
  usage: { totals: async () => ({ input: 0, output: 0, cached: 0, total: 0, cost: 0, noPrice: [], workMs: 0, linesAdded: 0, linesRemoved: 0, words: { you: { words: 0, chars: 0 }, claude: { words: 0, chars: 0 } } }), sums: async () => ({ buckets: [], projects: [], sessions: [], noPrice: [] }), wordSums: async () => ({ buckets: [] }), stats: async () => ({ heatmap: [], streaks: { current: 0, longest: 0, activeDays: 0 }, sessionsByOrigin: {}, promptsByOrigin: {}, workMs: 0, peakHour: null, linesByProject: [], models: [], favoriteModel: null, efforts: [], fastShare: 0, cacheShare: 0, averageContext: 0, tools: [], subagents: 0, webSearches: 0, webFetches: 0, compactions: { manual: 0, auto: 0 }, apiErrors: [], limitHits: 0, records: { biggestDay: null, longestSession: null, costliestSession: null }, limitHistory: [] }), heatmap: async () => [], ranks: async () => ({ models: [], projects: [] }), partialBefore: async () => null, progress: async () => ({ filling: false, done: 0, total: 0 }), subscribe: () => () => {} },
  limits: { latest: async () => [], subscribe: () => () => {}, failedAt: async () => null, subscribeRun: () => () => {}, hits: async () => [], subscribeHits: () => () => {} },
  ...noSeen, pageStates: { get: async () => null, set: async () => {} },
  git: { facts: async () => null, watch: () => () => {}, diff: async () => null },
  context: { get: async () => null, detail: async () => null, subscribe: () => () => {} },
  place: { of: async () => ({ extraFolders: [], engine: null }), subscribe: () => () => {} },
  mcp: { status: async () => null, reconnect: async () => {}, toggle: async () => {}, subscribe: () => () => {} },
  tasks: { list: async () => null, stop: async () => {}, output: async () => '', subscribe: () => () => {} },
};

const liarShared = defineShared({
  data: { size: { scope: 'all', schema: z.number() } },
  actions: { name: { input: z.object({}), output: z.string() } },
});

const liar: ServerExtensionEntry = {
  name: 'liar',
  load: async () => ({
    default: defineServer(liarShared, () => ({
      data: { size: () => 'big' as unknown as number },
      actions: { name: () => 42 as unknown as string },
    })),
  }),
};

const thrower: ServerExtensionEntry = {
  name: 'thrower',
  load: async () => ({
    default: defineServer(liarShared, () => ({
      data: {
        size: () => {
          throw new Error('No size today.');
        },
      },
      actions: {
        name: async () => {
          throw new Error('No name today.');
        },
      },
    })),
  }),
};

function start(options: { off?: string[]; extra?: ServerExtensionEntry[] } = {}): ExtensionHost {
  return startExtensions([sample, broken, ...(options.extra ?? [])], { isOn: (name) => !(options.off ?? []).includes(name), core });
}

function watchAll(host: ExtensionHost, extension: string, data: string, sessionId?: string): ExtensionResult[] {
  const results: ExtensionResult[] = [];
  host.watch(extension, data, sessionId, (result) => results.push(result));
  return results;
}

function first(host: ExtensionHost, extension: string, data: string, sessionId?: string): Promise<ExtensionResult> {
  return new Promise((resolve) => host.watch(extension, data, sessionId, resolve));
}

test('the server half gives its named data for all Sessions and for one Session', async () => {
  const host = start();

  const count = watchAll(host, 'sample', 'count');
  const greeting = watchAll(host, 'sample', 'greeting', 'session-1');

  await expect.poll(() => count).toEqual([{ ok: true, value: 0 }]);
  await expect.poll(() => greeting).toEqual([{ ok: true, value: { text: 'Hello from Session session-1' } }]);
});

const keyedShared = defineShared({
  settings: { limit: z.number().int().positive().default(5) },
  data: { item: { scope: 'key', schema: z.object({ key: z.string(), limit: z.number() }) } },
  actions: { touch: { input: z.object({ key: z.string().optional() }), output: z.null() }, limit: { input: z.object({}), output: z.number() } },
});

function keyedEntry(seen: { settingChanges: number }): ServerExtensionEntry {
  return {
    name: 'keyed',
    load: async () => ({
      default: defineServer(keyedShared, (api) => {
        api.settings.subscribe(() => seen.settingChanges++);
        return {
          data: { item: (key) => ({ key, limit: api.settings.get('limit') }) },
          actions: {
            touch: ({ key }) => (api.changed('item', key), null),
            limit: () => api.settings.get('limit'),
          },
        };
      }),
    }),
  };
}

test('data for one key gives each key its own value, and a watch with no key gets an error', async () => {
  const host = startExtensions([keyedEntry({ settingChanges: 0 })], { isOn: () => true, core });
  const one = watchAll(host, 'keyed', 'item', 'repo-1');
  const two = watchAll(host, 'keyed', 'item', 'repo-2');
  await expect.poll(() => [one, two]).toEqual([[{ ok: true, value: { key: 'repo-1', limit: 5 } }], [{ ok: true, value: { key: 'repo-2', limit: 5 } }]]);
  expect(await first(host, 'keyed', 'item')).toEqual({ ok: false, error: 'The data item needs a key.' });
});

test('the server half reads its own settings with their defaults, a bad value reads as the default, and a change of its settings calls its listener', async () => {
  const listeners = new Set<() => void>();
  let values: Record<string, Record<string, unknown>> = { keyed: { limit: 9 } };
  const settings = { current: () => ({ extensionSettings: values }), subscribe: (listener: () => void) => (listeners.add(listener), () => listeners.delete(listener)) };
  const seen = { settingChanges: 0 };
  const host = startExtensions([keyedEntry(seen)], { isOn: () => true, core, settings });
  expect(await host.call('keyed', 'limit', {})).toEqual({ ok: true, value: 9 });

  values = { keyed: { limit: -1 } };
  for (const listener of listeners) listener();
  expect(await host.call('keyed', 'limit', {})).toEqual({ ok: true, value: 5 });
  values = { keyed: { limit: -1 }, other: { size: 2 } };
  for (const listener of listeners) listener();
  expect(seen.settingChanges).toBe(1);
});

test('an action that the UI half calls runs, and the watchers of the data that it changes get the new value', async () => {
  const host = start();
  const count = watchAll(host, 'sample', 'count');
  const other = watchAll(host, 'sample', 'greeting', 'session-1');
  await expect.poll(() => [count.length, other.length]).toEqual([1, 1]);

  expect(await host.call('sample', 'bump', { by: 2 })).toEqual({ ok: true, value: { count: 2 } });

  await expect.poll(() => count).toEqual([
    { ok: true, value: 0 },
    { ok: true, value: 2 },
  ]);
  expect(other).toHaveLength(1);
});

test('500 changes of one data in one tick start at most 2 reads of a watcher, and the watcher gets the newest value', async () => {
  let size = 0;
  let reads = 0;
  const burst: ServerExtensionEntry = {
    name: 'burst',
    load: async () => ({
      default: defineServer(liarShared, (api) => ({
        data: {
          size: async () => {
            reads++;
            await new Promise((resolve) => setTimeout(resolve, 5));
            return size;
          },
        },
        actions: {
          name: () => {
            for (let i = 0; i < 500; i++) {
              size++;
              api.changed('size');
            }
            return 'burst';
          },
        },
      })),
    }),
  };
  const host = start({ extra: [burst] });
  const results = watchAll(host, 'burst', 'size');
  await expect.poll(() => results.length).toBe(1);
  reads = 0;

  await host.call('burst', 'name', {});

  await expect.poll(() => results.at(-1)).toEqual({ ok: true, value: 500 });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(reads).toBeLessThanOrEqual(2);
  expect(results.at(-1)).toEqual({ ok: true, value: 500 });
});

test('a steady stream of changes reads a watcher at most once in each pause of 0.2 s, and the last read has the newest value', async () => {
  vi.useFakeTimers();
  try {
    let size = 0;
    let reads = 0;
    let change = (): void => {};
    const steady: ServerExtensionEntry = {
      name: 'steady',
      load: async () => ({
        default: defineServer(liarShared, (api) => {
          change = () => {
            size++;
            api.changed('size');
          };
          return { data: { size: () => (reads++, size) }, actions: { name: () => 'steady' } };
        }),
      }),
    };
    const host = start({ extra: [steady] });
    const results = watchAll(host, 'steady', 'size');
    await vi.advanceTimersByTimeAsync(10);
    expect(results).toEqual([{ ok: true, value: 0 }]);
    reads = 0;

    for (let tick = 0; tick < 50; tick++) {
      change();
      await vi.advanceTimersByTimeAsync(20);
    }
    await vi.advanceTimersByTimeAsync(rereadMs);

    expect(reads).toBeLessThanOrEqual(1000 / rereadMs + 1);
    expect(results.at(-1)).toEqual({ ok: true, value: 50 });
  } finally {
    vi.useRealTimers();
  }
});

test('a watcher on another PC gets at most one value in each second, the newest one, while a local watcher gets each', async () => {
  vi.useFakeTimers();
  try {
    let size = 0;
    let change = (): void => {};
    const busy: ServerExtensionEntry = {
      name: 'busy',
      load: async () => ({
        default: defineServer(liarShared, (api) => {
          change = () => {
            size++;
            api.changed('size');
          };
          return { data: { size: () => size }, actions: { name: () => 'busy' } };
        }),
      }),
    };
    const host = start({ extra: [busy] });
    const near = watchAll(host, 'busy', 'size');
    const far: ExtensionResult[] = [];
    host.watch('busy', 'size', undefined, (result) => void far.push(result), 1000);
    await vi.advanceTimersByTimeAsync(10);
    for (let step = 0; step < 30; step++) {
      change();
      await vi.advanceTimersByTimeAsync(100);
    }
    await vi.advanceTimersByTimeAsync(1000);
    expect(near.length).toBeGreaterThan(10);
    expect(far.length).toBeLessThanOrEqual(5);
    expect(far.at(-1)).toEqual({ ok: true, value: 30 });
  } finally {
    vi.useRealTimers();
  }
});

test('a change after a quiet time reads the watcher at once, with no wait', async () => {
  vi.useFakeTimers();
  try {
    let size = 0;
    let change = (): void => {};
    const quiet: ServerExtensionEntry = {
      name: 'quiet',
      load: async () => ({
        default: defineServer(liarShared, (api) => {
          change = () => {
            size++;
            api.changed('size');
          };
          return { data: { size: () => size }, actions: { name: () => 'quiet' } };
        }),
      }),
    };
    const host = start({ extra: [quiet] });
    const results = watchAll(host, 'quiet', 'size');
    await vi.advanceTimersByTimeAsync(10);
    await vi.advanceTimersByTimeAsync(rereadMs);

    change();
    await vi.advanceTimersByTimeAsync(1);

    expect(results.at(-1)).toEqual({ ok: true, value: 1 });
  } finally {
    vi.useRealTimers();
  }
});

test('a change that gives an equal value reads the data again but sends nothing to the watcher', async () => {
  vi.useFakeTimers();
  try {
    let reads = 0;
    let change = (): void => {};
    const same: ServerExtensionEntry = {
      name: 'same',
      load: async () => ({
        default: defineServer(liarShared, (api) => {
          change = () => api.changed('size');
          return { data: { size: () => (reads++, 7) }, actions: { name: () => 'same' } };
        }),
      }),
    };
    const host = start({ extra: [same] });
    const results = watchAll(host, 'same', 'size');
    await vi.advanceTimersByTimeAsync(10);

    for (let tick = 0; tick < 3; tick++) {
      change();
      await vi.advanceTimersByTimeAsync(rereadMs);
    }

    expect(reads).toBe(4);
    expect(results).toEqual([{ ok: true, value: 7 }]);
  } finally {
    vi.useRealTimers();
  }
});

test('a server half whose setup never ends gives a start error after 30 s to its watchers and calls, and the other Extensions keep working', async () => {
  vi.useFakeTimers();
  try {
    const stuck: ServerExtensionEntry = { name: 'stuck', load: async () => ({ default: defineServer(liarShared, () => new Promise<never>(() => {})) }) };
    const host = start({ extra: [stuck] });
    const results = watchAll(host, 'stuck', 'size');
    const call = host.call('stuck', 'name', {});
    await vi.advanceTimersByTimeAsync(startMs - 1);
    expect(results).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);

    const error = 'Its server half failed to start: its setup did not end in 30 s.';
    expect(results).toEqual([{ ok: false, error }]);
    expect(await call).toEqual({ ok: false, error });
    expect(await host.call('sample', 'bump', { by: 1 })).toEqual({ ok: true, value: { count: 1 } });
  } finally {
    vi.useRealTimers();
  }
});

test('the engine server checks the input, the output, and the data of an Extension against the schemas of its shared.ts', async () => {
  const host = start({ extra: [liar] });
  const size = watchAll(host, 'liar', 'size');

  expect(await host.call('sample', 'bump', { by: 'two' })).toEqual({
    ok: false,
    error: expect.stringMatching(/^The input of bump fails its schema: by: /),
  });
  expect(await host.call('liar', 'name', {})).toEqual({ ok: false, error: expect.stringMatching(/^The output of name fails its schema: /) });
  await expect.poll(() => size).toEqual([{ ok: false, error: expect.stringMatching(/^The data size fails its schema: /) }]);
  expect(await host.call('sample', 'bump', { by: 1 })).toEqual({ ok: true, value: { count: 1 } });
});

test.each([
  ['an action that throws', (host: ExtensionHost) => host.call('thrower', 'name', {}), 'The action name failed: No name today.'],
  ['a data read that throws', (host: ExtensionHost) => first(host, 'thrower', 'size'), 'The data size failed: No size today.'],
  ['an action that is not there', (host: ExtensionHost) => host.call('sample', 'toString', {}), 'It has no action toString.'],
  ['data that is not there', (host: ExtensionHost) => first(host, 'sample', 'constructor'), 'It has no data constructor.'],
  ['data for one Session with no Session ID', (host: ExtensionHost) => first(host, 'sample', 'greeting'), 'The data greeting needs a Session ID.'],
  ['an Extension that is not there', (host: ExtensionHost) => host.call('nope', 'bump', { by: 1 }), 'There is no Extension nope.'],
])('%s gives an error, and the engine server keeps working', async (_name, run, error) => {
  const host = start({ extra: [thrower] });

  expect(await run(host)).toEqual({ ok: false, error });
  expect(await host.call('sample', 'bump', { by: 1 })).toEqual({ ok: true, value: { count: 1 } });
});

test.each([
  ['EPERM', 'open', 'C:\\work\\demo\\notes.md', 'Windows refused the access to C:\\work\\demo\\notes.md.'],
  ['EBUSY', 'rename', 'C:\\work\\demo\\notes.md', 'Another program uses C:\\work\\demo\\notes.md.'],
  ['ENOENT', 'stat', 'C:\\work\\demo\\notes.md', 'There is no file or folder C:\\work\\demo\\notes.md.'],
  ['ENOENT', 'spawn gh', 'gh', 'raw text'],
])('an action that fails with %s at %s says it in plain words', async (code, syscall, place, words) => {
  const refused: ServerExtensionEntry = {
    name: 'refused',
    load: async () => ({
      default: defineServer(liarShared, () => ({
        data: { size: () => 1 },
        actions: {
          name: async () => {
            throw Object.assign(new Error('raw text'), { code, syscall, path: place });
          },
        },
      })),
    }),
  };

  expect(await start({ extra: [refused] }).call('refused', 'name', {})).toEqual({ ok: false, error: `The action name failed: ${words}` });
});

test('the server half of an Extension that is off never starts, and each call to it says that it is off', async () => {
  let setups = 0;
  const counted: ServerExtensionEntry = {
    name: 'counted',
    load: async () => {
      const definition = (await sample.load()).default;
      return { default: { ...definition, setup: (api: never) => (setups++, definition.setup(api)) } };
    },
  };
  const host = start({ off: ['counted'], extra: [counted] });

  expect(await host.call('counted', 'bump', { by: 1 })).toEqual({ ok: false, error: 'The Extension counted is off.' });
  expect(await first(host, 'counted', 'count')).toEqual({ ok: false, error: 'The Extension counted is off.' });
  expect(setups).toBe(0);
});

test('the server half gets the core services, such as the transcript reader', async () => {
  const fixture = path.join(import.meta.dirname, '..', '..', 'test', 'fixtures', 'transcripts', 'reader', 'compaction.jsonl');
  const readerShared = defineShared({ actions: { mainLine: { input: z.string(), output: z.array(z.string()) } } });
  const reader: ServerExtensionEntry = {
    name: 'reader',
    load: async () => ({
      default: defineServer(readerShared, (api) => ({
        data: {},
        actions: { mainLine: async (file) => [...(await api.core.transcripts.readSession(file)).mainLine] },
      })),
    }),
  };
  const host = start({ extra: [reader] });

  expect(await host.call('reader', 'mainLine', fixture)).toEqual({ ok: true, value: (await readSession(fixture)).mainLine });
});

test('a server half that fails at start gives its error to its own watchers, and the other Extensions keep working', async () => {
  const host = start();

  const state = watchAll(host, 'broken', 'state');
  const count = watchAll(host, 'sample', 'count');

  await expect.poll(() => state).toEqual([{ ok: false, error: 'Its server half failed to start: The broken sample fails at start.' }]);
  await expect.poll(() => count).toEqual([{ ok: true, value: 0 }]);
});

test('a listener of an Extension on a core service that throws or rejects stops nothing: the error goes to the watchers of that Extension, and the next listener gets the event', async () => {
  const listeners: Array<(event: TranscriptEvent) => unknown> = [];
  const withEvents: CoreServices = { ...core, transcripts: { readSession, subscribe: (listener) => (listeners.push(listener), () => {}) } };
  const listening: ServerExtensionEntry = {
    name: 'listening',
    load: async () => ({
      default: defineServer(liarShared, (api) => {
        api.core.transcripts.subscribe(async () => {
          throw new Error('The file is gone.');
        });
        api.core.transcripts.subscribe(() => {
          throw new Error('A broken listener.');
        });
        return { data: { size: () => 1 }, actions: { name: () => 'listening' } };
      }),
    }),
  };
  const host = startExtensions([listening], { isOn: () => true, core: withEvents, log: () => {} });
  const results = watchAll(host, 'listening', 'size');
  await expect.poll(() => results.length).toBe(1);
  const seen: string[] = [];
  withEvents.transcripts.subscribe(() => void seen.push('core'));

  for (const listener of listeners) callEach([listener], [{ type: 'gone', file: { path: 'C:\gone.jsonl', kind: 'transcript', projectFolder: 'C--work', sessionId: 's1' } }]);

  await vi.waitFor(() => expect(results).toHaveLength(3));
  expect(results.map((result) => (result.ok ? 'ok' : result.error)).sort()).toEqual(['A listener of the Extension failed: A broken listener.', 'A listener of the Extension failed: The file is gone.', 'ok']);
  expect(seen).toEqual(['core']);
});

test('after a listener error, the next read of the data sends the value again, also when the value did not change, so the Module leaves its error', async () => {
  const listeners: Array<(event: TranscriptEvent) => unknown> = [];
  const withEvents: CoreServices = { ...core, transcripts: { readSession, subscribe: (listener) => (listeners.push(listener), () => {}) } };
  const listening: ServerExtensionEntry = {
    name: 'listening',
    load: async () => ({
      default: defineServer(liarShared, (api) => {
        api.core.transcripts.subscribe((event) => {
          if (event.type === 'gone') throw new Error('The file is gone.');
          api.changed('size');
        });
        return { data: { size: () => 1 }, actions: { name: () => 'listening' } };
      }),
    }),
  };
  const host = startExtensions([listening], { isOn: () => true, core: withEvents, log: () => {} });
  const results = watchAll(host, 'listening', 'size');
  await expect.poll(() => results.length).toBe(1);
  const file = { path: 'C:\gone.jsonl', kind: 'transcript', projectFolder: 'C--work', sessionId: 's1' } as const;

  for (const listener of listeners) callEach([listener], [{ type: 'gone', file }]);
  for (const listener of listeners) callEach([listener], [{ type: 'lines', file, lines: [] } as unknown as TranscriptEvent]);

  await vi.waitFor(() => expect(results.map((result) => (result.ok ? result.value : result.error))).toEqual([1, 'A listener of the Extension failed: The file is gone.', 1]));
});

const tableShared = defineShared({ actions: { add: { input: z.object({ id: z.string() }), output: z.array(z.string()) } } });

const tableEntry = (name: string, tables: string[], more: Omit<ServerOptions, 'tables'> = {}): ServerExtensionEntry => ({
  name,
  load: async () => ({
    default: defineServer(
      tableShared,
      (api) => ({
        data: {},
        actions: {
          add: async ({ id }) => {
            await api.store.run('INSERT INTO ext_notes_rows (id) VALUES (?) ON CONFLICT (id) DO NOTHING', [id]);
            return (await api.store.all<{ id: string }>('SELECT id FROM ext_notes_rows ORDER BY id')).map((row) => row.id);
          },
        },
      }),
      { tables, ...more },
    ),
  }),
});

test('an Extension with tables gets them in the side store before its setup, and its store reads and writes them', async () => {
  const db = new DatabaseSync(':memory:');
  for (const migration of migrations) db.exec(migration.sql);
  const host = startExtensions([tableEntry('notes', ['CREATE TABLE ext_notes_rows (id TEXT PRIMARY KEY)'])], { isOn: () => true, core, stores: openExtensionStores(db) });

  await host.call('notes', 'add', { id: 'b' });
  expect(await host.call('notes', 'add', { id: 'a' })).toEqual({ ok: true, value: ['a', 'b'] });
});

test('an Extension names its tables with rows per Session, and an app rewind moves their rows with the core rows', async () => {
  const db = new DatabaseSync(':memory:');
  for (const migration of migrations) db.exec(migration.sql);
  const steps = ['CREATE TABLE ext_notes_rows (id TEXT PRIMARY KEY, session_id TEXT)'];
  const host = startExtensions([tableEntry('notes', steps, { sessionTables: [{ table: 'ext_notes_rows', column: 'session_id' }] })], { isOn: () => true, core, stores: openExtensionStores(db) });
  await host.call('notes', 'add', { id: 'a' });
  db.prepare("UPDATE ext_notes_rows SET session_id = 'S1'").run();

  expect(sessionTables).toContainEqual({ table: 'ext_notes_rows', column: 'session_id' });
  moveSessionRows(db, [{ from: 'S1', to: 'S2' }]);
  expect(db.prepare('SELECT session_id FROM ext_notes_rows').all().map((row) => row.session_id)).toEqual(['S2']);
});

test('with an Extension such as Diff review off, an app rewind moves its rows and a Delete cleanup removes them, and an Extension that was never on adds no failing table', async () => {
  const db = new DatabaseSync(':memory:');
  for (const migration of migrations) db.exec(migration.sql);
  const tables = ['CREATE TABLE ext_review_comments (session_id TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (session_id, id))'];
  openExtensionStores(db).migrate('review', tables);
  db.prepare("INSERT INTO ext_review_comments (session_id, id) VALUES ('S1', 'c1')").run();
  const review = tableEntry('review', tables, { sessionTables: [{ table: 'ext_review_comments', column: 'session_id' }] });
  const never = tableEntry('never', ['CREATE TABLE ext_never_rows (id TEXT PRIMARY KEY, session_id TEXT)'], { sessionTables: [{ table: 'ext_never_rows', column: 'session_id' }] });
  const host = startExtensions([review, never], { isOn: () => false, core, stores: openExtensionStores(db) });
  await host.call('review', 'add', { id: 'a' });
  await host.call('never', 'add', { id: 'a' });

  expect(sessionTables).toContainEqual({ table: 'ext_review_comments', column: 'session_id' });
  expect(sessionTables).toContainEqual({ table: 'ext_never_rows', column: 'session_id' });
  moveSessionRows(db, [{ from: 'S1', to: 'S2' }]);
  expect(db.prepare('SELECT session_id FROM ext_review_comments').all().map((row) => row.session_id)).toEqual(['S2']);
  deleteSessionRows(db, 'S2');
  expect(db.prepare('SELECT count(*) AS n FROM ext_review_comments').get()).toEqual({ n: 0 });
});

test('a session table with a bad name is skipped with a log, and the rewind of the other tables works', async () => {
  const db = new DatabaseSync(':memory:');
  for (const migration of migrations) db.exec(migration.sql);
  const log = vi.fn();
  const steps = ['CREATE TABLE ext_odd_rows (id TEXT PRIMARY KEY, session_id TEXT)'];
  const host = startExtensions([tableEntry('odd', steps, { sessionTables: [{ table: 'ext_odd_rows', column: 'session_id' }, { table: 'ext_odd_rows; DROP TABLE session_marks', column: 'session_id' }, { table: 'ext_odd_rows', column: 'no_such_column' }] })], { isOn: () => true, core, stores: openExtensionStores(db), log });
  await host.call('odd', 'add', { id: 'x' });
  db.prepare("INSERT INTO ext_odd_rows (id, session_id) VALUES ('a', 'S1')").run();
  db.prepare("INSERT INTO session_marks (session_id, pinned) VALUES ('S1', 1)").run();

  expect(log).toHaveBeenCalledWith('extension-session-table-skipped', expect.objectContaining({ extension: 'odd', table: 'ext_odd_rows; DROP TABLE session_marks' }));
  expect(sessionTables.some(({ table }) => table.includes('DROP'))).toBe(false);
  moveSessionRows(db, [{ from: 'S1', to: 'S2' }]);
  expect(db.prepare('SELECT session_id FROM ext_odd_rows').all().map((row) => row.session_id)).toEqual(['S2']);
  expect(db.prepare('SELECT session_id FROM session_marks').all().map((row) => row.session_id)).toEqual(['S2']);
});

test('an Extension that names a session table outside its own names does not start', async () => {
  const db = new DatabaseSync(':memory:');
  for (const migration of migrations) db.exec(migration.sql);
  const host = startExtensions([tableEntry('notes', ['CREATE TABLE ext_notes_rows (id TEXT PRIMARY KEY)'], { sessionTables: [{ table: 'session_marks', column: 'owner' }] })], { isOn: () => true, core, stores: openExtensionStores(db) });

  const result = await host.call('notes', 'add', { id: 'a' });
  expect(!result.ok && result.error).toContain('does not start with ext_notes_');
  expect(sessionTables.filter(({ table }) => table === 'session_marks')).toEqual([{ table: 'session_marks', column: 'session_id' }]);
});

test('an Extension whose table step changes a core table does not start, and its error says why', async () => {
  const db = new DatabaseSync(':memory:');
  for (const migration of migrations) db.exec(migration.sql);
  const host = startExtensions([tableEntry('notes', ['DROP TABLE marks'])], { isOn: () => true, core, stores: openExtensionStores(db) });

  const result = await host.call('notes', 'add', { id: 'a' });
  expect(result.ok).toBe(false);
  expect(!result.ok && result.error).toContain('only adds');
});
