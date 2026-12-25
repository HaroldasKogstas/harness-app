import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { ChatRow, ChatUpdate, FindHit } from '@harness/protocol/chat';
import type { SearchHit } from '@harness/protocol/search';
import { migrations } from '../migrations.ts';
import { openSearchIndex, type SearchIndex } from '../search/search-index.ts';
import { openSessionList, type CoreSessionList } from '../sessions/session-list.ts';
import { openSideStore, type SideStore } from '../side-store.ts';
import { readSession } from '../transcript/reader.ts';
import { watchTranscripts, type TranscriptWatcher } from '../transcript/watcher.ts';
import { openChats, type ChatHandle, type Chats } from './chats.ts';
import { findInChat } from './find.ts';
import { chatFakes } from '../../../test/helpers/chat-fakes.ts';

const fixtures = path.join(import.meta.dirname, '..', '..', '..', 'test', 'fixtures', 'transcripts', 'search');
const sessionId = '5e55a0f1-0000-4000-8000-000000000003';

const line = (uuid: string, parentUuid: string, content: string): string =>
  `${JSON.stringify({ parentUuid, isSidechain: false, type: 'user', message: { role: 'user', content }, uuid, timestamp: '2026-10-14T09:03:00.000Z', entrypoint: 'cli', cwd: 'C:\\work\\cache', sessionId })}\n`;

let tmp: string;
let store: SideStore;
let watcher: TranscriptWatcher;
let list: CoreSessionList;
let index: SearchIndex;
let chats: Chats;
let chat: ChatHandle;
const updates: ChatUpdate[] = [];

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-find-'));
  const claudeFolder = path.join(tmp, 'claude');
  const project = path.join(claudeFolder, 'projects', 'C--work-cache');
  fs.mkdirSync(project, { recursive: true });
  const extra = [
    line('c1', 'r4', '<command-name>/doctor</command-name>\n<command-message>doctor</command-message>\n<command-args></command-args>'),
    line('o1', 'c1', '<local-command-stdout>All checks pass.\nThe zebra cache is fine.</local-command-stdout>'),
  ].join('');
  fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), fs.readFileSync(path.join(fixtures, 'find.jsonl'), 'utf8') + extra);
  fs.cpSync(path.join(fixtures, 'find'), path.join(project, sessionId), { recursive: true });
  store = openSideStore(path.join(tmp, 'data'), migrations);
  watcher = watchTranscripts({ claudeFolder, db: store.db });
  list = openSessionList({ claudeFolder, db: store.db, transcripts: watcher, device: 'PC-1' });
  index = openSearchIndex({ dataDir: path.join(tmp, 'data'), claudeFolder, log: () => {}, transcripts: { subscribe: () => () => {} } });
  await watcher.ready;
  await list.ready;
  await new Promise<void>((resolve) => {
    const stop = index.subscribe((progress) => {
      if (!progress.building) {
        stop();
        resolve();
      }
    });
    if (!index.progress().building) resolve();
  });
  chats = openChats({ ...chatFakes(), sessions: list, transcripts: { readSession, subscribe: watcher.subscribe }, search: index });
  await new Promise<void>((resolve) => {
    chat = chats.open(sessionId, (update) => {
      updates.push(update);
      resolve();
    });
  });
});

afterAll(async () => {
  chats.close();
  await index.close();
  await list.close();
  await watcher.close();
  store.close();
  await fs.promises.rm(tmp, { recursive: true, force: true });
});

const marks = (hits: FindHit[]): string[] => hits.map((hit) => hit.mark);

test('Find gives the hits of the whole Session in transcript order: on the main line, in a side path, and in Subagent text', async () => {
  const hits = await chat.find('"cache test"');

  expect(marks(hits)).toEqual(['p1', 'reply-turn-p1', 'p2', 'reply-turn-p2', 'p3', 'toolu_13', 'toolu_13', 'toolu_13', 'toolu_13', 'toolu_13', 'toolu_13', 'reply-turn-p3']);
  expect(hits.map((hit) => hit.row)).toEqual(['p1', 'turn-p1', ...Array(2).fill(`side-p2`), 'p3', ...Array(6).fill('turn-p3'), 'turn-p3']);
  expect(hits.flatMap((hit) => (hit.you === true ? [hit.mark] : []))).toEqual(['p1', 'p2', 'p3']);
});

test('a jump to a hit loads its part and opens the folds that hold it: the side path, and the Work line and the Subagent call', async () => {
  const hits = await chat.find('"cache test"');
  const focusOf = async (hit: FindHit | undefined): Promise<ChatUpdate['focus']> => {
    const before = updates.length;
    chat.jump(hit?.target ?? '');
    await expect.poll(() => updates.length).toBeGreaterThan(before);
    return updates.at(-1)?.focus ?? null;
  };

  expect(await focusOf(hits[3])).toMatchObject({ row: 'side-p2', open: true, folds: [] });
  expect(await focusOf(hits[6])).toMatchObject({ row: 'turn-p3', open: true, folds: ['toolu_13'] });
});

test('Find also matches the rows that the index skips, such as command output, and puts them in place', async () => {
  const hits = await chat.find('zebra');

  expect(hits).toEqual([{ target: 'item:c1', row: 'c1', mark: 'c1' }]);
  expect(marks(await chat.find('cache -zebra'))).toEqual([]);
  expect(marks(await chat.find('fine flaky'))).toEqual(['p1', 'c1']);
});

test('the query uses the syntax of Harness search: ANDed terms, exclude terms, and case that does not matter', async () => {
  expect(marks(await chat.find('CLOCK'))).toEqual(['reply-turn-p1', 'reply-turn-p2', 'toolu_13']);
  expect(marks(await chat.find('clock nothing-like-this'))).toEqual([]);
  expect(marks(await chat.find('clock -flaky'))).toEqual([]);
  expect(marks(await chat.find('-flaky'))).toEqual([]);
  expect(marks(await chat.find(''))).toEqual([]);
});

test('a plain word also finds its other forms, as on the Search page, and a word in quotes matches only as typed', async () => {
  expect(marks(await chat.find('clocks'))).toEqual(['reply-turn-p1', 'reply-turn-p2', 'toolu_13']);
  expect(marks(await chat.find('"clocks"'))).toEqual([]);
  expect(marks(await chat.find('clock -"flakes"'))).toEqual(['reply-turn-p1', 'reply-turn-p2', 'toolu_13']);
});

test('a jump to turn:<uuid> goes to the Turn row of that Prompt with its Work line folded, and a tool call jump opens the call', async () => {
  const focusOf = async (target: string): Promise<ChatUpdate['focus']> => {
    const before = updates.length;
    chat.jump(target);
    await expect.poll(() => updates.length).toBeGreaterThan(before);
    return updates.at(-1)?.focus ?? null;
  };

  expect(await focusOf('turn:p3')).toMatchObject({ row: 'turn-p3', open: false, folds: [] });
  expect(await focusOf('item:toolu_13')).toMatchObject({ row: 'turn-p3', open: true, folds: ['toolu_13'] });
});

test('a hit in the text of a Prompt that the chat does not show, such as the reminder of a program, does not count', async () => {
  const prompt = (id: string, text: string, pastes: string[] = []): ChatRow => ({ kind: 'prompt', id, text, time: null, pastes });
  const rows = [prompt('p1', 'Fix the build.'), prompt('p2', 'Where is the lantern?'), prompt('p3', 'Read this.', ['a lantern on a boat'])];
  const hits = ['p1', 'p2', 'p3'].map((uuid): SearchHit => ({ uuid, block: 0, kind: 'prompt', turn: null, sidePath: false }));

  expect(marks(await findInChat({ searchSession: async () => hits }, sessionId, rows, new Map(rows.map((row) => [row.id, { row: row.id, open: false }])), 'lantern'))).toEqual(['p2', 'p3']);
});

test('Find on a chat that is not read yet waits for the read', async () => {
  const early = chats.open(sessionId, () => {});
  try {
    expect(marks(await early.find('flaky'))).toEqual(['p1']);
  } finally {
    early.close();
  }
});
