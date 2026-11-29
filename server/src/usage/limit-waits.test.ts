import { expect, test } from 'vitest';
import { openSessionStates } from '../states/session-states.ts';
import { continueText, openLimitWaits } from './limit-waits.ts';
import type { LimitHit } from './usage-record.ts';

const resetsAt = Date.parse('2026-11-01T15:00:00Z');

function setup(readingResetsAt: number | null = null, recorded: LimitHit[] = [], ours: string[] = []) {
  const hitListeners = new Set<(hit: LimitHit) => void>();
  const sent: Array<[string, unknown]> = [];
  const scheduled: Array<{ run: () => void; at: number; cancelled: boolean }> = [];
  const resets: string[] = [];
  const holds: Array<[string, boolean]> = [];
  const gone = new Set<string>();
  const resumed: string[] = [];
  const states = openSessionStates({
    transcripts: { ready: Promise.resolve(), subscribe: () => () => {} },
    sessions: { ready: Promise.resolve(), list: () => [] },
    registry: { processes: () => [], subscribe: () => () => {} },
  });
  const waits = openLimitWaits({
    hits: {
      onRejected(listener) {
        hitListeners.add(listener);
        return () => hitListeners.delete(listener);
      },
      limitHits: () => recorded,
    },
    readings: { latest: () => (readingResetsAt === null ? [] : [{ limit: 'five_hour', resetsAt: readingResetsAt }]) },
    sessions: { get: (sessionId) => (sessionId.startsWith('harness') && !gone.has(sessionId) ? { send: (parts) => (sent.push([sessionId, parts]), true) } : undefined), hold: (sessionId, held) => void holds.push([sessionId, held]) },
    states,
    schedule(run, at) {
      const job = { run, at, cancelled: false };
      scheduled.push(job);
      return () => (job.cancelled = true);
    },
    onReset: (sessionId) => resets.push(sessionId),
    ours: (sessionId) => ours.includes(sessionId),
    resume: (sessionId) => void resumed.push(sessionId),
  });
  const hit = (sessionId: string, at = resetsAt): void => {
    for (const listener of hitListeners) listener({ sessionId, limit: 'five_hour', resetsAt: at, time: at - 3_600_000 });
  };
  const fire = (): void => {
    for (const job of scheduled.splice(0)) if (!job.cancelled) job.run();
  };
  return { states, waits, hit, fire, sent, scheduled, resets, holds, gone, resumed };
}

test('a Harness Session that a Limit stopped is in a Limit wait with the reset time, which is no error, and at the reset it continues one time', () => {
  const { states, hit, fire, sent, scheduled, resets } = setup();
  states.harness('harness-1').result('limit', resetsAt - 3_600_000);

  hit('harness-1');

  expect(states.state('harness-1')).toMatchObject({ state: 'idle', needs: null, limitWait: resetsAt });
  expect(scheduled.map((job) => job.at)).toEqual([resetsAt]);
  fire();
  fire();
  expect(sent).toEqual([['harness-1', [{ kind: 'text', text: continueText }]]]);
  expect(resets).toEqual(['harness-1']);
  expect(states.state('harness-1').limitWait).toBeUndefined();
});

test('the wait uses the reset time of the newest reading, and a second hit of the same Session replaces the wait, so the Session still continues one time', () => {
  const later = resetsAt + 600_000;
  const { states, hit, fire, sent, scheduled } = setup(later);

  hit('harness-1');
  hit('harness-1');

  expect(states.state('harness-1').limitWait).toBe(later);
  expect(scheduled.filter((job) => !job.cancelled).map((job) => job.at)).toEqual([later]);
  fire();
  expect(sent).toHaveLength(1);
});

test('a CLI or app Session that a Limit stopped does not continue by itself', () => {
  const { states, hit, scheduled, sent } = setup();

  hit('cli-1');

  expect(scheduled).toEqual([]);
  expect(sent).toEqual([]);
  expect(states.state('cli-1').limitWait).toBeUndefined();
});

test('a new Prompt ends the Limit wait, so the reset sends nothing', () => {
  const { states, hit, fire, sent } = setup();
  hit('harness-1');

  states.harness('harness-1').prompt();
  fire();

  expect(states.state('harness-1').limitWait).toBeUndefined();
  expect(sent).toEqual([]);
});

test('a Limit wait holds its Session, so the idle sweep keeps the Engine until the reset', () => {
  const { states, hit, fire, holds } = setup();
  states.harness('harness-1').result('limit', resetsAt - 3_600_000);

  hit('harness-1');
  expect(holds).toEqual([['harness-1', true]]);
  fire();

  expect(holds).toEqual([
    ['harness-1', true],
    ['harness-1', false],
  ]);
});

test('a recorded hit of a Session with an Engine and a reset in the future arms its wait when the waits open again, and a past one does not', () => {
  const now = Date.now();
  const { states, scheduled, waits } = setup(null, [
    { sessionId: 'harness-1', limit: 'five_hour', resetsAt: now - 60_000, time: now - 3_600_000 },
    { sessionId: 'harness-2', limit: 'five_hour', resetsAt: now + 3_600_000, time: now - 60_000 },
    { sessionId: 'cli-1', limit: 'five_hour', resetsAt: now + 3_600_000, time: now - 60_000 },
  ]);

  expect(scheduled.map((job) => job.at)).toEqual([now + 3_600_000]);
  expect(states.state('harness-2').limitWait).toBe(now + 3_600_000);
  waits.resume();
  expect(scheduled.filter((job) => !job.cancelled)).toHaveLength(1);
});

test('a second rejection with the same reset time arms a wait when none is armed, and keeps the wait that is armed', () => {
  const { hit, fire, sent, scheduled } = setup();
  hit('harness-1');
  hit('harness-1');
  expect(scheduled.filter((job) => !job.cancelled)).toHaveLength(1);
  fire();

  hit('harness-1');
  expect(scheduled.filter((job) => !job.cancelled)).toHaveLength(1);
  fire();
  expect(sent).toHaveLength(2);
});

test('a Session whose Engine stopped before the reset, by a stop, a let-go, or a Delete, gets nothing at the reset, and its wait ends', () => {
  const { states, hit, fire, sent, gone, resumed } = setup();
  hit('harness-1');
  gone.add('harness-1');

  fire();

  expect(sent).toEqual([]);
  expect(resumed).toEqual([]);
  expect(states.state('harness-1').limitWait).toBeUndefined();
});

test('a recorded hit of a Harness Session with no Engine, as after a Quit or a Full restart, arms its wait, and at the reset the Session resumes; a CLI Session stays out', () => {
  const now = Date.now();
  const { states, scheduled, fire, sent, resumed, resets } = setup(
    null,
    [
      { sessionId: 'restarted-1', limit: 'five_hour', resetsAt: now + 3_600_000, time: now - 60_000 },
      { sessionId: 'cli-1', limit: 'five_hour', resetsAt: now + 3_600_000, time: now - 60_000 },
    ],
    ['restarted-1'],
  );

  expect(scheduled.map((job) => job.at)).toEqual([now + 3_600_000]);
  expect(states.state('restarted-1').limitWait).toBe(now + 3_600_000);
  expect(states.state('cli-1').limitWait).toBeUndefined();
  fire();

  expect(resumed).toEqual(['restarted-1']);
  expect(sent).toEqual([]);
  expect(resets).toEqual(['restarted-1']);
  expect(states.state('restarted-1').limitWait).toBeUndefined();
});
