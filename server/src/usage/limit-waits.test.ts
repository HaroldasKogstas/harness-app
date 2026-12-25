import { expect, test } from 'vitest';
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { openSessionStates } from '../states/session-states.ts';
import { againMs, continueText, openLimitWaits } from './limit-waits.ts';
import type { LimitHit } from './usage-record.ts';

const resetsAt = Date.parse('2026-11-01T15:00:00Z');

function setup(readingResetsAt: number | null = null, recorded: LimitHit[] = [], ours: string[] = [], replies: Array<[string, number]> = []) {
  const flushed: string[] = [];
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
      repliedAfter: (sessionId, time) => replies.some(([id, at]) => id === sessionId && at > time),
      modelBefore: () => 'claude-fable-5-2',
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
    flush: (sessionId) => (flushed.push(sessionId), false),
    ours: (sessionId) => ours.includes(sessionId),
    resume: (sessionId) => void resumed.push(sessionId),
  });
  const hit = (sessionId: string, at = resetsAt, limit = 'five_hour'): void => {
    for (const listener of hitListeners) listener({ sessionId, limit, resetsAt: at, time: at - 3_600_000 });
  };
  const fire = (): void => {
    for (const job of scheduled.splice(0)) if (!job.cancelled) job.run();
  };
  return { states, waits, hit, fire, sent, scheduled, resets, holds, gone, resumed, flushed };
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

test('a second rejection with the same reset time arms a wait when none is armed, and keeps the wait that is armed; a Session that hits the Limit again right after its reset waits one minute, so it never sends one continue Prompt after the other', () => {
  const { hit, fire, sent, scheduled } = setup();
  hit('harness-1');
  hit('harness-1');
  expect(scheduled.filter((job) => !job.cancelled)).toHaveLength(1);
  fire();

  const before = Date.now();
  hit('harness-1');
  const again = scheduled.filter((job) => !job.cancelled);
  expect(again).toHaveLength(1);
  expect(again[0]?.at).toBeGreaterThanOrEqual(before + againMs);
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

const reply = { type: 'assistant', parent_tool_use_id: null, message: { model: 'claude-opus-5-5' } } as unknown as SDKMessage;

test('a recorded hit of a Session that went on after the hit, as with another model, arms no wait when the waits open again, so its Queue is not held until the reset', () => {
  const now = Date.now();
  const { states, scheduled } = setup(
    null,
    [
      { sessionId: 'harness-1', limit: 'seven_day_fable', resetsAt: now + 3 * 86_400_000, time: now - 3_600_000 },
      { sessionId: 'harness-2', limit: 'seven_day_fable', resetsAt: now + 3 * 86_400_000, time: now - 3_600_000 },
    ],
    [],
    [
      ['harness-1', now - 3_500_000],
      ['harness-2', now - 3_700_000],
    ],
  );

  expect(states.state('harness-1').limitWait).toBeUndefined();
  expect(states.state('harness-2').limitWait).toBe(now + 3 * 86_400_000);
  expect(scheduled).toHaveLength(1);
});

test('a reply of the main thread or a Turn with no Limit error after the hit ends the wait at once, the Queue goes out, an older report of the same hit arms nothing, and a new hit arms the wait again', () => {
  const { states, waits, hit, fire, sent, holds, flushed } = setup();
  hit('harness-1');
  waits.message('harness-1', { ...reply, parent_tool_use_id: 'tool-1' } as SDKMessage);
  waits.message('harness-1', { type: 'assistant', parent_tool_use_id: null, error: 'rate_limit', message: { model: '<synthetic>' } } as unknown as SDKMessage);
  expect(states.state('harness-1').limitWait).toBe(resetsAt);

  waits.message('harness-1', reply);

  expect(states.state('harness-1').limitWait).toBeUndefined();
  expect(holds.at(-1)).toEqual(['harness-1', false]);
  expect(flushed).toEqual(['harness-1']);
  hit('harness-1');
  expect(states.state('harness-1').limitWait).toBeUndefined();
  fire();
  expect(sent).toEqual([]);

  const later = Date.now() + 7_200_000;
  hit('harness-1', later);
  expect(states.state('harness-1').limitWait).toBe(later);
  waits.message('harness-1', { type: 'result', subtype: 'success', is_error: false, num_turns: 1 } as SDKMessage);
  expect(states.state('harness-1').limitWait).toBeUndefined();
});

test('a Subagent that the Limit stopped wakes the main agent: a Turn that the Limit stops again and a Turn with no answer keep the wait with no Alert, and the Session still continues at the reset', () => {
  const { states, waits, hit, fire, sent, flushed } = setup();
  const events: string[] = [];
  states.subscribeEvents((event) => events.push(event.type));
  const harness = states.harness('harness-1');
  const ends = (outcome: 'done' | 'error', result: { is_error: boolean; num_turns: number; api_error_status?: number }): void => {
    waits.message('harness-1', { type: 'result', subtype: 'success', ...result } as SDKMessage);
    harness.result(outcome, resetsAt - 3_000_000);
  };
  hit('harness-1');

  harness.prompt();
  ends('error', { is_error: true, num_turns: 1, api_error_status: 429 });
  expect(states.state('harness-1')).toMatchObject({ state: 'idle', needs: null, limitWait: resetsAt });
  ends('done', { is_error: false, num_turns: 0 });

  expect(states.state('harness-1')).toMatchObject({ state: 'idle', needs: null, limitWait: resetsAt });
  expect(events).toEqual([]);
  expect(flushed).toEqual([]);
  fire();
  expect(sent).toEqual([['harness-1', [{ kind: 'text', text: continueText }]]]);
});

test('another error of a Prompt during a Limit wait is an error, and it ends the wait', () => {
  const { states, waits, hit } = setup();
  hit('harness-1');

  states.harness('harness-1').prompt();
  waits.message('harness-1', { type: 'result', subtype: 'success', is_error: true, num_turns: 1, api_error_status: 401 } as SDKMessage);
  states.harness('harness-1').result('error', resetsAt - 3_000_000);

  expect(states.state('harness-1')).toMatchObject({ state: 'needs-you', needs: { kind: 'error', detail: null } });
  expect(states.state('harness-1').limitWait).toBeUndefined();
});

test('a change to another model during a Limit wait ends the wait with no Prompt and the Queue goes out; a change to the same model keeps it, and a new hit arms it again', () => {
  const { states, waits, hit, flushed } = setup();
  waits.message('harness-1', { ...reply, message: { model: 'claude-fable-5-2' } } as unknown as SDKMessage);
  const later = Date.now() + 7_200_000;
  hit('harness-1', later, 'seven_day_fable');

  waits.model('harness-1', 'claude-fable-5-2[1m]');
  expect(states.state('harness-1').limitWait).toBe(later);

  waits.model('harness-1', 'claude-opus-5-5');
  expect(states.state('harness-1').limitWait).toBeUndefined();
  expect(flushed).toEqual(['harness-1']);

  const again = Date.now() + 9_000_000;
  hit('harness-1', again, 'seven_day_fable');
  expect(states.state('harness-1').limitWait).toBe(again);
});

test('a change to another model keeps the wait of a shared limit, so the Queue stays held', () => {
  const { states, waits, hit, flushed } = setup();
  waits.message('harness-1', { ...reply, message: { model: 'claude-fable-5-2' } } as unknown as SDKMessage);
  const later = Date.now() + 7_200_000;
  hit('harness-1', later, 'seven_day');
  waits.model('harness-1', 'claude-opus-5-5');
  expect(states.state('harness-1').limitWait).toBe(later);

  const again = Date.now() + 9_000_000;
  hit('harness-1', again, 'five_hour');
  waits.model('harness-1', 'claude-sonnet-5');
  expect(states.state('harness-1').limitWait).toBe(again);
  expect(flushed).toEqual([]);
});

test('after a restart, the model of a recorded hit comes from the usage record, so a change to another model still ends the wait', () => {
  const now = Date.now();
  const { states, waits } = setup(null, [{ sessionId: 'harness-1', limit: 'seven_day_fable', resetsAt: now + 3 * 86_400_000, time: now - 3_600_000 }]);
  waits.model('harness-1', 'claude-fable-5-2');
  expect(states.state('harness-1').limitWait).toBe(now + 3 * 86_400_000);

  waits.model('harness-1', 'claude-opus-5-5');
  expect(states.state('harness-1').limitWait).toBeUndefined();
});
