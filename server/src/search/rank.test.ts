import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { allSearchFilters, searchKinds, type SearchKind } from '@harness/protocol/search';
import type { ListedSession } from '@harness/protocol/sessions';
import { openIndexFile } from './index-file.ts';
import { rankSessions, wordFitOf } from './rank.ts';
import { createRowTable } from './row-table.ts';
import { createSearchList } from './search-list.ts';
import { createVocabulary } from './vocabulary.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-rank-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('a whole word, the start of a word, and the inside of a word, with other forms of a stem', () => {
  expect(wordFitOf('Fix the boat anchor', { text: 'boat', stem: null })).toBe('word');
  expect(wordFitOf('the anchors move', { text: 'anchor', stem: null })).toBe('start');
  expect(wordFitOf('a houseboat menu', { text: 'boat', stem: null })).toBe('inside');
  expect(wordFitOf('We renamed the file', { text: 'renaming', stem: 'renam' })).toBe('word');
  expect(wordFitOf('--resume here', { text: '--resume', stem: null })).toBe('word');
  expect(wordFitOf('nothing', { text: 'boat', stem: null })).toBeNull();
  expect(wordFitOf('a highlight', { text: 'lighting', stem: 'light' })).toBeNull();
});

test('the list sorts by Match on a small index, a word finds its other forms and its typo, a Session with only some terms is a near match, and the weak matches go below in each sort', async () => {
  const db = openIndexFile(path.join(tmp, 'search-index.db'));
  const rows: Array<[string, SearchKind, string]> = [
    ['named', 'name', 'Boat anchor fix'],
    ['named', 'prompt', 'The boat anchor flickers'],
    ['newest', 'tool-output', 'boat.log written'],
    ['newest', 'tool-output', 'anchor.png copied'],
    ['inside', 'prompt', 'The houseboat shows two anchors'],
    ['near', 'prompt', 'The anchor is gone, (lights) off'],
    ['forms', 'prompt', 'Installed the plugins and animated them'],
    ['forms', 'prompt', 'Highlight the flights'],
  ];
  const insert = db.prepare('INSERT INTO search (session, uuid, block, kind, text) VALUES (?, ?, 0, ?, ?)');
  rows.forEach(([session, kind, text], index) => insert.run(session, kind === 'name' ? null : `u${index}`, kind, text));
  for (const session of new Set(rows.map(([session]) => session))) db.prepare('INSERT INTO sessions (id) VALUES (?)').run(session);
  const table = createRowTable();
  const ranked = rankSessions(db, table, { main: 'boat anchor', name: '', scope: [...searchKinds] });
  expect(ranked.near.map((match) => match.session)).toEqual(['near']);
  expect(rankSessions(db, table, { main: 'installing plugin animating', name: '', scope: [...searchKinds] }).matches.map((match) => match.session)).toEqual(['forms']);
  expect(rankSessions(db, table, { main: '"installing" plugin', name: '', scope: [...searchKinds] }).matches).toEqual([]);
  expect(rankSessions(db, table, { main: 'lighting', name: '', scope: [...searchKinds] }).matches.map((match) => match.session)).toEqual(['near']);
  const vocabulary = createVocabulary();
  const typo = rankSessions(db, table, { main: 'anchro', name: '', scope: [...searchKinds] }, vocabulary);
  expect([typo.terms[0]?.typos, typo.matches.length]).toEqual([['anchor'], 4]);
  expect(rankSessions(db, table, { main: 'anchro', name: '', scope: [...searchKinds], typos: false }, vocabulary).matches).toEqual([]);

  const day = 24 * 60 * 60 * 1000;
  const listed = (sessionId: string, age: number): ListedSession => ({ sessionId, file: `C:\\work\\${sessionId}.jsonl`, name: sessionId, project: null, folder: null, worktree: null, origin: 'cli', device: null, created: null, lastActivity: Date.now() - age * day, length: 2, link: null });
  const sessions = [listed('named', 30), listed('newest', 0), listed('inside', 10), listed('near', 1), listed('forms', 2)];
  const list = createSearchList({
    index: { rank: async (query) => rankSessions(db, table, query), snippets: async () => ({}), copiedOnly: async () => [] },
    sessions: { list: () => sessions },
    marks: () => ({ sessions: {}, projects: {} }),
    size: () => 0,
  });
  const request = { query: { main: 'boat anchor', name: '', scope: [...searchKinds] }, filters: allSearchFilters, sort: 'match' as const, reversed: false, part: 0 };
  const found = await list(request);
  expect(found.results.map((result) => result.sessionId)).toEqual(['named', 'inside', 'newest']);
  expect([found.total, found.weak, found.near]).toEqual([3, 2, 1]);
  expect(found.results[0]?.match?.score).toBe(1);
  expect(found.results[0]?.match?.why).toContain('Both terms in the name.');
  expect(found.results.map((result) => result.weak)).toEqual([false, true, true]);
  expect((await list({ ...request, sort: 'activity' })).results.map((result) => result.sessionId)).toEqual(['named', 'newest', 'inside']);
  const near = await list({ ...request, near: true });
  expect(near.results.map((result) => [result.sessionId, result.lacks])).toEqual([['near', ['boat']]]);
  expect((await list({ ...request, query: { ...request.query, main: '' } })).results.map((result) => result.sessionId)).toEqual(['newest', 'near', 'forms', 'inside', 'named']);
  db.close();
});
