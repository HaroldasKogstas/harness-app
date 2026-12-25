import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { TranscriptEvent } from '@harness/extension-api';
import type { MarksView } from '@harness/protocol/sessions';
import { openMarks, type Marks } from './marks.ts';
import { migrations } from './migrations.ts';
import { openSideStore, type SideStore } from './side-store.ts';

let tmp: string;
let store: SideStore;
let clock: number;
let lineListeners: Set<(event: TranscriptEvent) => void>;
let marks: Marks;
let fromStart: string[];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-marks-'));
  store = openSideStore(tmp, migrations);
  clock = Date.UTC(2026, 10, 7, 12);
  lineListeners = new Set();
  fromStart = [];
  marks = open();
});

afterEach(() => {
  marks.close();
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

function open(): Marks {
  return openMarks({
    db: store.db,
    now: () => clock,
    mutedFromStart: () => fromStart,
    transcripts: {
      subscribe(listener) {
        lineListeners.add(listener);
        return () => lineListeners.delete(listener);
      },
    },
  });
}

function prompt(sessionId: string, at: number, isSidechain = false): void {
  const event = {
    type: 'lines',
    file: { kind: 'transcript', sessionId, path: `${sessionId}.jsonl` },
    from: 0,
    to: 10,
    lines: [{ uuid: 'p', parent: null, type: 'user', kind: 'prompt', isSidechain, timestamp: new Date(at).toISOString() }],
    customTitles: [],
    aiTitles: [],
    queue: [],
  } as unknown as TranscriptEvent;
  for (const listener of lineListeners) listener(event);
}

test('a mute choice of the user holds over the setting, no choice follows the setting, and the choice that the setting gives is no choice', () => {
  const muted = (): string[] => Object.entries(marks.all().sessions).flatMap(([sessionId, mark]) => (mark.muted === true ? [sessionId] : [])).sort();
  marks.set({ session: 'own' }, 'muted', true);
  marks.set({ session: 'agent-on' }, 'pinned', true);
  expect(muted()).toEqual(['own']);
  fromStart = ['agent', 'agent-on'];
  expect(muted()).toEqual(['agent', 'agent-on', 'own']);
  marks.set({ session: 'agent-on' }, 'muted', false);
  marks.close();
  marks = open();
  expect(muted()).toEqual(['agent', 'own']);
  expect(marks.all().sessions['agent-on']).toEqual({ pinned: true, unimportant: false, archived: false, position: 0 });
  marks.set({ session: 'agent-on' }, 'muted', true);
  marks.set({ session: 'own' }, 'muted', false);
  fromStart = [];
  expect(muted()).toEqual([]);
  expect(marks.guard({ project: 'C:\\work\\demo' }, 'muted')).toEqual({ on: false, reason: 'Only a Session can be muted' });
});

test('new Sessions and Projects have no Marks, and each set Mark shows in the view and survives a new start', () => {
  expect(marks.all()).toEqual({ sessions: {}, projects: {} });
  marks.set({ session: 'a' }, 'pinned', true);
  marks.set({ session: 'b' }, 'archived', true);
  marks.set({ project: 'C:\\work\\demo' }, 'unimportant', true);
  const expected: MarksView = {
    sessions: { a: { pinned: true, unimportant: false, archived: false, position: 0 }, b: { pinned: false, unimportant: false, archived: true } },
    projects: { 'C:\\work\\demo': { pinned: false, unimportant: true } },
  };
  expect(marks.all()).toEqual(expected);
  marks.close();
  marks = open();
  expect(marks.all()).toEqual(expected);

  marks.set({ session: 'a' }, 'pinned', false);
  expect(marks.all().sessions.a).toBeUndefined();
});

test('a Session that you unpin and pin again goes after the other pinned Sessions', () => {
  marks.set({ session: 'a' }, 'pinned', true);
  marks.set({ session: 'b' }, 'pinned', true);
  marks.set({ session: 'a' }, 'pinned', false);
  marks.set({ session: 'a' }, 'pinned', true);

  expect(marks.all().sessions.a?.position).toBe(2);
});

test('pinning makes a Session or a Project important, and Unimportant takes the pin away', () => {
  marks.set({ session: 'a' }, 'unimportant', true);
  marks.set({ session: 'a' }, 'pinned', true);
  expect(marks.all().sessions.a).toEqual({ pinned: true, unimportant: false, archived: false, position: 0 });
  marks.set({ session: 'a' }, 'unimportant', true);
  expect(marks.all().sessions.a).toEqual({ pinned: false, unimportant: true, archived: false });

  marks.set({ project: 'p' }, 'unimportant', true);
  marks.set({ project: 'p' }, 'pinned', true);
  expect(marks.all().projects.p).toEqual({ pinned: true, unimportant: false });
});

test('a Project cannot be archived: the guard says why, and the set does nothing', () => {
  expect(marks.guard({ project: 'p' }, 'archived')).toEqual({ on: false, reason: 'Only a Session can be archived' });
  expect(marks.guard({ session: 'a' }, 'archived')).toEqual({ on: true });
  marks.set({ project: 'p' }, 'archived', true);
  expect(marks.all().projects).toEqual({});
});

test('a new Prompt from anywhere unarchives a Session, but an older Prompt line and a Subagent Prompt do not', () => {
  const views: MarksView[] = [];
  marks.subscribe((view) => views.push(view));
  marks.set({ session: 'a' }, 'archived', true);
  prompt('a', clock - 1000);
  prompt('a', clock + 1000, true);
  expect(marks.all().sessions.a?.archived).toBe(true);

  prompt('a', clock + 1000);
  expect(marks.all().sessions.a).toBeUndefined();
  expect(views.length).toBe(2);
});

test('a new pin goes to the end of the Pinned Module, a drag order gives new places, and an unpinned Session has no place', () => {
  marks.set({ session: 'a' }, 'pinned', true);
  marks.set({ session: 'b' }, 'pinned', true);
  expect([marks.all().sessions.a?.position, marks.all().sessions.b?.position]).toEqual([0, 1]);
  marks.order(['b', 'a']);
  expect([marks.all().sessions.a?.position, marks.all().sessions.b?.position]).toEqual([1, 0]);
  marks.set({ session: 'b' }, 'unimportant', true);
  expect(marks.all().sessions.b).toEqual({ pinned: false, unimportant: true, archived: false });
});
