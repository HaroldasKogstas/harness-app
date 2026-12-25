import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import type { PromptRecords } from '@harness/extension-api';
import { Draft, DraftPart } from '@harness/protocol/draft';
import type { ListedSession } from '@harness/protocol/sessions';
import { fileMemo } from '../file-memo.ts';
import { readCliHistory } from '../history/cli-history.ts';
import { callEach } from '../listeners.ts';
import type { PromptText } from '../search/prompt-rows.ts';
import type { IndexChange } from '../search/search-index.ts';
import { mergePrompts, type PromptTab } from './merge.ts';

export type PromptRecordsOptions = {
  db: DatabaseSync;
  claudeFolder: string;
  index: { prompts(sessions: readonly string[] | null): Promise<PromptText[] | null>; onChange(listener: (change: IndexChange) => void): () => void };
  sessions: { list(): readonly ListedSession[]; olderFiles(sessionId: string): readonly string[] };
  tabs: () => ReadonlyMap<string, PromptTab>;
  waitMs?: number;
};

const partsOf = (data: unknown): DraftPart[] => {
  if (typeof data !== 'string') return [];
  try {
    return z.array(DraftPart).catch([]).parse(JSON.parse(data));
  } catch {
    return [];
  }
};

function draftPartsOf(data: unknown, text: unknown): DraftPart[] {
  try {
    const parsed = Draft.safeParse(JSON.parse(String(data)));
    if (parsed.success) return parsed.data.parts;
  } catch {}
  return typeof text === 'string' && text !== '' ? [{ kind: 'text', text }] : [];
}

const grouped = (rows: readonly PromptText[]): Map<string, PromptText[]> => Map.groupBy(rows, (row) => row.session);

export function createPromptRecords(options: PromptRecordsOptions): PromptRecords & { close(): void } {
  const { db } = options;
  const times = db.prepare('SELECT uuid, session_id, time FROM usage_prompts');
  const sent = db.prepare('SELECT session_id, uuid, sent_at, data FROM sent_prompts WHERE data IS NOT NULL');
  const kept = db.prepare('SELECT id, project, session_id, time, parts, owner FROM unsent_drafts');
  const drafts = db.prepare("SELECT owner, text, data, saved_at FROM drafts WHERE trim(text) != ''");
  const stashes = db.prepare('SELECT owner, parts FROM stashes');
  const dialogRuns = db.prepare('SELECT session_id FROM dialog_runs');
  const recorded = db.prepare('SELECT session_id, project FROM usage_sessions WHERE project IS NOT NULL');
  const cliMemo = fileMemo<Awaited<ReturnType<typeof readCliHistory>>>(1, []);
  const listeners = new Set<() => void>();
  let texts = new Map<string, PromptText[]>();
  let loaded: Promise<void> | null = null;
  const dirty = new Set<string>();
  let timer: NodeJS.Timeout | undefined;
  let chain = Promise.resolve();

  const load = (): Promise<void> =>
    (loaded ??= (async () => {
      const rows = await options.index.prompts(null).catch((error: unknown) => {
        loaded = null;
        throw error;
      });
      if (rows === null) loaded = null;
      else texts = grouped(rows);
    })());

  async function flush(): Promise<void> {
    const sessions = [...dirty];
    dirty.clear();
    await load();
    const rows = await options.index.prompts(sessions);
    if (rows === null) return;
    const fresh = grouped(rows);
    let changed = false;
    for (const session of sessions) {
      const next = fresh.get(session) ?? [];
      if (JSON.stringify(next) === JSON.stringify(texts.get(session) ?? [])) continue;
      changed = true;
      if (next.length === 0) texts.delete(session);
      else texts.set(session, next);
    }
    if (changed) callEach(listeners, []);
  }

  const stop = options.index.onChange(({ sessions, prompts }) => {
    if (!prompts) return;
    for (const session of sessions) dirty.add(session);
    timer ??= setTimeout(() => {
      timer = undefined;
      chain = chain.then(flush, flush);
    }, options.waitMs ?? 500).unref();
  });
  void load().catch(() => {});

  return {
    async list() {
      await load();
      const listed = options.sessions.list();
      const projects = new Map(listed.map((session) => [session.sessionId, session.project?.path ?? null]));
      const newest = new Map(listed.flatMap((session) => options.sessions.olderFiles(session.sessionId).map((file) => [path.basename(file, '.jsonl'), session.sessionId] as const)));
      const dialogs = new Set(dialogRuns.all().map((row) => String(row.session_id)));
      const cli = await cliMemo(path.join(options.claudeFolder, 'history.jsonl'), () => readCliHistory(options.claudeFolder));
      return mergePrompts({
        texts: [...texts.values()].flat(),
        times: times.all().map((row) => ({ uuid: String(row.uuid), sessionId: String(row.session_id), time: row.time === null ? null : Number(row.time) })),
        sent: sent.all().map((row) => ({ sessionId: String(row.session_id), uuid: String(row.uuid), time: Number(row.sent_at), parts: partsOf(row.data) })),
        cli,
        kept: kept.all().map((row) => ({ id: String(row.id), owner: row.owner === null ? null : String(row.owner), project: String(row.project), sessionId: row.session_id === null ? null : String(row.session_id), time: Number(row.time), parts: partsOf(row.parts) })),
        drafts: drafts.all().map((row) => ({ owner: String(row.owner), parts: draftPartsOf(row.data, row.text), savedAt: row.saved_at === null ? null : Number(row.saved_at) })),
        stashes: stashes.all().map((row) => ({ owner: String(row.owner), parts: partsOf(row.parts) })),
        projects,
        recorded: new Map(recorded.all().map((row) => [String(row.session_id), String(row.project)])),
        newest: (sessionId) => newest.get(sessionId),
        hidden: (sessionId) => dialogs.has(sessionId) && !projects.has(sessionId),
        tabs: options.tabs(),
      });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close() {
      stop();
      clearTimeout(timer);
    },
  };
}
