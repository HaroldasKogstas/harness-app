import type { Choices, Limit, Stats, Summary, Sums, WordSums } from './shared.ts';

export type Part<T> = { device: string | null; value: T; since?: number | null };

export type HomeOf = (device: string | null, path: string) => string;

export type JoinedSums = Omit<Sums, 'sessions'> & { sessions: Array<Sums['sessions'][number] & { device: string | null }> };

type Records = Stats['records'];

type OfDevice<T> = T extends null ? null : T & { device: string | null };

export type JoinedStats = Omit<Stats, 'records' | 'weights'> & { onePc: boolean; records: { biggestDay: Records['biggestDay']; longestSession: OfDevice<Records['longestSession']>; costliestSession: OfDevice<Records['costliestSession']> } };

const halfDay = 12 * 60 * 60 * 1000;

const dayOf = (time: number, more = 0): number => {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + more).getTime();
};

const slotOf = (start: number): number => dayOf(start + halfDay);

export function gapOf({ heatmap }: Summary): number {
  const day = heatmap.at(-1)?.day;
  return day === undefined ? 0 : day - slotOf(day);
}

function gather<T, K, V>(items: Iterable<T>, keyOf: (item: T) => K, valueOf: (item: T) => V, add: (a: V, b: V) => V): Map<K, V> {
  const found = new Map<K, V>();
  for (const item of items) {
    const key = keyOf(item);
    const known = found.get(key);
    const value = valueOf(item);
    found.set(key, known === undefined ? value : add(known, value));
  }
  return found;
}

const plus = (a: number, b: number): number => a + b;

const byNumber = (a: number, b: number): number => a - b;

const largestFirst = <T extends { value: number; name: string }>(rows: T[]): T[] => rows.sort((a, b) => b.value - a.value || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

const counts = <T>(rows: readonly T[], nameOf: (row: T) => string, valueOf: (row: T) => number): Array<{ name: string; value: number }> => largestFirst([...gather(rows, nameOf, valueOf, plus)].map(([name, value]) => ({ name, value })));

const addAmount = (a: { tokens: number; cost: number }, b: { tokens: number; cost: number }) => ({ tokens: a.tokens + b.tokens, cost: a.cost + b.cost });

export function mergeSums(parts: ReadonlyArray<Part<Sums>>, stackBy: Choices['stackBy'], homeOf: HomeOf, home = ''): JoinedSums {
  const stackOf = (device: string | null, stack: string): string => (stackBy === 'device' ? (device ?? home) : stackBy === 'project' && stack !== 'unknown' ? homeOf(device, stack) : stack);
  const buckets = parts.flatMap(({ device, value }) => value.buckets.map((bucket) => ({ ...bucket, start: slotOf(bucket.start), stack: stackOf(device, bucket.stack) })));
  const starts = gather(buckets, (bucket) => JSON.stringify([bucket.start, bucket.stack]), (bucket) => bucket, (a, b) => ({ ...a, ...addAmount(a, b) }));
  const projects = parts.flatMap(({ device, value }) => value.projects.map((row) => ({ ...row, project: row.project === null ? null : homeOf(device, row.project) })));
  return {
    buckets: [...starts.values()].sort((a, b) => a.start - b.start),
    projects: [...gather(projects, (row) => row.project, (row) => row, (a, b) => ({ ...a, ...addAmount(a, b), last: Math.max(a.last, b.last) })).values()],
    sessions: parts.flatMap(({ device, value }) => value.sessions.map((row) => ({ ...row, project: row.project === null ? null : homeOf(device, row.project), device }))),
    noPrice: [...new Set(parts.flatMap(({ value }) => value.noPrice))],
  };
}

export function mergeWords(parts: ReadonlyArray<Part<WordSums>>): WordSums {
  type Tally = WordSums['buckets'][number]['you'];
  const add = (a: Tally, b: Tally): Tally => ({ words: a.words + b.words, chars: a.chars + b.chars, messages: a.messages + b.messages });
  const buckets = parts.flatMap(({ value }) => value.buckets.map((bucket) => ({ ...bucket, start: slotOf(bucket.start) })));
  return { buckets: [...gather(buckets, (bucket) => bucket.start, (bucket) => bucket, (a, b) => ({ start: a.start, you: add(a.you, b.you), claude: add(a.claude, b.claude) })).values()].sort((a, b) => a.start - b.start) };
}

export const sinceSlot = <T extends { buckets: ReadonlyArray<{ start: number }> }>(parts: ReadonlyArray<Part<T>>, first: number): Array<Part<T>> =>
  parts.map((part) => (part.since == null ? part : { ...part, value: { ...part.value, buckets: part.value.buckets.filter(({ start }) => slotOf(start) >= first) } }));

function mergeHeatmap(parts: ReadonlyArray<Part<{ heatmap: Stats['heatmap'] }>>): Stats['heatmap'] {
  const days = parts.flatMap(({ value }) => value.heatmap.map((item) => ({ ...item, day: slotOf(item.day) })));
  return [...gather(days, (item) => item.day, (item) => item, (a, b) => ({ day: a.day, ...addAmount(a, b) })).values()].sort((a, b) => a.day - b.day);
}

function summaryOf({ value, since }: Part<Summary>, now: number): Summary {
  if (since == null || dayOf(since) === dayOf(now)) return value;
  const date = new Date(now);
  const from = (first: number) => value.heatmap.filter(({ day }) => slotOf(day) >= first).reduce(addAmount, { tokens: 0, cost: 0 });
  return { ...value, today: from(dayOf(now)), week: from(dayOf(now, -((date.getDay() + 6) % 7))), month: from(new Date(date.getFullYear(), date.getMonth(), 1).getTime()), year: from(new Date(date.getFullYear(), 0, 1).getTime()) };
}

export function mergeSummary(parts: ReadonlyArray<Part<Summary>>, now: number): Summary {
  const values = parts.map((part) => summaryOf(part, now));
  const sum = (name: 'today' | 'week' | 'month' | 'year' | 'total') => values.map((value) => value[name]).reduce(addAmount, { tokens: 0, cost: 0 });
  return { today: sum('today'), week: sum('week'), month: sum('month'), year: sum('year'), total: sum('total'), heatmap: mergeHeatmap(parts) };
}

export function streaksOf(days: readonly number[], now: number): Stats['streaks'] {
  const active = new Set(days);
  let longest = 0;
  let run = 0;
  let last: number | null = null;
  for (const day of [...active].sort(byNumber)) {
    run = last !== null && dayOf(last, 1) === day ? run + 1 : 1;
    longest = Math.max(longest, run);
    last = day;
  }
  const today = Math.max(dayOf(now), last ?? 0);
  let at = active.has(today) ? today : dayOf(today, -1);
  let current = 0;
  while (active.has(at)) {
    current++;
    at = dayOf(at, -1);
  }
  return { current, longest, activeDays: active.size };
}

function most<T>(parts: ReadonlyArray<Part<Stats>>, pick: (records: Records) => T | null, valueOf: (item: T) => number): (T & { device: string | null }) | null {
  let best: (T & { device: string | null }) | null = null;
  for (const { device, value } of parts) {
    const item = pick(value.records);
    if (item !== null && (best === null || valueOf(item) > valueOf(best))) best = { ...item, device };
  }
  return best;
}

const sameWindow = 2 * 60 * 1000;

function mergeHistory(parts: ReadonlyArray<Part<Stats>>): Stats['limitHistory'] {
  const rows: Stats['limitHistory'] = [];
  for (const item of parts.flatMap(({ value }) => value.limitHistory)) {
    const known = rows.find((row) => row.limit === item.limit && Math.abs(row.end - item.end) <= sameWindow);
    if (known === undefined) rows.push({ ...item });
    else known.percent = Math.max(known.percent, item.percent);
  }
  return rows.sort((a, b) => b.end - a.end || (a.limit < b.limit ? -1 : 1));
}

export function mergeStats(parts: ReadonlyArray<Part<Stats>>, homeOf: HomeOf, now: number): JoinedStats | null {
  const first = parts[0];
  if (first === undefined) return null;
  const all = parts.map(({ value }) => value);
  const records = { longestSession: most(parts, (item) => item.longestSession, (item) => item.workMs), costliestSession: most(parts, (item) => item.costliestSession, (item) => item.cost) };
  const bigDays = all.flatMap(({ records: { biggestDay } }) => (biggestDay === null ? [] : [{ ...biggestDay, day: slotOf(biggestDay.day) }]));
  if (parts.length === 1) {
    const { weights: _weights, ...own } = first.value;
    return { ...own, onePc: false, records: { biggestDay: bigDays[0] ?? null, ...records }, linesByProject: own.linesByProject.map((row) => ({ ...row, project: row.project === null ? null : homeOf(first.device, row.project) })) };
  }
  const sum = (valueOf: (stats: Stats) => number): number => all.map(valueOf).reduce(plus, 0);
  const tokensOf = (stats: Stats): number => stats.models.reduce((total, row) => total + row.tokens, 0);
  const tokens = sum(tokensOf);
  const share = (value: number): number => (tokens === 0 ? 0 : value / tokens);
  const models = counts(all.flatMap((stats) => stats.models), (row) => row.model, (row) => row.tokens).map(({ name, value }) => ({ model: name, tokens: value, share: share(value) }));
  const byOrigin = (pick: (stats: Stats) => Record<string, number>): Record<string, number> => Object.fromEntries(gather(all.flatMap((stats) => Object.entries(pick(stats))), ([name]) => name, ([, value]) => value, plus));
  const heatmap = mergeHeatmap(parts);
  const lines = parts.flatMap(({ device, value }) => value.linesByProject.map((row) => ({ ...row, project: row.project === null ? null : homeOf(device, row.project) })));
  const weights = all.flatMap((stats) => (stats.weights === undefined ? [] : [{ ...stats.weights, reads: stats.cacheShare * stats.weights.context }]));
  const onePc = weights.length < all.length;
  const context = weights.reduce((total, item) => total + item.context, 0);
  const replies = weights.reduce((total, item) => total + item.replies, 0);
  const hours = Array.from({ length: 24 }, (_, hour) => weights.reduce((total, item) => total + (item.hours[hour] ?? 0), 0));
  const busiest = Math.max(...hours);
  const biggest = [...heatmap.map(({ day, tokens: used }) => ({ day, tokens: used })), ...bigDays].reduce<Records['biggestDay']>((best, item) => (best === null || item.tokens > best.tokens ? item : best), null);
  return {
    onePc,
    heatmap,
    streaks: streaksOf(heatmap.map((item) => item.day), now),
    sessionsByOrigin: byOrigin((stats) => stats.sessionsByOrigin),
    promptsByOrigin: byOrigin((stats) => stats.promptsByOrigin),
    workMs: sum((stats) => stats.workMs),
    peakHour: onePc ? first.value.peakHour : busiest > 0 ? hours.indexOf(busiest) : null,
    linesByProject: [...gather(lines, (row) => row.project, (row) => row, (a, b) => ({ project: a.project, added: a.added + b.added, removed: a.removed + b.removed })).values()].sort((a, b) => b.added + b.removed - (a.added + a.removed)),
    models,
    favoriteModel: models[0]?.model ?? null,
    efforts: counts(all.flatMap((stats) => stats.efforts.map((row) => ({ name: row.effort, value: row.share * tokensOf(stats) }))), (row) => row.name, (row) => row.value).map(({ name, value }) => ({ effort: name, share: share(value) })),
    fastShare: share(sum((stats) => stats.fastShare * tokensOf(stats))),
    cacheShare: onePc ? first.value.cacheShare : context === 0 ? 0 : weights.reduce((total, item) => total + item.reads, 0) / context,
    averageContext: onePc ? first.value.averageContext : replies === 0 ? 0 : context / replies,
    tools: counts(all.flatMap((stats) => stats.tools), (row) => row.name, (row) => row.calls).map(({ name, value }) => ({ name, calls: value })),
    subagents: sum((stats) => stats.subagents),
    webSearches: sum((stats) => stats.webSearches),
    webFetches: sum((stats) => stats.webFetches),
    compactions: { manual: sum((stats) => stats.compactions.manual), auto: sum((stats) => stats.compactions.auto) },
    apiErrors: counts(all.flatMap((stats) => stats.apiErrors), (row) => row.error, (row) => row.count).map(({ name, value }) => ({ error: name, count: value })),
    limitHits: sum((stats) => stats.limitHits),
    records: { biggestDay: biggest, ...records },
    limitHistory: mergeHistory(parts),
  };
}

export function mergeLimits(parts: ReadonlyArray<Part<Limit[]>>): Limit[] {
  return [...gather(parts.flatMap(({ value }) => value), (limit) => limit.limit, (limit) => limit, (a, b) => (b.asOf > a.asOf ? b : a)).values()];
}

export type Ranks = { models: string[]; projects: string[] };

export function mergeRanks(parts: ReadonlyArray<Part<Ranks>>, homeOf: HomeOf): Ranks {
  return { models: [...new Set(parts.flatMap(({ value }) => value.models))], projects: [...new Set(parts.flatMap(({ device, value }) => value.projects.map((path) => (path === 'unknown' ? path : homeOf(device, path)))))] };
}
