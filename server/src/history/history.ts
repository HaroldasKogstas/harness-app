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
};

export type History = {
  entries(sessionId: string | null, project: string | null): Promise<HistoryEntry[]>;
  search(sessionId: string | null, project: string | null): Promise<SearchEntry[]>;
  unsent(project: string, sessionId: string | null, parts: readonly DraftPart[]): void;
};

const unsentKept = 20;

const filesKept = 300;

export const sameProject = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const clean = (value: string): string => value.toLowerCase().replace(/\//g, '\\').replace(/\\+$/, '');
  return a != null && b != null && clean(a) === clean(b);
};

const partsOf = (data: unknown): DraftPart[] => z.array(DraftPart).catch([]).parse(typeof data === 'string' ? JSON.parse(data) : []);

async function appPrompts(file: string, sessionId: string): Promise<HistoryEntry[]> {
  let body: string;
  try {
    body = await fsp.readFile(file, 'utf8');
  } catch {
    return [];
  }
  const entries: HistoryEntry[] = [];
  for (const line of body.split('\n')) {
    if (!line.includes('"user"')) continue;
    let raw: { type?: string; isMeta?: boolean; isSidechain?: boolean; timestamp?: string; message?: { content?: unknown } };
    try {
      raw = JSON.parse(line) as typeof raw;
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

export function createHistory(options: HistoryOptions): History {
  const now = options.now ?? Date.now;
  const sent = options.db.prepare('SELECT session_id, sent_at, data FROM sent_prompts WHERE data IS NOT NULL');
  const unsentRows = options.db.prepare('SELECT project, session_id, time, parts FROM unsent_drafts');
  const insert = options.db.prepare('INSERT INTO unsent_drafts (id, project, session_id, time, parts) VALUES (?, ?, ?, ?, ?)');
  const ofProject = options.db.prepare('SELECT id, project FROM unsent_drafts ORDER BY time DESC');
  const remove = options.db.prepare('DELETE FROM unsent_drafts WHERE id = ?');
  const memo = fileMemo<HistoryEntry[]>(filesKept, []);
  const cliMemo = fileMemo<Awaited<ReturnType<typeof readCliHistory>>>(1, []);

  async function gather(sessionId: string | null, project: string | null, everything: boolean): Promise<SearchEntry[]> {
    const listed = options.sessions.list();
    const projectPath = project ?? listed.find((item) => item.sessionId === sessionId)?.project?.path ?? null;
    const projectOf = new Map(listed.map((item) => [item.sessionId, item.project?.path ?? null]));
    const scopeOf = (id: string | null, path: string | null | undefined): HistoryScope => (id !== null && id === sessionId ? 'session' : sameProject(path, projectPath) ? 'project' : 'all');
    const all: SearchEntry[] = [];
    const add = (entry: HistoryEntry, path: string | null | undefined): void => {
      const scope = scopeOf(entry.sessionId, path);
      if (everything || scope !== 'all') all.push({ ...entry, scope });
    };
    for (const row of sent.all()) {
      const id = String(row.session_id);
      add({ parts: partsOf(row.data), sessionId: id, time: Number(row.sent_at), unsent: false }, projectOf.get(id));
    }
    for (const row of unsentRows.all()) {
      add({ parts: partsOf(row.parts), sessionId: row.session_id === null ? null : String(row.session_id), time: Number(row.time), unsent: true }, String(row.project));
    }
    for (const prompt of await cliMemo(path.join(options.claudeFolder, 'history.jsonl'), () => readCliHistory(options.claudeFolder))) add({ parts: prompt.parts, sessionId: prompt.sessionId, time: prompt.time, unsent: false }, prompt.project);
    for (const item of listed) {
      if (item.origin !== 'app' || (!everything && scopeOf(item.sessionId, item.project?.path) === 'all')) continue;
      for (const entry of await memo(item.file, () => appPrompts(item.file, item.sessionId))) add(entry, item.project?.path);
    }
    return all;
  }

  return {
    unsent(project, sessionId, parts) {
      if (draftText(parts).trim() === '') return;
      insert.run(randomUUID(), project, sessionId, now(), JSON.stringify(parts));
      const rows = ofProject.all().filter((row) => sameProject(String(row.project), project));
      for (const row of rows.slice(unsentKept)) remove.run(String(row.id));
    },
    async entries(sessionId, project) {
      const all = await gather(sessionId, project, false);
      const newest = (a: SearchEntry, b: SearchEntry): number => b.time - a.time;
      const ordered = [...all.filter((entry) => entry.scope === 'session').sort(newest), ...all.filter((entry) => entry.scope !== 'session').sort(newest)];
      let lastSent: string | null = null;
      return ordered.flatMap(({ parts, sessionId: id, time, unsent }) => {
        const entry: HistoryEntry = { parts, sessionId: id, time, unsent };
        if (entry.unsent) return [entry];
        const value = draftText(entry.parts);
        const keep = value !== lastSent;
        lastSent = value;
        return keep ? [entry] : [];
      });
    },
    async search(sessionId, project) {
      return (await gather(sessionId, project, true)).sort((a, b) => b.time - a.time);
    },
  };
}
