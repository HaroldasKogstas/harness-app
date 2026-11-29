import { expect, test } from 'vitest';
import type { PipeMessage } from '@harness/protocol/pipe';
import { createCrashNotices } from './crash-notices.ts';

test('a Session host that is gone is told to the new Session host once it answers, and a UI page that is gone is told at once', () => {
  const sent: PipeMessage[] = [];
  const notices = createCrashNotices((message) => sent.push(message));

  notices.hostBack();
  expect(sent).toEqual([]);
  notices.hostGone();
  expect(sent).toEqual([]);
  notices.hostBack();
  notices.hostBack();
  notices.uiGone('crashed');

  expect(sent).toEqual([
    { __host: 'part-crashed', part: 'Session host', detail: 'The Session host ended, and the window shell started a new one.' },
    { __host: 'part-crashed', part: 'UI page', detail: 'The UI page ended (crashed), and the window shell reloaded it.' },
  ]);
});
