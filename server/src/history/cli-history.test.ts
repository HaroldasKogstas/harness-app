import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { readCliHistory } from './cli-history.ts';

let claude: string;

beforeEach(() => {
  claude = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-history-'));
});

afterEach(() => {
  fs.rmSync(claude, { recursive: true, force: true });
});

test('the history reader takes each CLI Prompt with its Project, Session, and time, an inline paste, a paste from paste-cache, and a paste file that is gone, and skips broken lines', async () => {
  fs.mkdirSync(path.join(claude, 'paste-cache'));
  fs.writeFileSync(path.join(claude, 'paste-cache', 'abc123.txt'), 'big one\nbig two\nbig three\nbig four');
  fs.writeFileSync(
    path.join(claude, 'history.jsonl'),
    [
      JSON.stringify({ display: 'Fix the made-up parser.', pastedContents: {}, project: 'C:\\work\\demo', sessionId: 's1', timestamp: 1000 }),
      '{ not json',
      JSON.stringify({ display: 'Look at [Pasted text #1 +3 lines] now.', pastedContents: { 1: { id: 1, type: 'text', content: 'one\ntwo\nthree\nfour' } }, project: 'C:\\work\\demo', sessionId: 's1', timestamp: 2000 }),
      JSON.stringify({ display: 'Big [Pasted text #1 +3 lines]', pastedContents: { 1: { id: 1, type: 'text', contentHash: 'abc123' } }, project: 'C:\\work\\demo', sessionId: 's2', timestamp: 3000 }),
      JSON.stringify({ display: 'Gone [Pasted text #2 +9 lines]', pastedContents: { 2: { id: 2, type: 'text', contentHash: 'missing' } }, project: 'C:\\work\\other', timestamp: 4000 }),
      JSON.stringify({ project: 'C:\\work\\demo', timestamp: 5000 }),
    ].join('\n') + '\n',
  );

  expect(await readCliHistory(claude)).toEqual([
    { parts: [{ kind: 'text', text: 'Fix the made-up parser.' }], project: 'C:\\work\\demo', sessionId: 's1', time: 1000 },
    { parts: [{ kind: 'text', text: 'Look at ' }, { kind: 'paste', id: 1, text: 'one\ntwo\nthree\nfour' }, { kind: 'text', text: ' now.' }], project: 'C:\\work\\demo', sessionId: 's1', time: 2000 },
    { parts: [{ kind: 'text', text: 'Big ' }, { kind: 'paste', id: 1, text: 'big one\nbig two\nbig three\nbig four' }], project: 'C:\\work\\demo', sessionId: 's2', time: 3000 },
    { parts: [{ kind: 'text', text: 'Gone [Pasted text #2 +9 lines]' }], project: 'C:\\work\\other', sessionId: null, time: 4000 },
  ]);
  expect(await readCliHistory(path.join(claude, 'missing'))).toEqual([]);
});
