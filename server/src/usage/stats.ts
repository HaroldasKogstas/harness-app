import type { DatabaseSync } from 'node:sqlite';
import { wholeMinute, type UsageRanks, type UsageStats } from '@harness/protocol/usage';
import { limitKind, limitName, windowOf } from './limits.ts';
import { costOf, longPromptOver } from './prices.ts';
import { bucketStart } from './sums.ts';

type Range = { from: number; to: number };
type Row = Record<string, unknown>;

const hour = 3_600_000;
const day = 24 * hour;
const n = (value: unknown): number => (value === null || value === undefined ? 0 : Number(value));
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const usageOf = (row: Row): number => n(row.input_tokens) + n(row.output_tokens) + n(row.cache_read_tokens) + n(row.cache_write_5m_tokens) + n(row.cache_write_1h_tokens);

function add(map: Map<string, number>, key: string, value: number): void {
  map.set(key, (map.get(key) ?? 0) + value);
}

const longPrompt = `input_tokens + cache_read_tokens + cache_write_5m_tokens + cache_write_1h_tokens > ${longPromptOver}`;

const byValue = <T extends { name: string; value: number }>(items: T[]): T[] => items.sort((a, b) => b.value - a.value || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

function addHours(perHour: number[], start: number, end: number): void {
  for (let at = start; at < end; ) {
    const next = Math.min(end, new Date(at).setMinutes(60, 0, 0));
    const index = new Date(at).getHours();
    perHour[index] = (perHour[index] ?? 0) + (next - at);
    at = next;
  }
}

function streaksOf(days: readonly number[], today: number): UsageStats['streaks'] {
  const active = new Set(days);
  let longest = 0;
  let run = 0;
  let last: number | null = null;
  for (const current of [...active].sort((a, b) => a - b)) {
    run = last !== null && bucketStart(last + day + hour, 'day') === current ? run + 1 : 1;
    longest = Math.max(longest, run);
    last = current;
  }
  let at = active.has(today) ? today : bucketStart(today - hour, 'day');
  let current = 0;
  while (active.has(at)) {
    current++;
    at = bucketStart(at - hour, 'day');
  }
  return { current, longest, activeDays: active.size };
}

const resetJitter = 60 * 1000;

function limitHistoryOf(rows: Row[]): UsageStats['limitHistory'] {
  const history: UsageStats['limitHistory'] = [];
  const open = new Map<string, { end: number; percent: number; last: number; at: number; resetsAt: number | null }>();
  for (const row of rows) {
    const limit = limitKind(String(row.limit_kind));
    const percent = n(row.percent);
    const asOf = n(row.as_of);
    const resetsAt = row.resets_at === null ? null : n(row.resets_at);
    const current = open.get(limit);
    const fresh =
      current === undefined ||
      (resetsAt !== null && current.resetsAt !== null && Math.abs(resetsAt - current.resetsAt) > resetJitter) ||
      (resetsAt === null && percent < current.last) ||
      (windowOf(limit) !== null && asOf - current.at > (windowOf(limit) ?? 0));
    if (fresh) {
      if (current !== undefined) history.push({ limit, name: limitName(limit), end: current.end, percent: current.percent });
      open.set(limit, { end: resetsAt ?? asOf, percent, last: percent, at: asOf, resetsAt });
    } else {
      Object.assign(current, { percent: Math.max(current.percent, percent), last: percent, end: resetsAt ?? Math.max(current.end, asOf) });
    }
  }
  for (const [limit, current] of open) history.push({ limit, name: limitName(limit), end: current.end, percent: current.percent });
  const windows = new Map<string, UsageStats['limitHistory'][number]>();
  for (const item of history) {
    if (item.percent <= 0) continue;
    const end = wholeMinute(item.end);
    const key = `${item.limit} ${end}`;
    windows.set(key, { ...item, end, percent: Math.max(item.percent, windows.get(key)?.percent ?? 0) });
  }
  return [...windows.values()].sort((a, b) => b.end - a.end || (a.limit < b.limit ? -1 : 1));
}


const quarterHour = 15 * 60 * 1000;

function cached<T>(key: () => string, compute: () => T): () => T {
  let last: { key: string; value: T } | null = null;
  return () => {
    const current = key();
    if (last?.key !== current) last = { key: current, value: compute() };
    return last.value;
  };
}

export function createHeatmap(db: DatabaseSync, version: () => number): (now: number) => UsageStats['heatmap'] {
  const quarters = db.prepare(
    `SELECT time - (time % ${quarterHour}) AS at, model, speed, ${longPrompt} AS long_prompt, SUM(input_tokens) AS input, SUM(output_tokens) AS output, SUM(cache_read_tokens) AS reads, SUM(cache_write_5m_tokens) AS writes_5m, SUM(cache_write_1h_tokens) AS writes_1h, SUM(web_searches) AS searches FROM usage_replies WHERE time >= ? GROUP BY 1, 2, 3, 4`,
  );
  let today = 0;
  const heatmap = cached(
    () => `${version()} ${today}`,
    () => {
      const heat = new Map<number, { tokens: number; cost: number }>();
      for (const row of quarters.all(bucketStart(today - 364 * day + hour, 'day'))) {
        const start = bucketStart(n(row.at), 'day');
        const known = heat.get(start) ?? { tokens: 0, cost: 0 };
        const reply = { model: text(row.model), speed: text(row.speed), input: n(row.input), output: n(row.output), cacheRead: n(row.reads), cacheWrite5m: n(row.writes_5m), cacheWrite1h: n(row.writes_1h), webSearches: n(row.searches), longPrompt: row.long_prompt === 1 };
        heat.set(start, { tokens: known.tokens + reply.input + reply.output + reply.cacheRead + reply.cacheWrite5m + reply.cacheWrite1h, cost: known.cost + (costOf(reply) ?? 0) });
      }
      return [...heat].sort((a, b) => a[0] - b[0]).map(([start, sum]) => ({ day: start, ...sum }));
    },
  );
  return (now) => {
    today = bucketStart(now, 'day');
    return heatmap();
  };
}

export function createRanks(db: DatabaseSync, version: () => number): () => UsageRanks {
  const totals = db.prepare(
    'SELECT s.project, t.model, t.tokens FROM (SELECT session_id, model, SUM(input_tokens + output_tokens + cache_read_tokens + cache_write_5m_tokens + cache_write_1h_tokens) AS tokens FROM usage_replies GROUP BY session_id, model) t LEFT JOIN usage_sessions s ON s.session_id = t.session_id',
  );
  return cached(
    () => String(version()),
    () => {
      const models = new Map<string, number>();
      const projects = new Map<string, number>();
      for (const row of totals.all()) {
        add(models, text(row.model) ?? 'unknown', n(row.tokens));
        add(projects, text(row.project) ?? 'unknown', n(row.tokens));
      }
      const ranked = (map: Map<string, number>): string[] => byValue([...map].map(([name, value]) => ({ name, value }))).map(({ name }) => name);
      return { models: ranked(models), projects: ranked(projects) };
    },
  );
}

export function createStats(db: DatabaseSync, heatmapOf: (now: number) => UsageStats['heatmap'], version: () => number): (range: Range, now: number) => UsageStats {
  const replies = db.prepare(
    'SELECT model, effort, speed, SUM(input_tokens + output_tokens + cache_read_tokens + cache_write_5m_tokens + cache_write_1h_tokens) AS tokens, SUM(cache_read_tokens) AS reads, SUM(input_tokens + cache_read_tokens + cache_write_5m_tokens + cache_write_1h_tokens) AS context, SUM(web_searches) AS searches, COUNT(*) AS n FROM usage_replies WHERE time >= ? AND time < ? GROUP BY model, effort, speed',
  );
  const allReplies = db.prepare(
    `SELECT session_id, time - (time % ${quarterHour}) AS at, model, speed, ${longPrompt} AS long_prompt, SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens, SUM(cache_read_tokens) AS cache_read_tokens, SUM(cache_write_5m_tokens) AS cache_write_5m_tokens, SUM(cache_write_1h_tokens) AS cache_write_1h_tokens, SUM(web_searches) AS web_searches FROM usage_replies GROUP BY 1, 2, 3, 4, 5`,
  );
  const sessionsStarted = db.prepare('SELECT origin, COUNT(*) AS n FROM usage_sessions WHERE started >= ? AND started < ? GROUP BY origin');
  const prompts = db.prepare("SELECT COALESCE(s.origin, 'unknown') AS origin, COUNT(*) AS n FROM usage_prompts p LEFT JOIN usage_sessions s ON s.session_id = p.session_id WHERE p.time >= ? AND p.time < ? AND p.uuid NOT LIKE 'command:%' GROUP BY 1");
  const turns = db.prepare('SELECT session_id, started, ended, last_line FROM usage_turns WHERE started >= ? AND started < ?');
  const allTurns = db.prepare('SELECT session_id, started, ended, last_line FROM usage_turns');
  const toolCalls = db.prepare(
    'SELECT c.name, s.project, COUNT(*) AS n, SUM(c.lines_added) AS lines_added, SUM(c.lines_removed) AS lines_removed FROM usage_tool_calls c JOIN usage_replies r ON r.message_id = c.message_id LEFT JOIN usage_sessions s ON s.session_id = r.session_id WHERE r.time >= ? AND r.time < ? GROUP BY c.name, s.project',
  );
  const compactions = db.prepare('SELECT trigger, COUNT(*) AS n FROM usage_compactions WHERE time >= ? AND time < ? GROUP BY trigger');
  const apiErrors = db.prepare("SELECT COALESCE(error, 'unknown') AS error, COUNT(*) AS n FROM usage_api_errors WHERE time >= ? AND time < ? GROUP BY 1");
  const hits = db.prepare('SELECT COUNT(*) AS n FROM usage_limit_hits WHERE time >= ? AND time < ?');
  const readings = db.prepare('SELECT limit_kind, percent, resets_at, as_of FROM usage_limit_readings WHERE as_of >= ? AND as_of < ? ORDER BY as_of, rowid');
  const name = db.prepare('SELECT name FROM usage_sessions WHERE session_id = ?');
  const records = cached(
    () => String(version()),
    () => {
      const days = new Map<number, number>();
      const sessionCost = new Map<string, number>();
      for (const row of allReplies.all()) {
        if (row.at !== null) {
          const dayStart = bucketStart(n(row.at), 'day');
          days.set(dayStart, (days.get(dayStart) ?? 0) + usageOf(row));
        }
        const cost = costOf({
          model: text(row.model),
          speed: text(row.speed),
          input: n(row.input_tokens),
          output: n(row.output_tokens),
          cacheRead: n(row.cache_read_tokens),
          cacheWrite5m: n(row.cache_write_5m_tokens),
          cacheWrite1h: n(row.cache_write_1h_tokens),
          webSearches: n(row.web_searches),
          longPrompt: row.long_prompt === 1,
        });
        add(sessionCost as Map<string, number>, String(row.session_id), cost ?? 0);
      }
      const sessionWork = new Map<string, number>();
      for (const row of allTurns.all()) add(sessionWork, String(row.session_id), n(row.ended ?? row.last_line ?? row.started) - n(row.started));
      const top = (map: Map<string, number>): [string, number] | null => [...map].reduce<[string, number] | null>((best, entry) => (best === null || entry[1] > best[1] ? entry : best), null);
      const biggest = [...days].reduce<[number, number] | null>((best, entry) => (best === null || entry[1] > best[1] ? entry : best), null);
      return { biggest, longest: top(sessionWork), costliest: top(sessionCost) };
    },
  );

  return (range, now) => {
    const inRange = replies.all(range.from, range.to);
    const total = inRange.reduce((sum, row) => sum + n(row.tokens), 0);
    const share = (value: number): number => (total === 0 ? 0 : value / total);
    const models = new Map<string, number>();
    const efforts = new Map<string, number>();
    let fast = 0;
    let reads = 0;
    let context = 0;
    let serverSearches = 0;
    let replyCount = 0;
    for (const row of inRange) {
      add(models, text(row.model) ?? 'unknown', n(row.tokens));
      add(efforts, text(row.effort) ?? 'unknown', n(row.tokens));
      if (row.speed === 'fast') fast += n(row.tokens);
      reads += n(row.reads);
      context += n(row.context);
      serverSearches += n(row.searches);
      replyCount += n(row.n);
    }
    const modelList = byValue([...models].map(([name, value]) => ({ name, value }))).map(({ name, value }) => ({ model: name, tokens: value, share: share(value) }));

    const tools = new Map<string, number>();
    const lines = new Map<string | null, { added: number; removed: number }>();
    for (const row of toolCalls.all(range.from, range.to)) {
      add(tools, String(row.name), n(row.n));
      if (n(row.lines_added) === 0 && n(row.lines_removed) === 0) continue;
      const project = text(row.project);
      const known = lines.get(project) ?? { added: 0, removed: 0 };
      lines.set(project, { added: known.added + n(row.lines_added), removed: known.removed + n(row.lines_removed) });
    }

    const perHour = new Array<number>(24).fill(0);
    let workMs = 0;
    for (const row of turns.all(range.from, range.to)) {
      const end = n(row.ended ?? row.last_line ?? row.started);
      workMs += end - n(row.started);
      addHours(perHour, n(row.started), end);
    }
    const peak = Math.max(...perHour);

    const today = bucketStart(now, 'day');
    const heatmap = heatmapOf(now);
    const { biggest, longest, costliest } = records();
    const nameOf = (sessionId: string): string | null => text(name.get(sessionId)?.name);
    const count = (rows: Row[], key: string): Record<string, number> => Object.fromEntries(rows.map((row) => [String(row[key] ?? 'unknown'), n(row.n)]));
    const triggers = count(compactions.all(range.from, range.to), 'trigger');

    return {
      heatmap,
      streaks: streaksOf(heatmap.map((item) => item.day), today),
      sessionsByOrigin: count(sessionsStarted.all(range.from, range.to), 'origin'),
      promptsByOrigin: count(prompts.all(range.from, range.to), 'origin'),
      workMs,
      peakHour: peak > 0 ? perHour.indexOf(peak) : null,
      linesByProject: [...lines].map(([project, sum]) => ({ project, ...sum })).sort((a, b) => b.added + b.removed - (a.added + a.removed)),
      models: modelList,
      favoriteModel: modelList[0]?.model ?? null,
      efforts: byValue([...efforts].map(([name, value]) => ({ name, value }))).map(({ name, value }) => ({ effort: name, share: share(value) })),
      fastShare: share(fast),
      cacheShare: context === 0 ? 0 : reads / context,
      averageContext: replyCount === 0 ? 0 : context / replyCount,
      tools: byValue([...tools].map(([name, value]) => ({ name, value }))).map(({ name, value }) => ({ name, calls: value })),
      subagents: (tools.get('Agent') ?? 0) + (tools.get('Task') ?? 0),
      webSearches: (tools.get('WebSearch') ?? 0) + serverSearches,
      webFetches: tools.get('WebFetch') ?? 0,
      compactions: { manual: triggers.manual ?? 0, auto: triggers.auto ?? 0 },
      apiErrors: byValue(apiErrors.all(range.from, range.to).map((row) => ({ name: String(row.error), value: n(row.n) }))).map(({ name, value }) => ({ error: name, count: value })),
      limitHits: n(hits.get(range.from, range.to)?.n),
      records: {
        biggestDay: biggest === null ? null : { day: biggest[0], tokens: biggest[1] },
        longestSession: longest === null ? null : { sessionId: longest[0], name: nameOf(longest[0]), workMs: longest[1] },
        costliestSession: costliest === null ? null : { sessionId: costliest[0], name: nameOf(costliest[0]), cost: costliest[1] },
      },
      limitHistory: limitHistoryOf(readings.all(range.from, range.to)),
      weights: { context, replies: replyCount, hours: perHour },
    };
  };
}
