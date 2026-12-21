import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';
import { createVocabulary, editDistance, typoLimit } from './vocabulary.ts';

test('a swap of two letters is one change, and a longer word allows more typos', () => {
  expect(editDistance('recieve', 'receive', 1)).toBe(1);
  expect(editDistance('buidl', 'build', 1)).toBe(1);
  expect(editDistance('lenght', 'length', 1)).toBe(1);
  expect(editDistance('kitten', 'sitting', 2)).toBe(3);
  expect([3, 4, 5, 8, 9].map(typoLimit)).toEqual([0, 0, 1, 1, 2]);
});

test('a typo finds a word of the talk that is a small change away, but a known term, a short term, or a word that its stem finds gets none', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE search (kind TEXT, text TEXT)');
  const insert = db.prepare('INSERT INTO search (kind, text) VALUES (?, ?)');
  for (const text of ['Did it receive the file', 'We receive two calls', 'Receive again', 'Fix the renaming', 'The renaming code']) insert.run('prompt', text);
  insert.run('tool-output', 'receeve and receeve');
  insert.run('tool-output', 'receeve once more');
  const vocabulary = createVocabulary();
  vocabulary.fill(db);
  expect(vocabulary.nearWords('recieve', null)).toEqual(['receive']);
  expect(vocabulary.nearWords('Receive', null)).toEqual([]);
  expect(vocabulary.nearWords('fixe', null)).toEqual([]);
  expect(vocabulary.nearWords('renamng', null)).toEqual(['renaming']);
  expect(vocabulary.nearWords('renamng', 'renam')).toEqual([]);
  vocabulary.add('reply', 'recieve recieve');
  vocabulary.add('reply', 'recieve');
  vocabulary.add('reply', 'recieve');
  expect(vocabulary.nearWords('recieve', null)).toEqual([]);
  db.close();
});
