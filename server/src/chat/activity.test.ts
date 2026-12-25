import { expect, test } from 'vitest';
import { activityOf } from './activity.ts';

const cwd = 'C:\\work\\demo';

test.each([
  ['Bash', { command: 'npm test', description: 'Run the made-up tests' }, 'Run the made-up tests'],
  ['Agent', { description: 'Check the suites\nin full', prompt: 'Look', subagent_type: 'Explore' }, 'Check the suites'],
  ['Bash', { command: 'npm run lint\nnpm test' }, 'Run npm run lint'],
  ['Bash', { command: 'cd "C:/work/my demo" && npm run lint' }, 'Run npm run lint'],
  ['PowerShell', { command: 'Get-ChildItem' }, 'Run Get-ChildItem'],
  ['Read', { file_path: 'C:\\work\\demo\\src\\app.ts' }, 'Read src/app.ts'],
  ['Write', { file_path: 'D:\\other\\notes.md', content: 'a' }, 'Write D:/other/notes.md'],
  ['Edit', { file_path: 'C:\\work\\demo\\src\\app.ts', old_string: 'a', new_string: 'b' }, 'Edit src/app.ts'],
  ['MultiEdit', { file_path: 'C:\\work\\demo\\src\\app.ts', edits: [] }, 'Edit src/app.ts'],
  ['Grep', { pattern: 'setTimeout', path: 'test' }, 'Search for setTimeout'],
  ['Glob', { pattern: '**/*.ts' }, 'Find **/*.ts'],
  ['WebFetch', { url: 'https://example.com/docs/a', prompt: 'Read it' }, 'Fetch example.com'],
  ['WebSearch', { query: 'vitest fake timers' }, 'Search the web for vitest fake timers'],
  ['Skill', { skill: 'tdd' }, 'Use the skill tdd'],
  ['AskUserQuestion', {}, 'Ask you a question'],
  ['ExitPlanMode', { plan: 'Fix the parser.' }, 'Show you the plan'],
  ['mcp__plugin_playwright_playwright__browser_navigate', { url: 'http://127.0.0.1:5173/' }, 'browser navigate: http://127.0.0.1:5173/'],
  ['mcp__ccd_session__mark_chapter', {}, 'mark chapter'],
  ['Agent', {}, 'Agent'],
  ['NewTool', { first: 'value' }, 'NewTool value'],
])('the activity of %s with %j is %s', (name, input, activity) => {
  expect(activityOf(name, input, cwd)).toBe(activity);
});
