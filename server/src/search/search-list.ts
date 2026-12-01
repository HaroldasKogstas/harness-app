import type { ListedSession, MarksView } from '@harness/protocol/sessions';
import { parseQuery, searchPartSize, type SearchList, type SearchListRequest, type SearchResult } from '@harness/protocol/search';
import { compareTextLoose } from '@harness/protocol/list-sort';
import type { SearchIndex } from './search-index.ts';

export type SearchListOptions = {
  index: Pick<SearchIndex, 'search' | 'snippets' | 'copiedOnly'>;
  sessions: { list(): readonly ListedSession[] };
  older?: (sessionId: string) => readonly string[];
  marks: () => MarksView;
  size: (file: string) => number;
};

const byText = (a: string, b: string): number => compareTextLoose(a, b);

const nameOf = (result: SearchResult): string => result.name ?? result.sessionId.slice(0, 8);

const compareBy: Record<SearchListRequest['sort'], (a: SearchResult, b: SearchResult) => number> = {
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
    const hitsOf = new Map<string, number>();
    for (const match of await options.index.search(request.query)) {
      const id = byId.has(match.session) ? match.session : newestOf.get(match.session);
      if (id !== undefined) hitsOf.set(id, (hitsOf.get(id) ?? 0) + match.hits);
    }
    const { filters } = request;
    let results: SearchResult[] = [];
    for (const [sessionId, hits] of hitsOf) {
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
      });
    }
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
    const compare = compareBy[request.sort];
    const sign = request.reversed ? -1 : 1;
    results.sort((a, b) => sign * compare(a, b) || compareBy.activity(a, b) || (a.sessionId < b.sessionId ? -1 : 1));
    const page = results.slice(request.part * searchPartSize, (request.part + 1) * searchPartSize);
    if (page.length > 0 && parseQuery(request.query.main).include.length > 0) {
      const olderOf = (sessionId: string): readonly string[] => options.older?.(sessionId) ?? [];
      const snippets = await options.index.snippets(
        page.flatMap((result) => [result.sessionId, ...olderOf(result.sessionId)]),
        request.query,
      );
      for (const result of page) {
        const fromOlder = olderOf(result.sessionId).flatMap((older) => (snippets[older] ?? []).map((snippet) => ({ ...snippet, sidePath: true })));
        result.snippets = [...(snippets[result.sessionId] ?? []), ...fromOlder].slice(0, 2);
      }
    }
    return { results: page, total: results.length, resultProjects: new Set(results.map((result) => result.project?.path ?? '')).size, part: request.part, projects };
  };
}
