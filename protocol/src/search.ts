import { z } from 'zod';

export const searchKinds = ['name', 'prompt', 'reply', 'thinking', 'tool-call', 'tool-output', 'subagent'] as const;

export type SearchKind = (typeof searchKinds)[number];

export const SearchQuery = z.object({ main: z.string(), name: z.string(), scope: z.array(z.enum(searchKinds)) });

export type SearchQuery = z.infer<typeof SearchQuery>;

export type SearchHit = { uuid: string; block: number; kind: SearchKind; turn: string | null; sidePath: boolean };

export type Terms = { include: string[]; exclude: string[] };

const token = /(-(?![\s-]|$))?(?:"([^"]*)"?|(\S+))/g;

export function parseQuery(text: string): Terms {
  const terms: Terms = { include: [], exclude: [] };
  for (const [, minus, phrase, word] of text.matchAll(token)) {
    const term = phrase?.trim() ?? word ?? '';
    if (term === '' || word === '-') continue;
    (minus === undefined ? terms.include : terms.exclude).push(term);
  }
  return terms;
}

export const searchSorts = ['origin', 'name', 'project', 'activity', 'created', 'length', 'size', 'hits'] as const;

export type SearchSort = (typeof searchSorts)[number];

export const SearchFilters = z.object({
  projects: z.array(z.string()).nullable(),
  offProjects: z.array(z.string()).default([]),
  from: z.number().nullable(),
  to: z.number().nullable(),
  origins: z.array(z.enum(['app', 'cli', 'rider', 'harness'])),
  archived: z.boolean(),
  unimportant: z.boolean(),
});

export type SearchFilters = z.infer<typeof SearchFilters>;

export const allSearchFilters: SearchFilters = { projects: null, offProjects: [], from: null, to: null, origins: ['app', 'cli', 'rider', 'harness'], archived: true, unimportant: true };

export const SearchListRequest = z.object({ query: SearchQuery, filters: SearchFilters, sort: z.enum(searchSorts), reversed: z.boolean(), part: z.number().int().min(0) });

export type SearchListRequest = z.infer<typeof SearchListRequest>;

export const searchPartSize = 50;

export type Snippet = { kind: SearchKind; text: string; marks: Array<[number, number]>; sidePath: boolean };

export type SearchResult = {
  sessionId: string;
  origin: 'app' | 'cli' | 'rider' | 'harness';
  name: string | null;
  archived: boolean;
  unimportant: boolean;
  project: { name: string; path: string } | null;
  lastActivity: number | null;
  created: number | null;
  length: number;
  size: number;
  hits: number;
  snippets: Snippet[];
  forks?: SearchResult[];
};

export type SearchList = { results: SearchResult[]; total: number; resultProjects: number; part: number; projects: Array<{ path: string; name: string; sessions: number }> };

export const dateRanges = ['today', '7d', '30d', 'month', 'year', 'all', 'custom'] as const;

export const DateRange = z.object({ range: z.enum(dateRanges), from: z.number().nullable(), to: z.number().nullable() });

export type DateRange = z.infer<typeof DateRange>;

export const allTime: DateRange = { range: 'all', from: null, to: null };

export function rangeBounds(date: DateRange, now: number): { from: number | null; to: number | null } {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  const tomorrow = new Date(day).setDate(day.getDate() + 1);
  const back = (days: number): number => new Date(day).setDate(day.getDate() - days);
  switch (date.range) {
    case 'today':
      return { from: day.getTime(), to: tomorrow };
    case '7d':
      return { from: back(6), to: tomorrow };
    case '30d':
      return { from: back(29), to: tomorrow };
    case 'month':
      return { from: new Date(day.getFullYear(), day.getMonth(), 1).getTime(), to: tomorrow };
    case 'year':
      return { from: new Date(day.getFullYear(), 0, 1).getTime(), to: tomorrow };
    case 'all':
      return { from: null, to: null };
    default:
      return { from: date.from, to: date.to };
  }
}
