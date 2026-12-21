import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { openIndexFile } from './index-file.ts';
import { promptRows } from './prompt-rows.ts';

let tmp: string | undefined;

afterEach(() => {
  if (tmp !== undefined) fs.rmSync(tmp, { recursive: true, force: true });
});

test('the Prompt rows of the index come back as one text for each message, all at once or for some Sessions, without the other kinds of text', () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-prompt-rows-'));
  const db = openIndexFile(path.join(tmp, 'search-index.db'));
  const file = (session: string): number => Number(db.prepare("INSERT INTO files (path, session, size, mtime, read_to, tail) VALUES (?, ?, 0, 0, 0, '') RETURNING id").get(`${session}.jsonl`, session)?.id);
  const row = (fileId: number, session: string, uuid: string | null, block: number, kind: string, text: string): void => {
    const { lastInsertRowid } = db.prepare('INSERT INTO search (session, uuid, block, kind, text) VALUES (?, ?, ?, ?, ?)').run(session, uuid, block, kind, text);
    db.prepare('INSERT INTO keys (row, file, uuid) VALUES (?, ?, ?)').run(lastInsertRowid, fileId, uuid);
  };
  const one = file('s1');
  const two = file('s2');
  row(one, 's1', null, 0, 'name', 'Fix the build');
  row(one, 's1', 'u1', 0, 'prompt', 'Fix the ');
  row(one, 's1', 'u1', 0, 'prompt', 'build');
  row(one, 's1', 'u1', 1, 'prompt', 'and the tests');
  row(one, 's1', 'r1', 0, 'reply', 'Done.');
  row(two, 's2', 'u2', 0, 'prompt', 'Plan the release');
  row(two, 's2', 'a1', 0, 'subagent', 'Read the notes');

  expect(promptRows(db, null)).toEqual([
    { session: 's1', uuid: 'u1', text: 'Fix the build\nand the tests' },
    { session: 's2', uuid: 'u2', text: 'Plan the release' },
  ]);
  expect(promptRows(db, ['s2', 'gone'])).toEqual([{ session: 's2', uuid: 'u2', text: 'Plan the release' }]);
  db.close();
});
