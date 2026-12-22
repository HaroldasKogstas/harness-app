import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { afterEach, expect, test } from 'vitest';
import type { CoreServices, ExtensionStore, ListedSession, SessionModel, TranscriptLine } from '@harness/extension-api';
import definition from './server.ts';

const noStore: ExtensionStore = { run: async () => {}, all: async () => [] };
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'export-import-'));
  dirs.push(dir);
  const folder = path.join(dir, 'motor');
  const session: ListedSession = { sessionId: 's-1', file: path.join(dir, 's-1.jsonl'), name: 'Louder: motor', project: { path: folder, name: 'motor', folderGone: false }, folder, worktree: null, origin: 'cli', device: null, created: 1, lastActivity: 2, length: 2, link: null };
  const model = { sessionId: 's-1', file: session.file, lines: [{ uuid: 'p1', parent: null, type: 'user', kind: 'prompt', sidePath: false, content: 'Make it louder' }], mainLine: ['p1'], sidePaths: [], turns: [], subagents: [], lastToolCall: null, customTitles: [], aiTitles: [], queue: [] } as unknown as SessionModel;
  const stored = new Map<string, unknown>();
  const core = {
    sessions: { get: (id: string) => (id === 's-1' ? session : undefined), links: (id: string) => ({ link: null, forks: [], children: [], chain: id === 's-1' ? ['s-0', id] : [id], newest: id }) },
    transcripts: { readSession: async () => model },
    pageStates: { get: async (page: string) => stored.get(page) ?? null, set: async (page: string, state: unknown) => void stored.set(page, state) },
  } as unknown as CoreServices;
  return { dir, folder, core };
}

test('a relative /export name goes to the Session folder with .md, and missing parent folders are made', async () => {
  const { folder, core } = setup();
  const half = await definition.setup({ name: 'export-import', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed: () => {} });
  const { path: written } = await half.actions.write({ sessionId: 's-1', format: 'markdown', file: 'notes/talk', from: 'slash' });
  expect(written).toBe(path.join(folder, 'notes', 'talk.md'));
  expect(fs.readFileSync(written, 'utf8')).toContain('Make it louder');
});

test('/export never replaces a file: an existing README.md, CLAUDE.md, or package.json stays as it was', async () => {
  const { folder, core } = setup();
  fs.mkdirSync(folder, { recursive: true });
  for (const name of ['README.md', 'CLAUDE.md', 'package.json']) fs.writeFileSync(path.join(folder, name), `own ${name}`);
  const half = await definition.setup({ name: 'export-import', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed: () => {} });
  const write = (file: string) => half.actions.write({ sessionId: 's-1', format: 'markdown', file, from: 'slash' });
  await expect(write('README')).rejects.toThrow(`${path.join(folder, 'README.md')} is already there`);
  await expect(write('CLAUDE.md')).rejects.toThrow('is already there');
  await expect(write('package.json')).rejects.toThrow('only a .md or .txt file');
  for (const name of ['README.md', 'CLAUDE.md', 'package.json']) expect(fs.readFileSync(path.join(folder, name), 'utf8')).toBe(`own ${name}`);
});

test('a file that you picked in the save dialog of /export, which asked to replace it, gets the export', async () => {
  const { folder, core } = setup();
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, 'old talk.md');
  fs.writeFileSync(file, 'the old export');
  const half = await definition.setup({ name: 'export-import', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed: () => {} });
  expect(await half.actions.write({ sessionId: 's-1', format: 'markdown', file, from: 'slash-dialog' })).toEqual({ path: file });
  expect(fs.readFileSync(file, 'utf8')).toContain('Make it louder');
});

test('the menu export opens in the Session folder with the Session name, and then in the last folder used', async () => {
  const { dir, folder, core } = setup();
  const half = await definition.setup({ name: 'export-import', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed: () => {} });
  const first = await half.actions.defaults({ sessionId: 's-1', format: 'markdown' });
  expect(first.menu).toBe(path.join(folder, 'Louder motor.md'));
  expect(path.dirname(first.cli)).toBe(folder);
  expect(path.basename(first.cli)).toMatch(/^\d{4}-\d\d-\d\d-\d{6}-make-it-louder\.md$/);
  await half.actions.write({ sessionId: 's-1', format: 'markdown', file: path.join(dir, 'out', 'x.md'), from: 'menu' });
  expect((await half.actions.defaults({ sessionId: 's-1', format: 'bundle' })).menu).toBe(path.join(dir, 'out', 'Louder motor.zip'));
  expect((await half.actions.text({ sessionId: 's-1' })).text).toContain('# Louder: motor');
});

test('Export as bundle writes the zip at the chosen file and keeps its folder as the last export folder, with the tool output of an older transcript of an app rewind', async () => {
  const { dir, core } = setup();
  fs.writeFileSync(path.join(dir, 's-1.jsonl'), '{"line":1}\n');
  fs.mkdirSync(path.join(dir, 's-0', 'tool-results'), { recursive: true });
  fs.writeFileSync(path.join(dir, 's-0', 'tool-results', 'old.txt'), 'old output');
  const model = await core.transcripts.readSession('');
  (model.lines as TranscriptLine[]).push({ uuid: 'o1', parent: 'p1', type: 'user', kind: 'tool-result', sidePath: true, content: [{ type: 'tool_result', tool_use_id: 't1', content: '<persisted-output>\nFull output saved to: C:\\pc\\s-0\\tool-results\\old.txt\n</persisted-output>' }] });
  const half = await definition.setup({ name: 'export-import', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed: () => {} });
  const target = path.join(dir, 'bundles', 'Louder.zip');
  expect(await half.actions.write({ sessionId: 's-1', format: 'bundle', file: target, from: 'menu' })).toEqual({ path: target });
  expect(Object.keys(unzipSync(fs.readFileSync(target))).sort()).toEqual(['export.md', 'manifest.json', 'session/s-1/tool-results/old.txt', 'transcript/s-1.jsonl']);
  expect((await half.actions.defaults({ sessionId: 's-1', format: 'markdown' })).menu).toBe(path.join(dir, 'bundles', 'Louder motor.md'));
});

test('the content of an export comes as data with a file name and no path, and a save writes it to the picked file', async () => {
  const { dir, core } = setup();
  const half = await definition.setup({ name: 'export-import', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed: () => {} });
  const made = await half.actions.content({ sessionId: 's-1', format: 'markdown' });
  expect(made.name).toBe('Louder motor');
  const file = path.join(dir, 'saved', 'talk.md');
  expect(await half.actions.save({ file, data: made.data })).toEqual({ path: file });
  expect(fs.readFileSync(file, 'utf8')).toContain('Make it louder');
  const { file: next } = await half.actions.place({ name: '..\\..\\talk', format: 'bundle' });
  expect(path.dirname(next)).toBe(path.join(dir, 'saved'));
});
