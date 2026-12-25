import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import type { ListedSession } from '@harness/protocol/sessions';
import { migrations } from '../migrations.ts';
import type { PromptText } from '../search/prompt-rows.ts';
import type { IndexChange } from '../search/search-index.ts';
import { openSideStore, type SideStore } from '../side-store.ts';
import { createPromptRecords } from './prompt-records.ts';

let tmp: string | undefined;
let store: SideStore | undefined;

afterEach(() => {
  store?.close();
  if (tmp !== undefined) fs.rmSync(tmp, { recursive: true, force: true });
});

const listed = (sessionId: string, project: string): ListedSession => ({ sessionId, file: `${sessionId}.jsonl`, name: 'Demo', project: { path: project, name: path.basename(project), folderGone: false }, folder: project, worktree: null, origin: 'harness', device: null, created: null, lastActivity: null, length: 1, link: null });

function setup() {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-prompt-records-'));
  store = openSideStore(path.join(tmp, 'data'), migrations);
  const claudeFolder = path.join(tmp, 'claude');
  fs.mkdirSync(claudeFolder);
  const { db } = store;
  db.prepare("INSERT INTO usage_prompts (uuid, session_id, device, time) VALUES ('u1', 's1', 'pc', 1000)").run();
  db.prepare("INSERT INTO sent_prompts (session_id, uuid, sent_at, data) VALUES ('s1', 'u9', 3000, ?)").run(JSON.stringify([{ kind: 'text', text: '/compact' }]));
  db.prepare("INSERT INTO unsent_drafts (id, project, session_id, time, parts) VALUES ('k1', 'C:\\work\\demo', NULL, 2000, ?)").run(JSON.stringify([{ kind: 'text', text: 'An idea for later' }]));
  db.prepare("INSERT INTO drafts (owner, text, data, saved_at) VALUES ('tab:t1', 'Half a plan', ?, 2500)").run(JSON.stringify({ parts: [{ kind: 'text', text: 'Half a plan' }], cursor: 4 }));
  db.prepare("INSERT INTO drafts (owner, text, data) VALUES ('s1', '', ?)").run(JSON.stringify({ parts: [], cursor: 0 }));
  fs.writeFileSync(path.join(claudeFolder, 'history.jsonl'), `${JSON.stringify({ display: 'Plan the release', pastedContents: {}, project: 'C:\\work\\old', sessionId: 'gone', timestamp: 500 })}\n`);
  let rows: PromptText[] = [{ session: 's1', uuid: 'u1', text: 'Fix the build' }];
  let notify: (change: IndexChange) => void = () => {};
  const asked: Array<readonly string[] | null> = [];
  const records = createPromptRecords({
    db,
    claudeFolder,
    index: {
      prompts: async (sessions) => {
        asked.push(sessions);
        return sessions === null ? rows : rows.filter((row) => sessions.includes(row.session));
      },
      onChange: (listener) => {
        notify = listener;
        return () => {};
      },
    },
    sessions: { list: () => [listed('s1', 'C:\\work\\demo')], olderFiles: () => [] },
    tabs: () => new Map([['t1', { open: true, folder: 'C:\\work\\demo', closedAt: null }]]),
    waitMs: 10,
  });
  return { records, asked, change: (next: PromptText[], sessions: string[], prompts = true) => ((rows = next), notify({ sessions, prompts })) };
}

test('the list holds the Prompts of the index with their times, the sent Prompts of the Harness, the CLI Prompts, the kept Drafts, and the live Drafts that are not empty', async () => {
  const { records } = setup();
  const list = await records.list();
  expect(list.map((record) => [record.key, record.place, record.text, record.time, record.first])).toEqual([
    ['sent:s1:u1', 'sent', 'Fix the build', 1000, true],
    ['harness:s1:u9', 'sent', '/compact', 3000, false],
    ['cli:0', 'sent', 'Plan the release', 500, true],
    ['draft:tab:t1', 'tab', 'Half a plan', 2500, false],
    ['kept:k1', 'kept', 'An idea for later', 2000, false],
  ]);
  records.close();
});

test('a change of the index with no new Prompt asks the index nothing', async () => {
  const { records, asked, change } = setup();
  await records.list();
  change([{ session: 's1', uuid: 'u1', text: 'Fix the build' }], ['s1'], false);
  await new Promise((resolve) => setTimeout(resolve, 40));
  expect(asked).toEqual([null]);
  records.close();
});

test('a change of the index reads only the changed Sessions again, and tells the listeners only when their Prompts changed', async () => {
  const { records, asked, change } = setup();
  await records.list();
  const listener = vi.fn();
  records.subscribe(listener);
  change([{ session: 's1', uuid: 'u1', text: 'Fix the build' }], ['s1']);
  await vi.waitFor(() => expect(asked.at(-1)).toEqual(['s1']));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(listener).not.toHaveBeenCalled();
  change(
    [
      { session: 's1', uuid: 'u1', text: 'Fix the build' },
      { session: 's1', uuid: 'u2', text: 'Run the tests' },
    ],
    ['s1'],
  );
  await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
  expect((await records.list()).map((record) => record.text)).toContain('Run the tests');
  records.close();
});
