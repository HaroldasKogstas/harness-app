import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { migrations } from '../migrations.ts';
import { openSideStore, type SideStore } from '../side-store.ts';
import { badPath } from './bundle-file.ts';
import type { SessionEvent } from '@harness/protocol';
import { createImports, watchFirstStart, type Imports } from './imports.ts';
import { createRenames } from '../rename.ts';

let tmp: string;
let store: SideStore;
let claude: string;
let renamed: Array<[string, string]>;
let skipped: Array<[string, number]>;
let imports: Imports;

const sourceId = '11111111-1111-4111-8111-111111111111';

const transcript = (sessionId: string): string =>
  [
    { type: 'user', uuid: 'u1', parentUuid: null, sessionId, cwd: 'C:\\gone\\motor', entrypoint: 'cli', version: '2.1.316', message: { role: 'user', content: 'A made-up question.' } },
    { type: 'assistant', uuid: 'a1', parentUuid: 'u1', sessionId, version: '2.1.316', message: { id: 'msg-1', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'A made-up answer.' }] } },
    { type: 'custom-title', customTitle: 'Motor talk', sessionId },
  ]
    .map((line) => JSON.stringify(line))
    .join('\n') + '\n';

function bundle(files: Record<string, string>, name = 'talk.zip'): string {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, zipSync(Object.fromEntries(Object.entries(files).map(([key, value]) => [key, strToU8(value)]))));
  return file;
}

const manifest = (fields: object = {}): string => JSON.stringify({ format: 1, sessionId: sourceId, name: 'Motor talk', origin: 'rider', device: 'OLD-PC', link: { kind: 'fork', source: 'far-away', forkPoint: 'u0' }, exportedAt: '2026-11-01T00:00:00.000Z', engineVersion: '2.1.316', ...fields });

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'imports-'));
  claude = path.join(tmp, 'claude');
  fs.mkdirSync(path.join(claude, 'projects'), { recursive: true });
  store = openSideStore(path.join(tmp, 'data'), migrations);
  renamed = [];
  skipped = [];
  imports = createImports({
    db: store.db,
    claudeFolder: claude,
    rename: async (sessionId, name) => void renamed.push([sessionId, name]),
    skip: (file, size) => void skipped.push([file, size]),
    listed: async () => {},
    now: () => 1234,
  });
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('a bundle imports into the project folder of the target folder, with its side files, and the side store records the folder, Origin, Device, link, and import', async () => {
  const target = path.join(tmp, 'motor');
  fs.mkdirSync(target);
  const file = bundle({ 'manifest.json': manifest(), [`transcript/${sourceId}.jsonl`]: transcript(sourceId), [`session/${sourceId}/subagents/agent-x.jsonl`]: '{"agent":1}\n', 'export.md': '# Motor talk\n' });
  const plan = await imports.inspect(file);
  expect(plan).toMatchObject({ kind: 'bundle', sessionId: sourceId, name: 'Motor talk', origin: 'rider', device: 'OLD-PC', cwd: 'C:\\gone\\motor', folder: null, taken: false, engineVersion: '2.1.316' });
  expect(await imports.write({ file, folder: target, copy: false })).toEqual({ sessionId: sourceId });
  const project = path.join(claude, 'projects', target.replace(/[^a-zA-Z0-9]/g, '-'));
  expect(fs.readFileSync(path.join(project, `${sourceId}.jsonl`), 'utf8')).toBe(transcript(sourceId));
  expect(fs.readFileSync(path.join(project, sourceId, 'subagents', 'agent-x.jsonl'), 'utf8')).toBe('{"agent":1}\n');
  expect(store.db.prepare('SELECT folder FROM session_folders WHERE session_id = ?').get(sourceId)).toEqual({ folder: target });
  expect(store.db.prepare('SELECT origin, device FROM session_origins WHERE session_id = ?').get(sourceId)).toEqual({ origin: 'rider', device: 'OLD-PC' });
  expect(imports.record(sourceId)).toEqual({ at: 1234, file: 'talk.zip', engineVersion: '2.1.316', resumeFailed: null });
  expect(imports.link(sourceId)).toEqual({ kind: 'fork', source: 'far-away', forkPoint: 'u0' });
  expect(skipped.at(-1)).toEqual([path.join(project, `${sourceId}.jsonl`), Buffer.byteLength(transcript(sourceId))]);
  expect(renamed).toEqual([]);
});

test('an ID that is in another project folder refuses a plain import, and a copy gets a new sessionId on each line, keeps the uuids and message IDs, and gets the name with (copy)', async () => {
  const other = path.join(claude, 'projects', 'C--elsewhere');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, `${sourceId}.jsonl`), 'existing\n');
  const target = path.join(tmp, 'motor');
  fs.mkdirSync(target);
  const file = bundle({ 'manifest.json': manifest(), [`transcript/${sourceId}.jsonl`]: transcript(sourceId), [`session/${sourceId}/subagents/agent-x.jsonl`]: `${JSON.stringify({ sessionId: sourceId, uuid: 's1' })}\n` });
  expect((await imports.inspect(file)).taken).toBe(true);
  await expect(imports.write({ file, folder: target, copy: false })).rejects.toThrow('already on this PC');
  const { sessionId } = await imports.write({ file, folder: target, copy: true });
  expect(sessionId).not.toBe(sourceId);
  const project = path.join(claude, 'projects', target.replace(/[^a-zA-Z0-9]/g, '-'));
  const lines = fs.readFileSync(path.join(project, `${sessionId}.jsonl`), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>);
  expect(lines.map((line) => line.sessionId)).toEqual([sessionId, sessionId, sessionId]);
  expect(lines.map((line) => line.uuid)).toEqual(['u1', 'a1', undefined]);
  expect((lines[1]?.message as { id: string }).id).toBe('msg-1');
  expect(JSON.parse(fs.readFileSync(path.join(project, sessionId, 'subagents', 'agent-x.jsonl'), 'utf8'))).toEqual({ sessionId, uuid: 's1' });
  expect(fs.readFileSync(path.join(other, `${sourceId}.jsonl`), 'utf8')).toBe('existing\n');
  expect(renamed).toEqual([[sessionId, 'Motor talk (copy)']]);
});

test('a copy that the Session list has not taken yet still gets its name, so the import reports no failure after it wrote the files', async () => {
  const target = path.join(tmp, 'motor');
  fs.mkdirSync(target);
  const renames = createRenames({ claudeFolder: claude, sessions: { list: () => [], get: () => undefined } });
  const late = createImports({ db: store.db, claudeFolder: claude, rename: (sessionId, name, folder) => renames.rename(sessionId, name, folder), skip: () => {}, listed: async () => {} });
  const { sessionId } = await late.write({ file: bundle({ 'manifest.json': manifest(), [`transcript/${sourceId}.jsonl`]: transcript(sourceId) }), folder: target, copy: true });
  const lines = fs.readFileSync(path.join(claude, 'projects', target.replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`), 'utf8').trim().split('\n');
  expect(JSON.parse(lines.at(-1) ?? '')).toMatchObject({ type: 'custom-title', customTitle: 'Motor talk (copy)', sessionId });
});

test('a target folder with a backslash at its end is the same folder, and a file or a relative path is no target folder', async () => {
  const target = path.join(tmp, 'motor');
  fs.mkdirSync(target);
  const file = bundle({ 'manifest.json': manifest(), [`transcript/${sourceId}.jsonl`]: transcript(sourceId) });
  await expect(imports.write({ file, folder: 'motor', copy: false })).rejects.toThrow('full path');
  await expect(imports.write({ file, folder: file, copy: false })).rejects.toThrow('not on this PC');
  await imports.write({ file, folder: ` ${target}\\ `, copy: false });
  expect(fs.readdirSync(path.join(claude, 'projects'))).toEqual([target.replace(/[^a-zA-Z0-9]/g, '-')]);
});

test('a broken zip and a file that is no transcript give a reason that a person can read', async () => {
  const broken = path.join(tmp, 'broken.zip');
  fs.writeFileSync(broken, 'not a zip');
  await expect(imports.inspect(broken)).rejects.toThrow('The file is not a zip file');
  const other = path.join(tmp, `${sourceId}.jsonl`);
  fs.writeFileSync(other, '{"a":1}\nhello\n');
  await expect(imports.inspect(other)).rejects.toThrow('not a transcript of Claude Code');
});

test('the import preview never checks a folder that is a UNC or device path or has no drive letter', async () => {
  for (const cwd of [`\\\\?\\${tmp}`, '.', '\\\\attacker.example@80\\s']) {
    const lines = transcript(sourceId).replace('"C:\\\\gone\\\\motor"', JSON.stringify(cwd));
    expect((await imports.inspect(bundle({ 'manifest.json': manifest(), [`transcript/${sourceId}.jsonl`]: lines }, 'far.zip'))).folder).toBeNull();
  }
});

test('the import refuses a path in the zip that leaves the bundle, a newer format, and a target folder whose project folder name gets hashed', async () => {
  const target = path.join(tmp, 'motor');
  fs.mkdirSync(target);
  await expect(imports.inspect(bundle({ 'manifest.json': manifest(), [`transcript/${sourceId}.jsonl`]: transcript(sourceId), [`session/${sourceId}/../../evil.txt`]: 'x' }, 'bad.zip'))).rejects.toThrow('not safe');
  await expect(imports.inspect(bundle({ 'manifest.json': manifest({ format: 2 }), [`transcript/${sourceId}.jsonl`]: transcript(sourceId) }, 'new.zip'))).rejects.toThrow('A newer Harness made this bundle');
  const long = path.join(tmp, 'x'.repeat(200));
  fs.mkdirSync(long);
  await expect(imports.write({ file: bundle({ 'manifest.json': manifest(), [`transcript/${sourceId}.jsonl`]: transcript(sourceId) }, 'ok.zip'), folder: long, copy: false })).rejects.toThrow('200 characters');
  expect(fs.readdirSync(path.join(claude, 'projects'))).toEqual([]);
});

test('a bare .jsonl takes its name and Origin from the transcript, and has no Device and no link', async () => {
  const target = path.join(tmp, 'motor');
  fs.mkdirSync(target);
  const file = path.join(tmp, `${sourceId}.jsonl`);
  fs.writeFileSync(file, transcript(sourceId));
  expect(await imports.inspect(file)).toMatchObject({ kind: 'jsonl', sessionId: sourceId, name: 'Motor talk', origin: 'cli', device: null, link: null });
  await imports.write({ file, folder: target, copy: false });
  expect(store.db.prepare('SELECT origin, device FROM session_origins WHERE session_id = ?').get(sourceId)).toEqual({ origin: 'cli', device: null });
  expect(imports.link(sourceId)).toBeNull();
});

test('a Session ID that is not a UUID is refused, in a bare .jsonl and in a manifest, and nothing is written outside the project folder', async () => {
  const target = path.join(tmp, 'motor');
  fs.mkdirSync(target);
  const file = path.join(tmp, 'evil.jsonl');
  fs.writeFileSync(file, `${JSON.stringify({ type: 'user', uuid: 'u1', sessionId: '..\\..\\..\\escaped', message: { role: 'user', content: 'x' } })}\n`);
  await expect(imports.inspect(file)).rejects.toThrow('not a Session ID');
  await expect(imports.write({ file, folder: target, copy: false })).rejects.toThrow('not a Session ID');
  const zip = bundle({ 'manifest.json': manifest({ sessionId: '../escaped' }), [`transcript/${sourceId}.jsonl`]: transcript(sourceId) }, 'evil.zip');
  await expect(imports.inspect(zip)).rejects.toThrow('not a Session ID');
  expect(fs.readdirSync(path.join(claude, 'projects'))).toEqual([]);
  expect(fs.readdirSync(tmp).filter((name) => name.startsWith('escaped'))).toEqual([]);
  expect(fs.existsSync(path.join(claude, 'escaped.jsonl'))).toBe(false);
});

test('the zip path check refuses Windows device names and skips folder entries', async () => {
  expect(badPath(`session/${sourceId}/tool-results/nul.txt`)).toBe(true);
  expect(badPath(`session/${sourceId}/subagents/COM1`)).toBe(true);
  expect(badPath(`session/${sourceId}/lpt9.log`)).toBe(true);
  expect(badPath(`session/${sourceId}/tool-results/null.txt`)).toBe(false);
  const target = path.join(tmp, 'motor');
  fs.mkdirSync(target);
  const file = bundle({ 'manifest.json': manifest(), [`transcript/${sourceId}.jsonl`]: transcript(sourceId), [`session/${sourceId}/subagents/`]: '', [`session/${sourceId}/subagents/agent-x.jsonl`]: '{}\n' });
  await imports.write({ file, folder: target, copy: false });
  expect(fs.readdirSync(path.join(claude, 'projects', target.replace(/[^a-zA-Z0-9]/g, '-'), sourceId, 'subagents'))).toEqual(['agent-x.jsonl']);
});

test('an import that fails on its second side file leaves no file and no side store row that it made, and the same import works after the cause is gone', async () => {
  const target = path.join(tmp, 'motor');
  fs.mkdirSync(target);
  const project = path.join(claude, 'projects', target.replace(/[^a-zA-Z0-9]/g, '-'));
  const blocker = path.join(project, sourceId, 'subagents', 'agent-b.jsonl');
  fs.mkdirSync(path.dirname(blocker), { recursive: true });
  fs.writeFileSync(blocker, 'left over\n');
  const file = bundle({ 'manifest.json': manifest(), [`transcript/${sourceId}.jsonl`]: transcript(sourceId), [`session/${sourceId}/subagents/agent-a.jsonl`]: '{"a":1}\n', [`session/${sourceId}/subagents/agent-b.jsonl`]: '{"b":1}\n' });
  await expect(imports.write({ file, folder: target, copy: false })).rejects.toThrow();
  expect(fs.readdirSync(path.join(project, sourceId, 'subagents'))).toEqual(['agent-b.jsonl']);
  expect(fs.existsSync(path.join(project, `${sourceId}.jsonl`))).toBe(false);
  for (const table of ['session_folders', 'session_origins', 'imported_sessions']) expect(store.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
  fs.rmSync(blocker);
  expect(await imports.write({ file, folder: target, copy: false })).toEqual({ sessionId: sourceId });
  expect(fs.readdirSync(path.join(project, sourceId, 'subagents')).sort()).toEqual(['agent-a.jsonl', 'agent-b.jsonl']);
  expect(imports.record(sourceId)).not.toBeNull();
});

test('the first Engine of an imported Session sets the cannot-resume flag only when it stops before it opens, with an Engine error; a cut-off, a login problem, or an open Engine does not', () => {
  const run = (events: SessionEvent[], failed: string | null = null): Array<string | null> => {
    const reports: Array<string | null> = [];
    let listener: ((event: SessionEvent) => void) | undefined;
    watchFirstStart((next) => ((listener = next), () => (listener = undefined)), { at: 1, file: 'talk.zip', engineVersion: '2.1.400', resumeFailed: failed }, '2.1.316', (reason) => void reports.push(reason));
    for (const event of events) listener?.(event);
    return reports;
  };
  expect(run([{ type: 'stopped', reason: 'The Engine stopped: Claude Code process exited with code 1' }])).toEqual(['This imported Session cannot resume here. Its transcript comes from Claude Code 2.1.400, and this Harness runs Claude Code 2.1.316. The Engine stopped: Claude Code process exited with code 1']);
  expect(run([{ type: 'stopped', reason: 'Sign in again: the login ran out.' }])).toEqual([]);
  expect(run([{ type: 'ready' }, { type: 'prompt', text: 'x' }, { type: 'stopped', reason: 'The Engine stopped: network' }])).toEqual([]);
  expect(run([{ type: 'ready' }], 'old reason')).toEqual([null]);
});

test('an import gives the usage record each file that it writes, the Subagent files too, before and after the write', async () => {
  const target = path.join(tmp, 'motor');
  fs.mkdirSync(target);
  const file = bundle({ 'manifest.json': manifest(), [`transcript/${sourceId}.jsonl`]: transcript(sourceId), [`session/${sourceId}/subagents/agent-x.jsonl`]: '{"agent":1}\n', [`session/${sourceId}/tool-results/out.txt`]: 'out' });
  await imports.write({ file, folder: target, copy: false });
  const project = path.join(claude, 'projects', target.replace(/[^a-zA-Z0-9]/g, '-'));
  const agent = path.join(project, sourceId, 'subagents', 'agent-x.jsonl');
  const main = path.join(project, `${sourceId}.jsonl`);
  expect(skipped.filter(([item]) => item === agent).map(([, size]) => size)).toEqual([Number.MAX_SAFE_INTEGER, 12]);
  expect(skipped.filter(([item]) => item === main).map(([, size]) => size)).toEqual([Number.MAX_SAFE_INTEGER, Buffer.byteLength(transcript(sourceId))]);
  expect(skipped.some(([item]) => item.endsWith('out.txt'))).toBe(false);
});

test('an import after a crash works: it removes its old temp folder, keeps the same files that the crash left, and never deletes a folder that it did not make', async () => {
  const target = path.join(tmp, 'motor');
  fs.mkdirSync(target);
  const project = path.join(claude, 'projects', target.replace(/[^a-zA-Z0-9]/g, '-'));
  const staging = path.join(project, `${sourceId}.importing`);
  fs.mkdirSync(path.join(staging, sourceId), { recursive: true });
  fs.writeFileSync(path.join(staging, `${sourceId}.jsonl`), 'half');
  const left = path.join(project, sourceId, 'subagents', 'agent-a.jsonl');
  fs.mkdirSync(path.dirname(left), { recursive: true });
  fs.writeFileSync(left, '{"a":1}\n');
  const file = bundle({ 'manifest.json': manifest(), [`transcript/${sourceId}.jsonl`]: transcript(sourceId), [`session/${sourceId}/subagents/agent-a.jsonl`]: '{"a":1}\n', [`session/${sourceId}/subagents/agent-b.jsonl`]: '{"b":1}\n' });

  expect(await imports.write({ file, folder: target, copy: false })).toEqual({ sessionId: sourceId });
  expect(fs.readFileSync(path.join(project, `${sourceId}.jsonl`), 'utf8')).toBe(transcript(sourceId));
  expect(fs.readdirSync(path.join(project, sourceId, 'subagents')).sort()).toEqual(['agent-a.jsonl', 'agent-b.jsonl']);
  expect(fs.existsSync(staging)).toBe(false);

  const other = '22222222-2222-4222-8222-222222222222';
  const mine = path.join(project, other, 'notes');
  fs.mkdirSync(mine, { recursive: true });
  const clash = bundle({ 'manifest.json': manifest({ sessionId: other }), [`transcript/${other}.jsonl`]: transcript(other), [`session/${other}/subagents/agent-c.jsonl`]: '{"c":1}\n' }, 'clash.zip');
  fs.writeFileSync(path.join(project, other, 'subagents'), 'a file in the way');
  await expect(imports.write({ file: clash, folder: target, copy: false })).rejects.toThrow();
  expect(fs.readdirSync(path.join(project, other)).sort()).toEqual(['notes', 'subagents']);
  expect(fs.existsSync(path.join(project, `${other}.importing`))).toBe(false);
});
