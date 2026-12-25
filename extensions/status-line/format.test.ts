import { expect, test } from 'vitest';
import { formatCost, formatDuration, formatPercent, formatTokens, formatWords } from './format.ts';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

test('token numbers use the ccstatusline format: a whole number under 1000, then x.xk, and from 999,950 x.xM', () => {
  expect([0, 999, 1000, 1234, 999_949, 999_950, 976_400, 257_100_000].map(formatTokens)).toEqual(['0', '999', '1.0k', '1.2k', '999.9k', '1.0M', '976.4k', '257.1M']);
});

test('the Cost has $ and two decimals, and a Limit has a whole percent', () => {
  expect([0, 0.004, 0.005, 36.214].map(formatCost)).toEqual(['$0.00', '$0.00', '$0.01', '$36.21']);
  expect([0, 29.6, 55.4, 100].map(formatPercent)).toEqual(['0%', '30%', '55%', '100%']);
});

test('times use Nd Nh Nm, rounded down, with the zero parts left out', () => {
  expect(formatDuration(2 * hour + 56 * minute + 59_000)).toBe('2h 56m');
  expect(formatDuration(2 * day + 6 * hour + 26 * minute)).toBe('2d 6h 26m');
  expect(formatDuration(8 * hour + 20 * minute)).toBe('8h 20m');
  expect(formatDuration(day + 5 * minute)).toBe('1d 5m');
  expect(formatDuration(3 * hour)).toBe('3h');
  expect(formatDuration(59_000)).toBe('0m');
  expect(formatDuration(-5)).toBe('0m');
});

test('one word and one character have no s', () => {
  expect(formatWords({ you: { words: 1, chars: 1 }, claude: { words: 0, chars: 0 } })).toBe('You: 1 word, 1 character\nClaude: 0 words, 0 characters\nTotal: 1 word, 1 character');
});
