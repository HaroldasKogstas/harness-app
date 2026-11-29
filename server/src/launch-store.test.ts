import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { ListedSession } from '@harness/protocol/sessions';
import { openLaunchStore, sessionLaunch } from './launch-store.ts';
import { migrations } from './migrations.ts';
import { createNewSessions } from './new-sessions.ts';
import { openSideStore, type SideStore } from './side-store.ts';

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-launch-store-'));
  store = openSideStore(path.join(tmp, 'data'), migrations, () => {});
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const replyAt = Date.parse('2026-11-10T12:00:00.000Z');

function setup(): { launch(sessionId: string): ReturnType<typeof sessionLaunch>; save(at: number): void } {
  const file = path.join(tmp, 's1.jsonl');
  fs.writeFileSync(file, `${JSON.stringify({ type: 'assistant', isSidechain: false, uuid: 'r1', timestamp: new Date(replyAt).toISOString(), effort: 'max', message: { id: 'msg_r1', role: 'assistant', model: 'claude-fable-5-2', content: [] } })}\n`);
  const listed = { sessionId: 's1', file, name: null, project: { path: tmp, name: 'demo', folderGone: false }, folder: tmp, worktree: null, origin: 'harness', device: null, created: null, lastActivity: 1, length: 1, link: null } as ListedSession;
  const newSessions = createNewSessions({ claudeFolder: path.join(tmp, 'claude'), scratchFolder: tmp, sessions: { list: () => [listed], get: (sessionId) => (sessionId === 's1' ? listed : undefined) } });
  const options = { cwd: tmp, model: 'opus', effort: 'xhigh' as const, permissionMode: 'plan' as const, additionalDirectories: ['D:/extra'], title: 'Made-up', fastMode: true };
  return {
    launch: (sessionId) => sessionLaunch(openLaunchStore(store.db), newSessions, sessionId),
    save: (at) => openLaunchStore(store.db, () => at).save('s1', options),
  };
}

test('a stored launch older than the last reply resumes on the model and the effort of that reply, and keeps its other fields', () => {
  const { launch, save } = setup();
  save(replyAt - 1000);
  expect(launch('s1')).toEqual({ cwd: tmp, model: 'claude-fable-5-2', effort: 'max', permissionMode: 'plan', additionalDirectories: ['D:/extra'], title: 'Made-up', fastMode: true });
});

test('a stored launch newer than the last reply keeps its own model and effort', () => {
  const { launch, save } = setup();
  save(replyAt + 1000);
  expect(launch('s1')).toMatchObject({ model: 'opus', effort: 'xhigh', permissionMode: 'plan' });
});

test('a stored row from before the time column counts as older than any reply', () => {
  const { launch, save } = setup();
  save(replyAt + 1000);
  store.db.prepare('UPDATE session_launch SET saved_at = NULL').run();
  expect(launch('s1')).toMatchObject({ model: 'claude-fable-5-2', effort: 'max', permissionMode: 'plan' });
});
