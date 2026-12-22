import { expect, test } from 'vitest';
import { lastWordsOf } from './last-words.ts';

test('the last words of an Engine are its last error line, not a warning of its start and not a stack line', () => {
  expect(lastWordsOf('Ignoring 2 permissions.allow entries from .claude/settings.json\n[claude-code:unrecognized_model] {"model":"x"}\n')).toBeNull();
  expect(lastWordsOf('Ignoring 2 permissions.allow entries\r\n\x1b[31mNo conversation found with this session ID.\x1b[0m\r\n    at main (cli.js:1)\r\n\r\n')).toBe('No conversation found with this session ID.');
  expect(lastWordsOf(`${'x'.repeat(400)}\n`)).toBe(`${'x'.repeat(300)}…`);
  expect(lastWordsOf('')).toBeNull();
});
