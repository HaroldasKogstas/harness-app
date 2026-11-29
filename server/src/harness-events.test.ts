import { expect, test, vi } from 'vitest';
import type { HarnessEvent } from '@harness/extension-api';
import { createHarnessEvents } from './harness-events.ts';

test('a Harness event gets its time, joins the list, reaches each listener, and goes into the log', () => {
  vi.useFakeTimers({ now: new Date('2026-11-01T12:00:00Z') });
  const log = vi.fn();
  const events = createHarnessEvents(log);
  const heard: HarnessEvent[] = [];
  const stop = events.subscribe((event) => heard.push(event));

  events.emit({ kind: 'format-changed', format: 'registry', detail: 'The format changed.' });
  stop();
  events.emit({ kind: 'format-changed', format: 'registry', detail: 'Again.' });
  vi.useRealTimers();

  const first = { kind: 'format-changed', format: 'registry', detail: 'The format changed.', at: Date.parse('2026-11-01T12:00:00Z') };
  expect(heard).toEqual([first]);
  expect(events.list()).toEqual([first, { ...first, detail: 'Again.' }]);
  expect(log).toHaveBeenCalledWith('harness-event', first);
});
