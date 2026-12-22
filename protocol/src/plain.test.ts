import { expect, test } from 'vitest';
import { plainMarkdown } from './plain.ts';

test.each([
  ['2: le**tt**er and wa**t**er.', '2: letter and water.'],
  ['**The build** passes', 'The build passes'],
  ['5 * 3 * 2 = 30', '5 * 3 * 2 = 30'],
  ['snake_case_name and _soft_ words', 'snake_case_name and soft words'],
  ['see [the docs](https://example.com/a_(b)) now', 'see the docs now'],
  ['# Title\n- one\n- two', 'Title\none\ntwo'],
  ['run `npm run *all*` twice', 'run npm run *all* twice'],
  ['```ts\nconst a = 1;\n```', '\nconst a = 1;\n'],
  ['C:\\work\\_build\\x.txt', 'C:\\work\\_build\\x.txt'],
  ['a ~~wrong~~ right word', 'a wrong right word'],
  ['> quoted **text**', 'quoted text'],
  ['2 ** 3 and 4 ** 5', '2 ** 3 and 4 ** 5'],
  ['the file /a/_b_/c stays', 'the file /a/_b_/c stays'],
  ['`` a`b ``', 'a`b'],
  ['\\*not bold\\*', '*not bold*'],
  ['*.ts and *.tsx', '*.ts and *.tsx'],
])('%j reads as %j', (given, wanted) => {
  expect(plainMarkdown(given)).toBe(wanted);
});
