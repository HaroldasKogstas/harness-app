import fs from 'node:fs';
import type { NewHarnessEvent } from '../harness-events.ts';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import type { LinesEvent, ListedSession, Origin, SessionList, SessionListEvent, TranscriptEvent, TranscriptFile, TranscriptReader } from '@harness/extension-api';
import type { Log } from '@harness/protocol/log';
import { limitKind, noWords, type FillProgress, type SessionTotals, type UsageRanks, type UsageStats, type WordCounts, type WordSums, type WordsQuery } from '@harness/protocol/usage';
import { readPlanUsageHistory } from '../app-data/plan-usage-history.ts';
import type { SentPrompts } from '../sent-prompts.ts';
import { callEach } from '../listeners.ts';
import { createReading, readBuffer } from '../transcript/lines.ts';
import type { Reading } from './limits.ts';
import { costOf } from './prices.ts';
import { idleGapMs, readAgentType, rowsOf, textOrNull, wordsRule, type LineRows, type TurnOp } from './rows.ts';
import { createHeatmap, createRanks, createStats } from './stats.ts';
import { sumRows, sumWords, type SumRow, type SumsQuery, type UsageSums, type WordRow } from './sums.ts';

export type UsageRecordOptions = {
  db: DatabaseSync;
  transcripts: Pick<TranscriptReader, 'subscribe'>;
  sessions: Pick<SessionList, 'list' | 'subscribe'>;
  device: string;
  claudeFolder: string;
  appDataFolder: string | null;
  events: { emit(event: NewHarnessEvent): void };
  sentPrompts?: Pick<SentPrompts, 'all'>;
  running?: (sessionId: string) => boolean;
  now?: () => number;
  log?: Log;
  fillWorker?: URL;
};

export type { FillProgress, SessionTotals } from '@harness/protocol/usage';

export type FillJob = { projects: string; sentPrompts: string[]; skips: Record<string, number>; wordsOnly: boolean; done: string[] };

export type FromFillWorker =
  | { type: 'total'; total: number }
  | { type: 'rows'; rows: LineRows }
  | { type: 'session-done' }
  | { type: 'file-done'; file: string }
  | { type: 'skipped'; file: string; error: string }
  | { type: 'done'; partialBefore: number | null };

export type RecordSession = { sessionId: string; name: string | null; project: string | null; origin: Origin; device: string | null; started: number | null };

export type RecordReply = {
  messageId: string;
  agentId: string | null;
  agentType: string | null;
  device: string;
  time: number | null;
  model: string | null;
  effort: string | null;
  speed: string | null;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  webSearches: number;
  toolCalls: string[];
  linesAdded: number;
  linesRemoved: number;
};

export type RecordPrompt = { time: number | null; device: string };

export type RecordCompaction = { time: number | null; trigger: string | null; device: string };

export type RecordApiError = { time: number | null; error: string | null; limitHit: boolean; device: string };

export type RecordLimitReading = { limit: string; percent: number; resetsAt: number | null; asOf: number; source: string; device: string };

export type LimitHit = { sessionId: string; limit: string; resetsAt: number | null; time: number | null };

export type SessionRows = { session: RecordSession | null; replies: RecordReply[]; prompts: RecordPrompt[]; compactions: RecordCompaction[]; apiErrors: RecordApiError[] };

export type UsageRecord = {
  ready: Promise<void>;
  progress(): FillProgress;
  subscribe(listener: (progress: FillProgress) => void): () => void;
  onChange(listener: () => void): () => void;
  rows(sessionId: string): SessionRows;
  totals(sessionId: string): SessionTotals;
  sums(query: SumsQuery): UsageSums;
  wordSums(query: WordsQuery): WordSums;
  stats(range: { from: number; to: number }): UsageStats;
  heatmap(): UsageStats['heatmap'];
  ranks(): UsageRanks;
  words(sessionId: string): WordCounts;
  repliedAfter(sessionId: string, time: number): boolean;
  modelBefore(sessionId: string, time: number): string | null;
  limitReadings(): RecordLimitReading[];
  limitHits(): LimitHit[];
  addHit(hit: LimitHit): void;
  onHit(listener: (hit: LimitHit) => void): () => void;
  onRejected(listener: (hit: LimitHit) => void): () => void;
  addReadings(readings: readonly Reading[]): void;
  latestReadings(): Reading[];
  partialBefore(): number | null;
  skip(file: string, size: number): void;
  close(): Promise<void>;
};

const timeOrNull = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));

function uuidsIn(file: string, from: number, to: number): Set<string> {
  const buffer = Buffer.alloc(to - from);
  const fd = fs.openSync(file, 'r');
  try {
    fs.readSync(fd, buffer, 0, buffer.length, from);
  } finally {
    fs.closeSync(fd);
  }
  const reading = createReading();
  readBuffer(buffer, reading);
  return new Set(reading.lines.map((line) => line.uuid));
}

export function openUsageRecord(options: UsageRecordOptions): UsageRecord {
  const { db, device } = options;
  const upsertSession = db.prepare(
    'INSERT INTO usage_sessions (session_id, name, project, origin, device, started) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET name = excluded.name, project = excluded.project, origin = excluded.origin, device = excluded.device, started = excluded.started',
  );
  const tokens = (table: string): string => `${table}.input_tokens + ${table}.output_tokens + ${table}.cache_read_tokens + ${table}.cache_write_5m_tokens + ${table}.cache_write_1h_tokens`;
  const upsertReply = db.prepare(
    'INSERT INTO usage_replies (message_id, session_id, agent_id, agent_type, device, time, model, effort, speed, input_tokens, output_tokens, cache_read_tokens, cache_write_5m_tokens, cache_write_1h_tokens, web_searches) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT (message_id) DO UPDATE SET time = excluded.time, model = excluded.model, effort = excluded.effort, speed = excluded.speed, input_tokens = excluded.input_tokens, output_tokens = excluded.output_tokens, cache_read_tokens = excluded.cache_read_tokens, cache_write_5m_tokens = excluded.cache_write_5m_tokens, cache_write_1h_tokens = excluded.cache_write_1h_tokens, web_searches = excluded.web_searches ' +
      `WHERE ${tokens('excluded')} > ${tokens('usage_replies')}`,
  );
  const fillAgentType = db.prepare('UPDATE usage_replies SET agent_type = ? WHERE session_id = ? AND agent_id = ? AND agent_type IS NULL');
  const insertToolCall = db.prepare('INSERT INTO usage_tool_calls (tool_use_id, message_id, name, device) VALUES (?, ?, ?, ?) ON CONFLICT (tool_use_id) DO NOTHING');
  const setChangedLines = db.prepare('UPDATE usage_tool_calls SET lines_added = ?, lines_removed = ? WHERE tool_use_id = ?');
  const insertPrompt = db.prepare('INSERT INTO usage_prompts (uuid, session_id, device, time, words, chars) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (uuid) DO UPDATE SET words = excluded.words, chars = excluded.chars');
  const insertText = db.prepare('INSERT INTO usage_reply_texts (message_id, text_key, session_id, time, words, chars) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (message_id, text_key) DO NOTHING');
  const selectReplyAfter = db.prepare('SELECT message_id FROM usage_replies WHERE session_id = ? AND agent_id IS NULL AND time > ? LIMIT 1');
  const selectModelBefore = db.prepare('SELECT model FROM usage_replies WHERE session_id = ? AND agent_id IS NULL AND model IS NOT NULL AND time <= ? ORDER BY time DESC LIMIT 1');
  const selectWords = db.prepare(
    "SELECT 'you' AS who, COALESCE(SUM(words), 0) AS words, COALESCE(SUM(chars), 0) AS chars FROM usage_prompts WHERE session_id = ? UNION ALL SELECT 'claude', COALESCE(SUM(words), 0), COALESCE(SUM(chars), 0) FROM usage_reply_texts WHERE session_id = ?",
  );
  const insertCompaction = db.prepare('INSERT INTO usage_compactions (uuid, session_id, device, time, trigger) VALUES (?, ?, ?, ?, ?) ON CONFLICT (uuid) DO NOTHING');
  const insertApiError = db.prepare('INSERT INTO usage_api_errors (uuid, session_id, device, time, error, limit_hit) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (uuid) DO NOTHING');
  const insertHit = db.prepare('INSERT INTO usage_limit_hits (session_id, limit_kind, resets_at, device, time) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING');
  const selectHits = db.prepare('SELECT session_id, limit_kind, resets_at, time FROM usage_limit_hits ORDER BY time, rowid');
  const insertReading = db.prepare('INSERT INTO usage_limit_readings (limit_kind, as_of, source, device, percent, resets_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING');
  const selectWordRows = db.prepare(
    "SELECT 'you' AS who, time, words, chars FROM usage_prompts WHERE time >= ? AND time < ? UNION ALL SELECT 'claude', MIN(time), SUM(words), SUM(chars) FROM usage_reply_texts WHERE time >= ? AND time < ? GROUP BY message_id",
  );
  const upsertFill = db.prepare('INSERT INTO usage_fills (path, partial_before, words) VALUES (?, ?, ?) ON CONFLICT (path) DO UPDATE SET partial_before = excluded.partial_before, words = excluded.words');
  const markWords = db.prepare('UPDATE usage_fills SET words = ? WHERE path = ?');
  const insertWordFile = db.prepare('INSERT INTO usage_word_files (path, words_rule) VALUES (?, ?) ON CONFLICT (path) DO UPDATE SET words_rule = excluded.words_rule');
  const selectWordFiles = db.prepare('SELECT path FROM usage_word_files WHERE words_rule = ?');
  const clearWordFiles = db.prepare('DELETE FROM usage_word_files');
  const selectFill = db.prepare('SELECT partial_before, words FROM usage_fills WHERE path = ?');
  const upsertSkip = db.prepare('INSERT INTO usage_skips (path, size) VALUES (?, ?) ON CONFLICT (path) DO UPDATE SET size = excluded.size');
  const selectSkip = db.prepare('SELECT size FROM usage_skips WHERE path = ?');
  const selectSkips = db.prepare('SELECT path, size FROM usage_skips');
  const closeTurns = db.prepare('UPDATE usage_turns SET ended = last_line WHERE session_id = ? AND ended IS NULL AND started < ?');
  const insertTurn = db.prepare('INSERT INTO usage_turns (start_uuid, session_id, device, started, ended, last_line) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (start_uuid) DO NOTHING');
  const endTurn = db.prepare('UPDATE usage_turns SET ended = ?, last_line = MAX(last_line, ?) WHERE session_id = ? AND ended IS NULL AND started <= ?');
  const touchTurn = db.prepare('UPDATE usage_turns SET last_line = MAX(last_line, ?) WHERE session_id = ? AND ended IS NULL AND started <= ?');
  const closeIdleTurns = db.prepare('UPDATE usage_turns SET ended = last_line WHERE session_id = ? AND ended IS NULL AND ? - last_line >= ?');
  const selectTurns = db.prepare('SELECT started, ended, last_line FROM usage_turns WHERE session_id = ?');
  const selectSumRows = db.prepare(
    'SELECT r.session_id, r.agent_id, r.time, r.model, r.effort, r.speed, r.input_tokens, r.output_tokens, r.cache_read_tokens, r.cache_write_5m_tokens, r.cache_write_1h_tokens, r.web_searches, s.name, s.project, s.origin FROM usage_replies r LEFT JOIN usage_sessions s ON s.session_id = r.session_id WHERE r.time >= ? AND r.time < ?',
  );
  const selectSession = db.prepare('SELECT name, project, origin, device, started FROM usage_sessions WHERE session_id = ?');
  const selectReplies = db.prepare(
    'SELECT message_id, agent_id, agent_type, device, time, model, effort, speed, input_tokens, output_tokens, cache_read_tokens, cache_write_5m_tokens, cache_write_1h_tokens, web_searches FROM usage_replies WHERE session_id = ? ORDER BY time, rowid',
  );
  const selectPrompts = db.prepare("SELECT device, time FROM usage_prompts WHERE session_id = ? AND uuid NOT LIKE 'command:%' ORDER BY time, rowid");
  const selectCompactions = db.prepare('SELECT device, time, trigger FROM usage_compactions WHERE session_id = ? ORDER BY time, rowid');
  const selectApiErrors = db.prepare('SELECT device, time, error, limit_hit FROM usage_api_errors WHERE session_id = ? ORDER BY time, rowid');
  const selectToolCalls = db.prepare(
    'SELECT usage_tool_calls.message_id, usage_tool_calls.name, usage_tool_calls.lines_added, usage_tool_calls.lines_removed FROM usage_tool_calls JOIN usage_replies ON usage_replies.message_id = usage_tool_calls.message_id WHERE usage_replies.session_id = ? ORDER BY usage_tool_calls.rowid',
  );
  const selectLatestReadings = db.prepare(
    'SELECT r.limit_kind, r.as_of, r.source, r.percent, r.resets_at FROM usage_limit_readings r JOIN (SELECT limit_kind, MAX(as_of) AS as_of FROM usage_limit_readings GROUP BY limit_kind) n ON n.limit_kind = r.limit_kind AND n.as_of = r.as_of ORDER BY r.limit_kind, r.rowid',
  );
  const selectReadings = db.prepare('SELECT limit_kind, as_of, source, device, percent, resets_at FROM usage_limit_readings ORDER BY as_of, limit_kind, source');

  const totalChanges = db.prepare('SELECT total_changes() AS n');
  let version = 0;
  const agentTypes = new Map<string, string>();
  const heatmapOf = createHeatmap(db, () => version);
  const statsOf = createStats(db, heatmapOf, () => version);
  const ranksOf = createRanks(db, () => version);
  const projects = path.join(options.claudeFolder, 'projects');
  const listeners = new Set<(progress: FillProgress) => void>();
  let current: FillProgress = { filling: false, done: 0, total: 0 };
  const changeListeners = new Set<() => void>();
  const hitListeners = new Set<(hit: LimitHit) => void>();
  const rejectedListeners = new Set<(hit: LimitHit) => void>();
  let changeTimer: NodeJS.Timeout | undefined;
  let worker: Worker | undefined;
  let closed = false;

  function inTransaction(write: () => void): void {
    db.exec('BEGIN');
    try {
      write();
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function changed(): void {
    if (changeTimer !== undefined || changeListeners.size === 0) return;
    changeTimer = setTimeout(() => {
      changeTimer = undefined;
      callEach(changeListeners, []);
    }, 200);
    changeTimer.unref();
  }

  function recordHit(hit: LimitHit): boolean {
    return Number(insertHit.run(hit.sessionId, hit.limit, hit.resetsAt ?? 0, device, hit.time).changes) > 0;
  }

  function writeWords(rows: LineRows): void {
    for (const row of rows.prompts) insertPrompt.run(row.uuid, row.sessionId, device, row.time, row.words, row.chars);
    for (const row of rows.texts) insertText.run(row.messageId, row.key, row.sessionId, row.time, row.words, row.chars);
  }

  function write(rows: LineRows, live = true, wordsOnly = false): void {
    const before = Number(totalChanges.get()?.n);
    writeRows(rows, live, wordsOnly);
    if (Number(totalChanges.get()?.n) === before) return;
    version++;
    changed();
  }

  function writeRows(rows: LineRows, live: boolean, wordsOnly: boolean): void {
    if (wordsOnly) {
      inTransaction(() => writeWords(rows));
      return;
    }
    const fresh: LimitHit[] = [];
    const rejected: LimitHit[] = [];
    inTransaction(() => {
      for (const row of rows.toolCalls) insertToolCall.run(row.toolUseId, row.messageId, row.name, device);
      for (const row of rows.replies) {
        upsertReply.run(row.messageId, row.sessionId, row.agentId, row.agentType, device, row.time, row.model, row.effort, row.speed, row.input, row.output, row.cacheRead, row.cacheWrite5m, row.cacheWrite1h, row.webSearches);
      }
      for (const row of rows.changedLines) setChangedLines.run(row.added, row.removed, row.toolUseId);
      writeWords(rows);
      for (const row of rows.compactions) insertCompaction.run(row.uuid, row.sessionId, device, row.time, row.trigger);
      for (const row of rows.apiErrors) {
        insertApiError.run(row.uuid, row.sessionId, device, row.time, row.error, row.limitHit ? 1 : 0);
        const hit = { sessionId: row.sessionId, limit: row.limit ?? 'unknown', resetsAt: row.resetsAt, time: row.time };
        if (!row.limitHit) continue;
        rejected.push(hit);
        if (recordHit(hit)) fresh.push(hit);
      }
      for (const op of rows.turns) writeTurn(op);
    });
    if (live) for (const hit of fresh) callEach(hitListeners, [hit]);
    if (live) for (const hit of rejected) callEach(rejectedListeners, [hit]);
  }

  function writeTurn(op: TurnOp): void {
    if (op.type === 'duration') {
      insertTurn.run(op.uuid, op.sessionId, device, op.start, op.end, op.end);
    } else if (op.type === 'start') {
      closeTurns.run(op.sessionId, op.time);
      insertTurn.run(op.uuid, op.sessionId, device, op.time, null, op.time);
    } else if (op.type === 'end') {
      closeIdleTurns.run(op.sessionId, op.time, idleGapMs);
      endTurn.run(op.time, op.time, op.sessionId, op.time);
    } else {
      closeIdleTurns.run(op.sessionId, op.time, idleGapMs);
      touchTurn.run(op.time, op.sessionId, op.time);
    }
  }

  function workMs(sessionId: string): number {
    const now = options.now?.() ?? Date.now();
    let sum = 0;
    for (const turn of selectTurns.all(sessionId)) {
      const last = Number(turn.last_line ?? turn.started);
      const end = turn.ended !== null ? Number(turn.ended) : options.running?.(sessionId) === true ? Math.max(now, last) : last;
      sum += end - Number(turn.started);
    }
    return sum;
  }

  function addSession(session: ListedSession): void {
    upsertSession.run(session.sessionId, session.name, session.project?.path ?? null, session.origin, session.device, session.created);
  }

  function onSessions(event: SessionListEvent): void {
    if (event.type !== 'session-removed') addSession(event.session);
  }

  function agentTypeOf(subagentFile: string): string | null {
    const known = agentTypes.get(subagentFile);
    if (known !== undefined) return known;
    const found = readAgentType(subagentFile);
    if (found !== null) agentTypes.set(subagentFile, found);
    return found;
  }

  function onMeta(file: TranscriptFile): void {
    const agentId = /^agent-(.+)\.meta\.json$/.exec(path.basename(file.path))?.[1];
    if (agentId === undefined || path.basename(path.dirname(file.path)) !== 'subagents') return;
    const found = agentTypeOf(path.join(path.dirname(file.path), `agent-${agentId}.jsonl`));
    if (found !== null) fillAgentType.run(found, file.sessionId, agentId);
  }

  function keptLines(event: LinesEvent): LinesEvent['lines'] {
    const skip = selectSkip.get(event.file.path);
    if (skip === undefined || event.from >= Number(skip.size)) return event.lines;
    if (event.to <= Number(skip.size)) return [];
    const skipped = uuidsIn(event.file.path, event.from, Number(skip.size));
    return event.lines.filter((line) => !skipped.has(line.uuid));
  }

  function onTranscript(event: TranscriptEvent): void {
    if (event.type !== 'lines') {
      if (event.type !== 'gone' && event.file.kind === 'session-file') onMeta(event.file);
      return;
    }
    write(rowsOf(keptLines(event), event.file, event.file.kind === 'subagent' ? agentTypeOf(event.file.path) : null));
  }

  function report(progress: FillProgress): void {
    changed();
    current = progress;
    callEach(listeners, [progress]);
  }

  function addAppHistory(): void {
    const history = readPlanUsageHistory(options.appDataFolder);
    if (history.problem !== null) options.events.emit({ kind: 'format-changed', format: 'plan-usage-history', detail: history.problem });
    inTransaction(() => {
      for (const sample of history.samples) {
        insertReading.run('five_hour', sample.t, 'app-history', device, sample.fiveHour, null);
        insertReading.run('seven_day', sample.t, 'app-history', device, sample.sevenDay, null);
      }
    });
  }

  function onFill(message: FromFillWorker, wordsOnly: boolean): void {
    if (closed) return;
    if (message.type === 'total') report({ filling: true, done: 0, total: message.total });
    else if (message.type === 'rows') write(message.rows, false, wordsOnly);
    else if (message.type === 'session-done') report({ ...current, done: current.done + 1 });
    else if (message.type === 'file-done') {
      if (wordsOnly) insertWordFile.run(message.file, wordsRule);
    }
    else if (message.type === 'skipped') options.log?.('usage-fill-skipped', { file: message.file, error: message.error });
    else {
      if (wordsOnly) markWords.run(wordsRule, projects);
      else upsertFill.run(projects, message.partialBefore, wordsRule);
      clearWordFiles.run();
      report({ ...current, filling: false });
    }
  }

  function fill(wordsOnly: boolean): Promise<void> {
    if (!wordsOnly) addAppHistory();
    const skips = Object.fromEntries(selectSkips.all().map((row) => [String(row.path), Number(row.size)]));
    const done = wordsOnly ? selectWordFiles.all(wordsRule).map((row) => String(row.path)) : [];
    const job: FillJob = { projects, sentPrompts: [...(options.sentPrompts?.all() ?? [])], skips, wordsOnly, done };
    return new Promise((resolve) => {
      const pending: FromFillWorker[] = [];
      let draining = false;
      let exited = false;
      let failed = false;
      const finish = (): void => {
        if (failed && current.filling && !closed) report({ ...current, filling: false });
        resolve();
      };
      const drain = (): void => {
        const message = pending.shift();
        if (message !== undefined && !closed) onFill(message, wordsOnly);
        if (closed) pending.length = 0;
        if (pending.length > 0) {
          setImmediate(drain);
          return;
        }
        draining = false;
        if (exited) finish();
      };
      worker = new Worker(options.fillWorker ?? new URL('./worker.ts', import.meta.url), { workerData: job });
      worker.on('message', (message: FromFillWorker) => {
        pending.push(message);
        if (draining) return;
        draining = true;
        setImmediate(drain);
      });
      worker.once('error', (error) => {
        failed = true;
        options.log?.('usage-fill-failed', { error: String(error) });
      });
      worker.once('exit', () => {
        worker = undefined;
        exited = true;
        if (!draining) finish();
      });
    });
  }

  inTransaction(() => {
    for (const session of options.sessions.list()) addSession(session);
  });
  const unsubscribe = options.transcripts.subscribe(onTranscript);
  const unsubscribeSessions = options.sessions.subscribe(onSessions);
  const filled = selectFill.get(projects);
  const ready = filled === undefined ? fill(false) : Number(filled.words) < wordsRule ? fill(true) : Promise.resolve();

  function words(sessionId: string): WordCounts {
    const counts = { ...noWords };
    for (const row of selectWords.all(sessionId, sessionId)) counts[row.who === 'you' ? 'you' : 'claude'] = { words: Number(row.words), chars: Number(row.chars) };
    return counts;
  }

  return {
    ready,
    progress: () => current,
    onChange(listener) {
      changeListeners.add(listener);
      return () => changeListeners.delete(listener);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    rows(sessionId) {
      const calls = new Map<string, { names: string[]; added: number; removed: number }>();
      for (const row of selectToolCalls.all(sessionId)) {
        const messageId = String(row.message_id);
        const known = calls.get(messageId) ?? { names: [], added: 0, removed: 0 };
        calls.set(messageId, { names: [...known.names, String(row.name)], added: known.added + Number(row.lines_added), removed: known.removed + Number(row.lines_removed) });
      }
      const session = selectSession.get(sessionId);
      return {
        session:
          session === undefined
            ? null
            : { sessionId, name: textOrNull(session.name), project: textOrNull(session.project), origin: String(session.origin) as Origin, device: textOrNull(session.device), started: timeOrNull(session.started) },
        replies: selectReplies.all(sessionId).map((row) => {
          const call = calls.get(String(row.message_id));
          return {
            messageId: String(row.message_id),
            agentId: textOrNull(row.agent_id),
            agentType: textOrNull(row.agent_type),
            device: String(row.device),
            time: timeOrNull(row.time),
            model: textOrNull(row.model),
            effort: textOrNull(row.effort),
            speed: textOrNull(row.speed),
            input: Number(row.input_tokens),
            output: Number(row.output_tokens),
            cacheRead: Number(row.cache_read_tokens),
            cacheWrite5m: Number(row.cache_write_5m_tokens),
            cacheWrite1h: Number(row.cache_write_1h_tokens),
            webSearches: Number(row.web_searches),
            toolCalls: call?.names ?? [],
            linesAdded: call?.added ?? 0,
            linesRemoved: call?.removed ?? 0,
          };
        }),
        prompts: selectPrompts.all(sessionId).map((row) => ({ time: timeOrNull(row.time), device: String(row.device) })),
        compactions: selectCompactions.all(sessionId).map((row) => ({ time: timeOrNull(row.time), trigger: textOrNull(row.trigger), device: String(row.device) })),
        apiErrors: selectApiErrors.all(sessionId).map((row) => ({ time: timeOrNull(row.time), error: textOrNull(row.error), limitHit: row.limit_hit === 1, device: String(row.device) })),
      };
    },
    totals(sessionId) {
      const { replies } = this.rows(sessionId);
      const totals: SessionTotals = { input: 0, output: 0, cached: 0, total: 0, cost: 0, noPrice: [], workMs: workMs(sessionId), linesAdded: 0, linesRemoved: 0, words: words(sessionId) };
      for (const reply of replies) {
        const cached = reply.cacheRead + reply.cacheWrite5m + reply.cacheWrite1h;
        totals.input += reply.input;
        totals.output += reply.output;
        totals.cached += cached;
        totals.total += reply.input + reply.output + cached;
        totals.linesAdded += reply.linesAdded;
        totals.linesRemoved += reply.linesRemoved;
        const cost = costOf(reply);
        if (cost !== null) totals.cost += cost;
        else if (!totals.noPrice.includes(reply.model ?? 'unknown')) totals.noPrice.push(reply.model ?? 'unknown');
      }
      return totals;
    },
    sums(query) {
      const rows: SumRow[] = selectSumRows.all(query.from, query.to).map((row) => ({
        time: Number(row.time),
        sessionId: String(row.session_id),
        name: textOrNull(row.name),
        project: textOrNull(row.project),
        origin: textOrNull(row.origin),
        subagent: row.agent_id !== null,
        model: textOrNull(row.model),
        effort: textOrNull(row.effort),
        speed: textOrNull(row.speed),
        input: Number(row.input_tokens),
        output: Number(row.output_tokens),
        cacheRead: Number(row.cache_read_tokens),
        cacheWrite5m: Number(row.cache_write_5m_tokens),
        cacheWrite1h: Number(row.cache_write_1h_tokens),
        webSearches: Number(row.web_searches),
      }));
      return sumRows(rows, query);
    },
    wordSums(query) {
      const rows: WordRow[] = selectWordRows.all(query.from, query.to, query.from, query.to).map((row) => ({ who: row.who === 'you' ? 'you' : 'claude', time: Number(row.time), words: Number(row.words), chars: Number(row.chars) }));
      return sumWords(rows, query.per);
    },
    stats: (range) => statsOf(range, options.now?.() ?? Date.now()),
    heatmap: () => heatmapOf(options.now?.() ?? Date.now()),
    ranks: ranksOf,
    words,
    repliedAfter: (sessionId, time) => selectReplyAfter.get(sessionId, time) !== undefined,
    modelBefore: (sessionId, time) => textOrNull(selectModelBefore.get(sessionId, time)?.model),
    limitReadings: () =>
      selectReadings.all().map((row) => ({
        limit: String(row.limit_kind),
        percent: Number(row.percent),
        resetsAt: timeOrNull(row.resets_at),
        asOf: Number(row.as_of),
        source: String(row.source),
        device: String(row.device),
      })),
    limitHits: () =>
      selectHits.all().map((row) => ({ sessionId: String(row.session_id), limit: limitKind(String(row.limit_kind)), resetsAt: Number(row.resets_at) === 0 ? null : Number(row.resets_at), time: timeOrNull(row.time) })),
    addHit(hit) {
      if (recordHit(hit)) {
        changed();
        callEach(hitListeners, [hit]);
      }
      callEach(rejectedListeners, [hit]);
    },
    onRejected(listener) {
      rejectedListeners.add(listener);
      return () => rejectedListeners.delete(listener);
    },
    onHit(listener) {
      hitListeners.add(listener);
      return () => hitListeners.delete(listener);
    },
    addReadings(readings) {
      inTransaction(() => {
        for (const reading of readings) insertReading.run(reading.limit, reading.asOf, reading.source, device, reading.percent, reading.resetsAt);
      });
    },
    latestReadings() {
      const latest = new Map<string, Reading>();
      for (const row of selectLatestReadings.all()) {
        latest.set(String(row.limit_kind), { limit: String(row.limit_kind), percent: Number(row.percent), resetsAt: timeOrNull(row.resets_at), asOf: Number(row.as_of), source: String(row.source) as Reading['source'] });
      }
      return [...latest.values()];
    },
    partialBefore: () => timeOrNull(selectFill.get(projects)?.partial_before),
    skip(file, size) {
      upsertSkip.run(file, size);
    },
    async close() {
      closed = true;
      clearTimeout(changeTimer);
      unsubscribe();
      unsubscribeSessions();
      await worker?.terminate();
      await ready;
    },
  };
}
