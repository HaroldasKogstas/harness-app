import { expect, test } from 'vitest';
import { sumWords, type WordRow } from './sums.ts';

const at = (month: number, day: number, hour = 12, minute = 0): number => new Date(2026, month, day, hour, minute).getTime();

test('the word sums add the words, characters, and messages of You and Claude in each period', () => {
  const rows: WordRow[] = [
    { time: at(10, 2), who: 'you', words: 3, chars: 14 },
    { time: at(10, 4), who: 'claude', words: 10, chars: 50 },
    { time: at(10, 8, 23), who: 'you', words: 2, chars: 9 },
    { time: at(10, 9, 0, 30), who: 'claude', words: 7, chars: 30 },
    { time: at(11, 1), who: 'claude', words: 1, chars: 4 },
  ];

  expect(sumWords(rows, 'week').buckets).toEqual([
    { start: at(10, 2, 0), you: { words: 5, chars: 23, messages: 2 }, claude: { words: 10, chars: 50, messages: 1 } },
    { start: at(10, 9, 0), you: { words: 0, chars: 0, messages: 0 }, claude: { words: 7, chars: 30, messages: 1 } },
    { start: at(10, 30, 0), you: { words: 0, chars: 0, messages: 0 }, claude: { words: 1, chars: 4, messages: 1 } },
  ]);
  expect(sumWords(rows, 'month').buckets).toEqual([
    { start: at(10, 1, 0), you: { words: 5, chars: 23, messages: 2 }, claude: { words: 17, chars: 80, messages: 2 } },
    { start: at(11, 1, 0), you: { words: 0, chars: 0, messages: 0 }, claude: { words: 1, chars: 4, messages: 1 } },
  ]);
});

test('a day of the word sums ends at local midnight', () => {
  const rows: WordRow[] = [
    { time: at(10, 29, 23, 59), who: 'you', words: 4, chars: 20 },
    { time: at(10, 30, 0, 0), who: 'you', words: 6, chars: 30 },
  ];

  expect(sumWords(rows, 'day').buckets.map((bucket) => [bucket.start, bucket.you.words])).toEqual([
    [at(10, 29, 0), 4],
    [at(10, 30, 0), 6],
  ]);
});
