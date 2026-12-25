import { expect, test } from 'vitest';
import type { ListedSession } from '@harness/protocol/sessions';
import { peerKey } from './devices/sidebar.ts';
import { startersOf } from './startedBy.ts';

const names: Record<string, string> = { desk: 'desk-pc', laptop: 'travel-laptop' };
const place = { self: 'laptop', nameOf: (device: string) => names[device] ?? null, viewer: null };
const listed = (sessionId: string, name: string | null, fields: Partial<ListedSession> = {}): ListedSession => ({ sessionId, file: '', name, project: null, folder: null, worktree: null, origin: 'harness', device: null, created: 0, lastActivity: 0, length: 1, link: null, ...fields });
const on = (...sessions: ListedSession[]): Map<string, ListedSession> => new Map(sessions.map((session) => [session.sessionId, session]));
const far = peerKey('desk', 'far');

test('the line names the Session of the agent, and its PC only when that is another PC than the PC of the Session', () => {
  const starters = startersOf(
    on(
      listed('lead', 'Fix the build'),
      listed('near', 'Test it', { startedBy: { sessionId: 'lead' } }),
      listed(far, 'Test it there', { startedBy: { sessionId: 'lead', device: 'laptop', name: 'Old name' } }),
      listed(peerKey('desk', 'there'), 'Lead there'),
      listed(peerKey('desk', 'both-there'), 'Child', { link: { kind: 'child', parent: peerKey('desk', 'there') } }),
      listed('fork', 'My Fork', { link: { kind: 'fork', source: 'near', forkPoint: null } }),
    ),
    place,
  );
  expect([...starters].map(([id, starter]) => [id, starter.opens, starter.text])).toEqual([
    ['near', 'lead', 'Started by the agent of “Fix the build”'],
    [far, 'lead', 'Started by the agent of “Fix the build” on travel-laptop'],
    [peerKey('desk', 'both-there'), peerKey('desk', 'there'), 'Started by the agent of “Lead there”'],
  ]);
});

test('with no Session of the agent in the lists, the line uses the name from the start, and a frame can open the Session of its viewer', () => {
  const session = listed('far', 'Test it', { startedBy: { sessionId: 'lead', device: 'laptop', name: 'Fix the build' } });
  expect(startersOf(on(session), { ...place, self: 'desk' }).get('far')).toMatchObject({ opens: null, text: 'Started by the agent of “Fix the build” on travel-laptop' });
  expect(startersOf(on(session), { ...place, self: 'desk', viewer: 'laptop' }).get('far')).toMatchObject({ opens: 'lead' });
  expect(startersOf(on(listed('old', null, { startedBy: { sessionId: 'gone' } })), place).get('old')).toEqual({ opens: null, who: 'an agent', text: 'Started by an agent' });
});

test('an old row names no PC, so the Session of the agent is found on each PC', () => {
  const starters = startersOf(on(listed(far, 'Test it', { startedBy: { sessionId: 'lead' } }), listed('lead', 'Fix the build')), place);
  expect(starters.get(far)).toMatchObject({ opens: 'lead', text: 'Started by the agent of “Fix the build” on travel-laptop' });
});
