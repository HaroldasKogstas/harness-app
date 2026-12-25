import type { ActionSpec, CoreServices, DataSpec, ExtensionStore, ServerApi, ServerDefinition, ServerHalf, Shared, z } from '@harness/extension-api';
import type { Log } from '@harness/protocol/log';
import { tablePrefix, type ExtensionStores } from './extension-stores.ts';
import { addSessionTables, type SessionTable } from './side-store.ts';
import { callEach } from './listeners.ts';

export type ServerExtensionEntry = { name: string; load(): Promise<unknown> };

export type ExtensionResult = { ok: true; value: unknown } | { ok: false; error: string };

export type ExtensionHost = {
  call(extension: string, action: string, input: unknown): Promise<ExtensionResult>;
  watch(extension: string, data: string, sessionId: string | undefined, listener: (result: ExtensionResult) => void, gapMs?: number): () => void;
  settingSchema?(extension: string, name: string): z.ZodType | undefined;
  ready?: Promise<unknown>;
};

export type ExtensionHostOptions = {
  isOn(name: string): boolean;
  core: CoreServices;
  stores?: ExtensionStores;
  settings?: { current(): { extensionSettings: Record<string, Record<string, unknown>> }; subscribe(listener: () => void): () => void };
  log?: Log;
};

type Started = { shared: Shared; half: ServerHalf } | { error: string };

type Watcher = { extension: string; data: string; sessionId: string | undefined; listener: (result: ExtensionResult) => void; reading: boolean; again: boolean; timer: NodeJS.Timeout | undefined; readAt: number; sent: string | undefined; gapMs: number };

export const rereadMs = 200;

export const startMs = 30_000;

const fileFaults: Record<string, string> = {
  EPERM: 'Windows refused the access to',
  EACCES: 'Windows refused the access to',
  EBUSY: 'Another program uses',
  ENOENT: 'There is no file or folder',
  ENOSPC: 'The disk has no space for',
};

function messageOf(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const { code, syscall, path: place } = error as NodeJS.ErrnoException;
  const fault = code === undefined || place === undefined || syscall?.startsWith('spawn') === true ? undefined : own(fileFaults, code);
  return fault === undefined ? error.message : `${fault} ${place}.`;
}

function own<T>(record: Record<string, T> | undefined, key: string): T | undefined {
  return record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined;
}

async function run<T>(fn: () => T | Promise<T>, what: string): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw new Error(`${what} failed: ${messageOf(error)}`);
  }
}

function checked(schema: z.ZodType, value: unknown, what: string): unknown {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  const issues = parsed.error.issues.map((issue) => (issue.path.length > 0 ? `${issue.path.join('.')}: ${issue.message}` : issue.message));
  throw new Error(`${what} fails its schema: ${issues.join('; ')}`);
}

function isDefinition(value: unknown): value is ServerDefinition {
  return typeof value === 'object' && value !== null && typeof (value as ServerDefinition).setup === 'function';
}

const noStore: ExtensionStore = {
  run: async () => {
    throw new Error('There is no side store.');
  },
  all: async () => {
    throw new Error('There is no side store.');
  },
};

type Subscribe<A extends unknown[]> = (listener: (...args: A) => void) => () => void;

function guardedCore(core: CoreServices, onError: (error: unknown) => void): CoreServices {
  const wrap =
    <A extends unknown[]>(subscribe: Subscribe<A>): Subscribe<A> =>
    (listener) =>
      subscribe((...args) => callEach([listener], args, onError));
  return {
    transcripts: { ...core.transcripts, subscribe: wrap(core.transcripts.subscribe) },
    changes: core.changes,
    sessions: { ...core.sessions, subscribe: wrap(core.sessions.subscribe) },
    registry: { ...core.registry, subscribe: wrap(core.registry.subscribe) },
    harnessEvents: { ...core.harnessEvents, subscribe: wrap(core.harnessEvents.subscribe) },
    states: { ...core.states, subscribe: wrap(core.states.subscribe) },
    liveEvents: { ...core.liveEvents, subscribe: wrap(core.liveEvents.subscribe) },
    output: { subscribe: wrap(core.output.subscribe) },
    elsewhere: core.elsewhere,
    claudeFolder: core.claudeFolder,
    builtInSounds: core.builtInSounds,
    away: { ...core.away, subscribe: wrap(core.away.subscribe) },
    marks: { ...core.marks, subscribe: wrap(core.marks.subscribe) },
    sessionFiles: core.sessionFiles,
    deletes: core.deletes,
    search: { ...core.search, subscribe: wrap(core.search.subscribe), onChange: wrap(core.search.onChange) },
    prompts: { ...core.prompts, subscribe: wrap(core.prompts.subscribe) },
    usage: { ...core.usage, subscribe: wrap(core.usage.subscribe) },
    limits: { ...core.limits, subscribe: wrap(core.limits.subscribe), subscribeRun: wrap(core.limits.subscribeRun), subscribeHits: wrap(core.limits.subscribeHits) },
    pageStates: core.pageStates,
    git: core.git,
    repos: { ...core.repos, subscribeOperations: wrap(core.repos.subscribeOperations), subscribePrompts: wrap(core.repos.subscribePrompts) },
    context: { ...core.context, subscribe: wrap(core.context.subscribe) },
    place: { ...core.place, subscribe: wrap(core.place.subscribe) },
    mcp: { ...core.mcp, subscribe: wrap(core.mcp.subscribe) },
    tasks: { ...core.tasks, subscribe: wrap(core.tasks.subscribe) },
    worktrees: core.worktrees,
    harnessData: core.harnessData,
    folderSizes: core.folderSizes,
    imports: core.imports,
    recycleBin: core.recycleBin,
    repoLocks: core.repoLocks,
    programs: core.programs,
    claude: core.claude,
    agentSearch: core.agentSearch,
    system: { ...core.system, subscribe: wrap(core.system.subscribe) },
    peerAlerts: { subscribe: wrap(core.peerAlerts.subscribe), subscribeEnds: wrap(core.peerAlerts.subscribeEnds) },
  };
}

async function guard(body: () => Promise<unknown>): Promise<ExtensionResult> {
  try {
    return { ok: true, value: await body() };
  } catch (error) {
    return { ok: false, error: messageOf(error) };
  }
}

export function startExtensions(entries: readonly ServerExtensionEntry[], options: ExtensionHostOptions): ExtensionHost {
  const started = new Map<string, Promise<Started>>();
  const watchers = new Set<Watcher>();
  const schemas = new Map<string, Record<string, z.ZodType>>();

  const listSessionTables = (extension: string, definition: unknown): void => {
    const listed = (definition as { sessionTables?: unknown } | null)?.sessionTables;
    if (!Array.isArray(listed)) return;
    for (const entry of listed as SessionTable[]) {
      if (typeof entry?.table === 'string' && /^ext_[a-z0-9_]+$/.test(entry.table) && entry.table.startsWith(tablePrefix(extension)) && typeof entry.column === 'string' && /^[a-z0-9_]+$/.test(entry.column)) addSessionTables([entry]);
      else options.log?.('extension-session-table-skipped', { extension, table: String(entry?.table), column: String(entry?.column) });
    }
  };

  for (const entry of entries) {
    if (!options.isOn(entry.name)) {
      const off = { error: `The Extension ${entry.name} is off.` };
      started.set(
        entry.name,
        entry
          .load()
          .then((module) => {
            const definition = (module as { default?: unknown }).default;
            listSessionTables(entry.name, definition);
            if (isDefinition(definition)) schemas.set(entry.name, definition.shared.settings ?? {});
          })
          .catch((error: unknown) => options.log?.('extension-load-failed', { extension: entry.name, error: messageOf(error) }))
          .then(() => off),
      );
      continue;
    }
    const failed = (error: unknown): void => {
      options.log?.('extension-listener-failed', { extension: entry.name, error: messageOf(error) });
      const result: ExtensionResult = { ok: false, error: `A listener of the Extension failed: ${messageOf(error)}` };
      for (const watcher of watchers) {
        if (watcher.extension !== entry.name) continue;
        watcher.sent = JSON.stringify(result);
        watcher.listener(result);
      }
    };
    let settingSpecs: Record<string, z.ZodType> = {};
    const values = (): Record<string, unknown> => options.settings?.current().extensionSettings[entry.name] ?? {};
    const api: ServerApi = {
      name: entry.name,
      core: guardedCore(options.core, failed),
      store: options.stores?.store(entry.name) ?? noStore,
      settings: {
        get(name: string): never {
          const schema = settingSpecs[name];
          const parsed = schema?.safeParse(values()[name]);
          return (parsed === undefined ? undefined : parsed.success ? parsed.data : schema?.safeParse(undefined).data) as never;
        },
        subscribe(listener: () => void): () => void {
          let last = JSON.stringify(values());
          return (
            options.settings?.subscribe(() => {
              const next = JSON.stringify(values());
              if (next === last) return;
              last = next;
              callEach([listener], [], failed);
            }) ?? (() => {})
          );
        },
      },
      changed(data: string, key?: string) {
        for (const watcher of watchers) {
          if (watcher.extension === entry.name && watcher.data === data && (key === undefined || watcher.sessionId === key)) readSoon(watcher);
        }
      },
      log: (event, data = {}) => options.log?.(event, { extension: entry.name, ...data }),
    };
    started.set(
      entry.name,
      (async (): Promise<Started> => {
        const definition = ((await entry.load()) as { default?: unknown }).default;
        if (!isDefinition(definition)) throw new Error('server.ts has no default export from defineServer.');
        listSessionTables(entry.name, definition);
        settingSpecs = definition.shared.settings ?? {};
        schemas.set(entry.name, settingSpecs);
        if (definition.tables !== undefined && definition.tables.length > 0) {
          if (options.stores === undefined) throw new Error('There is no side store for its tables.');
          options.stores.migrate(entry.name, definition.tables);
        }
        const foreign = definition.sessionTables?.find(({ table }) => !table.startsWith(tablePrefix(entry.name)));
        if (foreign !== undefined) throw new Error(`The session table ${foreign.table} does not start with ${tablePrefix(entry.name)}.`);
        let timer: NodeJS.Timeout | undefined;
        const late = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`its setup did not end in ${startMs / 1000} s.`)), startMs);
        });
        try {
          return { shared: definition.shared, half: await Promise.race([definition.setup(api), late]) };
        } finally {
          clearTimeout(timer);
        }
      })().catch((error: unknown) => ({ error: `Its server half failed to start: ${messageOf(error)}` })),
    );
  }

  async function startedOf(extension: string): Promise<{ shared: Shared; half: ServerHalf }> {
    const current = await started.get(extension);
    if (current === undefined) throw new Error(`There is no Extension ${extension}.`);
    if ('error' in current) throw new Error(current.error);
    return current;
  }

  function readSoon(watcher: Watcher): void {
    if (watcher.reading) {
      watcher.again = true;
      return;
    }
    if (watcher.timer !== undefined) return;
    const wait = watcher.readAt + watcher.gapMs - Date.now();
    if (wait <= 0) {
      void read(watcher);
      return;
    }
    watcher.timer = setTimeout(() => {
      watcher.timer = undefined;
      void read(watcher);
    }, wait);
    watcher.timer.unref();
  }

  async function read(watcher: Watcher): Promise<void> {
    watcher.reading = true;
    watcher.readAt = Date.now();
    const result = await guard(async () => {
      const { shared, half } = await startedOf(watcher.extension);
      const spec: DataSpec | undefined = own(shared.data, watcher.data);
      const reader = own(half.data as Record<string, unknown>, watcher.data);
      if (spec === undefined || typeof reader !== 'function') throw new Error(`It has no data ${watcher.data}.`);
      if (spec.scope === 'session' && watcher.sessionId === undefined) throw new Error(`The data ${watcher.data} needs a Session ID.`);
      if (spec.scope === 'key' && watcher.sessionId === undefined) throw new Error(`The data ${watcher.data} needs a key.`);
      const value = await run(() => reader(spec.scope === 'all' ? undefined : watcher.sessionId), `The data ${watcher.data}`);
      return checked(spec.schema, value, `The data ${watcher.data}`);
    });
    watcher.reading = false;
    if (!watchers.has(watcher)) return;
    const sent = JSON.stringify(result);
    if (sent !== watcher.sent) {
      watcher.sent = sent;
      watcher.listener(result);
    }
    if (watcher.again) {
      watcher.again = false;
      readSoon(watcher);
    }
  }

  return {
    settingSchema: (extension, name) => own(schemas.get(extension), name),
    ready: Promise.allSettled(started.values()),
    call: (extension, action, input) =>
      guard(async () => {
        const { shared, half } = await startedOf(extension);
        const spec: ActionSpec | undefined = own(shared.actions, action);
        const handler = own(half.actions as Record<string, unknown>, action);
        if (spec === undefined || typeof handler !== 'function') throw new Error(`It has no action ${action}.`);
        const valid = checked(spec.input, input, `The input of ${action}`);
        const output = await run(() => handler(valid), `The action ${action}`);
        return checked(spec.output, output, `The output of ${action}`);
      }),
    watch(extension, data, sessionId, listener, gapMs = rereadMs) {
      const watcher: Watcher = { extension, data, sessionId, listener, gapMs, reading: false, again: false, timer: undefined, readAt: 0, sent: undefined };
      watchers.add(watcher);
      void read(watcher);
      return () => {
        watchers.delete(watcher);
        clearTimeout(watcher.timer);
      };
    },
  };
}
