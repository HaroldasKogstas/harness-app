import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { ListedSession } from '@harness/protocol/sessions';
import { keepWarmPing } from '@harness/protocol/keep-warm';
import { agentTools, cappedMode, findSessions, openToolSessions, startRefusal, toolSessionLimit, type AgentToolDeps } from './agent-tools.ts';
import { migrations } from './migrations.ts';
import { openSideStore } from './side-store.ts';

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-agent-tools-'));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('the permission mode of a new Session is never wider than the mode of the calling Session', () => {
  expect(cappedMode('default', 'bypassPermissions')).toBe('default');
  expect(cappedMode('acceptEdits', 'auto')).toBe('acceptEdits');
  expect(cappedMode('plan', 'default')).toBe('plan');
  expect(cappedMode('dontAsk', 'acceptEdits')).toBe('dontAsk');
  expect(cappedMode('bypassPermissions', 'acceptEdits')).toBe('acceptEdits');
  expect(cappedMode('auto', 'plan')).toBe('plan');
  expect(cappedMode(null, 'bypassPermissions')).toBe('default');
  expect(cappedMode('acceptEdits', null)).toBe('default');
  expect(cappedMode('made-up', 'auto')).toBe('default');
});

test('a Session that a tool started cannot start a Session, and the mark holds after the side store opens again', () => {
  const dir = path.join(tmp, 'data');
  const first = openSideStore(dir, migrations);
  openToolSessions(first.db).mark('child', 'parent');
  first.close();
  const again = openSideStore(dir, migrations);
  const sessions = openToolSessions(again.db);
  expect(sessions.fromTool('child')).toBe(true);
  expect(sessions.fromTool('parent')).toBe(false);
  expect(sessions.all()).toEqual(['child']);
  again.close();
  expect(startRefusal({ fromTool: true, working: 0 })).toContain('cannot start a Session');
  expect(startRefusal({ fromTool: false, working: 0 })).toBeNull();
});

test(`at most ${toolSessionLimit} Sessions that a tool started work at one time, and one more gets a refusal that names the limit`, () => {
  expect(startRefusal({ fromTool: false, working: toolSessionLimit - 1 })).toBeNull();
  const refusal = startRefusal({ fromTool: false, working: toolSessionLimit });
  expect(refusal).toContain(`the limit is ${toolSessionLimit} at one time`);
});

const line = (row: Record<string, unknown>): string => JSON.stringify(row);

function listed(sessionId: string, file: string, lastActivity: number): ListedSession {
  return { sessionId, file, name: `Session ${sessionId}`, project: { name: 'demo-game', path: 'C:\\work\\demo' }, folder: 'C:\\work\\demo', worktree: null, origin: 'harness', device: null, created: null, lastActivity, length: 1, link: null } as ListedSession;
}

test('find_sessions gives each hit with the time, Project, Session ID, name, role, uuid, and the text near the match, the best Session first and the newest hit first in it, and the messages of one Session in order', async () => {
  const older = path.join(tmp, 'a.jsonl');
  const newer = path.join(tmp, 'b.jsonl');
  fs.writeFileSync(
    older,
    [
      line({ type: 'user', uuid: 'u1', timestamp: '2026-11-10T10:00:00.000Z', message: { role: 'user', content: 'Fix the build of the purple lighthouse' } }),
      line({ type: 'assistant', uuid: 'a1', timestamp: '2026-11-10T10:01:00.000Z', message: { role: 'assistant', content: [{ type: 'text', text: 'The build of the lighthouse works now.' }] } }),
      line({ type: 'user', uuid: 'm1', isMeta: true, timestamp: '2026-11-10T10:02:00.000Z', message: { role: 'user', content: 'purple lighthouse build' } }),
    ].join('\n'),
  );
  fs.writeFileSync(newer, line({ type: 'user', uuid: 'u2', timestamp: '2026-11-12T09:00:00.000Z', message: { role: 'user', content: [{ type: 'text', text: 'Is the BUILD of the lighthouse green?' }] } }));
  const sessions = new Map([
    ['s1', listed('s1', older, Date.parse('2026-11-10T10:01:00.000Z'))],
    ['s2', listed('s2', newer, Date.parse('2026-11-12T09:00:00.000Z'))],
  ]);
  const deps = { search: async () => [{ session: 's2' }, { session: 's1' }], sessions, building: () => null };

  const both = await findSessions({ query: 'build lighthouse' }, deps);
  const rows = both.split('\n').filter((row) => row.startsWith('  '));
  expect(both.split('\n')[0]).toBe('3 hits');
  expect(rows).toEqual(['  user u2: Is the BUILD of the lighthouse green?', '  assistant a1: The build of the lighthouse works now.', '  user u1: Fix the build of the purple lighthouse']);
  expect(both).toContain('  demo-game  s2  "Session s2"');

  const users = await findSessions({ query: 'build -purple', role: 'user', limit: 1 }, deps);
  expect(users.split('\n')[0]).toBe('1 hits');
  expect(users).toContain('user u2:');

  const inOrder = await findSessions({ sessionId: 's1' }, deps);
  expect(inOrder.split('\n').filter((row) => row.startsWith('  '))).toEqual(['  user u1: Fix the build of the purple lighthouse', '  assistant a1: The build of the lighthouse works now.']);
  expect(await findSessions({}, deps)).toContain('Give a query');
});

test('find_sessions skips a Keep warm ping and its reply, and keeps the next Prompt', async () => {
  const file = path.join(tmp, 'p.jsonl');
  fs.writeFileSync(
    file,
    [
      line({ type: 'user', uuid: 'u1', parentUuid: null, timestamp: '2026-11-10T10:00:00.000Z', message: { role: 'user', content: 'Fix the build' } }),
      line({ type: 'user', uuid: 'p1', parentUuid: 'u1', timestamp: '2026-11-10T11:00:00.000Z', message: { role: 'user', content: keepWarmPing } }),
      line({ type: 'assistant', uuid: 'p2', parentUuid: 'p1', timestamp: '2026-11-10T11:00:01.000Z', message: { role: 'assistant', content: [{ type: 'thinking', thinking: 'short' }] } }),
      line({ type: 'assistant', uuid: 'p3', parentUuid: 'p2', timestamp: '2026-11-10T11:00:02.000Z', message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } }),
      line({ type: 'user', uuid: 'u2', parentUuid: 'p3', timestamp: '2026-11-10T12:00:00.000Z', message: { role: 'user', content: 'Is it ok now?' } }),
    ].join('\n'),
  );
  const deps = { search: async () => [{ session: 's1' }], sessions: new Map([['s1', listed('s1', file, 0)]]), building: () => null };
  const rows = (await findSessions({ sessionId: 's1' }, deps)).split('\n').filter((row) => row.startsWith('  '));
  expect(rows).toEqual(['  user u1: Fix the build', '  user u2: Is it ok now?']);
});

test('keep_warm, keep_going, and move_session act on the calling Session by default, and a refusal text is the answer', async () => {
  const calls: unknown[] = [];
  const nothing = async () => ({ text: '', error: false });
  const deps: AgentToolDeps = {
    reach: { devices: () => '', find: nothing, read: nothing, send: nothing, start: nothing, runAsAdmin: async () => null, there: () => null, deviceOf: () => null },
    keepWarm: async (input) => (calls.push(input), { ok: true, text: 'warm' }),
    keepGoing: async (input) => (calls.push(input), { ok: false, text: 'No Session has the ID x.' }),
    admin: { run: async () => '', ask: async () => '', folderOf: () => 'C:\\work\\demo', away: async () => null },
    move: (sessionId, target) => (calls.push({ sessionId, target }), target === 'nowhere' ? { error: 'No Project has the name nowhere.' } : { folder: 'C:\work\demo', name: 'demo-game' }),
    budget: () => '',
  };
  const tools = new Map(agentTools(deps, 'caller').map((item) => [item.name, item]));
  const answer = async (name: string, input: Record<string, unknown>): Promise<string> => {
    const result = await tools.get(name)?.handler(input as never, {});
    return String((result?.content[0] as { text?: string } | undefined)?.text);
  };

  expect(await answer('keep_warm', {})).toBe('warm');
  expect(await answer('keep_warm', { action: 'off', sessionId: 'other' })).toBe('warm');
  expect(await answer('keep_going', { action: 'on' })).toBe('No Session has the ID x.');
  expect(await answer('move_session', { target: 'demo' })).toBe('This Session moves to demo-game (C:\work\demo) when this Turn ends.');
  expect(await answer('move_session', { target: 'demo', sessionId: 'other' })).toContain('The Session moves to demo-game');
  expect(await answer('move_session', { target: 'nowhere' })).toBe('No Project has the name nowhere.');
  expect(calls).toEqual([
    { action: 'on', sessionId: 'caller' },
    { action: 'off', sessionId: 'other' },
    { action: 'on', session: 'caller' },
    { sessionId: 'caller', target: 'demo' },
    { sessionId: 'other', target: 'demo' },
    { sessionId: 'caller', target: 'nowhere' },
  ]);
});

test('find_sessions finds a message that the user queued while a Turn ran, as a message of the user with the uuid and the time of its attachment line, once', async () => {
  const file = path.join(tmp, 'queued.jsonl');
  const attachment = (uuid: string, source: string, extra: Record<string, unknown>) =>
    line({ parentUuid: 'p1', isSidechain: false, type: 'attachment', uuid, timestamp: '2026-11-20T08:00:00.000Z', rendered: [{ content: 'rendered' }], renderedRole: 'system', userType: 'external', entrypoint: 'sdk-ts', attachment: { type: 'queued_command', prompt: 'Make the bell button mute the sound for good', source_uuid: source, delivery_id: 'd1', commandMode: 'prompt', timestamp: '2026-11-20T08:00:00.000Z', ...extra } });
  fs.writeFileSync(
    file,
    [
      line({ type: 'queue-operation', operation: 'enqueue', timestamp: '2026-11-20T07:59:59.000Z', content: 'Make the bell button mute the sound for good' }),
      attachment('q1', 'sent-1', {}),
      line({ type: 'user', uuid: 'sent-1', timestamp: '2026-11-20T08:00:01.000Z', message: { role: 'user', content: 'Make the bell button mute the sound for good' } }),
      attachment('q2', 'other', { commandMode: 'task-notification', origin: { kind: 'task-notification' } }),
      attachment('q3', 'other', { isMeta: true, origin: { kind: 'human' } }),
      line({ type: 'queue-operation', operation: 'remove', timestamp: '2026-11-20T08:00:00.000Z', content: 'Make the bell button mute the sound for good' }),
    ].join('\n'),
  );
  const session = listed('s3', file, Date.parse('2026-11-20T08:00:00.000Z'));
  const deps = { search: async () => [{ session: 's3' }], sessions: new Map([['s3', session]]), sentPrompts: () => new Set(['sent-1']), building: () => null };
  const found = await findSessions({ query: 'mute "for good"', role: 'user' }, deps);
  expect(found.split('\n')[0]).toBe('1 hits');
  expect(found).toContain('  user q1: Make the bell button mute the sound for good');
  expect((await findSessions({ sessionId: 's3' }, deps)).split('\n')[0]).toBe('1 hits');
});
