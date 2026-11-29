import type { DatabaseSync } from 'node:sqlite';
import type { ContextView, SessionModel, TranscriptLine } from '@harness/extension-api';
import { newerChoice } from './new-sessions.ts';
import { modelFacts } from './usage/prices.ts';

export type ContextUsage = { model: string; rawMaxTokens: number; autoCompactThreshold?: number; isAutoCompactEnabled: boolean };

export type Context = {
  get(sessionId: string): Promise<ContextView | null>;
  record(sessionId: string, usage: ContextUsage): void;
  changed(sessionId: string): void;
  lines(sessionId: string, lines: ReadonlyArray<Omit<TranscriptLine, 'sidePath'>>): void;
  subscribe(listener: (sessionId: string) => void): () => void;
};

type LaunchValues = { model: string | null; effort: string | null; fastMode: boolean; savedAt?: number | null };

type Options = {
  db: DatabaseSync;
  readSession(file: string): Promise<SessionModel>;
  fileOf(sessionId: string): string | null;
  launchOf(sessionId: string): LaunchValues | null;
};

const synthetic = '<synthetic>';

const moves = (line: Omit<TranscriptLine, 'sidePath'>): boolean =>
  line.isSidechain !== true && line.agentId === undefined && (line.kind === 'prompt' || line.kind === 'compaction' || (line.type === 'assistant' && line.usage !== undefined && line.model !== synthetic));

const defaultWindow = 200_000;
const oneMillion = 1_000_000;

const baseModel = (model: string): string => model.replace(/\[[^\]]*\]$/, '');

const count = (value: unknown): number => (typeof value === 'number' ? value : 0);

const promptOf = (usage: Readonly<Record<string, unknown>>): number => count(usage.input_tokens) + count(usage.cache_creation_input_tokens) + count(usage.cache_read_input_tokens);

const modelKey = (model: string): string => modelFacts(baseModel(model))?.id ?? baseModel(model);

function largestPrompts(session: SessionModel): Map<string, number> {
  const largest = new Map<string, number>();
  for (const line of session.lines) {
    if (line.type !== 'assistant' || line.usage === undefined || line.model === undefined || line.model === synthetic || line.isSidechain === true) continue;
    largest.set(modelKey(line.model), Math.max(largest.get(modelKey(line.model)) ?? 0, promptOf(line.usage)));
  }
  return largest;
}

function lastReply(session: SessionModel) {
  const byUuid = new Map(session.lines.map((line) => [line.uuid, line]));
  for (let index = session.mainLine.length - 1; index >= 0; index--) {
    const line = byUuid.get(session.mainLine[index] ?? '');
    if (line?.type === 'assistant' && line.usage !== undefined && line.isSidechain !== true && line.model !== synthetic) return line;
  }
  return null;
}

export function openContext({ db, readSession, fileOf, launchOf }: Options): Context {
  const listeners = new Set<(sessionId: string) => void>();
  const pointOf = db.prepare('SELECT point, window FROM context_points WHERE model = ?');
  const windowOf = db.prepare('SELECT window FROM context_windows WHERE session_id = ?');
  const savePoint = db.prepare('INSERT INTO context_points (model, point, window) VALUES (?, ?, ?) ON CONFLICT (model) DO UPDATE SET point = excluded.point, window = excluded.window');
  const saveWindow = db.prepare('INSERT INTO context_windows (session_id, window) VALUES (?, ?) ON CONFLICT (session_id) DO UPDATE SET window = excluded.window');

  type Read = { reply: ReturnType<typeof lastReply>; largest: Map<string, number> };
  const reads = new Map<string, Promise<Read>>();

  function changed(sessionId: string): void {
    reads.delete(sessionId);
    for (const listener of listeners) listener(sessionId);
  }

  function readOf(sessionId: string, file: string): Promise<Read> {
    const kept = reads.get(sessionId);
    if (kept !== undefined) return kept;
    const read = readSession(file).then((session) => ({ reply: lastReply(session), largest: largestPrompts(session) }));
    reads.set(sessionId, read);
    read.catch(() => reads.get(sessionId) === read && reads.delete(sessionId));
    return read;
  }

  function windowFor(model: string, largest: Map<string, number>): number {
    if (model.endsWith('[1m]')) return oneMillion;
    const table = modelFacts(baseModel(model))?.contextWindow ?? defaultWindow;
    return (largest.get(modelKey(model)) ?? 0) > table ? oneMillion : table;
  }

  return {
    async get(sessionId) {
      const file = fileOf(sessionId);
      if (file === null) return null;
      const { reply, largest } = await readOf(sessionId, file);
      const launch = launchOf(sessionId);
      const replyAt = Date.parse(reply?.timestamp ?? '');
      const chosen = newerChoice(launch ?? { model: null, effort: null }, reply?.model === undefined ? null : { model: reply.model, effort: reply.effort ?? null, at: Number.isNaN(replyAt) ? null : replyAt });
      const model = chosen.model ?? reply?.model ?? null;
      const usage = reply?.usage ?? {};
      const length = reply === null ? null : promptOf(usage);
      const saved = windowOf.get(sessionId) as { window: number } | undefined;
      const seen = model === null ? 0 : (largest.get(modelKey(model)) ?? 0);
      const window = saved !== undefined && saved.window >= seen ? saved.window : model === null ? defaultWindow : windowFor(model, largest);
      const pointRow = model === null ? undefined : (pointOf.get(baseModel(model)) as { point: number | null; window: number | null } | undefined);
      const point = pointRow === undefined || pointRow.window !== window ? null : (pointRow.point ?? window);
      return {
        model,
        modelName: model === null ? null : (modelFacts(baseModel(model))?.name ?? model),
        effort: chosen.effort ?? reply?.effort ?? null,
        fast: launch === null ? usage.speed === 'fast' : launch.fastMode,
        length,
        window,
        point,
        percent: length === null ? null : (length * 100) / window,
        usable: length === null || point === null ? null : (length * 100) / point,
      };
    },
    record(sessionId, usage) {
      savePoint.run(baseModel(usage.model), usage.isAutoCompactEnabled ? (usage.autoCompactThreshold ?? null) : null, usage.rawMaxTokens);
      saveWindow.run(sessionId, usage.rawMaxTokens);
      changed(sessionId);
    },
    changed,
    lines(sessionId, lines) {
      if (lines.some(moves)) changed(sessionId);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
