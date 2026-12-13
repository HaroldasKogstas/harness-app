import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { ListedSession } from '@harness/protocol/sessions';
import { agentSearchOptions, agentSearchTools, agentSearchToolsOf, hitsOf, queriesOf, reportOf, type AgentSearchOptions } from './agent-search.ts';

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-agent-search-'));
});

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const assistant = (...content: unknown[]) => ({ type: 'assistant', message: { content } });
const use = (name: string, input: unknown) => ({ type: 'tool_use', id: 't1', name, input });
const report = (input: unknown) => use('mcp__harness__report_results', input);

test('the report of the agent reads from its report_results call, and a bad report gives nothing', () => {
  const results = [
    { sessionId: 's1', uuid: 'u1', reason: 'You asked about the failed build here on Nov 16', confidence: 'high' },
    { sessionId: 's2', reason: 'A reply about the build', confidence: 'low' },
  ];
  expect(reportOf(assistant({ type: 'text', text: 'Found it.' }, report({ results })))).toEqual(results);
  expect(reportOf(assistant(report({ results: [] })))).toEqual([]);
  expect(reportOf(assistant(use('mcp__harness__find_sessions', { query: 'build' })))).toBeNull();
  expect(reportOf(assistant(use('report_results', { results })))).toBeNull();
  expect(reportOf(assistant(report({ results: [{ ...results[0], confidence: 'sure' }] })))).toBeNull();
  expect(reportOf(assistant(report({ results: Array.from({ length: 6 }, () => results[0]) })))).toBeNull();
  expect(reportOf({ type: 'user', message: { content: [report({ results })] } })).toBeNull();
});

test('each find_sessions call of the agent shows as one search line', () => {
  expect(queriesOf(assistant(use('mcp__harness__find_sessions', { query: ' failed build ' }), use('mcp__harness__find_sessions', { sessionId: '0b7e2a52-3c1d', query: '' }), report({ results: [] })))).toEqual(['failed build', 'in 0b7e2a52']);
});

test('a result gets the name, Project, time, and quote of its message, and a result of an unknown Session goes', async () => {
  const file = path.join(tmp, 's1.jsonl');
  const line = (uuid: string, type: 'user' | 'assistant', text: string) => JSON.stringify({ type, uuid, parentUuid: null, timestamp: '2026-11-16T10:00:00.000Z', isSidechain: false, message: { role: type, content: type === 'user' ? text : [{ type: 'text', text }] } });
  fs.writeFileSync(file, [line('u1', 'user', 'Fix   the\nbuild'), line('u2', 'assistant', 'The build works.')].join('\n'));
  const session = { sessionId: 's1', file, name: 'Fix the build', project: { name: 'demo-game', path: 'C:\\work\\demo', folderGone: false } } as ListedSession;
  const hits = await hitsOf(
    [
      { sessionId: 's1', uuid: 'u1', reason: 'Here', confidence: 'high' },
      { sessionId: 's1', uuid: 'u1', reason: 'Again', confidence: 'low' },
      { sessionId: 'gone', uuid: 'u9', reason: 'No', confidence: 'low' },
      { sessionId: 's1', reason: 'The Session', confidence: 'medium' },
    ],
    { sessions: { get: (id) => (id === 's1' ? session : undefined) } },
  );
  expect(hits).toEqual([
    { sessionId: 's1', uuid: 'u1', name: 'Fix the build', project: { name: 'demo-game', path: 'C:\\work\\demo' }, time: Date.parse('2026-11-16T10:00:00.000Z'), role: 'user', quote: 'Fix the build', reason: 'Here', confidence: 'high' },
    { sessionId: 's1', uuid: null, name: 'Fix the build', project: { name: 'demo-game', path: 'C:\\work\\demo' }, time: null, role: null, quote: null, reason: 'The Session', confidence: 'medium' },
  ]);
});

test('the run of the agent has only the two read tools: no built-in tool, no settings, no transcript, and each other tool is refused', async () => {
  const options: AgentSearchOptions = { enginePath: 'claude', folder: tmp, spawn: () => ({}) as never, find: async () => '', sessions: { get: () => undefined }, pick: () => ({ model: 'sonnet', effort: 'medium' }) };
  const run = agentSearchOptions(options, 'run', new AbortController());
  expect(run.tools).toEqual([]);
  expect(run.persistSession).toBe(false);
  expect(run.settingSources).toEqual([]);
  expect(run.strictMcpConfig).toBe(true);
  expect(run.permissionMode).toBe('dontAsk');
  expect(run.allowedTools).toEqual(['mcp__harness__find_sessions', 'mcp__harness__report_results']);
  expect(Object.keys(run.mcpServers ?? {})).toEqual(['harness']);
  expect(agentSearchToolsOf(async () => '').map((tool) => tool.name)).toEqual(['find_sessions', 'report_results']);
  expect(run.model).toBe('sonnet');
  expect(run.effort).toBe('medium');
  const ask = run.canUseTool;
  for (const name of ['Bash', 'Write', 'Edit', 'Read', 'WebFetch', 'mcp__harness__new_session']) expect((await ask?.(name, {}, { signal: new AbortController().signal, toolUseID: 't' } as never))?.behavior).toBe('deny');
  for (const name of agentSearchTools) expect((await ask?.(name, {}, { signal: new AbortController().signal, toolUseID: 't' } as never))?.behavior).toBe('allow');
});
