import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { ListedSession, SessionModel, Subagent, TranscriptLine } from '@harness/extension-api';
import { copiedPart, copiedPartOf } from './copied-part.ts';
import { readSession } from './transcript/reader.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const write = (file: string, text: string): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

const line = (uuid: string, content: TranscriptLine['content']): TranscriptLine => ({ uuid, parent: null, type: 'assistant', kind: 'reply', sidePath: false, content });

const model = (lines: TranscriptLine[], subagents: Subagent[] = []): SessionModel => ({ sessionId: 's', file: 's.jsonl', lines, mainLine: lines.map((item) => item.uuid), sidePaths: [], turns: [], subagents, lastToolCall: null, customTitles: [], aiTitles: [], queue: [] });

test('the copied part of a Fork is the source Subagents of its tool calls with their meta files, and the source tool output files that its text names', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'copied-part-'));
  dirs.push(dir);
  const folder = path.join(dir, 'src');
  for (const name of ['agent-copied.jsonl', 'agent-copied.meta.json', 'agent-later.jsonl']) write(path.join(folder, 'subagents', name), name);
  for (const name of ['big.txt', 'later.txt']) write(path.join(folder, 'tool-results', name), name);
  const agent = (agentId: string, toolUseId: string): Subagent => ({ agentId, file: path.join(folder, 'subagents', `agent-${agentId}.jsonl`), toolUseId, callLine: null, parentAgentId: null, lines: [] });
  const fork = model([
    line('c1', [{ type: 'tool_use', id: 'call-1', name: 'Agent', input: {} }]),
    line('o1', [{ type: 'tool_result', tool_use_id: 'call-1', content: '<persisted-output>\nFull output saved to: C:\\old-pc\\src\\tool-results\\big.txt\n</persisted-output>' }]),
  ]);
  const files = copiedPart(fork, { ...model([], [agent('copied', 'call-1'), agent('later', 'call-9')]), folders: [folder] });
  expect(files.map((file) => file.name)).toEqual(['subagents/agent-copied.jsonl', 'subagents/agent-copied.meta.json', 'tool-results/big.txt']);
  expect(files[2]?.from).toBe(path.join(folder, 'tool-results', 'big.txt'));
});

test('for a source that the Claude app rewound, the copied part also comes from the Session folders of its older transcripts', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'copied-part-'));
  dirs.push(dir);
  const [older, newest, forkId] = ['5e55a0f1-0000-4000-8000-0000000000a1', '5e55a0f1-0000-4000-8000-0000000000a2', '5e55a0f1-0000-4000-8000-0000000000a3'];
  const base = { cwd: 'C:\\work', entrypoint: 'cli', isSidechain: false, timestamp: '2026-10-02T12:40:00.000Z' };
  const lines = (sessionId: string): string =>
    [
      { ...base, sessionId, type: 'user', uuid: 'p1', parentUuid: null, message: { role: 'user', content: 'Go.' } },
      { ...base, sessionId, type: 'assistant', uuid: 'a1', parentUuid: 'p1', message: { id: 'm1', role: 'assistant', content: [{ type: 'tool_use', id: 'call-1', name: 'Agent', input: {} }] } },
      { ...base, sessionId, type: 'user', uuid: 'r1', parentUuid: 'a1', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'call-1', content: '<persisted-output>\nFull output saved to: C:\\old-pc\\tool-results\\big.txt\n</persisted-output>' }] } },
    ]
      .map((item) => `${JSON.stringify(item)}\n`)
      .join('');
  const project = path.join(dir, 'project');
  write(path.join(project, `${older}.jsonl`), lines(older));
  write(path.join(project, `${newest}.jsonl`), `${JSON.stringify({ ...base, sessionId: newest, type: 'user', uuid: 'p9', parentUuid: null, message: { role: 'user', content: 'Again.' } })}\n`);
  write(path.join(project, `${forkId}.jsonl`), lines(forkId));
  write(path.join(project, older, 'subagents', 'agent-x1.jsonl'), `${JSON.stringify({ ...base, sessionId: older, isSidechain: true, agentId: 'x1', type: 'user', uuid: 's1', parentUuid: null, message: { role: 'user', content: 'Look.' } })}\n`);
  write(path.join(project, older, 'subagents', 'agent-x1.meta.json'), JSON.stringify({ toolUseId: 'call-1' }));
  write(path.join(project, older, 'tool-results', 'big.txt'), 'big');
  const listed = (sessionId: string): ListedSession => ({ sessionId, file: path.join(project, `${sessionId}.jsonl`), name: null, project: null, folder: null, worktree: null, origin: 'app', device: null, created: null, lastActivity: null, length: 1, link: sessionId === forkId ? { kind: 'fork', source: newest, forkPoint: 'r1' } : null });
  const sessions = { get: (sessionId: string) => (sessionId === older ? undefined : listed(sessionId)), olderFiles: (sessionId: string) => (sessionId === newest ? [path.join(project, `${older}.jsonl`)] : []) };
  const files = await copiedPartOf(sessions, (file, options) => readSession(file, options), forkId);
  expect(files).toEqual([
    { from: path.join(project, older, 'subagents', 'agent-x1.jsonl'), name: 'subagents/agent-x1.jsonl' },
    { from: path.join(project, older, 'subagents', 'agent-x1.meta.json'), name: 'subagents/agent-x1.meta.json' },
    { from: path.join(project, older, 'tool-results', 'big.txt'), name: 'tool-results/big.txt' },
  ]);
});

test('a saved-output name of .., ., or empty, or a path that is not a regular file, is not in the copied part', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'copied-part-'));
  dirs.push(dir);
  const folder = path.join(dir, 'src');
  write(path.join(folder, 'tool-results', 'big.txt'), 'big');
  fs.mkdirSync(path.join(folder, 'tool-results', 'nested'));
  const saved = (to: string): TranscriptLine => line(to, [{ type: 'tool_result', tool_use_id: 'x', content: `<persisted-output>\nFull output saved to: ${to}\n</persisted-output>` }]);
  const fork = model([saved('C:\\old\\tool-results\\..'), saved('C:\\old\\tool-results\\.'), saved('C:\\old\\tool-results\\'), saved('C:\\old\\tool-results\\nested'), saved('C:\\old\\tool-results\\big.txt')]);
  expect(copiedPart(fork, { ...model([]), folders: [folder] }).map((file) => file.name)).toEqual(['tool-results/big.txt']);
});
