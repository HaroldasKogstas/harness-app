import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, test } from 'vitest';
import type { CompactWindow } from '@harness/protocol/compact';
import { openCompactWindows, startedCompact } from './compact-windows.ts';
import { migrations } from './migrations.ts';
import { openSideStore } from './side-store.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-compact-'));
const store = openSideStore(path.join(tmp, 'data'), migrations, () => {});

afterAll(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('a running Engine that started with another window than the Session wants starts again when idle, an Engine that Remote Control holds stays with the window pending, a change back takes the mark away, and the point of an Engine stays until it stops', () => {
  let global: CompactWindow = 'auto';
  const starts = new Map<string, CompactWindow>([['s1', 'auto'], ['s2', 'auto'], ['rc', 'auto']]);
  const retired = new Set<string>();
  const forgotten: string[] = [];
  const points = new Set(['s1', 's2', 'rc', 'idle']);
  const windows = openCompactWindows({
    db: store.db,
    context: {
      reported: (sessionId) => (points.has(sessionId) ? { window: 1_000_000, point: 367_000 } : null),
      forget(which) {
        for (const sessionId of [...points]) {
          if (!which(sessionId)) continue;
          points.delete(sessionId);
          forgotten.push(sessionId);
        }
      },
      subscribe: () => () => {},
    },
    global: () => global,
    engine: (sessionId) => (starts.has(sessionId) ? { compactStart: () => starts.get(sessionId) ?? null } : undefined),
    running: () => [...starts.keys()],
    held: (sessionId) => sessionId === 'rc',
    retire: (sessionId) => void retired.add(sessionId),
    unretire: (sessionId) => void retired.delete(sessionId),
  });

  windows.set('s1', 1_000_000);
  expect([...retired]).toEqual(['s1']);
  expect(windows.view('s1')).toEqual({ own: 1_000_000, point: 367_000, window: 1_000_000, engine: 'auto', held: false });
  windows.set('s1', null);
  expect([...retired]).toEqual([]);
  expect(windows.view('s1')).toMatchObject({ own: null, point: 367_000, engine: 'auto' });

  windows.set('rc', 1_000_000);
  expect([...retired]).toEqual([]);
  expect(windows.view('rc')).toMatchObject({ engine: 'auto', held: true });
  windows.set('idle', 400_000);
  expect(forgotten).toEqual(['idle']);
  expect(windows.view('idle')).toEqual({ own: 400_000, point: null, window: null, engine: null, held: false });

  global = 1_000_000;
  windows.globalChanged();
  expect([...retired].sort()).toEqual(['s1', 's2']);
  expect(forgotten).toEqual(['idle']);

  starts.delete('s1');
  windows.settle('s1');
  expect(forgotten).toEqual(['idle', 's1']);
  expect(windows.view('s1')).toEqual({ own: null, point: null, window: null, engine: null, held: false });
  expect(windows.of('s1')).toBe(1_000_000);
});

test('the window of an Engine comes from the flag settings of its start command, and a command with none started on auto', () => {
  expect(startedCompact(['claude.exe', '--resume', 's1', '--settings', '{"autoCompactWindow":150000}'])).toBe(150_000);
  expect(startedCompact(['claude.exe', '--settings={"autoCompactWindow":"auto"}'])).toBe('auto');
  expect(startedCompact(['claude.exe', '--settings', '{"autoCompactWindow":50000}'])).toBe('auto');
  expect(startedCompact(['claude.exe', '--settings', 'C:\\work\\demo\\settings.json'])).toBe('auto');
  expect(startedCompact(['claude.exe', '--resume', 's1'])).toBe('auto');
});
