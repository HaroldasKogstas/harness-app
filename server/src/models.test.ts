import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { modelName, plainModel } from '@harness/protocol/launch';
import { migrations } from './migrations.ts';
import { modelListOf, openModelList, type EngineModel } from './models.ts';
import { openSideStore, type SideStore } from './side-store.ts';

const repo = path.join(import.meta.dirname, '..', '..');
const engineRows = JSON.parse(fs.readFileSync(path.join(repo, 'test', 'fixtures', 'engine-models.json'), 'utf8')) as EngineModel[];
const used = ['claude-opus-5-5', 'claude-opus-5', 'claude-fable-5', 'claude-fable-5-1', 'claude-sonnet-5-5', 'claude-sonnet-5', 'claude-opus-4-8', 'claude-fable-5-2', 'claude-haiku-4-5-20251001', 'claude-haiku-5-5'];

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-models-'));
  store = openSideStore(path.join(tmp, 'data'), migrations, () => {});
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('the menu has the newest version of each family on top, in the order Fable, Opus, Sonnet, Haiku, each with the note of its family, and the other versions below, newest first, with no note', () => {
  const list = modelListOf(engineRows, used);
  expect(list.top).toEqual([
    { id: 'claude-fable-5-2', name: 'Fable 5.2', note: 'Most capable for your hardest and longest-running tasks' },
    { id: 'claude-opus-5-5', name: 'Opus 5.5', note: 'Best for everyday, complex tasks' },
    { id: 'claude-sonnet-5-5', name: 'Sonnet 5.5', note: 'Efficient for routine tasks' },
    { id: 'claude-haiku-5-5', name: 'Haiku 5.5', note: 'Fastest for quick answers' },
  ]);
  expect(list.more.map((row) => row.name)).toEqual(['Fable 5.1', 'Fable 5', 'Opus 5', 'Opus 4.8', 'Opus 4.7', 'Opus 4.6', 'Opus 4.5', 'Sonnet 5', 'Sonnet 4.6', 'Sonnet 4.5', 'Haiku 4.5']);
  expect(list.more.every((row) => row.note === '')).toBe(true);
});

test('the aliases of the Engine resolve to plain IDs, fable resolves to the newest Fable, and a value with [1m] or a date resolves to the plain ID', () => {
  const list = modelListOf(engineRows, used);
  expect(list.resolve).toMatchObject({ default: 'claude-opus-5-5', opus: 'claude-opus-5-5', sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5', fable: 'claude-fable-5-2', 'claude-fable-5-1[1m]': 'claude-fable-5-1' });
  expect(modelName('opus', list)).toBe('Opus 5.5');
  expect(modelName('default', list)).toBe('Opus 5.5');
  expect(modelName('claude-fable-5-1[1m]', list)).toBe('Fable 5.1');
  expect(modelName('claude-fable-5-2[1m]', list)).toBe('Fable 5.2');
  expect(modelName('claude-haiku-4-5-20251001', list)).toBe('Haiku 4.5');
  expect(modelName('claude-made-up', list)).toBe('claude-made-up');
  expect(plainModel('constructor', list.resolve)).toBe('constructor');
});

test('a model that the price table does not know gets its name from its ID, and an ID that does not parse keeps its ID as its name at the end', () => {
  const list = modelListOf(null, ['claude-opus-6-1', 'claude-sonnet-6-20270101', 'claude-made-up', '<synthetic>']);
  expect(list.top.map((row) => row.name)).toEqual(['Fable 5.2', 'Opus 6.1', 'Sonnet 6', 'Haiku 5.5']);
  expect(list.more.at(-1)).toEqual({ id: 'claude-made-up', name: 'claude-made-up', note: '' });
  expect([...list.top, ...list.more].some((row) => row.id.startsWith('<'))).toBe(false);
});

test('with no Engine list, the price table gives the menu and the aliases resolve to the newest of each family', () => {
  const list = modelListOf(null, []);
  expect(list.top.map((row) => row.id)).toEqual(['claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']);
  expect(list.resolve).toEqual({ fable: 'claude-fable-5-2', opus: 'claude-opus-5-5', sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5', default: 'claude-opus-5-5' });
});

test('the last Engine list stays in the side store, with the models of the usage record, and a change tells the listeners', () => {
  store.db.prepare("INSERT INTO usage_replies (message_id, session_id, device, model, input_tokens, output_tokens, cache_read_tokens, cache_write_5m_tokens, cache_write_1h_tokens, web_searches) VALUES ('m1', 's1', 'pc', 'claude-opus-6-1', 0, 0, 0, 0, 0, 0)").run();
  const first = openModelList(store.db);
  expect(first.get().top[1]).toEqual({ id: 'claude-opus-6-1', name: 'Opus 6.1', note: '' });
  const seen: string[] = [];
  first.subscribe((list) => seen.push(list.top[2]?.note ?? ''));
  first.set(engineRows);
  first.set(engineRows);
  expect(seen).toEqual(['Efficient for routine tasks']);
  expect(openModelList(store.db).get().resolve['claude-fable-5-1[1m]']).toBe('claude-fable-5-1');
});
