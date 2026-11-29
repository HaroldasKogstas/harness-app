import { expect, test } from 'vitest';
import { sentFiles, toolLine, toolResult, toolSummary } from './tools.ts';

const cwd = 'C:\\work\\demo';

test.each([
  ['Bash', { command: 'npm test\nnpm run lint', description: 'Run the tests' }, 'Bash(npm test)'],
  ['PowerShell', { command: 'Get-ChildItem' }, 'PowerShell(Get-ChildItem)'],
  ['Read', { file_path: 'C:\\work\\demo\\src\\app.ts' }, 'Read(src/app.ts)'],
  ['Write', { file_path: 'D:\\other\\notes.md', content: 'a\nb' }, 'Write(D:/other/notes.md)'],
  ['Edit', { file_path: 'C:\\work\\demo\\src\\app.ts', old_string: 'a', new_string: 'b' }, 'Edit(src/app.ts)'],
  ['Grep', { pattern: 'setTimeout', path: 'test' }, 'Grep(setTimeout)'],
  ['Glob', { pattern: '**/*.ts' }, 'Glob(**/*.ts)'],
  ['WebFetch', { url: 'https://example.com/docs', prompt: 'Read it' }, 'WebFetch(https://example.com/docs)'],
  ['WebSearch', { query: 'vitest fake timers' }, 'WebSearch(vitest fake timers)'],
  ['Agent', { description: 'Check the suites', subagent_type: 'Explore', prompt: 'Look' }, 'Agent(Check the suites)'],
  ['Skill', { skill: 'tdd' }, 'Skill(tdd)'],
  ['SendMessage', { to: 'helper', message: 'Start now.\nThen report.' }, 'SendMessage(helper: Start now.)'],
  ['ScheduleWakeup', { delaySeconds: 1200, reason: 'Wait for CI' }, 'ScheduleWakeup(in 20m)'],
  ['EnterWorktree', { name: 'fix-clock' }, 'EnterWorktree(fix-clock)'],
  ['mcp__github__create_issue', { title: 'Made-up issue' }, 'github(create_issue)'],
  ['NewTool', { first: 'value', count: 2 }, 'NewTool(value)'],
])('the one-line summary of %s is %s', (name, input, summary) => {
  expect(toolSummary(name, input, cwd)).toBe(summary);
});

test('an MCP call shows its server name, and ToolSearch and MCP resource reads are faint', () => {
  expect(toolLine('mcp__plugin_playwright_playwright__browser_click', { element: 'Send' }, cwd)).toEqual({ label: 'plugin_playwright_playwright', argument: 'browser_click', quiet: false });
  expect(toolLine('ToolSearch', { query: 'select:Read' }, cwd).quiet).toBe(true);
  expect(toolLine('ReadMcpResourceTool', { uri: 'file://a' }, cwd).quiet).toBe(true);
  expect(toolLine('Bash', { command: 'ls' }, cwd).quiet).toBe(false);
});

test.each([
  ['Read', {}, '     1\tone\n     2\ttwo\n     3\tthree', false, '3 lines'],
  ['Write', { content: 'a\nb\nc\nd' }, 'File created.', false, '4 lines'],
  ['Edit', { old_string: 'a\nb', new_string: 'a\nc\nd' }, 'The file was updated.', false, '+3 −2'],
  ['Grep', {}, 'a.ts:1: x\nb.ts:2: y', false, '2 matches'],
  ['Grep', {}, 'No matches found', false, '0 matches'],
  ['Glob', {}, 'a.ts\nb.ts\nc.ts', false, '3 files'],
  ['Bash', {}, 'all good', false, 'exit 0'],
  ['Bash', {}, 'Exit code 2\nboom', true, 'exit 2'],
  ['Bash', {}, 'boom', true, 'exit 1'],
  ['WebSearch', {}, 'results', false, null],
  ['Read', {}, 'File does not exist.', true, 'error'],
])('the result of %s is %s', (name, input, output, isError, result) => {
  expect(toolResult(name, input, output, isError)).toBe(result);
});

test('the files of a SendUserFile call come from files, file_path, and path', () => {
  expect(sentFiles({ files: ['C:\\x\\a.png', 3], file_path: 'C:\\x\\b.png', path: 'C:\\x\\c.png' })).toEqual(['C:\\x\\a.png', 'C:\\x\\b.png', 'C:\\x\\c.png']);
  expect(sentFiles({ files: 'C:\\x\\d.png' })).toEqual(['C:\\x\\d.png']);
  expect(sentFiles({})).toEqual([]);
});
