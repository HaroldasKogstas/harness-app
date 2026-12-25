import { randomUUID } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { DraftPart, draftText } from '@harness/protocol/draft';
import type { HistoryEntry, HistoryScope, SearchEntry } from '@harness/protocol/history';
import { fileMemo } from '../file-memo.ts';
import { readCliHistory } from './cli-history.ts';

type ListedForHistory = { sessionId: string; file: string; origin: string; project: { path: string } | null };

export type HistoryOptions = {
  db: DatabaseSync;
  claudeFolder: string;
  sessions: { list(): readonly ListedForHistory[] };
  now?: () => number;
  devices?: () => ReadonlyArray<{ deviceId: string; kind: 'sent' | 'unsent'; text: string; at: number; remoteSession: string | null }>;
};

export type History = {
  entries(sessionId: string | null, project: string | null): Promise<HistoryEntry[]>;
  search(sessionId: string | null, project: string | null, early?: (entries: SearchEntry[]) => void): Promise<SearchEntry[]>;
  unsent(project: string, sessionId: string | null, parts: readonly DraftPart[], owner?: string): void;
  drop(owner: string): void;
  release(owner: string): void;
};

const unsentKept = 500;

const filesKept = 10_000;

const earlyMs = 150;

const userMark = Buffer.from('"type":"user"');

const toolMark = Buffer.from('"tool_result"');

export const sameProject = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const clean = (value: string): string => value.toLowerCase().replace(/\//g, '\\').replace(/\\+$/, '');
  return a != null && b != null && clean(a) === clean(b);
};

const partsOf = (data: unknown): DraftPart[] => z.array(DraftPart).catch([]).parse(typeof data === 'string' ? JSON.parse(data) : []);

const textOf = (parts: readonly DraftPart[]): string => draftText(parts).trim();

async function appPrompts(file: string, sessionId: string): Promise<HistoryEntry[]> {
  let body: Buffer;
  try {
    body = await fsp.readFile(file);
  } catch {
    return [];
  }
  const entries: HistoryEntry[] = [];
  for (let at = body.indexOf(userMark); at !== -1; ) {
    const end = body.indexOf(10, at);
    const line = body.subarray(body.lastIndexOf(10, at) + 1, end === -1 ? body.length : end);
    at = end === -1 ? -1 : body.indexOf(userMark, end);
    if (line.includes(toolMark)) continue;
    let raw: { type?: string; isMeta?: boolean; isSidechain?: boolean; timestamp?: string; message?: { content?: unknown } };
    try {
      raw = JSON.parse(line.toString('utf8')) as typeof raw;
    } catch {
      continue;
    }
    if (raw.type !== 'user' || raw.isMeta === true || raw.isSidechain === true) continue;
    const content = raw.message?.content;
    const value = typeof content === 'string' ? content : Array.isArray(content) && content.every((block: { type?: string }) => block.type === 'text') ? content.map((block: { text?: string }) => block.text ?? '').join('') : null;
    const time = Date.parse(raw.timestamp ?? '');
    if (value === null || value.trim() === '' || value.startsWith('<') || !Number.isFinite(time)) continue;
    entries.push({ parts: [{ kind: 'text', text: value }], sessionId, time, unsent: false });
  }
  return entries;
}

const newestFirst = (a: SearchEntry, b: SearchEntry): number => b.time - a.time;

export function createHistory(options: HistoryOptions): History {
  const now = options.now ?? Date.now;
  const sent = options.db.prepare('SELECT session_id, sent_at, data FROM sent_prompts WHERE data IS NOT NULL');
  const unsentRows = options.db.prepare('SELECT id, project, session_id, time, parts FROM unsent_drafts');
  const sentOf = options.db.prepare('SELECT session_id, sent_at, data FROM sent_prompts WHERE session_id = ? AND data IS NOT NULL');
  const unsentOf = options.db.prepare('SELECT id, project, session_id, time, parts FROM unsent_drafts WHERE session_id = ?');
  const insert = options.db.prepare('INSERT INTO unsent_drafts (id, project, session_id, time, parts, owner) VALUES (?, ?, ?, ?, ?, ?)');
  const ofProject = options.db.prepare('SELECT id, project FROM unsent_drafts ORDER BY time DESC');
  const remove = options.db.prepare('DELETE FROM unsent_drafts WHERE id = ?');
  const removeOwner = options.db.prepare('DELETE FROM unsent_drafts WHERE owner = ?');
  const releaseOwner = options.db.prepare('UPDATE unsent_drafts SET owner = NULL WHERE owner = ?');
  const withOwn = <T extends Record<string, unknown>>(rows: T[], sessionId: string | null, own: (sessionId: string) => T[]): T[] => (sessionId === null || rows.some((row) => row.session_id === sessionId) ? rows : [...rows, ...own(sessionId)]);
  const memo = fileMemo<HistoryEntry[]>(filesKept, []);
  const cliMemo = fileMemo<Awaited<ReturnType<typeof readCliHistory>>>(1, []);

  async function gather(sessionId: string | null, project: string | null, everything: boolean, early?: (entries: SearchEntry[]) => void): Promise<SearchEntry[]> {
    const started = performance.now();
    let told = early === undefined;
    const listed = options.sessions.list();
    const projectPath = project ?? listed.find((item) => item.sessionId === sessionId)?.project?.path ?? null;
    const projectOf = new Map(listed.map((item) => [item.sessionId, item.project?.path ?? null]));
    const scopeOf = (id: string | null, path: string | null | undefined): HistoryScope => (id !== null && id === sessionId ? 'session' : sameProject(path, projectPath) ? 'project' : 'all');
    const all: SearchEntry[] = [];
    const sentAt = new Map<string, number>();
    const add = (entry: HistoryEntry, path: string | null | undefined, anyFolder = false): void => {
      const scope = scopeOf(entry.sessionId, path);
      const text = textOf(entry.parts);
      if (!entry.unsent) sentAt.set(text, Math.max(entry.time, sentAt.get(text) ?? entry.time));
      if (everything || anyFolder || scope !== 'all') all.push({ ...entry, scope });
    };
    for (const row of withOwn(sent.all(), sessionId, (id) => sentOf.all(id))) {
      const id = String(row.session_id);
      add({ parts: partsOf(row.data), sessionId: id, time: Number(row.sent_at), unsent: false }, projectOf.get(id));
    }
    for (const prompt of await cliMemo(path.join(options.claudeFolder, 'history.jsonl'), () => readCliHistory(options.claudeFolder))) add({ parts: prompt.parts, sessionId: prompt.sessionId, time: prompt.time, unsent: false }, prompt.project);
    for (const item of listed) {
      if (item.origin !== 'app' || (!everything && scopeOf(item.sessionId, item.project?.path) === 'all')) continue;
      for (const entry of await memo(item.file, () => appPrompts(item.file, item.sessionId))) add(entry, item.project?.path);
      if (told || performance.now() - started < earlyMs) continue;
      told = true;
      early?.([...all].sort(newestFirst));
    }
    const remote = (options.devices?.() ?? []).map((entry) => ({ ...entry, key: entry.text.trim() })).sort((a, b) => b.at - a.at);
    for (const entry of remote) if (entry.kind === 'sent') sentAt.set(entry.key, Math.max(entry.at, sentAt.get(entry.key) ?? entry.at));
    for (const row of withOwn(unsentRows.all(), sessionId, (id) => unsentOf.all(id))) {
      const parts = partsOf(row.parts);
      const time = Number(row.time);
      if ((sentAt.get(textOf(parts)) ?? -1) >= time) continue;
      const id = row.session_id === null ? null : String(row.session_id);
      add({ parts, sessionId: id, time, unsent: true }, String(row.project), sessionId === null && id === null);
    }
    const shown = new Set(all.map((entry) => textOf(entry.parts)));
    for (const entry of remote) {
      if (entry.key === '' || shown.has(entry.key) || (entry.kind === 'unsent' && (sentAt.get(entry.key) ?? -1) >= entry.at)) continue;
      shown.add(entry.key);
      all.push({ parts: [{ kind: 'text', text: entry.text }], sessionId: entry.remoteSession, time: entry.at, unsent: entry.kind === 'unsent', device: entry.deviceId, scope: 'all' });
    }
    return all;
  }

  return {
    unsent(project, sessionId, parts, owner) {
      const text = textOf(parts);
      if (text === '') return;
      if (owner !== undefined) removeOwner.run(owner);
      for (const row of unsentRows.all()) if (textOf(partsOf(row.parts)) === text) remove.run(String(row.id));
      insert.run(randomUUID(), project, sessionId, now(), JSON.stringify(parts), owner ?? null);
      const rows = ofProject.all().filter((row) => sameProject(String(row.project), project));
      for (const row of rows.slice(unsentKept)) remove.run(String(row.id));
    },
    drop(owner) {
      removeOwner.run(owner);
    },
    release(owner) {
      releaseOwner.run(owner);
    },
    async entries(sessionId, project) {
      const all = await gather(sessionId, project, false);
      const ordered = [...all.filter((entry) => entry.scope === 'session').sort(newestFirst), ...all.filter((entry) => entry.scope !== 'session').sort(newestFirst)];
      let lastSent: string | null = null;
      return ordered.flatMap(({ parts, sessionId: id, time, unsent, device }) => {
        const entry: HistoryEntry = { parts, sessionId: id, time, unsent, ...(device === undefined ? {} : { device }) };
        if (entry.unsent) return [entry];
        const value = draftText(entry.parts);
        const keep = value !== lastSent;
        lastSent = value;
        return keep ? [entry] : [];
      });
    },
    async search(sessionId, project, early) {
      return (await gather(sessionId, project, true, early)).sort(newestFirst);
    },
  };
}
