import { expect, test } from 'vitest';
import { sentFiles, toolLine, toolName, toolResult, toolSummary, withoutFolder } from './tools.ts';

const cwd = 'C:\\work\\demo';

test.each([
  ['cd "C:/work/my demo" && npm test', 'npm test'],
  ["cd 'C:/work/demo'; git status --short", 'git status --short'],
  ['cd /c/work/demo 2>/dev/null && ls -la', 'ls -la'],
  ['Set-Location C:\\work\\demo; Get-ChildItem', 'Get-ChildItem'],
  ['cd C:/work/demo', 'cd C:/work/demo'],
  ['cd C:/work/demo && \\', 'cd C:/work/demo && \\'],
  ['cd C:/work/demo || exit 1', 'cd C:/work/demo || exit 1'],
  ['cdk deploy && npm test', 'cdk deploy && npm test'],
  ['npm test && cd C:/work', 'npm test && cd C:/work'],
])('the command %s shows as %s, with no step into a folder before it', (command, shown) => {
  expect(withoutFolder(command)).toBe(shown);
});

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
  ['CronDelete', { id: '6f684df6' }, 'CronDelete'],
  ['mcp__github__create_issue', { owner: 'demo', title: 'Made-up issue' }, 'github(create issue: Made-up issue)'],
  ['mcp__Claude_Browser__computer', { action: 'left_click', tabId: 'tab-3' }, 'Claude Browser(computer: left click)'],
  ['mcp__Claude_Browser__tabs_close', { tabId: 'tab-3' }, 'Claude Browser(tabs close)'],
  ['mcp__claude_ai_Gmail__search_threads', { query: 'build failed\nlast week' }, 'Gmail(search threads: build failed)'],
  ['NewTool', { first: 'value', count: 2 }, 'NewTool(value)'],
])('the one-line summary of %s is %s', (name, input, summary) => {
  expect(toolSummary(name, input, cwd)).toBe(summary);
});

test('the name of a tool of an MCP server is its server and the tool in words', () => {
  expect(['mcp__docs__write_page', 'mcp__claude_ai_Mail__list_labels', 'Bash'].map(toolName)).toEqual(['docs: write page', 'Mail: list labels', 'Bash']);
});

test('an MCP call shows its server, its tool in words, and what it does, and ToolSearch and MCP resource reads are faint', () => {
  expect(toolLine('mcp__plugin_playwright_playwright__browser_click', { ref: 'e12', element: 'Send' }, cwd)).toEqual({ label: 'playwright', argument: 'browser click: Send', quiet: false });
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
