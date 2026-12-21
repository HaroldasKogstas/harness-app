import { expect, test } from 'vitest';
import type { ListedSession, MarksView } from '@harness/protocol/sessions';
import { allSearchFilters, searchPartSize, type SearchListRequest } from '@harness/protocol/search';
import { createSearchList } from './search-list.ts';
import type { RankedMatch } from './rank.ts';

const day = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 10, 7, 12);

function session(sessionId: string, project: string | null, fields: Partial<ListedSession> = {}): ListedSession {
  return {
    sessionId,
    file: `C:\\claude\\${sessionId}.jsonl`,
    name: sessionId,
    project: project === null ? null : { path: `C:\\work\\${project}`, name: project, folderGone: false },
    folder: null,
    worktree: null,
    origin: 'cli',
    device: null,
    created: null,
    lastActivity: now,
    length: 2,
    link: null,
    ...fields,
  };
}

const listed = [
  session('alpha', 'Harness', { lastActivity: now - 1 * day, length: 10, origin: 'harness' }),
  session('Beta', 'motor', { lastActivity: now - 3 * day, length: 4, origin: 'app' }),
  session('gamma', 'motor', { lastActivity: now - 40 * day, length: 30 }),
  session('delta', null, { lastActivity: now - 2 * day, length: 1, origin: 'rider' }),
];

const hits: Record<string, number> = { alpha: 3, Beta: 9, gamma: 1, delta: 5, hidden: 7 };
const sizes: Record<string, number> = { alpha: 100, Beta: 50, gamma: 900, delta: 10 };

const unranked = { terms: [], phrase: null, sessions: 10, meanRows: 10, matches: [], near: [] };

const matchOf = ({ session, hits }: { session: string; hits: number }): RankedMatch => ({ session, hits, rows: 10, prompts: 0, terms: [], phrase: {}, close: {}, blocks: {}, turns: 0, talk: 0, spread: 0 });

function setup(marks: MarksView = { sessions: {}, projects: {} }, sessions = listed, extra: { matches?: Array<{ session: string; hits: number }>; copied?: string[]; older?: Record<string, string[]> } = {}) {
  const asked: string[][] = [];
  const list = createSearchList({
    index: {
      rank: async () => ({ ...unranked, matches: (extra.matches ?? sessions.map((item) => ({ session: item.sessionId, hits: hits[item.sessionId] ?? 0 })).concat([{ session: 'hidden', hits: 7 }])).map(matchOf) }),
      copiedOnly: async (ids) => ids.filter((id) => extra.copied?.includes(id) === true),
      snippets: async (ids) => {
        asked.push([...ids]);
        return Object.fromEntries(ids.map((id) => [id, [{ kind: 'prompt' as const, text: `about ${id}`, marks: [[6, 6 + id.length] as [number, number]], sidePath: false }]]));
      },
    },
    sessions: { list: () => sessions },
    older: (id) => extra.older?.[id] ?? [],
    marks: () => marks,
    size: (file) => sizes[file.replace(/^.*\\(.*)\.jsonl$/, '$1')] ?? 0,
  });
  return { list, asked };
}

const request = (change: Partial<SearchListRequest> = {}): SearchListRequest => ({ query: { main: 'filter', name: '', scope: ['prompt'] }, filters: allSearchFilters, sort: 'activity', reversed: false, part: 0, ...change });
const ids = (results: ReadonlyArray<{ sessionId: string }>): string[] => results.map((result) => result.sessionId);

test('each result carries the Session data of the table and its snippets, and a Session that the list hides gives no result', async () => {
  const { list } = setup({ sessions: { alpha: { pinned: false, unimportant: false, archived: true } }, projects: { 'C:\\work\\motor': { pinned: false, unimportant: true } } });
  const found = await list(request());
  expect([found.total, found.resultProjects]).toEqual([4, 3]);
  expect(found.results[0]).toEqual({
    sessionId: 'alpha',
    origin: 'harness',
    name: 'alpha',
    archived: true,
    unimportant: false,
    project: { name: 'Harness', path: 'C:\\work\\Harness' },
    lastActivity: now - day,
    created: null,
    length: 10,
    size: 100,
    hits: 3,
    snippets: [{ kind: 'prompt', text: 'about alpha', marks: [[6, 11]], sidePath: false }],
  });
  expect(found.results.find((result) => result.sessionId === 'gamma')?.unimportant).toBe(true);
});

test('the default sort is the newest activity first; Name and Project start from A, the other columns from the largest, and reversed turns each one', async () => {
  const { list } = setup();
  expect(ids((await list(request())).results)).toEqual(['alpha', 'delta', 'Beta', 'gamma']);
  expect(ids((await list(request({ reversed: true }))).results)).toEqual(['gamma', 'Beta', 'delta', 'alpha']);
  expect(ids((await list(request({ sort: 'name' }))).results)).toEqual(['alpha', 'Beta', 'delta', 'gamma']);
  expect(ids((await list(request({ sort: 'project' }))).results)).toEqual(['delta', 'alpha', 'Beta', 'gamma']);
  expect(ids((await list(request({ sort: 'length' }))).results)).toEqual(['gamma', 'alpha', 'Beta', 'delta']);
  expect(ids((await list(request({ sort: 'size' }))).results)).toEqual(['gamma', 'alpha', 'Beta', 'delta']);
  expect(ids((await list(request({ sort: 'hits' }))).results)).toEqual(['Beta', 'delta', 'alpha', 'gamma']);
  expect(ids((await list(request({ sort: 'origin' }))).results)).toEqual(['Beta', 'gamma', 'alpha', 'delta']);
});

test('the Project, date, Origin, and Mark filters apply, and an empty set of Projects gives no results', async () => {
  const { list } = setup({ sessions: { delta: { pinned: false, unimportant: true, archived: false }, alpha: { pinned: false, unimportant: false, archived: true } }, projects: {} });
  expect(ids((await list(request({ filters: { ...allSearchFilters, projects: ['C:\\work\\motor', ''] } }))).results)).toEqual(['delta', 'Beta', 'gamma']);
  expect((await list(request({ filters: { ...allSearchFilters, projects: [] } }))).total).toBe(0);
  expect(ids((await list(request({ filters: { ...allSearchFilters, from: now - 7 * day, to: now - 1.5 * day } }))).results)).toEqual(['delta', 'Beta']);
  expect(ids((await list(request({ filters: { ...allSearchFilters, origins: ['cli', 'app'] } }))).results)).toEqual(['Beta', 'gamma']);
  expect(ids((await list(request({ filters: { ...allSearchFilters, archived: false, unimportant: false } }))).results)).toEqual(['Beta', 'gamma']);
});

test('the Project counts ignore the query and the filters, sorted by name', async () => {
  const { list } = setup();
  expect((await list(request({ filters: { ...allSearchFilters, projects: [] } }))).projects).toEqual([
    { path: 'C:\\work\\Harness', name: 'Harness', sessions: 1 },
    { path: 'C:\\work\\motor', name: 'motor', sessions: 2 },
    { path: '', name: 'No Project', sessions: 1 },
  ]);
});

test('the call gives one part of the results at a time with no cap, and asks snippets only for that part and only with an include term', async () => {
  const many = Array.from({ length: searchPartSize * 2 + 7 }, (_, index) => session(`s${String(index).padStart(3, '0')}`, 'motor', { lastActivity: now - index * 1000 }));
  const { list, asked } = setup({ sessions: {}, projects: {} }, many);
  const parts = await Promise.all([0, 1, 2].map((part) => list(request({ part }))));
  expect(parts.map((part) => part.results.length)).toEqual([searchPartSize, searchPartSize, 7]);
  expect(parts.every((part) => part.total === many.length)).toBe(true);
  expect(ids(parts[2]?.results ?? [])).toEqual(ids(many.slice(-7)));
  expect(asked.map((group) => group.length)).toEqual([searchPartSize, searchPartSize, 7]);

  asked.length = 0;
  await list(request({ query: { main: '', name: 'motor', scope: ['prompt'] } }));
  expect(asked).toEqual([]);
});

test('a Fork whose hits are all in its copied part folds under its source; a Fork with its own hit, and a Fork whose source is not in the results, get their own rows', async () => {
  const sessions = [
    session('source', 'motor', { lastActivity: now - 5 * day }),
    session('copy-only', 'motor', { lastActivity: now - day, link: { kind: 'fork', source: 'source', forkPoint: null } }),
    session('own-hit', 'motor', { lastActivity: now - 2 * day, link: { kind: 'fork', source: 'source', forkPoint: null } }),
    session('lonely', 'motor', { lastActivity: now - 3 * day, link: { kind: 'fork', source: 'gone', forkPoint: null } }),
  ];
  const { list } = setup({ sessions: {}, projects: {} }, sessions, { copied: ['copy-only', 'lonely'] });
  const found = await list(request());
  expect(ids(found.results)).toEqual(['own-hit', 'lonely', 'source']);
  expect(found.total).toBe(3);
  expect(ids(found.results.find((result) => result.sessionId === 'source')?.forks ?? [])).toEqual(['copy-only']);
});

test('the hits of the older transcripts of an app rewind count under their Session, and their snippets show as side path hits', async () => {
  const sessions = [session('newest', 'motor')];
  const { list, asked } = setup({ sessions: {}, projects: {} }, sessions, {
    matches: [
      { session: 'older-1', hits: 4 },
      { session: 'newest', hits: 1 },
    ],
    older: { newest: ['older-1'] },
  });
  const found = await list(request());
  expect(found.results.map((result) => [result.sessionId, result.hits])).toEqual([['newest', 5]]);
  expect(asked).toEqual([['newest', 'older-1']]);
  expect(found.results[0]?.snippets.map((snippet) => [snippet.text, snippet.sidePath])).toEqual([
    ['about newest', false],
    ['about older-1', true],
  ]);
});

test('the Projects that you turn off stay off, so a new Project is on', async () => {
  const { list } = setup();
  expect(ids((await list(request({ filters: { ...allSearchFilters, offProjects: ['C:\\work\\motor'] } }))).results)).toEqual(['alpha', 'delta']);
});
