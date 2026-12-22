import { expect, test } from 'vitest';
import { snippetOf } from './snippets.ts';

test('a snippet holds 110 characters before the first hit and 190 after it, collapses white space, and shows a cut end with "…"', () => {
  const text = `${'a'.repeat(200)}  \n\t needle ${'b'.repeat(300)}`;
  const snippet = snippetOf(text, ['needle']);
  expect(snippet.text.startsWith('…')).toBe(true);
  expect(snippet.text.endsWith('…')).toBe(true);
  const hit = snippet.text.indexOf('needle');
  expect(hit - 1).toBe(110);
  expect(snippet.text.length - 1 - (hit + 'needle'.length)).toBe(190);
  expect(snippet.text).not.toMatch(/\s\s/);
  expect(snippet.marks).toEqual([[hit, hit + 6]]);
});

test('a short text has no cut, the match ignores case, and every hit of each term is marked', () => {
  expect(snippetOf('Fix the Motor, then the motor test.', ['motor'])).toEqual({ text: 'Fix the Motor, then the motor test.', marks: [[8, 13], [24, 29]] });
});

test('where marked terms overlap, the longest term wins', () => {
  expect(snippetOf('the build-script runs', ['build', 'build-script', 'script'])).toEqual({ text: 'the build-script runs', marks: [[4, 16]] });
});

test('with no term in the text, the snippet starts at the start of the text', () => {
  expect(snippetOf('a b c', ['zzz'])).toEqual({ text: 'a b c', marks: [] });
});

test('a cut never splits a character outside the BMP, as an emoji', () => {
  const emoji = '\u{1F600}';
  const lead = snippetOf(`${'a'.repeat(9)}${emoji.repeat(60)}xneedle`, ['needle']).text;
  const tail = snippetOf(`needle${'b'.repeat(189)}${emoji.repeat(5)}`, ['needle']).text;

  expect(lead).toBe(`…${emoji.repeat(55)}xneedle`);
  expect(tail).toBe(`needle${'b'.repeat(189)}${emoji}…`);
});

test('the marks stay on the hit when lowercasing would change the length of the text before it', () => {
  const snippet = snippetOf('İİİ the needle here', ['needle']);

  expect(snippet.marks).toEqual([[8, 14]]);
  expect(snippet.text.slice(8, 14)).toBe('needle');
});

test('the snippet shows the place where the most terms stand together, not the first place of one term', () => {
  const text = `alpha ${'x'.repeat(400)} the alpha and the beta ${'y'.repeat(400)}`;
  const snippet = snippetOf(text, ['alpha', 'beta']);

  expect(snippet.marks.map(([from, to]) => snippet.text.slice(from, to))).toEqual(['alpha', 'beta']);
});
