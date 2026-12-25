import type { DatabaseSync } from 'node:sqlite';
import type { ContextView, SessionModel, TranscriptLine } from '@harness/extension-api';
import { newerChoice } from './new-sessions.ts';
import { modelFacts } from './usage/prices.ts';

export type ContextUsage = { model: string; rawMaxTokens: number; autoCompactThreshold?: number; isAutoCompactEnabled: boolean };

export type Context = {
  get(sessionId: string): Promise<ContextView | null>;
  record(sessionId: string, usage: ContextUsage): void;
  reported(sessionId: string): { window: number; point: number } | null;
  forget(which: (sessionId: string) => boolean): void;
  changed(sessionId: string): void;
  lines(sessionId: string, lines: ReadonlyArray<Omit<TranscriptLine, 'sidePath'>>): void;
  subscribe(listener: (sessionId: string, pointMoved: boolean) => void): () => void;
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

const families = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/;

function nameOf(model: string): string {
  const [, family = '', major, minor] = families.exec(model) ?? [];
  return family === '' ? model : `${family.charAt(0).toUpperCase()}${family.slice(1)} ${major}${minor === undefined ? '' : `.${minor}`}`;
}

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
  const main = session.mainLine.flatMap((uuid) => byUuid.get(uuid) ?? []);
  const at = main.findLastIndex((line) => line.type === 'assistant' && line.usage !== undefined && line.isSidechain !== true && line.model !== synthetic);
  const line = main[at];
  return line === undefined ? null : { ...line, askedAt: main.slice(0, at).findLast((before) => before.type === 'user' && before.isSidechain !== true)?.timestamp ?? line.timestamp };
}

export function openContext({ db, readSession, fileOf, launchOf }: Options): Context {
  const listeners = new Set<(sessionId: string, pointMoved: boolean) => void>();
  const pointOf = db.prepare('SELECT point, window FROM context_points WHERE model = ?');
  const windowOf = db.prepare('SELECT window, point FROM context_windows WHERE session_id = ?');
  const savePoint = db.prepare('INSERT INTO context_points (model, point, window) VALUES (?, ?, ?) ON CONFLICT (model) DO UPDATE SET point = excluded.point, window = excluded.window');
  const saveWindow = db.prepare('INSERT INTO context_windows (session_id, window, point) VALUES (?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET window = excluded.window, point = excluded.point');
  const forgetPoint = db.prepare('UPDATE context_windows SET point = NULL WHERE session_id = ?');
  const pointsOf = db.prepare('SELECT session_id FROM context_windows WHERE point IS NOT NULL');

  type Read = { reply: ReturnType<typeof lastReply>; largest: Map<string, number> };
  const reads = new Map<string, Promise<Read>>();

  function changed(sessionId: string, pointMoved = false): void {
    reads.delete(sessionId);
    for (const listener of listeners) listener(sessionId, pointMoved);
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
      const replyAt = Date.parse(reply?.askedAt ?? '');
      const chosen = newerChoice(launch ?? { model: null, effort: null }, reply?.model === undefined ? null : { model: reply.model, effort: reply.effort ?? null, at: Number.isNaN(replyAt) ? null : replyAt });
      const model = chosen.model ?? reply?.model ?? null;
      const usage = reply?.usage ?? {};
      const length = reply === null ? null : promptOf(usage);
      const saved = windowOf.get(sessionId) as { window: number; point: number | null } | undefined;
      const own = saved?.point ?? null;
      const seen = model === null ? 0 : (largest.get(modelKey(model)) ?? 0);
      const window = saved !== undefined && (own !== null || saved.window >= seen) ? saved.window : model === null ? defaultWindow : windowFor(model, largest);
      const pointRow = model === null || own !== null ? undefined : (pointOf.get(baseModel(model)) as { point: number | null; window: number | null } | undefined);
      const point = own ?? (pointRow === undefined || pointRow.window !== window ? null : (pointRow.point ?? window));
      return {
        model,
        modelName: model === null ? null : (modelFacts(baseModel(model))?.name ?? nameOf(baseModel(model))),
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
      const before = windowOf.get(sessionId) as { window: number; point: number | null } | undefined;
      const point = usage.isAutoCompactEnabled ? (usage.autoCompactThreshold ?? null) : usage.rawMaxTokens;
      saveWindow.run(sessionId, usage.rawMaxTokens, point);
      changed(sessionId, before?.window !== usage.rawMaxTokens || before.point !== point);
    },
    reported(sessionId) {
      const row = windowOf.get(sessionId) as { window: number; point: number | null } | undefined;
      return row === undefined || row.point === null ? null : { window: row.window, point: row.point };
    },
    forget(which) {
      for (const row of pointsOf.all() as Array<{ session_id: string }>) {
        if (!which(row.session_id)) continue;
        forgetPoint.run(row.session_id);
        changed(row.session_id);
      }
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
