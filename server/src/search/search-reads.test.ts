import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, test } from 'vitest';
import { searchKinds } from '@harness/protocol/search';
import { openSearchIndex, type SearchIndex } from './search-index.ts';

const noEvents = { subscribe: () => () => {} };
let root: string;
let index: SearchIndex | undefined;

afterEach(async () => {
  await index?.close();
  index = undefined;
  await fs.promises.rm(root, { recursive: true, force: true });
});

type Line = Record<string, unknown>;

const user = (uuid: string, parentUuid: string | null, text: string, extra: Line = { origin: { kind: 'human' }, promptSource: 'typed', entrypoint: 'cli' }): Line => ({ type: 'user', uuid, parentUuid, isSidechain: false, timestamp: '2026-10-20T10:00:00.000Z', message: { role: 'user', content: text }, ...extra });
const reply = (uuid: string, parentUuid: string, text: string): Line => ({ type: 'assistant', uuid, parentUuid, isSidechain: false, timestamp: '2026-10-20T10:00:01.000Z', entrypoint: 'cli', message: { id: `msg_${uuid}`, role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text }] } });

function setup(): { project: string; write(session: string, lines: readonly Line[]): string; open(options: Partial<Parameters<typeof openSearchIndex>[0]>): Promise<SearchIndex> } {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-search-reads-'));
  const claudeFolder = path.join(root, 'claude');
  const project = path.join(claudeFolder, 'projects', 'C--work-reads');
  fs.mkdirSync(project, { recursive: true });
  return {
    project,
    write(session, lines) {
      const file = path.join(project, `${session}.jsonl`);
      fs.writeFileSync(file, lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
      return file;
    },
    async open(options) {
      index = openSearchIndex({ dataDir: path.join(root, 'data'), claudeFolder, log: () => {}, transcripts: noEvents, ...options });
      await new Promise<void>((resolve) => {
        const stop = index?.subscribe((progress) => {
          if (progress.building) return;
          stop?.();
          resolve();
        });
        if (index?.progress().building === false) resolve();
      });
      return index;
    },
  };
}

test('a Prompt of a Harness Session counts as yours by the sent Prompts: it is a My messages hit and the name of a Session with no title', async () => {
  const at = setup();
  at.write('h1', [user('h1-p', null, 'refactor the parser', { entrypoint: 'sdk-ts' }), reply('h1-r', 'h1-p', 'Done.')]);
  const search = await at.open({ sentPrompts: () => ['h1-p'], readOptions: () => ({ sentPrompts: ['h1-p'], olderFiles: [] }) });

  expect((await search.search({ main: 'parser', name: '', scope: ['prompt'] })).map((match) => match.session)).toEqual(['h1']);
  expect((await search.search({ main: '', name: 'refactor', scope: [...searchKinds] })).map((match) => match.session)).toEqual(['h1']);
});

test('a hit after the rewind point of a Session is on a side path', async () => {
  const at = setup();
  at.write('r1', [user('p0', null, 'start the work'), reply('r0', 'p0', 'Started.'), user('p1', 'r0', 'go further alpha'), reply('r1', 'p1', 'Further.')]);
  const search = await at.open({ readOptions: (session) => ({ sentPrompts: [], olderFiles: [], ...(session === 'r1' ? { rewindPoint: 'r0' } : {}) }) });

  expect(await search.searchSession('r1', { main: 'alpha', name: '', scope: [...searchKinds] })).toEqual([expect.objectContaining({ uuid: 'p1', sidePath: true })]);
  expect(await search.snippets(['r1'], { main: 'alpha', name: '', scope: [...searchKinds] })).toEqual({ r1: [expect.objectContaining({ sidePath: true })] });
});

test('the side path marks of a transcript stay in the index file for the next start, and a change of the transcript reads them again', async () => {
  const at = setup();
  const file = at.write('r1', [user('p0', null, 'start the work'), reply('r0', 'p0', 'Started.'), user('p1', 'r0', 'go further alpha'), reply('r1', 'p1', 'Further.')]);
  const sidePath = async (): Promise<boolean | undefined> => {
    const search = await at.open({ readOptions: () => ({ sentPrompts: [], olderFiles: [], rewindPoint: 'r0' }) });
    const found = await search.snippets(['r1'], { main: 'alpha', name: '', scope: [...searchKinds] });
    await search.close();
    return found.r1?.[0]?.sidePath;
  };
  expect(await sidePath()).toBe(true);
  const db = new DatabaseSync(path.join(root, 'data', 'search-index.db'));
  db.exec("UPDATE sides SET main = '[]'");
  db.close();
  expect(await sidePath()).toBe(false);
  fs.appendFileSync(file, `${JSON.stringify(reply('r2', 'r0', 'Again.'))}\n`);
  expect(await sidePath()).toBe(true);
});

test('Find in a rewound Claude app Session finds a word that only its older transcript holds', async () => {
  const at = setup();
  const older = at.write('app-old', [user('o0', null, 'an ancient question'), reply('o1', 'o0', 'Old answer.')]);
  at.write('app-new', [user('n0', null, 'a new question'), reply('n1', 'n0', 'New answer.')]);
  const search = await at.open({ readOptions: (session) => ({ sentPrompts: [], olderFiles: session === 'app-new' ? [older] : [] }) });

  expect(await search.searchSession('app-new', { main: 'ancient', name: '', scope: [...searchKinds] })).toEqual([expect.objectContaining({ uuid: 'o0', sidePath: true })]);
});
