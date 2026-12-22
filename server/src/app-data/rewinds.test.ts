import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { migrations } from '../migrations.ts';
import { openSideStore, sessionTables, type SideStore } from '../side-store.ts';
import { openAppRecords, type AppRecords } from './app-records.ts';
import { followAppRewinds } from './rewinds.ts';

const id = (n: number): string => `a99da7a0-0000-4000-8000-${String(n).padStart(12, '0')}`;

let tmp: string;
let store: SideStore;
let records: AppRecords | undefined;
let unfollow: (() => void) | undefined;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-rewinds-'));
  store = openSideStore(path.join(tmp, 'data'), migrations);
});

afterEach(async () => {
  unfollow?.();
  await records?.close();
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

function writeRecord(fields: Record<string, unknown>): void {
  const folder = path.join(tmp, 'Local', 'Claude-Data', 'claude_test', 'claude-code-sessions', 'account-1', 'org-1');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'local_rewound.json'), JSON.stringify(fields));
}

async function follow(): Promise<void> {
  records = openAppRecords({ env: { LOCALAPPDATA: path.join(tmp, 'Local'), APPDATA: path.join(tmp, 'Roaming') }, events: { emit: () => {} } });
  unfollow = followAppRewinds(store.db, records);
  await records.ready;
}

const rowsOf = (sessionId: string): Record<string, number> =>
  Object.fromEntries(sessionTables.map(({ table, column }) => [table, Number(store.db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = ?`).get(sessionId)?.n)]));

function addRows(sessionId: string, origin: string): void {
  const run = (sql: string, ...values: Array<string | number>): void => void store.db.prepare(sql).run(...values);
  run('INSERT INTO session_origins (session_id, origin, device) VALUES (?, ?, ?)', sessionId, origin, 'PC-1');
  run('INSERT INTO session_folders (session_id, folder) VALUES (?, ?)', sessionId, 'C:\\work\\demo');
  run('INSERT INTO imported_sessions (session_id, imported_at, file_name, size, folder) VALUES (?, 0, ?, 0, ?)', sessionId, 'talk.zip', 'C:\\work\\demo');
  run('INSERT INTO dialog_runs (session_id) VALUES (?)', sessionId);
  run('INSERT INTO tabs (id, position, session_id) VALUES (?, 0, ?)', `tab-${sessionId}`, sessionId);
  run('INSERT INTO session_launch (session_id, options) VALUES (?, ?)', sessionId, '{}');
  run('INSERT INTO fork_links (session_id, source) VALUES (?, ?)', sessionId, 'made-up-source');
  run('INSERT INTO worktrees (path, branch, session_id, created) VALUES (?, ?, ?, 0)', `C:/made-up/${sessionId}`, 'claude/x', sessionId);
  run('INSERT INTO sent_prompts (session_id, uuid, sent_at) VALUES (?, ?, ?)', sessionId, `p-${sessionId}`, 1);
  run('INSERT INTO usage_sessions (session_id, origin) VALUES (?, ?)', sessionId, origin);
  run('INSERT INTO usage_replies (message_id, session_id, device, input_tokens, output_tokens, cache_read_tokens, cache_write_5m_tokens, cache_write_1h_tokens, web_searches) VALUES (?, ?, ?, 1, 1, 0, 0, 0, 0)', `msg-${sessionId}`, sessionId, 'PC-1');
  run('INSERT INTO usage_prompts (uuid, session_id, device) VALUES (?, ?, ?)', `p-${sessionId}`, sessionId, 'PC-1');
  run('INSERT INTO usage_turns (start_uuid, session_id, device) VALUES (?, ?, ?)', `t-${sessionId}`, sessionId, 'PC-1');
  run('INSERT INTO usage_compactions (uuid, session_id, device) VALUES (?, ?, ?)', `c-${sessionId}`, sessionId, 'PC-1');
  run('INSERT INTO usage_api_errors (uuid, session_id, device, limit_hit) VALUES (?, ?, ?, 0)', `e-${sessionId}`, sessionId, 'PC-1');
  run("INSERT INTO usage_limit_hits (session_id, limit_kind, resets_at, device) VALUES (?, 'five_hour', 1, ?)", sessionId, 'PC-1');
  run('INSERT INTO usage_reply_texts (message_id, text_key, session_id, words, chars) VALUES (?, ?, ?, 1, 1)', `msg-${sessionId}`, 'k', sessionId);
  run('INSERT INTO chat_scroll (session_id, row, offset) VALUES (?, ?, 0)', sessionId, `row-${sessionId}`);
  run("INSERT INTO chat_views (session_id, view) VALUES (?, 'verbose')", sessionId);
  run("INSERT INTO closed_questions (session_id, target) VALUES (?, 'reply:turn-1')", sessionId);
  run('INSERT INTO session_panes (session_id) VALUES (?)', sessionId);
  run('INSERT INTO context_windows (session_id, window) VALUES (?, 1000000)', sessionId);
  run('INSERT INTO session_grants (session_id, rule) VALUES (?, ?)', sessionId, '{}');
  run('INSERT INTO turn_records (session_id) VALUES (?)', sessionId);
  run('INSERT INTO session_seen (session_id) VALUES (?)', sessionId);
  run('INSERT INTO session_marks (session_id) VALUES (?)', sessionId);
  run('INSERT INTO rewind_points (session_id, point, at) VALUES (?, ?, 1)', sessionId, 'made-up-point');
  run('INSERT INTO deleted_sessions (session_id, deleted_at) VALUES (?, 1)', sessionId);
  run("INSERT INTO terminals (id, session_id, position, shell, folder) VALUES (?, ?, 1, 'powershell', 'C:/work/demo')", `term-${sessionId}`, sessionId);
  run('INSERT INTO terminal_panes (session_id, open) VALUES (?, 1)', sessionId);
  run('INSERT INTO terminal_fallbacks (session_id, terminal) VALUES (?, ?)', sessionId, `term-${sessionId}`);
  run("INSERT INTO session_mcp_off (session_id, server) VALUES (?, 'docs')", sessionId);
  run("INSERT INTO task_starts (session_id, task_id, started_at) VALUES (?, 't1', 1)", sessionId);
  run("INSERT INTO queued_prompts (uuid, session_id, position, parts) VALUES (?, ?, 0, '[]')", `q-${sessionId}`, sessionId);
  run("INSERT INTO unsent_drafts (id, project, session_id, time, parts) VALUES (?, 'C:/work/demo', ?, 1, '[]')", `u-${sessionId}`, sessionId);
  run('INSERT INTO drafts (owner, text) VALUES (?, ?)', sessionId, `draft-${sessionId}`);
  run("INSERT INTO stashes (owner, parts) VALUES (?, '[]')", sessionId);
  run("INSERT INTO accepted_processes (session_id, pid, proc_start) VALUES (?, 1, '1')", sessionId);
  run('INSERT INTO keep_going (session_id, set_at) VALUES (?, 1)', sessionId);
  run('INSERT INTO keep_warm (session_id, until_at, minutes, set_at) VALUES (?, 1, 55, 1)', sessionId);
  run("INSERT INTO made_names (session_id, name) VALUES (?, 'Made')", sessionId);
  run("INSERT INTO tool_sessions (session_id, parent_id, started_at) VALUES (?, 'parent', 1)", sessionId);
  run("INSERT INTO side_chat (session_id, question, answer, asked_at) VALUES (?, 'Why?', 'Because.', 1)", sessionId);
  run("INSERT INTO keep_warm_events (session_id, at, kind, until_at, minutes, cause) VALUES (?, 1, 'on', 2, 55, 'you')", sessionId);
  run('INSERT INTO side_chat_threads (session_id, model, effort) VALUES (?, NULL, NULL)', sessionId);
  run("INSERT INTO remote_control (session_id, name, url, set_at) VALUES (?, 'Fix the build', 'https://claude.ai/code/session_demo', 1)", sessionId);
  run("INSERT INTO compact_windows (session_id, value) VALUES (?, '400000')", sessionId);
  run("INSERT INTO budgets (session_id, data, set_at) VALUES (?, '{}', 1)", sessionId);
  run("INSERT INTO agent_waits (id, session_id, target, prompt_id, since) VALUES (?, ?, 'target', '', 1)", `w-${sessionId}`, sessionId);
  run("INSERT INTO admin_mode (session_id, set_at, run) VALUES (?, 1, 'demo-run')", sessionId);
}

test('the list of per-Session tables holds every table with a session_id or an owner column, except the list record of each transcript file', () => {
  const withSessionId = store.db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all()
    .map((row) => String(row.name))
    .filter((table) => store.db.prepare(`PRAGMA table_info(${table})`).all().some((column) => column.name === 'session_id' || column.name === 'owner'));

  expect(sessionTables.map(({ table }) => table).sort()).toEqual(withSessionId.filter((table) => table !== 'session_list').sort());
});

test('an app rewind moves every side store row of the older transcript IDs to the new ID, and the rows of the older ID win', async () => {
  addRows(id(1), 'cli');
  addRows(id(2), 'app');
  writeRecord({ cliSessionId: id(2), priorCliSessionIds: [id(1)] });
  await follow();

  await vi.waitFor(() => expect(Object.values(rowsOf(id(1)))).toEqual(sessionTables.map(() => 0)));
  expect(rowsOf(id(2))).toEqual({ ...Object.fromEntries(sessionTables.map(({ table }) => [table, 1])), sent_prompts: 2, usage_replies: 2, usage_reply_texts: 2, usage_prompts: 2, usage_turns: 2, usage_compactions: 2, usage_api_errors: 2, tabs: 2, worktrees: 2, queued_prompts: 2, unsent_drafts: 2, terminals: 2, side_chat: 2, keep_warm_events: 2, agent_waits: 2 });
  expect(store.db.prepare('SELECT origin FROM session_origins WHERE session_id = ?').get(id(2))?.origin).toBe('cli');

  writeRecord({ cliSessionId: id(3), priorCliSessionIds: [id(1), id(2)] });

  await vi.waitFor(() => expect(rowsOf(id(3)).session_folders).toBe(1));
  expect(Object.values(rowsOf(id(2)))).toEqual(sessionTables.map(() => 0));
});

test('an app rewind moves the Draft of the older transcript ID to the new ID, and the Draft of the older ID wins', async () => {
  const draftOf = (sessionId: string): unknown => store.db.prepare('SELECT text FROM drafts WHERE owner = ?').get(sessionId)?.text;
  store.db.prepare('INSERT INTO drafts (owner, text) VALUES (?, ?), (?, ?)').run(id(1), 'older text', id(2), 'newer text');
  writeRecord({ cliSessionId: id(2), priorCliSessionIds: [id(1)] });
  await follow();

  await vi.waitFor(() => expect(draftOf(id(1))).toBeUndefined());
  expect(draftOf(id(2))).toBe('older text');
});
