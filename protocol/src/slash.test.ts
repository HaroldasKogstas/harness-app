import { expect, test } from 'vitest';
import { engineCommands, harnessRoutes, matchRank, parseSlash } from './slash.ts';

test('the routing table gives each Harness command one target name, and the Engine commands get no Harness route', () => {
  const table = ['model', 'effort', 'fast', 'plan', 'copy', 'help', 'rate-limit-options', 'diff', 'login', 'logout', 'plugin', 'permissions', 'hooks', 'memory', 'skills', 'auto-mode-setup', 'rewind', 'branch', 'fork', 'rename', 'move', 'admin-mode', 'keep-going', 'keep-warm', 'autocompact', 'btw', 'remote-control', 'rc', 'clear', 'incognito', 'exit', 'background', 'resume', 'context', 'mcp', 'tasks', 'stop', 'add-dir', 'config', 'status', 'export', 'stats', 'usage', 'cost', 'storage', 'devices'];
  expect(Object.keys(harnessRoutes).sort()).toEqual([...table].sort());
  for (const route of Object.values(harnessRoutes)) expect(route.target).toMatch(/^[a-z-]+\.[a-z-]+$/);
  for (const name of engineCommands) expect(harnessRoutes[name]).toBeUndefined();
  expect(engineCommands).toEqual(['goal', 'loop', 'subtask', 'recap']);
});

test('a command matches from the start of its name or from the start of a word in it', () => {
  expect(matchRank('rate-limit-options', 'rate')).toBe(0);
  expect(matchRank('rate-limit-options', 'limit')).toBe(1);
  expect(matchRank('rate-limit-options', 'imit')).toBeNull();
  expect(matchRank('plugin:review_code', 'review')).toBe(0);
  expect(matchRank('plugin:review_code', 'code')).toBe(1);
  expect(matchRank('model', '')).toBe(0);
});

test('a typed name matches on past a "-", "_", ".", or ":", and the start of the part after the ":" counts as the start of the name', () => {
  expect(matchRank('mattpocock-skills:grill-with-docs', 'grill-')).toBe(0);
  expect(matchRank('mattpocock-skills:grill-me', 'grill-m')).toBe(0);
  expect(matchRank('mattpocock-skills:grilling', 'grill-')).toBeNull();
  expect(matchRank('mattpocock-skills:grill-me', 'skills:gr')).toBe(1);
  expect(matchRank('mattpocock-skills:grill-me', 'MattPocock-Skills:Grill')).toBe(0);
  expect(matchRank('my_tool.v2', 'tool.v')).toBe(1);
  expect(matchRank('my_tool.v2', 'v2')).toBe(1);
});

test('a slash Prompt splits into its name and its argument', () => {
  expect(parseSlash('/model opus')).toEqual({ name: 'model', arg: 'opus' });
  expect(parseSlash('  /copy  ')).toEqual({ name: 'copy', arg: '' });
  expect(parseSlash('/plan Fix the parser.\nThen the lexer.')).toEqual({ name: 'plan', arg: 'Fix the parser.\nThen the lexer.' });
  expect(parseSlash('Not a command')).toBeNull();
});
