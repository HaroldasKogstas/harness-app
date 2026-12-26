import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { searchKinds, type SearchKind } from '@harness/protocol/search';
import { openSearchIndex, type SearchIndex } from './search-index.ts';

type Folders = { root: string; claudeFolder: string; projectDir: string; dataDir: string };

const fixtures = path.join(import.meta.dirname, '..', '..', '..', 'test', 'fixtures', 'transcripts', 'search');
const everything: SearchKind[] = [...searchKinds];
const noEvents = { subscribe: () => () => {} };

function folders(): Folders {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-search-call-'));
  const claudeFolder = path.join(root, 'claude');
  const projectDir = path.join(claudeFolder, 'projects', 'C--work-filters');
  fs.mkdirSync(projectDir, { recursive: true });
  return { root, claudeFolder, projectDir, dataDir: path.join(root, 'data') };
}

function message(uuid: string, parentUuid: string | null, type: 'user' | 'assistant', content: unknown): object {
  const role = { role: type, ...(type === 'assistant' ? { id: `msg_${uuid}`, model: 'claude-opus-5-5', stop_reason: 'end_turn' } : {}) };
  const human = type === 'user' ? { origin: { kind: 'human' }, promptSource: 'typed' } : {};
  return { parentUuid, isSidechain: false, type, message: { ...role, content }, uuid, timestamp: '2026-10-20T10:00:00.000Z', entrypoint: 'cli', ...human };
}

function chat(at: Folders, sessionId: string, texts: string[], title?: string): void {
  const lines = texts.map((text, index) =>
    index % 2 === 0
      ? message(`${sessionId}-${index}`, index === 0 ? null : `${sessionId}-${index - 1}`, 'user', text)
      : message(`${sessionId}-${index}`, `${sessionId}-${index - 1}`, 'assistant', [{ type: 'text', text }]),
  );
  if (title !== undefined) lines.push({ type: 'custom-title', customTitle: title, sessionId });
  fs.writeFileSync(path.join(at.projectDir, `${sessionId}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
}

function place(at: Folders, name: string, sessionId: string): void {
  fs.copyFileSync(path.join(fixtures, `${name}.jsonl`), path.join(at.projectDir, `${sessionId}.jsonl`));
  const folder = path.join(fixtures, name);
  if (fs.existsSync(folder)) fs.cpSync(folder, path.join(at.projectDir, sessionId), { recursive: true });
}

function built(index: SearchIndex): Promise<void> {
  return new Promise((resolve) => {
    const unsubscribe = index.subscribe((progress) => {
      if (progress.building) return;
      unsubscribe();
      resolve();
    });
    if (!index.progress().building) resolve();
  });
}

describe('the search call over the Sessions of the index', () => {
  let at: Folders;
  let index: SearchIndex;
  const logged: unknown[] = [];

  const found = async (main: string, name = '', scope = everything): Promise<string[]> =>
    (await index.search({ main, name, scope })).map((match) => match.session).toSorted();
  const every = (): string[] =>
    fs
      .readdirSync(at.projectDir)
      .filter((file) => file.endsWith('.jsonl'))
      .map((file) => path.basename(file, '.jsonl'))
      .filter((session) => session !== 'dialog-run')
      .toSorted();

  beforeAll(async () => {
    at = folders();
    chat(at, 'apart', ['Tune the alpha filter.', 'The beta filter is next.']);
    chat(at, 'alpha-only', ['Tune the alpha filter.', 'Done.']);
    chat(at, 'beta-only', ['Check the beta build.', 'Done.']);
    chat(at, 'phrase', ['quick brown fox jumps', 'Done.']);
    chat(at, 'scattered', ['brown and quick', 'Done.']);
    chat(at, 'hyphen', ['Use the well-known port.', 'Done.']);
    chat(at, 'known', ['The port is well known.', 'Done.']);
    chat(at, 'quotes', ['Write a"b and c"d in the file.', 'Done.']);
    chat(at, 'double-dash', ['Run claude --resume now.', 'Done.']);
    chat(at, 'resume-word', ['Resume the build.', 'Done.']);
    chat(at, 'worktree', ['Add a WorkTree for the build.', 'Set the version (v2.1) in the SessionStore.']);
    chat(at, 'version-dash', ['Set the version v2-1 now.', 'Done.']);
    chat(at, 'percent', ['The load is 100% now.', 'Done.']);
    chat(at, 'load', ['The load is full now.', 'Done.']);
    chat(at, 'snake', ['Rename it to snake_case.', 'Done.']);
    chat(at, 'go', ['Let us GO.', 'Done.']);
    chat(at, 'zalias', ['Žalias stalas.', 'Done.']);
    chat(at, 'named-router', ['Fix the flaky test.', 'Done.'], 'Router work');
    chat(at, 'named-cache', ['Fix the flaky test.', 'The router is fine.'], 'Cache work');
    place(at, 'kinds', 'kinds');
    chat(at, 'dialog-run', ['Tune the alpha filter.', 'Done.']);
    index = openSearchIndex({ dataDir: at.dataDir, claudeFolder: at.claudeFolder, log: (event, data) => logged.push([event, data]), transcripts: noEvents, hidden: (session) => session === 'dialog-run' });
    await built(index);
  });

  afterAll(async () => {
    await index.close();
    fs.rmSync(at.root, { recursive: true, force: true });
  });

  test('search leaves out the Sessions that the hide rule names, such as dialog runs', async () => {
    expect(await found('alpha')).toEqual(['alpha-only', 'apart']);
  });

  test('a b: both terms must occur in the Session, and each term can match a different message', async () => {
    expect(await found('alpha beta')).toEqual(['apart']);
  });

  test('-term: the term must not occur in the Session', async () => {
    expect(await found('alpha -beta')).toEqual(['alpha-only']);
  });

  test('"a phrase": one term with its spaces, and the spaces at the two ends inside the quotes are dropped', async () => {
    expect(await found('quick brown')).toEqual(['phrase', 'scattered']);
    expect(await found('"quick brown"')).toEqual(['phrase']);
    expect(await found('"  quick brown  "')).toEqual(['phrase']);
  });

  test('-"a phrase": the phrase must not occur in the Session', async () => {
    expect(await found('quick -"quick brown"')).toEqual(['scattered']);
  });

  test('--resume: a term that starts with -- is an include term that matches as typed, and -"-resume" excludes the text', async () => {
    expect(await found('--resume')).toEqual(['double-dash']);
    expect(await found('resume -"-resume"')).toEqual(['resume-word']);
  });

  test('well-known: a - inside a term is text', async () => {
    expect(await found('well-known')).toEqual(['hyphen']);
  });

  test('"an open phrase: a quote with no end runs to the end of the box', async () => {
    expect(await found('"quick brown')).toEqual(['phrase']);
  });

  test('a"b c"d: a quote counts only at the start of a term, so this is the two terms a"b and c"d', async () => {
    expect(await found('a"b c"d')).toEqual(['quotes']);
  });

  test('- alone and "" are ignored', async () => {
    expect(await found('alpha -')).toEqual(['alpha-only', 'apart']);
    expect(await found('alpha ""')).toEqual(['alpha-only', 'apart']);
    expect(await found('- "" -""')).toEqual(await found(''));
  });

  test('case does not matter, a term matches any part of a word, and punctuation matches as typed', async () => {
    expect(await found('rktre')).toEqual(['worktree']);
    expect(await found('Store')).toEqual(['worktree']);
    expect(await found('WORKTREE')).toEqual(['worktree']);
    expect(await found('(v2.1)')).toEqual(['worktree']);
    expect(await found('v2-1')).toEqual(['version-dash']);
  });

  test('a term of 1 or 2 characters uses a LIKE scan of the indexed text, and its punctuation matches as typed', async () => {
    expect(await found('%')).toEqual(['percent']);
    expect(await found('_')).toEqual(['snake']);
    expect(await found('gO')).toEqual(['go']);
    expect(await found('load -%')).toEqual(['load']);
  });

  test('case does not matter for letters outside ASCII, also in a term of 1 or 2 characters', async () => {
    expect(await found('žALIAS')).toEqual(['zalias']);
    expect(await found('ž')).toEqual(['zalias']);
    expect(await found('žA')).toEqual(['zalias']);
  });

  test('an empty box matches every Session, and a box with only exclude terms matches every Session that has none of them', async () => {
    expect(await found('')).toEqual(every());
    expect(await found('-beta -filter')).toEqual(every().filter((session) => !['alpha-only', 'apart', 'beta-only'].includes(session)));
  });

  test('the Name query matches only the Names rows, the main query matches the kinds of the Search scope, and a Session must match both', async () => {
    expect(await found('flaky', 'router')).toEqual(['named-router']);
    expect(await found('flaky', '-router')).toEqual(['named-cache']);
    expect(await found('flaky', 'work')).toEqual(['named-cache', 'named-router']);
    expect(await found('', 'router')).toEqual(['named-router']);
    expect(await found('router')).toEqual(['named-cache', 'named-router']);
    expect(await found('router', '', ['prompt', 'reply'])).toEqual(['named-cache']);
    expect(await found('flaky -router')).toEqual([]);
    expect(await found('flaky -router', '', ['prompt', 'reply'])).toEqual(['named-router']);
    expect(await found('', 'router', ['prompt'])).toEqual(['named-router']);
  });

  test.each<[SearchKind, string]>([
    ['name', '"line splitter"'],
    ['prompt', '"last line"'],
    ['reply', '"read the splitter"'],
    ['thinking', '"partial line"'],
    ['tool-call', 'split.ts'],
    ['tool-output', '"3 tests passed"'],
    ['subagent', '"flush calls"'],
  ])('the Search scope: the chip of the kind %s turns on that kind of text', async (kind, main) => {
    expect(await found(main, '', [kind])).toEqual(['kinds']);
    expect(await found(main, '', everything.filter((other) => other !== kind))).toEqual([]);
  });

  test('each matching Session has its hit count: the number of its index rows that match an include term of the main query', async () => {
    const hits = async (main: string, name = '', scope = everything): Promise<Record<string, number>> =>
      Object.fromEntries((await index.search({ main, name, scope })).map((match) => [match.session, match.hits]));

    expect(await hits('parser')).toEqual({ kinds: 9 });
    expect(await hits('parser flush')).toEqual({ kinds: 10 });
    expect(await hits('parser flush', '', everything.filter((kind) => kind !== 'name'))).toEqual({ kinds: 8 });
    expect(await hits('flush', 'parser')).toEqual({ kinds: 6 });
    expect(await hits('-alpha', 'router')).toEqual({ 'named-router': 0 });
  });

  test('a query that SQLite cannot run, such as a paste of 600 words, gives no Sessions and a log line, and the next query works', async () => {
    const paste = Array.from({ length: 600 }, (_, word) => `word${word}`).join(' ');

    expect(await found(paste)).toEqual([]);
    expect(logged).toEqual([['search-failed', { error: expect.stringContaining('too many terms in compound SELECT') }]]);
    expect(await found('alpha beta')).toEqual(['apart']);
  });
});

test('an index whose worker stopped answers each query with no results at once', async () => {
  const at = folders();
  fs.writeFileSync(at.dataDir, 'A file where the data folder must be.');
  const logged: unknown[] = [];
  const index = openSearchIndex({ dataDir: at.dataDir, claudeFolder: at.claudeFolder, log: (event, data) => logged.push([event, data]), transcripts: noEvents });
  try {
    expect(await index.search({ main: '', name: '', scope: everything })).toEqual([]);
    expect(await index.searchSession('a', { main: 'clock', name: '', scope: everything })).toEqual([]);
    expect(logged).toEqual([
      ['search-index-failed', { error: expect.stringContaining('EEXIST') }],
      ['search-worker-exited', { code: 1 }],
    ]);
  } finally {
    await index.close();
    fs.rmSync(at.root, { recursive: true, force: true });
  }
});

describe('the one-Session form of the search call', () => {
  let at: Folders;
  let index: SearchIndex;
  const logged: unknown[] = [];

  beforeAll(async () => {
    at = folders();
    place(at, 'find', 'find');
    place(at, 'find', 'gone');
    index = openSearchIndex({ dataDir: at.dataDir, claudeFolder: at.claudeFolder, log: (event, data) => logged.push([event, data]), transcripts: noEvents });
    await built(index);
  });

  afterAll(async () => {
    await index.close();
    fs.rmSync(at.root, { recursive: true, force: true });
  });

  test('gives the hits of one Session in transcript order, each with its message, block, kind, Turn, and side path: on the main line, on a side path, and in a Subagent file', async () => {
    expect(await index.searchSession('find', { main: '"cache test"', name: '', scope: everything })).toEqual([
      { uuid: 'p1', block: 0, kind: 'prompt', turn: 'p1', sidePath: false },
      { uuid: 'r1', block: 0, kind: 'reply', turn: 'p1', sidePath: false },
      { uuid: 'p2', block: 0, kind: 'prompt', turn: 'p2', sidePath: true },
      { uuid: 'r2', block: 0, kind: 'reply', turn: 'p2', sidePath: true },
      { uuid: 'p3', block: 0, kind: 'prompt', turn: 'p3', sidePath: false },
      { uuid: 'r3', block: 0, kind: 'tool-call', turn: 'p3', sidePath: false },
      { uuid: 'f1-u1', block: 0, kind: 'subagent', turn: 'p3', sidePath: false },
      { uuid: 'f1-r1', block: 0, kind: 'subagent', turn: 'p3', sidePath: false },
      { uuid: 'f1-r1', block: 1, kind: 'subagent', turn: 'p3', sidePath: false },
      { uuid: 'f1-r2', block: 0, kind: 'subagent', turn: 'p3', sidePath: false },
      { uuid: 'tr3', block: 0, kind: 'tool-output', turn: 'p3', sidePath: false },
      { uuid: 'r4', block: 0, kind: 'reply', turn: 'p3', sidePath: false },
    ]);
  });

  test('the snippets of a Session come from its first 2 matching blocks, mark the include terms, and tell a hit on a side path', async () => {
    const snippets = (await index.snippets(['find', 'missing'], { main: '"cache test"', name: '', scope: ['prompt'] })).find ?? [];
    expect(snippets.map((snippet) => [snippet.kind, snippet.sidePath])).toEqual([
      ['prompt', false],
      ['prompt', true],
    ]);
    const [start, end] = snippets[0]?.marks[0] ?? [0, 0];
    expect(snippets[0]?.text.slice(start, end).toLowerCase()).toBe('cache test');
    expect(await index.snippets(['find'], { main: '', name: '', scope: everything })).toEqual({});
  });

  test('the hits come only from the kinds of the Search scope, and a Session that does not match the whole query has no hits', async () => {
    const hits = async (main: string, name = '', scope = everything): Promise<string[]> =>
      (await index.searchSession('find', { main, name, scope })).map((hit) => `${hit.uuid}:${hit.block}`);

    expect(await hits('"cache test"', '', ['reply'])).toEqual(['r1:0', 'r2:0', 'r4:0']);
    expect(await hits('clock')).toEqual(['r1:0', 'r2:0', 'f1-tr1:0']);
    expect(await hits('clock -flaky')).toEqual([]);
    expect(await hits('clock zebra')).toEqual([]);
    expect(await hits('clock', '-flaky')).toEqual([]);
  });

  test('a Session whose transcript went away after the build has no hits, and that is no failure', async () => {
    fs.rmSync(path.join(at.projectDir, 'gone.jsonl'));

    expect(await index.searchSession('gone', { main: 'clock', name: '', scope: everything })).toEqual([]);
    expect(logged.filter((entry) => (entry as [string])[0] !== 'search-index-skipped')).toEqual([]);
  });
});

describe('the copied part of a Fork', () => {
  let at: Folders;
  let index: SearchIndex;

  beforeAll(async () => {
    at = folders();
    const copied = { forkedFrom: { sessionId: 'source', messageUuid: 'x' } };
    const lines = [
      { ...(message('k1', null, 'user', 'Plan the copied walrus.') as Record<string, unknown>), ...copied },
      { ...(message('k2', 'k1', 'assistant', [{ type: 'text', text: 'The copied walrus plan.' }]) as Record<string, unknown>), ...copied },
      message('k3', 'k2', 'user', 'Now the own narwhal.'),
    ];
    fs.writeFileSync(path.join(at.projectDir, 'fork-copy.jsonl'), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    index = openSearchIndex({ dataDir: at.dataDir, claudeFolder: at.claudeFolder, log: () => {}, transcripts: noEvents });
    await built(index);
  });

  afterAll(async () => {
    await index.close();
    fs.rmSync(at.root, { recursive: true, force: true });
  });

  test('a Fork is copied-only when all its hits are lines that it copied, and not when one hit is in its own part', async () => {
    expect(await index.copiedOnly(['fork-copy'], { main: 'walrus', name: '', scope: everything })).toEqual(['fork-copy']);
    expect(await index.copiedOnly(['fork-copy'], { main: 'narwhal', name: '', scope: everything })).toEqual([]);
    expect(await index.copiedOnly(['fork-copy'], { main: 'own', name: '', scope: everything })).toEqual([]);
  });
});
