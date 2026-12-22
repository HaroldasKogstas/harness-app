import type { Per, StackBy, SumsQuery, UsageSums, WordSums } from '@harness/protocol/usage';
import { compareText } from '@harness/protocol/list-sort';
import { costParts, type PricedReply } from './prices.ts';

export type { Per, StackBy, SumsQuery, UsageSums } from '@harness/protocol/usage';

export type WordRow = { time: number; who: 'you' | 'claude'; words: number; chars: number };

export function sumWords(rows: readonly WordRow[], per: Per): WordSums {
  const buckets = new Map<number, WordSums['buckets'][number]>();
  for (const row of rows) {
    const start = bucketStart(row.time, per);
    const bucket = buckets.get(start) ?? { start, you: { words: 0, chars: 0, messages: 0 }, claude: { words: 0, chars: 0, messages: 0 } };
    const tally = bucket[row.who];
    tally.words += row.words;
    tally.chars += row.chars;
    tally.messages += 1;
    buckets.set(start, bucket);
  }
  return { buckets: [...buckets.values()].sort((a, b) => a.start - b.start) };
}


export type SumRow = PricedReply & { time: number; last: number; sessionId: string; name: string | null; project: string | null; origin: string | null; subagent: boolean; effort: string | null };
export function bucketStart(time: number, per: Per): number {
  const date = new Date(time);
  if (per === 'year') return new Date(date.getFullYear(), 0, 1).getTime();
  if (per === 'month') return new Date(date.getFullYear(), date.getMonth(), 1).getTime();
  const back = per === 'week' ? (date.getDay() + 6) % 7 : 0;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - back).getTime();
}

type Part = { stack: string; tokens: number; cost: number };

function partsOf(row: SumRow, stackBy: StackBy): Part[] {
  const cost = costParts(row);
  const total = row.input + row.output + row.cacheRead + row.cacheWrite5m + row.cacheWrite1h;
  const allCost = cost === null ? 0 : cost.input + cost.output + cost.cacheReads + cost.cacheWrites + cost.webSearches;
  if (stackBy === 'token-type') {
    return [
      { stack: 'input', tokens: row.input, cost: cost?.input ?? 0 },
      { stack: 'output', tokens: row.output, cost: cost?.output ?? 0 },
      { stack: 'cache-reads', tokens: row.cacheRead, cost: cost?.cacheReads ?? 0 },
      { stack: 'cache-writes', tokens: row.cacheWrite5m + row.cacheWrite1h, cost: cost?.cacheWrites ?? 0 },
      { stack: 'web-searches', tokens: 0, cost: cost?.webSearches ?? 0 },
    ].filter((part) => part.tokens > 0 || part.cost > 0);
  }
  const model = row.model ?? 'unknown';
  if (stackBy === 'model-effort') return [{ stack: row.effort === null ? model : `${model} · ${row.effort}`, tokens: total, cost: allCost }];
  const stack = stackBy === 'model' ? row.model : stackBy === 'project' ? row.project : stackBy === 'origin' ? row.origin : row.subagent ? 'subagents' : 'main';
  return [{ stack: stack ?? 'unknown', tokens: total, cost: allCost }];
}

function add<K>(map: Map<K, { tokens: number; cost: number; last: number }>, key: K, tokens: number, cost: number, time: number): void {
  const known = map.get(key) ?? { tokens: 0, cost: 0, last: time };
  map.set(key, { tokens: known.tokens + tokens, cost: known.cost + cost, last: Math.max(known.last, time) });
}

export function sumRows(rows: readonly SumRow[], query: SumsQuery): UsageSums {
  const buckets = new Map<string, { start: number; stack: string; tokens: number; cost: number }>();
  const projects = new Map<string | null, { tokens: number; cost: number; last: number }>();
  const sessions = new Map<string, { name: string | null; project: string | null; tokens: number; cost: number; last: number }>();
  const noPrice = new Set<string>();
  for (const row of rows) {
    if (costParts(row) === null) noPrice.add(row.model ?? 'unknown');
    const start = bucketStart(row.time, query.per);
    for (const part of partsOf(row, query.stackBy)) {
      const key = `${start} ${part.stack}`;
      const known = buckets.get(key) ?? { start, stack: part.stack, tokens: 0, cost: 0 };
      buckets.set(key, { ...known, tokens: known.tokens + part.tokens, cost: known.cost + part.cost });
    }
    const [whole] = partsOf(row, 'subagent');
    add(projects, row.project, whole?.tokens ?? 0, whole?.cost ?? 0, row.last);
    const session = sessions.get(row.sessionId) ?? { name: row.name, project: row.project, tokens: 0, cost: 0, last: row.last };
    sessions.set(row.sessionId, { ...session, tokens: session.tokens + (whole?.tokens ?? 0), cost: session.cost + (whole?.cost ?? 0), last: Math.max(session.last, row.last) });
  }
  return {
    buckets: [...buckets.values()].sort((a, b) => a.start - b.start || compareText(a.stack, b.stack)),
    projects: [...projects].map(([project, sum]) => ({ project, ...sum })).sort((a, b) => compareText(a.project ?? '', b.project ?? '')),
    sessions: [...sessions].map(([sessionId, sum]) => ({ sessionId, ...sum })).sort((a, b) => compareText(a.sessionId, b.sessionId)),
    noPrice: [...noPrice].sort(),
  };
}
