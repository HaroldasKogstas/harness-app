import { expect, test, vi } from 'vitest';
import { sortRows } from './list-sort.ts';

const rows = [
  { name: 'beta', tokens: 10, last: null },
  { name: 'Alpha', tokens: 30, last: 5 },
  { name: 'gamma 10', tokens: 20, last: 9 },
  { name: 'gamma 9', tokens: 20, last: 1 },
];
const columns = { name: (row: (typeof rows)[number]) => row.name, tokens: (row: (typeof rows)[number]) => row.tokens, last: (row: (typeof rows)[number]) => row.last };
const names = (sorted: typeof rows): string[] => sorted.map((row) => row.name);

test('with no sort or an unknown column, the rows keep their order', () => {
  expect(names(sortRows(rows, null, columns))).toEqual(['beta', 'Alpha', 'gamma 10', 'gamma 9']);
  expect(names(sortRows(rows, { by: 'gone', direction: 'asc' }, columns))).toEqual(['beta', 'Alpha', 'gamma 10', 'gamma 9']);
});

test('text sorts by name with no regard to case and with numbers in order, numbers by value, ties keep their order, and an empty value goes last in both directions', () => {
  expect(names(sortRows(rows, { by: 'name', direction: 'asc' }, columns))).toEqual(['Alpha', 'beta', 'gamma 9', 'gamma 10']);
  expect(names(sortRows(rows, { by: 'name', direction: 'desc' }, columns))).toEqual(['gamma 10', 'gamma 9', 'beta', 'Alpha']);
  expect(names(sortRows(rows, { by: 'tokens', direction: 'desc' }, columns))).toEqual(['Alpha', 'gamma 10', 'gamma 9', 'beta']);
  expect(names(sortRows(rows, { by: 'last', direction: 'desc' }, columns))).toEqual(['gamma 10', 'Alpha', 'gamma 9', 'beta']);
  expect(names(sortRows(rows, { by: 'last', direction: 'asc' }, columns))).toEqual(['gamma 9', 'Alpha', 'gamma 10', 'beta']);
});

test('the compare functions sort in the English order also on a PC with the Lithuanian language', async () => {
  const Real = Intl.Collator;
  const realCompare = String.prototype.localeCompare;
  const words = ['zebras', 'žuvis', 'z.log', 'šuo', 'saulė', 'y.log', 'yla', 'xenon', 'x.log', 'ąžuolas', 'avis'];
  vi.spyOn(Intl, 'Collator').mockImplementation(function (locales?: Intl.LocalesArgument, options?: Intl.CollatorOptions) {
    return new Real(locales ?? 'lt', options);
  } as typeof Intl.Collator);
  vi.spyOn(String.prototype, 'localeCompare').mockImplementation(function (this: string, that: string, locales?: Intl.LocalesArgument, options?: Intl.CollatorOptions) {
    return realCompare.call(this, that, locales ?? 'lt', options);
  });
  try {
    expect(['z.log', 'y.log', 'x.log'].sort((a, b) => a.localeCompare(b))).toEqual(['y.log', 'x.log', 'z.log']);
    vi.resetModules();
    const { compareText, compareTextLoose, compareTextNatural, sortRows: sortFresh } = await import('./list-sort.ts');
    const english = ['avis', 'ąžuolas', 'saulė', 'šuo', 'x.log', 'xenon', 'y.log', 'yla', 'z.log', 'zebras', 'žuvis'];
    expect([...words].sort(compareText)).toEqual(english);
    expect([...words].sort(compareTextLoose)).toEqual(english);
    expect([...words].sort(compareTextNatural)).toEqual(english);
    expect(sortFresh(words.map((name) => ({ name })), { by: 'name', direction: 'asc' }, { name: (row: { name: string }) => row.name }).map((row) => row.name)).toEqual(english);
  } finally {
    vi.restoreAllMocks();
  }
});
