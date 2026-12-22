import type { ListedSession, MarksView } from '@harness/protocol/sessions';
import { parseQuery, searchPartSize, type SearchList, type SearchListRequest, type SearchResult } from '@harness/protocol/search';
import { compareTextLoose } from '@harness/protocol/list-sort';
import type { SearchIndex } from './search-index.ts';
import type { RankedMatch } from './rank.ts';
import { relevanceOf, scoreOf, weaknessOf, whyOf } from './score.ts';

export type SearchListOptions = {
  index: Pick<SearchIndex, 'rank' | 'snippets' | 'copiedOnly'>;
  sessions: { list(): readonly ListedSession[] };
  older?: (sessionId: string) => readonly string[];
  marks: () => MarksView;
  size: (file: string) => number;
};

const byText = (a: string, b: string): number => compareTextLoose(a, b);

const nameOf = (result: SearchResult): string => result.name ?? result.sessionId.slice(0, 8);

const compareBy: Record<SearchListRequest['sort'], (a: SearchResult, b: SearchResult) => number> = {
  match: (a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0),
  origin: (a, b) => byText(a.origin, b.origin),
  name: (a, b) => byText(nameOf(a), nameOf(b)),
  project: (a, b) => byText(a.project?.name ?? '', b.project?.name ?? ''),
  activity: (a, b) => (b.lastActivity ?? -Infinity) - (a.lastActivity ?? -Infinity),
  created: (a, b) => (b.created ?? -Infinity) - (a.created ?? -Infinity),
  length: (a, b) => b.length - a.length,
  size: (a, b) => b.size - a.size,
  hits: (a, b) => b.hits - a.hits,
};

export function createSearchList(options: SearchListOptions): (request: SearchListRequest) => Promise<SearchList> {
  return async (request) => {
    const listed = options.sessions.list();
    const marks = options.marks();
    const counts = new Map<string, { path: string; name: string; sessions: number }>();
    for (const session of listed) {
      const path = session.project?.path ?? '';
      const known = counts.get(path) ?? { path, name: session.project?.name ?? 'No Project', sessions: 0 };
      known.sessions++;
      counts.set(path, known);
    }
    const projects = [...counts.values()].sort((a, b) => byText(a.name, b.name));
    const byId = new Map(listed.map((session) => [session.sessionId, session]));
    const newestOf = new Map(listed.flatMap((session) => (options.older?.(session.sessionId) ?? []).map((older) => [older, session.sessionId] as const)));
    const ranked = await options.index.rank(request.query, request.lane);
    const now = Date.now();
    const scored = (matches: readonly RankedMatch[]): Map<string, { hits: number; score: number; best: RankedMatch }> => {
      const found = new Map<string, { hits: number; score: number; best: RankedMatch }>();
      for (const match of matches) {
        const id = byId.has(match.session) ? match.session : newestOf.get(match.session);
        if (id === undefined) continue;
        const score = scoreOf(relevanceOf(match, ranked), byId.get(id)?.lastActivity ?? null, now);
        const known = found.get(id);
        found.set(id, { hits: (known?.hits ?? 0) + match.hits, score: Math.max(known?.score ?? 0, score), best: known === undefined || known.score < score ? match : known.best });
      }
      return found;
    };
    const scoring = ranked.terms.length > 0;
    const { filters } = request;
    const bestOf = new Map<string, RankedMatch>();
    const listOf = (found: ReadonlyMap<string, { hits: number; score: number; best: RankedMatch }>): SearchResult[] => {
      const results: SearchResult[] = [];
      for (const [sessionId, { hits, score, best }] of found) {
        const match = { session: sessionId, hits };
        const session = byId.get(match.session);
        if (session === undefined) continue;
        const mark = marks.sessions[session.sessionId];
        const archived = mark?.archived === true;
        const unimportant = mark?.unimportant === true || (session.project !== null && marks.projects[session.project.path]?.unimportant === true);
        if (filters.projects !== null && !filters.projects.includes(session.project?.path ?? '')) continue;
        if (filters.offProjects.includes(session.project?.path ?? '')) continue;
        if (filters.from !== null && (session.lastActivity ?? -Infinity) < filters.from) continue;
        if (filters.to !== null && (session.lastActivity ?? Infinity) >= filters.to) continue;
        if (!filters.origins.includes(session.origin)) continue;
        if ((archived && !filters.archived) || (unimportant && !filters.unimportant)) continue;
        bestOf.set(session.sessionId, best);
        results.push({
          sessionId: session.sessionId,
          origin: session.origin,
          name: session.name,
          archived,
          unimportant,
          project: session.project === null ? null : { name: session.project.name, path: session.project.path },
          lastActivity: session.lastActivity,
          created: session.created,
          length: session.length,
          size: options.size(session.file),
          hits: match.hits,
          snippets: [],
          ...(scoring ? { match: { score, why: '' }, weak: weaknessOf(best, ranked) !== null } : {}),
          ...(best.terms.some((counts) => counts === null) ? { lacks: ranked.terms.flatMap((term, index) => (best.terms[index] === null ? [term.text] : [])) } : {}),
        });
      }
      return results;
    };
    let results = listOf(scored(ranked.matches));
    const fullIds = new Set(results.map((result) => result.sessionId));
    const nearResults = listOf(scored(ranked.near)).filter((result) => !fullIds.has(result.sessionId));
    const shown = new Set(results.map((result) => result.sessionId));
    const forkIds = results.flatMap((result) => {
      const link = byId.get(result.sessionId)?.link;
      return link?.kind === 'fork' && shown.has(link.source) && byId.get(link.source)?.link?.kind !== 'fork' ? [result.sessionId] : [];
    });
    const folded = new Set(await options.index.copiedOnly(forkIds, request.query));
    const forksOf = Map.groupBy(
      results.filter((result) => folded.has(result.sessionId)),
      (result) => (byId.get(result.sessionId)?.link as { source: string }).source,
    );
    results = results.filter((result) => !folded.has(result.sessionId)).map((result) => (forksOf.has(result.sessionId) ? { ...result, forks: forksOf.get(result.sessionId) ?? [] } : result));
    const top = Math.max(0, ...results.map((result) => result.match?.score ?? 0));
    const best = top > 0 ? top : Math.max(0, ...nearResults.map((result) => result.match?.score ?? 0));
    for (const result of [...results, ...nearResults]) if (result.match !== undefined) result.match.score = best <= 0 ? 0 : Math.min(1, result.match.score / best);
    const compare = compareBy[request.sort];
    const sign = request.reversed ? -1 : 1;
    const order = (a: SearchResult, b: SearchResult): number => Number(a.weak === true) - Number(b.weak === true) || sign * compare(a, b) || compareBy.activity(a, b) || (a.sessionId < b.sessionId ? -1 : 1);
    results.sort(order);
    nearResults.sort((a, b) => compareBy.match(a, b) || compareBy.activity(a, b) || (a.sessionId < b.sessionId ? -1 : 1));
    const shownList = request.near === true ? nearResults : results;
    const page = shownList.slice(request.part * searchPartSize, (request.part + 1) * searchPartSize);
    for (const result of page.flatMap((item) => [item, ...(item.forks ?? [])])) {
      const best = bestOf.get(result.sessionId);
      if (result.match !== undefined && best !== undefined) result.match.why = whyOf(best, ranked);
    }
    if (page.length > 0 && parseQuery(request.query.main).include.length > 0) {
      const olderOf = (sessionId: string): readonly string[] => options.older?.(sessionId) ?? [];
      const snippets = await options.index.snippets(
        page.flatMap((result) => [result.sessionId, ...olderOf(result.sessionId)]),
        request.query,
        request.lane,
      );
      for (const result of page) {
        const fromOlder = olderOf(result.sessionId).flatMap((older) => (snippets[older] ?? []).map(({ uuid: _uuid, ...snippet }) => ({ ...snippet, sidePath: true })));
        result.snippets = [...(snippets[result.sessionId] ?? []), ...fromOlder].filter((snippet) => snippet.kind !== 'name' || snippet.text !== result.name).slice(0, 2);
      }
    }
    const typos = ranked.terms.flatMap((term) => (term.typos.length === 0 ? [] : [{ term: term.text, words: term.typos }]));
    return { results: page, total: results.length, weak: results.filter((result) => result.weak === true).length, near: nearResults.length, ...(scoring ? { top } : {}), ...(typos.length === 0 ? {} : { typos }), resultProjects: new Set(results.map((result) => result.project?.path ?? '')).size, part: request.part, projects };
  };
}
