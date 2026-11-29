import fs from 'node:fs';
import type { NewHarnessEvent } from '../harness-events.ts';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { SessionRegistry } from '@harness/extension-api';
import { defaultClaudeFolder } from '@harness/protocol/config';
import { childEnvironment } from '@harness/protocol/environment';
import type { Log } from '@harness/protocol/log';
import { originOfEntrypoint, registryStatuses, registryWaits, type Origin, type RegistryProcess, type RegistryStatus, type RegistryWait } from '@harness/protocol/sessions';
import { callEach } from '../listeners.ts';
import { runAgents, type AgentRow } from './agents.ts';
import { parentOrigin, readProcesses, type Command, type ProcessTable } from './processes.ts';

export type RegistryOptions = {
  claudeFolder: string;
  helper: Command;
  claude: Command;
  sessionHostPid: number;
  origins: { originKnown(sessionId: string): boolean; recordOrigin(sessionId: string, origin: Origin): void };
  events: { emit(event: NewHarnessEvent): void };
  log?: Log;
  checkMs?: number;
};

export type CoreRegistry = SessionRegistry & { ready: Promise<void>; close(): Promise<void> };

type RegistryRecord = Omit<RegistryProcess, 'pid' | 'sessionId' | 'procStart'> & { sessionId: string | null; procStart: string | null };

type RegistryFile = { raw: string; record: RegistryRecord | null };

const statuses = new Set<string>(registryStatuses);
const waits = new Set<string>(registryWaits);
const recordFile = /^(\d+)\.json$/;
const settleMs = 25;
const tornMs = 50;
const tornTries = 10;
const gone = new Set(['ENOENT', 'ENOTDIR']);

const errorCode = (error: unknown): string => String((error as NodeJS.ErrnoException | undefined)?.code);
const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
const number = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const oneOf = <T extends string>(values: ReadonlySet<string>, value: unknown): T | null => (typeof value === 'string' && values.has(value) ? (value as T) : null);
const pidOf = (name: string): number => Number(recordFile.exec(name)?.[1]);

function parseRecord(json: string): RegistryRecord | null {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const fields = value as Record<string, unknown>;
  const procStart = text(fields.procStart);
  return {
    sessionId: text(fields.sessionId),
    procStart: procStart !== null && /^\d+$/.test(procStart) ? procStart : null,
    kind: text(fields.kind),
    entrypoint: text(fields.entrypoint),
    status: oneOf<RegistryStatus>(statuses, fields.status),
    waitingFor: oneOf<RegistryWait>(waits, fields.waitingFor),
    statusUpdatedAt: number(fields.statusUpdatedAt),
  };
}

export function openRegistry(options: RegistryOptions): CoreRegistry {
  const folder = path.join(options.claudeFolder, 'sessions');
  const files = new Map<number, RegistryFile>();
  const checked = new Map<number, string>();
  const live = new Map<number, string>();
  const walked = new Set<string>();
  const listeners = new Set<(processes: readonly RegistryProcess[]) => void>();
  const settling = new Map<string, NodeJS.Timeout>();
  let current: RegistryProcess[] = [];
  let agentsRows: AgentRow[] = [];
  let agentsRaws = new Map<number, string>();
  let fallback = false;
  let noticed = false;
  let newlyBroken = false;
  let unlisted = new Set<number>();
  let watcher: fs.FSWatcher | undefined;
  let queue = Promise.resolve();
  let closed = false;

  function enqueue(job: () => Promise<void>): Promise<void> {
    queue = queue.then(() => (closed ? undefined : job())).catch((error: unknown) => options.log?.('registry-failed', { error: String(error) }));
    return queue;
  }

  function readerView(): Map<number, RegistryProcess> {
    const processes = new Map<number, RegistryProcess>();
    for (const [pid, { record }] of files) {
      if (record === null || record.sessionId === null || record.procStart === null || live.get(pid) !== record.procStart) continue;
      processes.set(pid, { ...record, pid, sessionId: record.sessionId });
    }
    return processes;
  }

  function compute(): RegistryProcess[] {
    const processes = readerView();
    for (const row of fallback ? agentsRows : []) {
      const then = agentsRaws.get(row.pid);
      const file = files.get(row.pid);
      if (row.sessionId === null || (then !== undefined && file === undefined) || (file !== undefined && file.record !== null && file.raw !== then)) continue;
      const mine = processes.get(row.pid);
      processes.set(row.pid, {
        pid: row.pid,
        procStart: mine?.procStart ?? null,
        sessionId: row.sessionId,
        kind: row.kind,
        entrypoint: mine?.entrypoint ?? null,
        status: mine?.status === 'shell' && row.status === 'busy' ? 'shell' : oneOf<RegistryStatus>(statuses, row.status),
        waitingFor: oneOf<RegistryWait>(waits, row.waitingFor),
        statusUpdatedAt: mine?.statusUpdatedAt ?? null,
      });
    }
    return [...processes.values()].sort((a, b) => a.pid - b.pid);
  }

  function publish(): void {
    const next = compute();
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    current = next;
    callEach(listeners, [current]);
  }

  const walkKey = (pid: number, record: RegistryRecord): string | null =>
    record.sessionId === null || originOfEntrypoint(record.entrypoint) !== 'cli' ? null : `${pid}:${record.procStart}:${record.sessionId}`;

  function walk(table: ProcessTable, pid: number, record: RegistryRecord): void {
    const key = walkKey(pid, record);
    if (key === null || record.sessionId === null || walked.has(key)) return;
    walked.add(key);
    if (options.origins.originKnown(record.sessionId)) return;
    const origin = parentOrigin(table, pid, options.sessionHostPid);
    if (origin === null) return;
    options.origins.recordOrigin(record.sessionId, origin);
    options.log?.('registry-origin', { sessionId: record.sessionId, origin, pid });
  }

  async function checkProcesses(): Promise<void> {
    const table = await readProcesses(options.helper);
    live.clear();
    checked.clear();
    for (const [pid, { record }] of files) {
      if (record === null || record.procStart === null) continue;
      checked.set(pid, record.procStart);
      if (table.get(pid)?.start !== record.procStart) continue;
      live.set(pid, record.procStart);
      walk(table, pid, record);
    }
  }

  function unchecked(): boolean {
    for (const [pid, { record }] of files) {
      if (record === null || record.procStart === null) continue;
      if (checked.get(pid) !== record.procStart) return true;
      const key = walkKey(pid, record);
      if (live.has(pid) && key !== null && !walked.has(key)) return true;
    }
    return false;
  }

  async function readFile(name: string): Promise<void> {
    const pid = pidOf(name);
    for (let attempt = 1; ; attempt++) {
      let raw: string;
      try {
        raw = await fsp.readFile(path.join(folder, name), 'utf8');
      } catch (error) {
        if (!gone.has(errorCode(error))) throw error;
        files.delete(pid);
        return;
      }
      const record = parseRecord(raw);
      const seen = files.get(pid)?.raw === raw;
      if (record === null && !seen && attempt < tornTries) {
        await new Promise((resolve) => setTimeout(resolve, tornMs));
        continue;
      }
      if (record === null && !seen) newlyBroken = true;
      files.set(pid, { raw, record });
      return;
    }
  }

  async function readAll(): Promise<void> {
    let names: string[] = [];
    try {
      names = (await fsp.readdir(folder)).filter((name) => recordFile.test(name));
    } catch (error) {
      if (!gone.has(errorCode(error))) throw error;
    }
    const found = new Set(names.map(pidOf));
    for (const pid of files.keys()) if (!found.has(pid)) files.delete(pid);
    for (const name of names) await readFile(name);
  }

  function disagreement(row: AgentRow, before: ReadonlyMap<number, string>, view: ReadonlyMap<number, RegistryProcess>): string | null {
    if (before.get(row.pid) !== files.get(row.pid)?.raw) return null;
    const mine = view.get(row.pid);
    if (mine === undefined) return files.has(row.pid) || unlisted.has(row.pid) ? `claude agents --json lists process ${row.pid}, but the registry reader does not count it.` : null;
    const fields: Array<[string, string | null, string | null]> = [
      ['sessionId', row.sessionId, mine.sessionId],
      ['kind', row.kind, mine.kind],
      ['status', row.status, mine.status === 'shell' ? 'busy' : mine.status],
      ['waitingFor', row.waitingFor, mine.waitingFor],
    ];
    const differs = fields.find(([, theirs, ours]) => theirs !== ours);
    if (differs === undefined) return null;
    const [field, theirs, ours] = differs;
    return `For process ${row.pid}, claude agents --json gives ${field} ${theirs ?? 'none'}, and the registry file gives ${ours ?? 'none'}.`;
  }

  async function agents(): Promise<AgentRow[] | null> {
    try {
      return await runAgents(options.claude, childEnvironment(process.env, { claudeFolder: options.claudeFolder, defaultClaudeFolder: defaultClaudeFolder(), named: {} }));
    } catch (error) {
      options.log?.('registry-agents-failed', { error: String(error) });
      return null;
    }
  }

  async function crossCheck(): Promise<void> {
    const before = new Map([...files].map(([pid, file]) => [pid, file.raw]));
    const rows = await agents();
    await readAll();
    await checkProcesses();
    newlyBroken = false;
    if (rows !== null) {
      const view = readerView();
      const problem = rows.map((row) => disagreement(row, before, view)).find((found) => found !== null);
      unlisted = new Set(rows.filter((row) => !view.has(row.pid)).map((row) => row.pid));
      fallback = problem !== undefined;
      if (fallback && !noticed) {
        noticed = true;
        options.events.emit({ kind: 'format-changed', format: 'registry', detail: `${problem} The Harness uses the values of claude agents --json.` });
      }
      agentsRows = rows;
      agentsRaws = new Map([...files].map(([pid, file]) => [pid, file.raw]));
    }
    publish();
  }

  async function refresh(): Promise<void> {
    if (unchecked()) await checkProcesses();
    publish();
    if (newlyBroken) await crossCheck();
  }

  async function update(name: string): Promise<void> {
    await readFile(name);
    await refresh();
  }

  async function scan(): Promise<void> {
    await readAll();
    await checkProcesses();
    await refresh();
  }

  function settle(name: string | null): void {
    if (closed) return;
    if (name === null) {
      void enqueue(scan);
      return;
    }
    if (!recordFile.test(name) || settling.has(name)) return;
    settling.set(
      name,
      setTimeout(() => {
        settling.delete(name);
        void enqueue(() => update(name));
      }, settleMs),
    );
  }

  function watch(): void {
    if (watcher !== undefined || closed) return;
    try {
      watcher = fs.watch(folder, (_event, name) => settle(name));
      watcher.on('error', () => {
        watcher?.close();
        watcher = undefined;
      });
    } catch (error) {
      if (!gone.has(errorCode(error))) throw error;
    }
  }

  watch();
  const ready = enqueue(scan);
  const checks = setInterval(() => {
    watch();
    void enqueue(async () => {
      await readAll();
      await crossCheck();
    });
  }, options.checkMs ?? 60_000);
  checks.unref();

  return {
    ready,
    processes: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async close() {
      closed = true;
      watcher?.close();
      clearInterval(checks);
      for (const timer of settling.values()) clearTimeout(timer);
      await queue;
    },
  };
}
