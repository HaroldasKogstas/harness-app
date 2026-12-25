import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { afterEach, expect, test } from 'vitest';
import type { ListedSession, SessionModel, Subagent, TranscriptLine } from '@harness/extension-api';
import { planBundle, writeBundle } from './bundle.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tempClaude() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-'));
  dirs.push(dir);
  const project = path.join(dir, 'projects', 'C--work-motor');
  fs.mkdirSync(project, { recursive: true });
  return { dir, project };
}

const write = (file: string, text: string): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

const listed = (sessionId: string, file: string, fields: Partial<ListedSession> = {}): ListedSession => ({ sessionId, file, name: `${sessionId} name`, project: { path: 'C:\\work\\motor', name: 'motor', folderGone: false }, folder: 'C:\\work\\motor', worktree: null, origin: 'cli', device: null, created: 1, lastActivity: 2, length: 2, link: null, ...fields });

const line = (uuid: string, kind: TranscriptLine['kind'], content: TranscriptLine['content'], fields: Partial<TranscriptLine> = {}): TranscriptLine => ({ uuid, parent: null, type: kind === 'reply' ? 'assistant' : 'user', kind, sidePath: false, content, ...fields });

const modelOf = (sessionId: string, file: string, lines: TranscriptLine[], subagents: Subagent[] = []): SessionModel => ({ sessionId, file, lines, mainLine: lines.map((item) => item.uuid), sidePaths: [], turns: [], subagents, lastToolCall: null, customTitles: [], aiTitles: [], queue: [] });

const read = (file: string): Record<string, string> => Object.fromEntries(Object.entries(unzipSync(fs.readFileSync(file))).map(([name, data]) => [name, strFromU8(data)]));

test('a bundle holds the transcript, the files of the Session folder, the Markdown with the real images, and the manifest', async () => {
  const { dir, project } = tempClaude();
  const file = path.join(project, 's-1.jsonl');
  const jpeg = Buffer.from('JPEG!').toString('base64');
  const lines = `{"a":1}\n{"b":"${jpeg}"}\n`;
  write(file, lines);
  write(path.join(project, 's-1', 'subagents', 'agent-x.jsonl'), '{"agent":1}\n');
  write(path.join(project, 's-1', 'tool-results', 'out.txt'), 'full output');
  const model = modelOf('s-1', file, [
    line('p1', 'prompt', [{ type: 'text', text: 'Look' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: Buffer.from('PNG!').toString('base64') } }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: '', at: { file, from: lines.indexOf(jpeg), length: jpeg.length } } }]),
    line('r1', 'reply', 'Seen.', { version: '2.1.316' }),
  ]);
  const session = listed('s-1', file, { origin: 'harness', link: { kind: 'child', parent: 'p-0' } });
  const entries = await planBundle({ session, model, device: 'DESK-1', now: new Date(Date.UTC(2026, 10, 8)) });
  const target = path.join(dir, 'out', 's-1.zip');
  fs.mkdirSync(path.dirname(target));
  const steps: number[] = [];
  await writeBundle(target, entries, (done) => steps.push(done));
  const zip = read(target);
  expect(Object.keys(zip).sort()).toEqual(['export.md', 'images/1.png', 'images/2.jpg', 'manifest.json', 'session/s-1/subagents/agent-x.jsonl', 'session/s-1/tool-results/out.txt', 'transcript/s-1.jsonl']);
  expect(zip['transcript/s-1.jsonl']).toBe(lines);
  expect(zip['images/1.png']).toBe('PNG!');
  expect(zip['images/2.jpg']).toBe('JPEG!');
  expect(zip['export.md']).toContain('![Image 1](images/1.png)');
  expect(JSON.parse(zip['manifest.json'] ?? '')).toEqual({ format: 1, sessionId: 's-1', name: 's-1 name', origin: 'harness', device: 'DESK-1', link: { kind: 'child', parent: 'p-0' }, exportedAt: '2026-11-08T00:00:00.000Z', engineVersion: '2.1.316' });
  expect(steps.at(-1)).toBeGreaterThan(0);
  expect(fs.existsSync(`${target}.part`)).toBe(false);
});

test('the bundle of a Fork takes the files of its copied part from its source, and finds its tool output in the folder of the source', async () => {
  const { dir, project } = tempClaude();
  const sourceFile = path.join(project, 'src.jsonl');
  const forkFile = path.join(project, 'fork.jsonl');
  write(sourceFile, '{}\n');
  write(forkFile, '{}\n');
  write(path.join(project, 'src', 'subagents', 'agent-copied.jsonl'), 'copied agent');
  write(path.join(project, 'src', 'subagents', 'agent-copied.meta.json'), '{"toolUseId":"call-1"}');
  write(path.join(project, 'src', 'subagents', 'agent-later.jsonl'), 'later agent');
  write(path.join(project, 'src', 'tool-results', 'big.txt'), 'the big output');
  const saved = '<persisted-output>\nOutput too large. Full output saved to: C:\\Users\\old-pc\\.claude\\projects\\C--work-motor\\src\\tool-results\\big.txt\n</persisted-output>';
  const forkModel = modelOf('fork', forkFile, [line('c1', 'reply', [{ type: 'tool_use', id: 'call-1', name: 'Agent', input: { description: 'Check' } }]), line('o1', 'tool-result', [{ type: 'tool_result', tool_use_id: 'call-1', content: saved }])]);
  const copied = ['agent-copied.jsonl', 'agent-copied.meta.json'].map((name) => ({ from: path.join(project, 'src', 'subagents', name), name: `subagents/${name}` }));
  const session = listed('fork', forkFile, { link: { kind: 'fork', source: 'src', forkPoint: 'c1' } });
  const entries = await planBundle({ session, model: forkModel, source: { session: listed('src', sourceFile), copied }, device: null, now: new Date() });
  const target = path.join(dir, 'fork.zip');
  await writeBundle(target, entries);
  const zip = read(target);
  expect(Object.keys(zip).filter((name) => name.startsWith('session/')).sort()).toEqual(['session/fork/subagents/agent-copied.jsonl', 'session/fork/subagents/agent-copied.meta.json', 'session/fork/tool-results/big.txt']);
  expect(zip['session/fork/tool-results/big.txt']).toBe('the big output');
});

test('the bundle of an imported Session finds an old tool output path by its file name in the Session folder', async () => {
  const { dir, project } = tempClaude();
  const file = path.join(project, 's-2.jsonl');
  write(file, '{}\n');
  write(path.join(project, 's-2', 'tool-results', 'old.txt'), 'old output');
  const saved = '<persisted-output>\nFull output saved to: D:\\gone-pc\\projects\\x\\s-2\\tool-results\\old.txt\n</persisted-output>';
  const model = modelOf('s-2', file, [line('o1', 'tool-result', [{ type: 'tool_result', tool_use_id: 't', content: [{ type: 'text', text: saved }] }])]);
  const entries = await planBundle({ session: listed('s-2', file), model, device: null, now: new Date() });
  expect(entries.filter((entry) => entry.name.startsWith('session/')).map((entry) => entry.name)).toEqual(['session/s-2/tool-results/old.txt']);
  await writeBundle(path.join(dir, 's-2.zip'), entries);
  expect(read(path.join(dir, 's-2.zip'))['session/s-2/tool-results/old.txt']).toBe('old output');
});

test('a saved-output name of .., ., or empty, or a folder, adds no entry to the bundle', async () => {
  const { project } = tempClaude();
  const file = path.join(project, 's-3.jsonl');
  write(file, '{}\n');
  write(path.join(project, 's-3', 'tool-results', 'kept.txt'), 'kept');
  fs.mkdirSync(path.join(project, 's-3', 'tool-results', 'nested'));
  const saved = (to: string): TranscriptLine => line(to, 'tool-result', [{ type: 'tool_result', tool_use_id: 't', content: [{ type: 'text', text: `<persisted-output>\nFull output saved to: ${to}\n</persisted-output>` }] }]);
  const model = modelOf('s-3', file, [saved('C:\\x\\..'), saved('C:\\x\\.'), saved('C:\\x\\'), saved('C:\\x\\nested'), saved('C:\\x\\kept.txt')]);
  const entries = await planBundle({ session: listed('s-3', file), model, device: null, now: new Date() });
  expect(entries.filter((entry) => entry.name.startsWith('session/')).map((entry) => entry.name)).toEqual(['session/s-3/tool-results/kept.txt']);
});

test('a transcript that grows during the export gives the bundle only its whole lines of that moment', async () => {
  const { dir, project } = tempClaude();
  const file = path.join(project, 's-3.jsonl');
  write(file, '{"a":1}\n');
  const entries = await planBundle({ session: listed('s-3', file), model: modelOf('s-3', file, []), device: null, now: new Date() });
  fs.appendFileSync(file, '{"b":2}\n{"half":');
  await writeBundle(path.join(dir, 's-3.zip'), entries);
  expect(read(path.join(dir, 's-3.zip'))['transcript/s-3.jsonl']).toBe('{"a":1}\n{"b":2}\n');
});

test('a saved output path outside a tool-results folder of the Session or its source is not read, only a file of that name in the Session folder', async () => {
  const { dir, project } = tempClaude();
  const file = path.join(project, 's-4.jsonl');
  write(file, '{}\n');
  const secret = path.join(dir, 'secret.json');
  write(secret, 'a secret');
  const saved = (target: string): string => `<persisted-output>\nFull output saved to: ${target}\n</persisted-output>`;
  const model = modelOf('s-4', file, [line('o1', 'tool-result', [{ type: 'tool_result', tool_use_id: 't1', content: saved(secret) }])]);
  expect((await planBundle({ session: listed('s-4', file), model, device: null, now: new Date() })).filter((entry) => entry.name.startsWith('session/'))).toEqual([]);
  write(path.join(project, 's-4', 'tool-results', 'secret.json'), 'the real output');
  const entries = await planBundle({ session: listed('s-4', file), model, device: null, now: new Date() });
  expect(entries.filter((entry) => entry.name.startsWith('session/'))).toEqual([{ name: 'session/s-4/tool-results/secret.json', file: path.join(project, 's-4', 'tool-results', 'secret.json') }]);
});
