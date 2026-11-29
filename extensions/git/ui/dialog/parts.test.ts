import { expect, test } from 'vitest';
import { refMatches } from './parts.tsx';

const options = ['origin/main', 'origin/feature/main-menu', 'origin/bugfix/domain', 'origin/release'].map((name) => ({ value: name.replace('origin/', ''), label: name }));

test('the filter of a ref list keeps the refs whose name has the text, with no regard to case, and puts the names that start with it, also after a slash, first', () => {
  expect(refMatches(options, null)).toBe(options);
  expect(refMatches(options, '  ')).toBe(options);
  expect(refMatches(options, 'MAIN').map((option) => option.label)).toEqual(['origin/main', 'origin/feature/main-menu', 'origin/bugfix/domain']);
  expect(refMatches(options, 'rel').map((option) => option.value)).toEqual(['release']);
  expect(refMatches(options, 'nothing')).toEqual([]);
});
