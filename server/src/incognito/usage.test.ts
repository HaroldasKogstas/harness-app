import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ListedSession, SessionListEvent, TranscriptEvent } from '@harness/extension-api';
import { expect, test } from 'vitest';
import { migrations } from '../migrations.ts';
import { openSideStore } from '../side-store.ts';
import { removeMemoryFiles } from '../transcript/memory-files.ts';
import type { UsageRecord } from '../usage/usage-record.ts';
import { createMemoryTranscript } from './transcript.ts';
import { joinUsage } from './usage.ts';

const sessionId = '11111111-1111-4111-8111-111111111111';
const session = { sessionId, name: null, project: null, origin: 'harness', device: 'desk-pc', created: 1000 } as unknown as ListedSession;

const line = (value: object): string => JSON.stringify(value);
const usage = { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 30, cache_creation_input_tokens: 0 };
const talk = [
  line({ type: 'user', uuid: 'p1', timestamp: '2026-01-02T03:04:00.000Z', isReplay: true, parent_tool_use_id: null, message: { role: 'user', content: 'Fix the build' } }),
  line({ type: 'assistant', uuid: 'a1', timestamp: '2026-01-02T03:04:05.000Z', parent_tool_use_id: null, message: { id: 'm1', role: 'assistant', model: 'claude-opus-5-6', stop_reason: null, usage, content: [{ type: 'text', text: 'It is done now.' }] } }),
  line({ type: 'result', subtype: 'success', uuid: 'e1' }),
];

test('the tokens, the words, and the work time of an incognito Session come from the memory, also after a restart, and never go into the file', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'incognito-usage-'));
  const folder = path.join(root, 'own');
  const store = openSideStore(root, migrations);
  try {
    const transcripts = new Set<(event: TranscriptEvent) => void>();
    const sessions = new Set<(event: SessionListEvent) => void>();
    const transcript = createMemoryTranscript({ folder, sessionId, cwd: 'C:\\work\\demo', sentPrompts: () => new Set(['p1']), emit: (event) => transcripts.forEach((listener) => listener(event)) });
    let live = false;
    const incognito = {
      isSession: (id: string) => live && id === sessionId,
      list: () => (live ? [session] : []),
      get: (id: string) => (live && id === sessionId ? session : undefined),
      subscribe: (listener: (event: SessionListEvent) => void) => (sessions.add(listener), () => sessions.delete(listener)),
      onTranscript: (listener: (event: TranscriptEvent) => void) => (transcripts.add(listener), () => transcripts.delete(listener)),
      replay: (_id: string, listener: (event: TranscriptEvent) => void) => transcript.replay(listener),
    };
    const file = { totals: () => 'file', words: () => 'file', onChange: () => () => {} } as unknown as UsageRecord;
    const options = { db: store.db, device: 'desk-pc', incognito, running: () => false };
    const first = joinUsage(file, options);
    expect(first.totals(sessionId)).toBe('file');
    live = true;
    sessions.forEach((listener) => listener({ type: 'session-added', session }));
    for (const item of talk) transcript.take(item);

    const wanted = { input: 100, output: 20, cached: 30, total: 150, workMs: 5000, words: { you: { words: 3, chars: 13 }, claude: { words: 4, chars: 15 } } };
    expect(first.totals(sessionId)).toMatchObject(wanted);
    expect(first.words(sessionId)).toEqual(wanted.words);
    expect(joinUsage(file, options).totals(sessionId)).toMatchObject(wanted);
    for (const table of ['usage_sessions', 'usage_replies', 'usage_prompts', 'usage_reply_texts', 'usage_turns']) expect(store.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });

    live = false;
    sessions.forEach((listener) => listener({ type: 'session-removed', sessionId }));
    expect(first.totals(sessionId)).toBe('file');
  } finally {
    removeMemoryFiles(folder);
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
