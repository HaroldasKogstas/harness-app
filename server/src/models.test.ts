import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { modelName, plainModel } from '@harness/protocol/launch';
import { migrations } from './migrations.ts';
import { announcedModels, modelListOf, newestModels, openModelList, servedModels, type EngineModel } from './models.ts';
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
    { id: 'claude-opus-5-6', name: 'Opus 5.6', note: 'Best for everyday, complex tasks' },
    { id: 'claude-sonnet-5-6', name: 'Sonnet 5.6', note: 'Efficient for routine tasks' },
    { id: 'claude-haiku-5-5', name: 'Haiku 5.5', note: 'Fastest for quick answers' },
  ]);
  expect(list.more.map((row) => row.name)).toEqual(['Fable 5.1', 'Fable 5', 'Opus 5.5', 'Opus 5', 'Opus 4.8', 'Opus 4.7', 'Opus 4.6', 'Opus 4.5', 'Sonnet 5.5', 'Sonnet 5', 'Sonnet 4.6', 'Sonnet 4.5', 'Haiku 4.5']);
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

test('a model that Claude Code announces for a newer version shows as the newest of its family before a new Harness knows it, a new family stands on top, and an old alias of the Engine keeps its model', () => {
  const file = path.join(tmp, '.claude.json');
  expect(announcedModels(file)).toBeNull();
  fs.writeFileSync(
    file,
    JSON.stringify({
      projects: {},
      additionalModelOptionsCache: [
        { value: 'cc-update-required-1', label: 'Opus 6.2 (disabled)', description: 'Update to 3.1.0+ to use Opus 6.2', disabled: true },
        { value: 'cc-update-required-2', label: 'Ballad 1 (disabled)', description: 'Update to 3.1.0+ to use Ballad 1', disabled: true },
        { value: 'claude-sonnet-6[1m]', label: 'Sonnet 6 (1M context)' },
        { value: 'odd', label: 'Something else' },
        'odd',
      ],
    }),
  );
  const announced = announcedModels(file);
  expect(announced).toEqual(['claude-opus-6-2', 'claude-ballad-1', 'claude-sonnet-6']);
  const list = modelListOf(engineRows, [...used, 'claude-instant-1'], announced ?? []);
  expect(list.top.map((row) => row.name)).toEqual(['Ballad 1', 'Fable 5.2', 'Opus 6.2', 'Sonnet 6', 'Haiku 5.5']);
  expect(list.more.at(-1)?.id).toBe('claude-instant-1');
  expect(list.resolve.opus).toBe('claude-opus-5-5');
  fs.writeFileSync(file, '{ "additionalModelOptionsCache": null }');
  expect(announcedModels(file)).toEqual([]);
  fs.writeFileSync(file, '{ cut');
  expect(announcedModels(file)).toBeNull();
});

test('a new announcement reaches the menu at the next look, and a file that cannot be read keeps the last one', () => {
  let answer: string[] | null = [];
  const lists = openModelList(store.db, () => answer);
  const seen: string[] = [];
  lists.subscribe((list) => seen.push(list.top[1]?.name ?? ''));
  lists.refresh();
  answer = ['claude-opus-6-2'];
  lists.refresh();
  answer = null;
  lists.refresh();
  expect(seen).toEqual(['Opus 6.2']);
  expect(lists.get().top[1]?.id).toBe('claude-opus-6-2');
});

test('a family name means the newest model that the account has and this Engine can run, and never an older one than the Engine gives it', () => {
  const claudeFolder = path.join(tmp, 'claude');
  const folder = path.join(claudeFolder, 'cache', 'model-catalog');
  expect(servedModels(claudeFolder, '2.1.355')).toEqual([]);
  fs.mkdirSync(folder, { recursive: true });
  const write = (name: string, fetchedAt: number, models: unknown[]): void => fs.writeFileSync(path.join(folder, name), JSON.stringify({ version: 2, fetchedAt, catalog: { surface: 'cc', config: { models } } }));
  write('old-cc.json', 1, [{ id: 'claude-opus-4-8' }]);
  write('new-cc.json', 2, [{ id: 'claude-opus-5-6' }, { id: 'claude-opus-6', min_claude_code_version: '2.1.355' }, { id: 'claude-opus-10-1', min_claude_code_version: '2.1.400' }, { id: 'claude-sonnet-7', disabled: true }, { id: 'claude-fable-5-2-20270101' }, {}, null]);
  write('app-ccd.json', 3, [{ id: 'claude-opus-9' }]);
  fs.writeFileSync(path.join(folder, 'cut-cc.json'), '{ cut');
  const served = servedModels(claudeFolder, '2.1.355');
  expect(served).toEqual(['claude-opus-5-6', 'claude-opus-6', 'claude-fable-5-2']);
  const typed = { value: 'claude-opus-9', resolvedModel: 'claude-opus-9' };
  expect(newestModels([...engineRows, typed], served)).toEqual({ fable: 'claude-fable-5-2', opus: 'claude-opus-6', sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5' });
  expect(newestModels(engineRows, ['claude-opus-4-8']).opus).toBe('claude-opus-5-5');
  const saved: Array<Record<string, string>> = [];
  let now: string[] = [];
  const lists = openModelList(store.db, undefined, () => now, (newest) => saved.push(newest));
  expect(lists.newest('opus')).toBe('opus');
  now = served;
  lists.refresh();
  lists.refresh();
  expect(saved).toEqual([{}, { fable: 'claude-fable-5-2', opus: 'claude-opus-6' }]);
  expect(['opus', 'claude-opus-5', 'constructor'].map(lists.newest)).toEqual(['claude-opus-6', 'claude-opus-5', 'constructor']);
});

test('with no Engine list, the price table gives the menu and the aliases resolve to the newest of each family', () => {
  const list = modelListOf(null, []);
  expect(list.top.map((row) => row.id)).toEqual(['claude-fable-5-2', 'claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5']);
  expect(list.resolve).toEqual({ fable: 'claude-fable-5-2', opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-6', haiku: 'claude-haiku-5-5', default: 'claude-opus-5-6' });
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
