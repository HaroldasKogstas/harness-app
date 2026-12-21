import type { DatabaseSync } from 'node:sqlite';
import type { SearchKind } from '@harness/protocol/search';

export const talkKinds: readonly SearchKind[] = ['name', 'prompt', 'reply', 'thinking'];

const word = /\p{L}{3,40}/gu;
const knownRows = 3;
const mostWords = 4;

export function typoLimit(length: number): number {
  return length >= 9 ? 2 : length >= 5 ? 1 : 0;
}

export function editDistance(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let before = new Array<number>(b.length + 1).fill(0);
  let row = Array.from({ length: b.length + 1 }, (_, at) => at);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, (before[j - 2] ?? 0) + 1);
      next[j] = value;
      low = Math.min(low, value);
    }
    if (low > most) return most + 1;
    before = row;
    row = next;
  }
  return row[b.length] ?? most + 1;
}

export type Vocabulary = {
  fill(db: DatabaseSync): void;
  add(kind: SearchKind, text: string): void;
  reset(): void;
  nearWords(term: string, stem: string | null): string[];
};

export function createVocabulary(): Vocabulary {
  let filled = false;
  let words = new Map<string, number>();
  const add = (text: string): void => {
    for (const found of new Set(text.toLowerCase().match(word) ?? [])) words.set(found, (words.get(found) ?? 0) + 1);
  };
  return {
    fill(db) {
      if (filled) return;
      for (const row of db.prepare(`SELECT text FROM search WHERE kind IN (${talkKinds.map(() => '?').join(', ')})`).iterate(...talkKinds)) add(String(row.text));
      filled = true;
    },
    add(kind, text) {
      if (filled && talkKinds.includes(kind)) add(text);
    },
    reset() {
      filled = false;
      words = new Map();
    },
    nearWords(term, stem) {
      const typed = term.toLowerCase();
      const most = typoLimit(typed.length);
      if (most === 0 || !/^\p{L}+$/u.test(typed) || (words.get(typed) ?? 0) >= knownRows) return [];
      const found: Array<{ text: string; rows: number }> = [];
      for (const [text, rows] of words) {
        if (rows < 2 || text.length < 5 || text.includes(typed) || (stem !== null && text.startsWith(stem))) continue;
        if (editDistance(typed, text, most) <= most) found.push({ text, rows });
      }
      return found
        .sort((a, b) => b.rows - a.rows || (a.text < b.text ? -1 : 1))
        .slice(0, mostWords)
        .map((item) => item.text);
    },
  };
}
