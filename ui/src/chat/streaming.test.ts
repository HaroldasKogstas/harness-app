import { expect, test } from 'vitest';
import { settled } from './streaming.ts';

test('a streamed text shows no raw mark at its end: an open mark is closed, and a mark with no text waits for its text', () => {
  const cases: Array<[string, string]> = [
    ['The build is **fix', 'The build is **fix**'],
    ['The build is **fixed ', 'The build is **fixed** '],
    ['The build is **', 'The build is '],
    ['The build is *', 'The build is '],
    ['The build is **fixed*', 'The build is **fixed**'],
    ['The build is **fixed**', 'The build is **fixed**'],
    ['Two *tests', 'Two *tests*'],
    ['See `pack', 'See `pack`'],
    ['See `', 'See '],
    ['**Use `npm', '**Use `npm`**'],
    ['See `a` and `b', 'See `a` and `b`'],
    ['See [the no', 'See the no'],
    ['See [the notes](https://exa', 'See the notes'],
    ['See [the notes](https://example.com)', 'See [the notes](https://example.com)'],
    ['Take items[0', 'Take items[0'],
    ['2 * 3 * 4', '2 * 3 * 4'],
    ['Escaped \\*star', 'Escaped \\*star'],
  ];
  expect(cases.map(([text]) => [text, settled(text)])).toEqual(cases);
});

test('a line that is only the start of a block waits: a list mark makes no heading of the line above it, and a table and a code block come with their first full line', () => {
  const cases: Array<[string, string]> = [
    ['Three things:\n-', 'Three things:'],
    ['Three things:\n- ', 'Three things:'],
    ['Three things:\n- **', 'Three things:'],
    ['Three things:\n- **Lock', 'Three things:\n- **Lock**'],
    ['Three things:\n- [', 'Three things:'],
    ['Steps:\n1', 'Steps:'],
    ['Steps:\n1.', 'Steps:'],
    ['Text\n\n##', 'Text\n'],
    ['Text\n\n| Part | Bef', 'Text\n'],
    ['Text\n\n| Part | Before |\n|---|', 'Text\n'],
    ['Text\n\n| Part | Before |\n|---|---:|', 'Text\n\n| Part | Before |\n|---|---:|'],
    ['| Part | Before |\n|---|---:|\n|', '| Part | Before |\n|---|---:|'],
    ['| Part | Before |\n|---|---:|\n| **Bui', '| Part | Before |\n|---|---:|\n| **Bui**'],
    ['Text\n\n```t', 'Text\n'],
    ['Text\n\n```ts\nconst a = `b', 'Text\n\n```ts\nconst a = `b'],
    ['```ts\nconst a = 1;\n``', '```ts\nconst a = 1;'],
    ['```ts\n**a\n```\nThen **b', '```ts\n**a\n```\nThen **b**'],
  ];
  expect(cases.map(([text]) => [text, settled(text)])).toEqual(cases);
});

test('a finished text stays as it is', () => {
  const text = '## Done\n\nThe **build** passes, and `npm test` too. See [the notes](https://example.com).\n\n| Part | Time |\n|---|---:|\n| Build | 31 s |\n\n1. One\n2. Two\n\n```ts\nconst a = 1;\n```\n\nDo you want more?';
  expect(settled(text)).toBe(text);
});
