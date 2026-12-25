import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, test } from 'vitest';
import type { ListedSession } from '@harness/protocol/sessions';
import { createNewSessions, lastReplyOptionsOf, newerChoice } from './new-sessions.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-new-sessions-'));
for (const name of ['demo', 'motor', 'shared']) fs.mkdirSync(path.join(root, name));
const at = (name: string): string => path.join(root, name);

afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const listed = (sessionId: string, project: string, lastActivity: number): ListedSession => ({
  sessionId,
  file: `${sessionId}.jsonl`,
  name: null,
  project: { path: at(project), name: project, folderGone: false },
  folder: at(project),
  worktree: null,
  origin: 'cli',
  device: null,
  created: null,
  lastActivity,
  length: 1,
  link: null,
});

const sessions = [listed('s1', 'demo', 100), listed('s2', 'motor', 300), listed('s3', 'shared', 200), listed('s4', 'gone', 400)];

test('the default folder is the Project of the Tab that was active, else the Project with the newest activity, a folder that is gone does not count, and a given folder wins', () => {
  const newSessions = createNewSessions({ claudeFolder: 'C:/no-such-claude-folder', scratchFolder: 'C:/scratch', sessions: { list: () => sessions, get: (sessionId: string) => sessions.find((item) => item.sessionId === sessionId) } });
  expect(newSessions.stateFor('s3').folder).toBe(at('shared'));
  expect(newSessions.stateFor(null).folder).toBe(at('motor'));
  expect(newSessions.stateFor('s4').folder).toBe(at('motor'));
  expect(newSessions.stateFor('s3', 'D:/picked').folder).toBe('D:/picked');
});

test('the launch options of a page with no folder use the newest Project, and with no Session the scratch folder', () => {
  expect(createNewSessions({ claudeFolder: 'C:/no-such-claude-folder', scratchFolder: 'C:/scratch', sessions: { list: () => sessions, get: (sessionId: string) => sessions.find((item) => item.sessionId === sessionId) } }).launchOf(undefined).cwd).toBe(at('motor'));
  expect(createNewSessions({ claudeFolder: 'C:/no-such-claude-folder', scratchFolder: 'C:/scratch', sessions: { list: () => [], get: () => undefined } }).launchOf({ name: 'Named' })).toEqual({ cwd: 'C:/scratch', model: null, effort: null, permissionMode: null, additionalDirectories: [], title: 'Named' });
});

test('a picked worktree that was deleted later launches in the main folder, as the Worktree select shows', () => {
  const newSessions = createNewSessions({ claudeFolder: 'C:/no-such-claude-folder', scratchFolder: 'C:/scratch', sessions: { list: () => sessions, get: (sessionId: string) => sessions.find((item) => item.sessionId === sessionId) } });
  expect(newSessions.launchOf({ folder: at('demo'), worktreeFolder: at('shared') }).cwd).toBe(at('shared'));
  expect(newSessions.launchOf({ folder: at('demo'), worktreeFolder: at('demo-worktree-gone') }).cwd).toBe(at('demo'));
});

test('the resume of a CLI, app, or imported Session takes the model and the effort of its last reply, as a Fork does, and skips the model of an API error line', () => {
  const file = path.join(root, 'with-model.jsonl');
  const reply = (model: string, effort?: string): string => `${JSON.stringify({ type: 'assistant', uuid: model, ...(effort === undefined ? {} : { effort }), message: { id: `msg_${model}`, role: 'assistant', model, content: [] } })}\n`;
  fs.writeFileSync(file, reply('claude-haiku-5-5', 'low') + reply('claude-sonnet-5-5', 'xhigh') + reply('<synthetic>'));
  const session = { ...listed('s5', 'demo', 500), file };
  const newSessions = createNewSessions({ claudeFolder: 'C:/no-such-claude-folder', scratchFolder: 'C:/scratch', sessions: { list: () => [session], get: (sessionId: string) => [session].find((item) => item.sessionId === sessionId) } });

  expect(newSessions.resumeLaunch('s5')).toMatchObject({ cwd: at('demo'), model: 'claude-sonnet-5-5', effort: 'xhigh' });
});

const replyLine = (model: string, effort: string, extra: Record<string, unknown> = {}): string =>
  `${JSON.stringify({ parentUuid: null, isSidechain: false, type: 'assistant', uuid: `${model}-${effort}`, timestamp: '2026-11-10T12:00:00.000Z', effort, message: { id: `msg_${model}`, role: 'assistant', model, content: [] }, ...extra })}\n`;

test('the last main-thread reply is found behind a line of 1 MB, a sidechain reply, and a synthetic reply, and it keeps its time', () => {
  const file = path.join(root, 'large-tail.jsonl');
  const image = `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'image', source: { type: 'base64', data: 'A'.repeat(1024 * 1024) } }] } })}\n`;
  fs.writeFileSync(file, replyLine('claude-haiku-5-5', 'low') + replyLine('claude-fable-5-2', 'max') + image + replyLine('claude-sonnet-5-5', 'high', { isSidechain: true }) + replyLine('<synthetic>', 'max') + image);
  expect(lastReplyOptionsOf(file)).toEqual({ model: 'claude-fable-5-2', effort: 'max', at: Date.parse('2026-11-10T12:00:00.000Z') });
  fs.appendFileSync(file, replyLine('claude-opus-5-5', 'medium'));
  expect(lastReplyOptionsOf(file)).toMatchObject({ model: 'claude-opus-5-5', effort: 'medium' });
});

test('the time of the last reply is the time of its request, so a model that you pick while Claude writes stays picked', () => {
  const file = path.join(root, 'pick-while-it-writes.jsonl');
  const line = (value: Record<string, unknown>): string => `${JSON.stringify(value)}\n`;
  fs.writeFileSync(file, line({ type: 'user', timestamp: '2026-11-10T11:59:50.000Z', message: { role: 'user', content: 'Go.' } }) + line({ type: 'user', isSidechain: true, timestamp: '2026-11-10T11:59:58.000Z', message: { role: 'user', content: 'Look.' } }) + replyLine('claude-sonnet-5-5', 'high'));
  const reply = lastReplyOptionsOf(file);
  expect(reply).toEqual({ model: 'claude-sonnet-5-5', effort: 'high', at: Date.parse('2026-11-10T11:59:50.000Z') });
  expect(newerChoice({ model: 'opus', effort: 'high', savedAt: Date.parse('2026-11-10T11:59:55.000Z') }, reply)).toMatchObject({ model: 'opus' });
});

test('a reply that is newer than the stored launch gives the model and the effort, an older one does not, and a stored row with no time is older than any reply', () => {
  const reply = { model: 'claude-fable-5-2', effort: 'max', at: 1_000 };
  expect(newerChoice({ model: 'opus', effort: 'xhigh', savedAt: 500 }, reply)).toEqual({ model: 'claude-fable-5-2', effort: 'max' });
  expect(newerChoice({ model: 'opus', effort: 'xhigh', savedAt: 2_000 }, reply)).toEqual({ model: 'opus', effort: 'xhigh' });
  expect(newerChoice({ model: 'opus', effort: 'xhigh', savedAt: null }, reply)).toEqual({ model: 'claude-fable-5-2', effort: 'max' });
  expect(newerChoice({ model: 'opus', effort: 'xhigh', savedAt: 500 }, { ...reply, effort: 'turbo' })).toEqual({ model: 'claude-fable-5-2', effort: 'xhigh' });
  expect(newerChoice({ model: 'opus', effort: 'xhigh', savedAt: 500 }, null)).toEqual({ model: 'opus', effort: 'xhigh' });
});

test('a Session with no reply resumes on the Engine defaults', () => {
  const claude = path.join(root, 'claude-defaults');
  fs.mkdirSync(claude, { recursive: true });
  fs.writeFileSync(path.join(claude, 'settings.json'), JSON.stringify({ model: 'opus', effortLevel: 'xhigh' }));
  const file = path.join(root, 'no-reply.jsonl');
  fs.writeFileSync(file, `${JSON.stringify({ type: 'user', message: { role: 'user', content: 'Hi' } })}\n`);
  const session = { ...listed('s6', 'demo', 600), file };
  const newSessions = createNewSessions({ claudeFolder: claude, scratchFolder: 'C:/scratch', sessions: { list: () => [session], get: (sessionId: string) => [session].find((item) => item.sessionId === sessionId) } });
  expect(newSessions.resumeLaunch('s6')).toMatchObject({ model: 'opus', effort: 'xhigh' });
});
