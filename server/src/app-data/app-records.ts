import fs from 'node:fs';
import type { NewHarnessEvent } from '../harness-events.ts';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { SessionLink } from '@harness/extension-api';
import type { Log } from '@harness/protocol/log';
import { callEach } from '../listeners.ts';
import { appDataFolder } from './place.ts';
import { entries } from '../transcript/chunks.ts';

export type RewindEdge = { parent: string; child: string; forkPoint: string };

export type AppFacts = {
  lastFocusedAt: number | null;
  lastTurnEdgeAt: number | null;
  link: SessionLink | null;
  priorCliSessionIds: readonly string[];
  rewindEdges: readonly RewindEdge[];
};

export type AppRecords = {
  ready: Promise<void>;
  facts(sessionId: string): AppFacts | null;
  newestOf(sessionId: string): string | null;
  subscribe(listener: (sessionIds: ReadonlySet<string>) => void): () => void;
  close(): Promise<void>;
};

export type AppRecordsOptions = {
  env: Record<string, string | undefined>;
  events: { emit(event: NewHarnessEvent): void };
  log?: Log;
  statPassMs?: number;
};

type Raw = Record<string, unknown>;

type Parsed = {
  cliSessionId?: string;
  lastFocusedAt?: number;
  lastTurnEdgeAt?: number;
  forkedFromSessionId?: string;
  spawnedFrom?: string;
  priorCliSessionIds?: string[];
  rewindEdges?: RewindEdge[];
};

type Field = keyof Parsed;

type Picked = { record: string; stamp: string; parsed: Parsed; changed: Field[] };

const settleMs = 100;
const recordName = /^local_.+\.json$/;

const subfolders = (folder: string): string[] => entries(folder).flatMap((entry) => (entry.isDirectory() ? [path.join(folder, entry.name)] : []));

const recordFiles = (store: string): string[] =>
  subfolders(store).flatMap((account) =>
    subfolders(account).flatMap((org) => entries(org).flatMap((entry) => (entry.isFile() && recordName.test(entry.name) ? [path.join(org, entry.name)] : []))),
  );

const obj = (value: unknown): Raw | undefined => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : undefined);
const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
const recordId = (value: unknown): string | undefined => (typeof value === 'string' && value.startsWith('local_') ? value : undefined);
const time = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) && value >= 1e12 ? value : undefined);

function edge(value: unknown): RewindEdge | undefined {
  const raw = obj(value);
  const parent = str(raw?.parent);
  const child = str(raw?.child);
  const forkPoint = str(raw?.forkPoint);
  return parent === undefined || child === undefined || forkPoint === undefined ? undefined : { parent, child, forkPoint };
}

function every<T>(value: unknown, parse: (item: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items: T[] = [];
  for (const item of value) {
    const parsed = parse(item);
    if (parsed === undefined) return undefined;
    items.push(parsed);
  }
  return items;
}

const parsers: { [F in Field]-?: (value: unknown) => Parsed[F] } = {
  cliSessionId: (value) => (typeof value === 'string' && value !== '' ? value : undefined),
  lastFocusedAt: time,
  lastTurnEdgeAt: time,
  forkedFromSessionId: recordId,
  spawnedFrom: (value) => recordId(obj(value)?.sessionId),
  priorCliSessionIds: (value) => every(value, str),
  rewindEdges: (value) => every(value, edge),
};

const fields = Object.keys(parsers) as Field[];

function pick(record: string, stamp: string, raw: Raw): Picked {
  const picked: Picked = { record, stamp, parsed: {}, changed: [] };
  for (const field of fields) {
    if (raw[field] === undefined || raw[field] === null) continue;
    const value = parsers[field](raw[field]);
    if (value === undefined) picked.changed.push(field);
    else Object.assign(picked.parsed, { [field]: value });
  }
  return picked;
}

export function openAppRecords(options: AppRecordsOptions): AppRecords {
  const picks = new Map<string, Picked>();
  const listeners = new Set<(sessionIds: ReadonlySet<string>) => void>();
  const settling = new Map<string, NodeJS.Timeout>();
  let facts = new Map<string, AppFacts>();
  let newest = new Map<string, string>();
  let off = new Set<Field>();
  let store: string | null = null;
  let tree: fs.FSWatcher | undefined;
  let queue = Promise.resolve();
  let closed = false;

  function enqueue(job: () => Promise<void>): Promise<void> {
    const run = queue.then(() => (closed ? undefined : job()));
    queue = run.catch((error: unknown) => options.log?.('app-records-failed', { error: String(error) }));
    return run;
  }

  function derive(): void {
    const changed = new Set([...picks.values()].flatMap((picked) => picked.changed));
    const fresh = fields.filter((field) => changed.has(field) && !off.has(field));
    off = changed;
    if (fresh.length > 0) options.events.emit({ kind: 'format-changed', format: 'app-record', detail: fresh.join(', ') });
    const get = <F extends Field>(picked: Picked, field: F): Parsed[F] => (off.has(field) ? undefined : picked.parsed[field]);
    const transcripts = new Map<string, string>();
    for (const picked of picks.values()) {
      const cliSessionId = get(picked, 'cliSessionId');
      if (cliSessionId !== undefined) transcripts.set(picked.record, cliSessionId);
    }
    const transcriptOf = (record: string | undefined): string | undefined => (record === undefined ? undefined : transcripts.get(record));
    facts = new Map();
    newest = new Map();
    for (const picked of picks.values()) {
      const cliSessionId = transcripts.get(picked.record);
      if (cliSessionId === undefined) continue;
      const source = transcriptOf(get(picked, 'forkedFromSessionId'));
      const parent = transcriptOf(get(picked, 'spawnedFrom'));
      let link: SessionLink | null = null;
      if (source !== undefined) link = { kind: 'fork', source, forkPoint: null };
      else if (parent !== undefined) link = { kind: 'child', parent };
      facts.set(cliSessionId, {
        lastFocusedAt: get(picked, 'lastFocusedAt') ?? null,
        lastTurnEdgeAt: get(picked, 'lastTurnEdgeAt') ?? null,
        link,
        priorCliSessionIds: (get(picked, 'priorCliSessionIds') ?? []).filter((older) => older !== cliSessionId),
        rewindEdges: get(picked, 'rewindEdges') ?? [],
      });
      for (const older of facts.get(cliSessionId)?.priorCliSessionIds ?? []) newest.set(older, cliSessionId);
    }
  }

  function update(): void {
    const before = facts;
    const newestBefore = newest;
    derive();
    const changed = new Set<string>();
    for (const sessionId of new Set([...before.keys(), ...facts.keys()])) {
      if (JSON.stringify(before.get(sessionId)) !== JSON.stringify(facts.get(sessionId))) changed.add(sessionId);
    }
    for (const sessionId of new Set([...newestBefore.keys(), ...newest.keys()])) if (newestBefore.get(sessionId) !== newest.get(sessionId)) changed.add(sessionId);
    if (changed.size > 0) callEach(listeners, [changed]);
  }

  async function check(file: string): Promise<boolean> {
    const before = picks.get(file);
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    if (stat === undefined) return picks.delete(file);
    const stamp = `${stat.size}:${stat.mtimeMs}`;
    if (before?.stamp === stamp) return false;
    let raw: Raw | undefined;
    try {
      raw = obj(JSON.parse(await fsp.readFile(file, 'utf8')));
    } catch (error) {
      options.log?.('app-record-unread', { file, error: String(error) });
      return false;
    }
    const after = raw === undefined ? undefined : pick(path.basename(file, '.json'), stamp, raw);
    if (after === undefined) picks.delete(file);
    else picks.set(file, after);
    return JSON.stringify([before?.parsed, before?.changed]) !== JSON.stringify([after?.parsed, after?.changed]);
  }

  function settle(key: string, job: () => Promise<void>): void {
    if (closed || settling.has(key)) return;
    settling.set(
      key,
      setTimeout(() => {
        settling.delete(key);
        void enqueue(job);
      }, settleMs),
    );
  }

  function onChange(watched: string, event: string, name: string | null): void {
    if (name === null || name.split(path.sep).length < 3) {
      if (name === null || event === 'rename') settle(watched, statPass);
      return;
    }
    const file = path.join(watched, name);
    if (path.dirname(path.dirname(path.dirname(file))) !== watched || !recordName.test(path.basename(file))) return;
    settle(file, async () => {
      if (store === watched && (await check(file))) update();
    });
  }

  function watch(): void {
    if (tree !== undefined || store === null || closed) return;
    const watched = store;
    try {
      tree = fs.watch(watched, { recursive: true }, (event, name) => onChange(watched, event, name));
    } catch {
      return;
    }
    tree.on('error', () => {
      tree?.close();
      tree = undefined;
      settle(watched, statPass);
    });
  }

  async function statPass(): Promise<void> {
    const place = appDataFolder(options.env);
    const next = place === null ? null : path.join(place, 'claude-code-sessions');
    if (next !== store) {
      tree?.close();
      tree = undefined;
      picks.clear();
      store = next;
      options.log?.('app-records-place', { folder: store });
    }
    watch();
    const files = store === null ? [] : recordFiles(store);
    const found = new Set(files);
    for (const file of [...picks.keys()]) if (!found.has(file)) picks.delete(file);
    for (const file of files) await check(file);
    update();
  }

  const ready = enqueue(statPass);
  const passes = setInterval(() => void enqueue(statPass), options.statPassMs ?? 60_000);
  passes.unref();

  return {
    ready,
    facts: (sessionId) => facts.get(sessionId) ?? null,
    newestOf: (sessionId) => newest.get(sessionId) ?? null,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async close() {
      closed = true;
      tree?.close();
      clearInterval(passes);
      for (const timer of settling.values()) clearTimeout(timer);
      await queue;
    },
  };
}
