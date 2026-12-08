import { expect, test } from 'vitest';
import { isForYou } from './for-you.ts';

test('a short line of narration is no text for you', () => {
  expect(isForYou('Now I run the tests.')).toBe(false);
  expect(isForYou('The build passed. Next I check the smoke specs.\nThen I merge.')).toBe(false);
  expect(isForYou('I read `config.ts?` first, then https://example.com/page?id=4 and the logs.')).toBe(false);
  expect(isForYou('- One step only.')).toBe(false);
});

test('a question outside code is a text for you', () => {
  expect(isForYou('Should I keep the old key?')).toBe(true);
  expect(isForYou('Is that right?** Then I go on.')).toBe(true);
  expect(isForYou('Which one (A or B?)')).toBe(true);
  expect(isForYou('I run `ask --what?` now.')).toBe(false);
});

test('a list of two or more items, a table, or a heading is a text for you', () => {
  expect(isForYou('Two options:\n1. Keep it.\n2. Drop it.')).toBe(true);
  expect(isForYou('- one\n- two')).toBe(true);
  expect(isForYou('| a | b |\n|---|---|')).toBe(true);
  expect(isForYou('## Status')).toBe(true);
  expect(isForYou('#42 is closed.')).toBe(false);
});

test('a long text is a text for you', () => {
  expect(isForYou('x'.repeat(200))).toBe(false);
  expect(isForYou('x'.repeat(201))).toBe(true);
  expect(isForYou('One.\n\nTwo.\n\nThree.')).toBe(true);
});
