import { expect, test } from 'vitest';
import { createAlertQueue, notifies, soundDecision } from './alerts.ts';
import type { Alert } from './shared.ts';

const alert = (fields: Partial<Alert>): Alert => ({ run: 'r1', seq: 1, id: 1, kind: 'finished', sessionId: 's1', project: 'motor', name: 'Fix the parser', text: 'Done.', at: 0, seen: false, elsewhere: false, unimportant: false, mutedSession: false, quiet: false, late: false, reminder: false, away: false, focused: false, open: false, target: null, ...fields });

test('an event alerts only when you do not see its Session, or when it is open elsewhere; never when Unimportant, quiet, late, muted, or with its sound off, and the decision names the reason', () => {
  const on = (): boolean => true;
  expect(soundDecision(alert({}), on, false)).toBe('queued');
  expect(soundDecision(alert({ seen: true }), on, false)).toBe('seen');
  expect(soundDecision(alert({ seen: true, elsewhere: true }), on, false)).toBe('queued');
  expect(soundDecision(alert({ unimportant: true }), on, false)).toBe('unimportant');
  expect(soundDecision(alert({ mutedSession: true, elsewhere: true }), on, false)).toBe('session-muted');
  expect(notifies(alert({ mutedSession: true, elsewhere: true }), on)).toBe(false);
  expect(soundDecision(alert({ quiet: true }), on, false)).toBe('quiet');
  expect(soundDecision(alert({ late: true }), on, false)).toBe('late');
  expect(soundDecision(alert({ kind: 'error' }), (kind) => kind !== 'error', false)).toBe('off');
  expect(soundDecision(alert({}), on, true)).toBe('muted');
});

test('sounds never overlap, waiting Alerts of one kind play one sound, a set never plays the same file twice in a row, and a file that does not play is skipped', async () => {
  const played: string[] = [];
  let release: () => void = () => {};
  let hold = true;
  const queue = createAlertQueue({
    files: async (kind) => (kind === 'error' ? ['bad.wav', 'good.wav'] : ['a.wav', 'b.wav']),
    play: async (file) => {
      if (hold) await new Promise<void>((resolve) => (release = resolve));
      played.push(file);
      return file !== 'bad.wav';
    },
    random: () => 0,
  });

  queue.enqueue('finished');
  await Promise.resolve();
  queue.enqueue('finished');
  queue.enqueue('finished');
  queue.enqueue('error');
  hold = false;
  release();
  await queue.idle();
  queue.enqueue('finished');
  await queue.idle();

  expect(played).toEqual(['a.wav', 'b.wav', 'bad.wav', 'good.wav', 'a.wav']);
});

test('a Windows notification shows for an Alert only when no Harness window is focused or you are Away, and it ignores the sound switch', () => {
  const on = (): boolean => true;
  expect(notifies(alert({}), on)).toBe(true);
  expect(notifies(alert({ focused: true }), on)).toBe(false);
  expect(notifies(alert({ focused: true, away: true }), on)).toBe(true);
  expect(notifies(alert({ seen: true }), on)).toBe(false);
  expect(notifies(alert({ quiet: true }), on)).toBe(false);
  expect(notifies(alert({ kind: 'plan' }), (kind) => kind !== 'plan')).toBe(false);
});
