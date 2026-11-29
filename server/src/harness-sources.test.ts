import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { appendApply } from '@harness/protocol/builds';
import { writeUpdate } from '@harness/protocol/update';
import { createHarnessEvents } from './harness-events.ts';
import { watchHarnessSources } from './harness-sources.ts';

let tmp: string;

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('a crash before this start, each failed apply, each update result, and each new bad settings.json edit make one Harness event; a crash and a format change point at the logs', () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-sources-'));
  fs.mkdirSync(path.join(tmp, 'builds'));
  appendApply(tmp, { build: 3, ok: true, running: 3, parts: ['ui'], error: null, log: '', time: '2026-11-08T08:00:00.000Z' });
  appendApply(tmp, { build: 4, ok: false, running: 3, parts: ['ui'], error: 'The UI did not load.', log: '', time: '2026-11-08T09:00:00.000Z' });
  writeUpdate(tmp, { available: false, running: false, checkedAt: null, last: { ok: true, text: 'Updated to build 3.', time: '2026-11-08T08:30:00.000Z' } });
  const events = createHarnessEvents(undefined, 'C:/data/logs');
  let notice: string | null = null;
  let noticeAt: number | null = null;
  const settingsListeners = new Set<() => void>();
  let buildsChanged = (): void => {};
  const stop = watchHarnessSources({
    emit: events.emit,
    dataDir: tmp,
    settings: { notice: () => notice, noticeAt: () => noticeAt, subscribe: (listener) => (settingsListeners.add(listener), () => settingsListeners.delete(listener)) },
    watchBuilds: (_dataDir, onChange) => ((buildsChanged = onChange), () => {}),
    crash: 'The engine server ended with code 1.',
  });

  notice = 'settings.json has an error, so the Harness keeps the last good settings.';
  for (const listener of settingsListeners) listener();
  for (const listener of settingsListeners) listener();
  noticeAt = Date.parse('2026-11-08T09:30:00.000Z');
  for (const listener of settingsListeners) listener();
  for (const listener of settingsListeners) listener();
  appendApply(tmp, { build: 5, ok: false, running: 3, parts: ['server'], error: null, log: '', time: '2026-11-08T10:00:00.000Z' });
  buildsChanged();
  writeUpdate(tmp, { available: true, running: false, checkedAt: null, last: { ok: false, text: 'npm install failed:\nnpm ERR! made up', time: '2026-11-08T10:30:00.000Z' } });
  buildsChanged();
  events.emit({ kind: 'format-changed', format: 'registry', detail: 'A field is new.' });
  stop();

  expect(events.list().map(({ at: _at, ...event }) => event)).toEqual([
    { kind: 'crashed', part: 'engine server', detail: 'The engine server ended with code 1.', place: 'C:/data/logs' },
    { kind: 'rolled-back', build: 4, detail: 'The UI did not load.' },
    { kind: 'updated', ok: true, detail: 'Updated to build 3.' },
    { kind: 'settings', detail: 'settings.json has an error, so the Harness keeps the last good settings.' },
    { kind: 'settings', detail: 'settings.json has an error, so the Harness keeps the last good settings.' },
    { kind: 'rolled-back', build: 5, detail: 'The build failed.' },
    { kind: 'updated', ok: false, detail: 'npm install failed:\nnpm ERR! made up' },
    { kind: 'format-changed', format: 'registry', detail: 'A field is new.', place: 'C:/data/logs' },
  ]);
  expect(events.list()[1]?.at).toBe(Date.parse('2026-11-08T09:00:00.000Z'));
  expect(events.list()[2]?.at).toBe(Date.parse('2026-11-08T08:30:00.000Z'));
  expect(events.list()[4]?.at).toBe(Date.parse('2026-11-08T09:30:00.000Z'));
});
