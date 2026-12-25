import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { LinesEvent, TranscriptEvent, TranscriptFile } from '@harness/extension-api';
import { compareText } from '@harness/protocol/list-sort';
import { callEach } from '../listeners.ts';
import type { SentPrompts } from '../sent-prompts.ts';
import { watchFolder } from '../watch-tree.ts';
import { createReading, readBuffer } from './lines.ts';
import { chunkBytes } from './chunks.ts';
import type { ReadHandle } from './memory-files.ts';

export type WatchTree = (folder: string, onChange: (event: string, name: string | null) => void, onError: () => void) => { close(): void };

export type TranscriptWatcherOptions = {
  claudeFolder: string;
  db: DatabaseSync;
  statPassMs?: number;
  watchTree?: WatchTree;
  sentPrompts?: Pick<SentPrompts, 'of'>;
};

export type TranscriptWatcher = {
  ready: Promise<void>;
  subscribe(listener: (event: TranscriptEvent) => void): () => void;
  close(): Promise<void>;
};

type LineFile = { size: number; readPoint: number; openCalls: Record<string, string> };

const settleMs = 100;
const flushMs = 1000;
const tailBytes = 64 * 1024;
const gone = new Set(['ENOENT', 'ENOTDIR']);
const skipped = new Set([...gone, 'EBUSY', 'EPERM', 'EACCES']);

const errorCode = (error: unknown): string => String((error as NodeJS.ErrnoException | undefined)?.code);

const hasLines = (file: TranscriptFile): boolean => file.kind === 'transcript' || file.kind === 'subagent';

const fsWatchTree: WatchTree = (folder, onChange, onError) => ({ close: watchFolder(folder, true, onChange, onError) });

function classify(projects: string, full: string): TranscriptFile | null {
  const parts = path.relative(projects, full).split(path.sep);
  const [projectFolder, second, third, fourth] = parts;
  if (projectFolder === undefined || second === undefined) return null;
  if (parts.length === 2) return second.endsWith('.jsonl') ? { path: full, kind: 'transcript', projectFolder, sessionId: second.slice(0, -'.jsonl'.length) } : null;
  if (second === 'memory') return null;
  const agentId = parts.length === 4 && third === 'subagents' ? /^agent-(.+)\.jsonl$/.exec(fourth ?? '')?.[1] : undefined;
  if (agentId !== undefined) return { path: full, kind: 'subagent', projectFolder, sessionId: second, agentId };
  return { path: full, kind: third === 'tool-results' ? 'tool-output' : 'session-file', projectFolder, sessionId: second };
}

type Walk = { files: string[]; unreadable: string[] };

async function walk(folder: string, into: Walk = { files: [], unreadable: [] }): Promise<Walk> {
  let entries: fs.Dirent[];
  try {
    entries = await fsp.readdir(folder, { withFileTypes: true });
  } catch (error) {
    if (!skipped.has(errorCode(error))) throw error;
    if (!gone.has(errorCode(error))) into.unreadable.push(folder);
    return into;
  }
  for (const entry of entries) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) await walk(full, into);
    else if (entry.isFile()) into.files.push(full);
  }
  return into;
}

const statBatch = 64;

async function statsOf(files: readonly string[]): Promise<Map<string, fs.Stats>> {
  const stats = new Map<string, fs.Stats>();
  for (let at = 0; at < files.length; at += statBatch) {
    const batch = files.slice(at, at + statBatch);
    const found = await Promise.all(
      batch.map((file) =>
        fsp.stat(file).catch((error: unknown) => {
          if (!skipped.has(errorCode(error))) throw error;
          return undefined;
        }),
      ),
    );
    batch.forEach((file, index) => {
      const stat = found[index];
      if (stat !== undefined) stats.set(file, stat);
    });
  }
  return stats;
}

const under = (full: string, folder: string): boolean => full === folder || full.startsWith(folder + path.sep);

export async function wholeLines(handle: Pick<ReadHandle, 'read'>, from: number, size: number): Promise<Buffer> {
  let length = Math.min(chunkBytes, size - from);
  for (;;) {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, from);
    const end = buffer.lastIndexOf(10, bytesRead - 1);
    if (end >= 0) return buffer.subarray(0, end + 1);
    if (bytesRead < length || from + length >= size) return buffer.subarray(0, 0);
    length = Math.min(length * 2, size - from);
  }
}

async function lastLineEnd(file: string, size: number): Promise<number> {
  const handle = await fsp.open(file, 'r');
  try {
    let end = size;
    let length = tailBytes;
    while (end > 0) {
      const start = Math.max(0, end - length);
      const buffer = Buffer.alloc(end - start);
      await handle.read(buffer, 0, buffer.length, start);
      const newline = buffer.lastIndexOf(10);
      if (newline >= 0) return start + newline + 1;
      end = start;
      length = Math.min(length * 2, chunkBytes);
    }
    return 0;
  } finally {
    await handle.close();
  }
}

export function watchTranscripts(options: TranscriptWatcherOptions): TranscriptWatcher {
  const projects = path.join(options.claudeFolder, 'projects');
  const { db } = options;
  const listeners = new Set<(event: TranscriptEvent) => void>();
  const lineFiles = new Map<string, LineFile>();
  const otherFiles = new Map<string, string>();
  const settling = new Map<string, NodeJS.Timeout>();
  const renamed = new Set<string>();
  const dirty = new Set<string>();
  const upsertFile = db.prepare(
    'INSERT INTO transcript_files (path, size, read_point, open_calls) VALUES (?, ?, ?, ?) ON CONFLICT (path) DO UPDATE SET size = excluded.size, read_point = excluded.read_point, open_calls = excluded.open_calls',
  );
  const deleteFile = db.prepare('DELETE FROM transcript_files WHERE path = ?');
  for (const row of db.prepare('SELECT path, size, read_point, open_calls FROM transcript_files').all()) {
    const full = String(row.path);
    if (full.startsWith(projects + path.sep)) {
      lineFiles.set(full, { size: Number(row.size), readPoint: Number(row.read_point), openCalls: JSON.parse(String(row.open_calls)) });
    }
  }
  const hasBaseline = db.prepare('SELECT path FROM transcript_folders WHERE path = ?').get(projects) !== undefined;
  let tree: { close(): void } | undefined;
  let parent: fs.FSWatcher | undefined;
  let grand: fs.FSWatcher | undefined;
  let flushTimer: NodeJS.Timeout | undefined;
  let queue = Promise.resolve();
  let closed = false;

  function emit(event: TranscriptEvent): void {
    callEach(listeners, [event]);
  }

  function flush(): void {
    clearTimeout(flushTimer);
    flushTimer = undefined;
    if (dirty.size === 0) return;
    db.exec('BEGIN');
    try {
      for (const full of dirty) {
        const state = lineFiles.get(full);
        if (state === undefined) deleteFile.run(full);
        else upsertFile.run(full, state.size, state.readPoint, JSON.stringify(state.openCalls));
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    dirty.clear();
  }

  function changed(full: string): void {
    dirty.add(full);
    if (flushTimer !== undefined) return;
    flushTimer = setTimeout(flush, flushMs);
    flushTimer.unref();
  }

  function enqueue(job: () => Promise<void>): Promise<void> {
    const run = queue.then(() => (closed ? undefined : job()));
    queue = run.catch(() => {});
    return run;
  }

  async function readNew(file: TranscriptFile, state: LineFile, size: number): Promise<void> {
    const handle = await fsp.open(file.path, 'r');
    try {
      while (state.readPoint < size && !closed) {
        const buffer = await wholeLines(handle, state.readPoint, size);
        if (buffer.length === 0) break;
        const read = createReading(new Map(Object.entries(state.openCalls)));
        readBuffer(buffer, read, file.kind === 'transcript' ? options.sentPrompts?.of(file.sessionId) : undefined, { file: file.path, from: state.readPoint });
        const event: LinesEvent = {
          type: 'lines',
          file,
          from: state.readPoint,
          to: state.readPoint + buffer.length,
          lines: read.lines.map(({ sidePath: _sidePath, ...line }) => line),
          customTitles: read.customTitles,
          aiTitles: read.aiTitles,
          queue: read.queue,
        };
        if (read.leaf !== undefined) event.leaf = read.leaf;
        if (read.relocatedCwd !== undefined) event.relocatedCwd = read.relocatedCwd;
        state.readPoint = event.to;
        state.openCalls = Object.fromEntries([...read.toolNames].filter(([id]) => !read.answered.has(id)));
        changed(file.path);
        emit(event);
      }
    } finally {
      await handle.close();
    }
  }

  async function checkLines(file: TranscriptFile, size: number): Promise<void> {
    let state = lineFiles.get(file.path);
    if (state === undefined) {
      state = { size: 0, readPoint: 0, openCalls: {} };
      lineFiles.set(file.path, state);
      changed(file.path);
      emit({ type: 'added', file });
    }
    if (size === state.size) return;
    if (size < state.readPoint) Object.assign(state, { readPoint: 0, openCalls: {} });
    await readNew(file, state, size);
    if (closed) return;
    state.size = size;
    changed(file.path);
  }

  function checkOther(file: TranscriptFile, stat: fs.Stats, quiet: boolean): void {
    const stamp = `${stat.size}:${stat.mtimeMs}`;
    const known = otherFiles.get(file.path);
    if (known === stamp) return;
    otherFiles.set(file.path, stamp);
    if (!quiet) emit({ type: known === undefined ? 'added' : 'changed', file });
  }

  function drop(known: string): void {
    if (lineFiles.delete(known)) changed(known);
    otherFiles.delete(known);
    const file = classify(projects, known);
    if (file !== null) emit({ type: 'gone', file });
  }

  function forget(full: string): void {
    for (const known of [...lineFiles.keys(), ...otherFiles.keys()]) if (under(known, full)) drop(known);
  }

  async function checkPath(full: string, moved: boolean): Promise<void> {
    let stat: fs.Stats;
    try {
      stat = await fsp.stat(full);
    } catch (error) {
      if (!gone.has(errorCode(error))) throw error;
      forget(full);
      return;
    }
    if (stat.isDirectory()) {
      if (moved) for (const inner of (await walk(full)).files) await checkPath(inner, false);
      return;
    }
    const file = classify(projects, full);
    if (file === null) return;
    if (hasLines(file)) await checkLines(file, stat.size);
    else checkOther(file, stat, false);
  }

  async function check(full: string, moved: boolean): Promise<void> {
    try {
      await checkPath(full, moved);
    } catch (error) {
      if (!skipped.has(errorCode(error))) throw error;
    }
  }

  async function scanFile(file: TranscriptFile, stat: fs.Stats, starting: boolean): Promise<void> {
    if (!hasLines(file)) {
      if (!otherFiles.has(file.path)) checkOther(file, stat, starting);
      return;
    }
    const { size } = stat;
    if (!starting || hasBaseline) {
      await checkLines(file, size);
      return;
    }
    lineFiles.set(file.path, { size, readPoint: await lastLineEnd(file.path, size), openCalls: {} });
    dirty.add(file.path);
  }

  async function scan(starting: boolean): Promise<void> {
    const { files, unreadable } = await walk(projects);
    const found = new Set(files);
    const stats = await statsOf(files);
    const born = (file: string): number => stats.get(file)?.birthtimeMs ?? 0;
    for (const full of [...files].sort((a, b) => born(a) - born(b) || compareText(a, b))) {
      const file = classify(projects, full);
      const stat = stats.get(full);
      if (file === null || stat === undefined) continue;
      try {
        await scanFile(file, stat, starting);
      } catch (error) {
        if (!skipped.has(errorCode(error))) throw error;
      }
    }
    for (const known of [...lineFiles.keys(), ...otherFiles.keys()]) {
      if (!found.has(known) && !unreadable.some((folder) => under(known, folder))) drop(known);
    }
  }

  async function start(): Promise<void> {
    await scan(true);
    if (hasBaseline) return;
    flush();
    db.prepare('INSERT INTO transcript_folders (path) VALUES (?) ON CONFLICT (path) DO NOTHING').run(projects);
  }

  function watch(): void {
    if (tree !== undefined || closed) return;
    try {
      tree = (options.watchTree ?? fsWatchTree)(projects, settle, () => {
        tree?.close();
        tree = undefined;
      });
      parent?.close();
      parent = undefined;
    } catch (error) {
      if (!gone.has(errorCode(error))) throw error;
      watchParent();
    }
  }

  function watchParent(): void {
    if (parent !== undefined || closed) return;
    try {
      parent = fs.watch(options.claudeFolder, (_event, name) => {
        if (name !== 'projects' || !fs.existsSync(projects)) return;
        watch();
        void enqueue(statPass);
      });
      parent.on('error', () => {
        parent?.close();
        parent = undefined;
      });
      grand?.close();
      grand = undefined;
    } catch (error) {
      if (!gone.has(errorCode(error))) throw error;
      watchGrand();
    }
  }

  function watchGrand(): void {
    if (grand !== undefined || closed) return;
    try {
      grand = fs.watch(path.dirname(options.claudeFolder), (_event, name) => {
        if (name !== path.basename(options.claudeFolder) || !fs.existsSync(options.claudeFolder)) return;
        watch();
        void enqueue(statPass);
      });
      grand.on('error', () => {
        grand?.close();
        grand = undefined;
      });
    } catch (error) {
      if (!gone.has(errorCode(error))) throw error;
    }
  }

  async function statPass(): Promise<void> {
    watch();
    await scan(false);
  }

  function settle(event: string, name: string | null): void {
    if (closed) return;
    if (name === null) {
      void enqueue(statPass);
      return;
    }
    const full = path.join(projects, name);
    if (event === 'rename') renamed.add(full);
    if (settling.has(full)) return;
    settling.set(
      full,
      setTimeout(() => {
        settling.delete(full);
        const moved = renamed.delete(full);
        void enqueue(() => check(full, moved));
      }, settleMs),
    );
  }

  watch();
  const ready = enqueue(start);
  const passes = setInterval(() => void enqueue(statPass), options.statPassMs ?? 60_000);
  passes.unref();

  return {
    ready,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async close() {
      closed = true;
      tree?.close();
      parent?.close();
      grand?.close();
      clearInterval(passes);
      for (const timer of settling.values()) clearTimeout(timer);
      await queue;
      flush();
    },
  };
}
