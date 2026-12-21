import { compareTextLoose, type SearchResult, type SearchSort } from '@harness/extension-api';

export type Placed = { device: string | null; result: SearchResult };

export type Source = { device: string | null; results: readonly SearchResult[]; total: number; top: number | null };

const nameOf = (result: SearchResult): string => result.name ?? result.sessionId.slice(0, 8);

const byKey: Record<SearchSort, (a: SearchResult, b: SearchResult) => number> = {
  match: (a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0),
  origin: (a, b) => compareTextLoose(a.origin, b.origin),
  name: (a, b) => compareTextLoose(nameOf(a), nameOf(b)),
  project: (a, b) => compareTextLoose(a.project?.name ?? '', b.project?.name ?? ''),
  activity: (a, b) => (b.lastActivity ?? -Infinity) - (a.lastActivity ?? -Infinity),
  created: (a, b) => (b.created ?? -Infinity) - (a.created ?? -Infinity),
  length: (a, b) => b.length - a.length,
  size: (a, b) => b.size - a.size,
  hits: (a, b) => b.hits - a.hits,
};

export function resultOrder(sort: SearchSort, reversed: boolean): (a: SearchResult, b: SearchResult) => number {
  const sign = reversed ? -1 : 1;
  return (a, b) => Number(a.weak === true) - Number(b.weak === true) || sign * byKey[sort](a, b) || byKey.activity(a, b) || (a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0);
}

export function mergeSources(sources: readonly Source[], order: (a: SearchResult, b: SearchResult) => number): { rows: Placed[]; short: Array<string | null> } {
  const best = Math.max(0, ...sources.flatMap((source) => (source.top === null ? [] : [source.top])));
  const lists = sources.map((source) => {
    const factor = best <= 0 || source.top === null ? 1 : source.top / best;
    const results = factor === 1 ? source.results : source.results.map((result) => (result.match === undefined ? result : { ...result, match: { ...result.match, score: result.match.score * factor } }));
    return { source, results, at: 0 };
  });
  const rows: Placed[] = [];
  for (;;) {
    const starved = lists.filter((list) => list.at >= list.results.length && list.results.length < list.source.total);
    if (starved.length > 0) return { rows, short: starved.map((list) => list.source.device) };
    let pick: (typeof lists)[number] | null = null;
    for (const list of lists) {
      const head = list.results[list.at];
      if (head === undefined) continue;
      const held = pick?.results[pick.at];
      if (held === undefined || order(head, held) < 0) pick = list;
    }
    const taken = pick?.results[pick.at];
    if (pick === null || taken === undefined) return { rows, short: [] };
    rows.push({ device: pick.source.device, result: taken });
    pick.at++;
  }
}
