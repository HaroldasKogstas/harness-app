import { z } from 'zod';

export const searchKinds = ['name', 'prompt', 'reply', 'thinking', 'tool-call', 'tool-output', 'subagent'] as const;

export type SearchKind = (typeof searchKinds)[number];

export const SearchQuery = z.object({ main: z.string(), name: z.string(), scope: z.array(z.enum(searchKinds)), forms: z.boolean().optional(), typos: z.boolean().optional() });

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

export type QueryTerm = { text: string; stem: string | null; quoted: boolean };

const stemRules: Array<{ least: number; cut(word: string): string | null }> = [
  {
    least: 5,
    cut: (word) => {
      const cut = /(ing|ed)$/.exec(word);
      if (cut === null) return null;
      const stem = word.slice(0, cut.index);
      return /([^aeiouslfz])\1$/.test(stem) && stem.length > 5 ? stem.slice(0, -1) : stem;
    },
  },
  { least: 4, cut: (word) => (/(s|x|z|ch|sh)es$/.test(word) ? word.slice(0, -2) : null) },
  { least: 4, cut: (word) => (/[^sui]s$/.test(word) ? word.slice(0, -1) : null) },
  { least: 5, cut: (word) => (word.endsWith('e') ? word.slice(0, -1) : null) },
];

export function stemOf(word: string): string | null {
  if (!/^[a-z]+$/i.test(word)) return null;
  const lower = word.toLowerCase();
  for (const rule of stemRules) {
    const stem = rule.cut(lower);
    if (stem !== null && stem.length >= rule.least) return stem;
  }
  return null;
}

export const stopWords: ReadonlySet<string> = new Set(
  'a an and are as at be been but by can could did do does for from had has have he her his how i if in into is it its me my no not of on or our she so such than that the their then there these they this to too was we were what when where which who why will with would you your'.split(' '),
);

export function keyTerms<T extends QueryTerm>(include: readonly T[]): T[] {
  const kept = include.filter((term) => term.quoted || ([...term.text].length > 1 && !stopWords.has(term.text.toLowerCase())));
  return kept.length === 0 ? [...include] : kept;
}

export function queryTerms(text: string): { include: QueryTerm[]; exclude: string[] } {
  const terms: { include: QueryTerm[]; exclude: string[] } = { include: [], exclude: [] };
  for (const [, minus, phrase, word] of text.matchAll(token)) {
    const term = phrase?.trim() ?? word ?? '';
    if (term === '' || word === '-') continue;
    if (minus !== undefined) terms.exclude.push(term);
    else terms.include.push({ text: term, stem: phrase === undefined ? stemOf(term) : null, quoted: phrase !== undefined });
  }
  return terms;
}

export const wordStarts = ' \n\t([{<"\'`/\\_-.,:;*#@=>|';

export const startsWord = (text: string, at: number): boolean => at === 0 || wordStarts.includes(text[at - 1] ?? '');

export function formSpans(text: string, terms: ReadonlyArray<{ text: string; stem: string | null }>): Array<[number, number]> {
  const lower = text.toLowerCase();
  const found: Array<[number, number]> = [];
  for (const term of terms) {
    const typed = term.text.toLowerCase();
    if (typed !== '') for (let at = lower.indexOf(typed); at !== -1; at = lower.indexOf(typed, at + 1)) found.push([at, at + typed.length]);
    if (term.stem === null) continue;
    for (let at = lower.indexOf(term.stem); at !== -1; at = lower.indexOf(term.stem, at + 1)) {
      if (!startsWord(lower, at)) continue;
      let end = at + term.stem.length;
      while (end < lower.length && /\p{L}/u.test(lower[end] ?? '')) end++;
      found.push([at, end]);
    }
  }
  const kept: Array<[number, number]> = [];
  for (const span of found.sort((a, b) => b[1] - b[0] - (a[1] - a[0]) || a[0] - b[0])) if (!kept.some(([start, end]) => span[0] < end && start < span[1])) kept.push(span);
  return kept.sort((a, b) => a[0] - b[0]);
}

export function markParts(text: string, marks: ReadonlyArray<readonly [number, number]>): Array<{ text: string; at: number; marked: boolean }> {
  const parts: Array<{ text: string; at: number; marked: boolean }> = [];
  let at = 0;
  for (const [start, end] of marks) {
    if (start < at || end <= start) continue;
    if (start > at) parts.push({ text: text.slice(at, start), at, marked: false });
    parts.push({ text: text.slice(start, end), at: start, marked: true });
    at = end;
  }
  if (at < text.length) parts.push({ text: text.slice(at), at, marked: false });
  return parts;
}

export function withoutTerms(text: string, drop: readonly string[]): string {
  const left = [...drop];
  const kept: string[] = [];
  for (const [whole, minus, phrase, word] of text.matchAll(token)) {
    const at = minus === undefined && phrase === undefined && word !== undefined ? left.indexOf(word) : -1;
    if (at < 0) kept.push(whole);
    else left.splice(at, 1);
  }
  return kept.join(' ');
}

export const searchSorts = ['match', 'origin', 'name', 'project', 'activity', 'created', 'length', 'size', 'hits'] as const;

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

export const SearchListRequest = z.object({ query: SearchQuery, filters: SearchFilters, sort: z.enum(searchSorts), reversed: z.boolean(), part: z.number().int().min(0), near: z.boolean().optional(), lane: z.string().max(64).optional() });

export type SearchListRequest = z.infer<typeof SearchListRequest>;

export const searchPartSize = 50;

export type Snippet = { kind: SearchKind; text: string; marks: Array<[number, number]>; sidePath: boolean; uuid?: string };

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
  match?: { score: number; why: string };
  weak?: boolean;
  lacks?: string[];
  forks?: SearchResult[];
};

export type TypoWords = Array<{ term: string; words: string[] }>;

export type SearchList = { results: SearchResult[]; total: number; weak?: number; near?: number; top?: number; typos?: TypoWords; resultProjects: number; part: number; projects: Array<{ path: string; name: string; sessions: number }> };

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
