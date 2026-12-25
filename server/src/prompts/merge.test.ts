import { expect, test } from 'vitest';
import type { PromptRecord } from '@harness/extension-api';
import { mergePrompts, type PromptSources } from './merge.ts';

const text = (value: string) => [{ kind: 'text' as const, text: value }];

const sources = (fields: Partial<PromptSources> = {}): PromptSources => ({
  texts: [],
  times: [],
  sent: [],
  cli: [],
  kept: [],
  drafts: [],
  stashes: [],
  projects: new Map([
    ['s1', 'C:\\work\\demo'],
    ['s2', 'C:\\work\\demo-game'],
  ]),
  recorded: new Map(),
  newest: () => undefined,
  hidden: () => false,
  tabs: new Map(),
  ...fields,
});

const shown = (records: readonly PromptRecord[]) => records.map(({ key, place, text: value, sessionId, time, first }) => ({ key, place, text: value, sessionId, time, first }));

test('a Prompt of a transcript gets its time from the usage record, and a copy of the same message in a Fork shows once, in the Session that the usage record names', () => {
  const records = mergePrompts(
    sources({
      texts: [
        { session: 's1', uuid: 'u1', text: 'Fix the build' },
        { session: 's2', uuid: 'u1', text: 'Fix the build' },
        { session: 's1', uuid: 'u2', text: 'Run the tests' },
      ],
      times: [
        { uuid: 'u1', sessionId: 's1', time: 100 },
        { uuid: 'u2', sessionId: 's1', time: 200 },
      ],
    }),
  );
  expect(shown(records)).toEqual([
    { key: 'sent:s1:u1', place: 'sent', text: 'Fix the build', sessionId: 's1', time: 100, first: true },
    { key: 'sent:s1:u2', place: 'sent', text: 'Run the tests', sessionId: 's1', time: 200, first: false },
  ]);
  expect(records[0]?.project).toBe('C:\\work\\demo');
});

test('a Prompt that the Harness sent and the transcript also holds shows once, by its ID or by its text in the same Session, and a sent Prompt that no transcript holds gets its own row', () => {
  const records = mergePrompts(
    sources({
      texts: [{ session: 's1', uuid: 'u1', text: 'Fix the build' }],
      sent: [
        { sessionId: 's1', uuid: 'u1', time: 90, parts: text('Fix the build') },
        { sessionId: 's1', uuid: 'other-id', time: 95, parts: text('Fix   the build') },
        { sessionId: 's1', uuid: 'u3', time: 300, parts: text('/compact') },
      ],
    }),
  );
  expect(shown(records)).toEqual([
    { key: 'sent:s1:u1', place: 'sent', text: 'Fix the build', sessionId: 's1', time: 90, first: true },
    { key: 'harness:s1:u3', place: 'sent', text: '/compact', sessionId: 's1', time: 300, first: false },
  ]);
});

test('a Prompt of a deleted Session keeps its Project from the usage record', () => {
  const records = mergePrompts(sources({ sent: [{ sessionId: 'gone', uuid: 'u1', time: 90, parts: text('Fix the build') }], recorded: new Map([['gone', 'C:\\work\\old']]) }));
  expect(records.map(({ sessionId, project }) => ({ sessionId, project }))).toEqual([{ sessionId: 'gone', project: 'C:\\work\\old' }]);
});

test('a CLI Prompt shows when no transcript holds it, takes the Project of history.jsonl for a Session that is gone, and the first Prompt of a Session skips a bare slash command', () => {
  const records = mergePrompts(
    sources({
      texts: [{ session: 's1', uuid: 'u1', text: 'Fix the build' }],
      times: [{ uuid: 'u1', sessionId: 's1', time: 500 }],
      cli: [
        { parts: text('Fix the build'), project: 'C:\\work\\demo', sessionId: 's1', time: 499 },
        { parts: text('/clear'), project: 'C:\\work\\old', sessionId: 'gone', time: 10 },
        { parts: text('Plan the release'), project: 'C:\\work\\old', sessionId: 'gone', time: 20 },
      ],
    }),
  );
  expect(records.map((record) => [record.key, record.sessionId, record.project, record.first])).toEqual([
    ['sent:s1:u1', 's1', 'C:\\work\\demo', true],
    ['cli:1', 'gone', 'C:\\work\\old', false],
    ['cli:2', 'gone', 'C:\\work\\old', true],
  ]);
});

test('the Prompts of an older transcript of a Session count for the newest Session, and a dialog run is left out', () => {
  const records = mergePrompts(
    sources({
      texts: [
        { session: 'older', uuid: 'u1', text: 'Fix the build' },
        { session: 'dialog', uuid: 'u2', text: '/login' },
      ],
      newest: (id) => (id === 'older' ? 's2' : undefined),
      hidden: (id) => id === 'dialog',
    }),
  );
  expect(records.map((record) => [record.sessionId, record.project])).toEqual([['s2', 'C:\\work\\demo-game']]);
});

test('each Draft says where it lives, a Draft with the text of a sent Prompt or of a better place shows once, it keeps the newest time, and an unsent record with an owner keeps one key for that owner', () => {
  const records = mergePrompts(
    sources({
      texts: [{ session: 's1', uuid: 'u1', text: 'Fix the build' }],
      tabs: new Map([
        ['t1', { open: true, folder: 'C:\\work\\demo', closedAt: null }],
        ['t2', { open: false, folder: 'C:\\work\\demo-game', closedAt: 700 }],
      ]),
      drafts: [
        { owner: 'tab:t1', parts: text('Write the notes'), savedAt: null },
        { owner: 'tab:t2', parts: text('Draw the map'), savedAt: null },
        { owner: 'tab:t9', parts: text('Lost words'), savedAt: 650 },
        { owner: 's2', parts: text('Check the logs'), savedAt: 800 },
        { owner: 's1', parts: text('Fix the build'), savedAt: 900 },
      ],
      stashes: [{ owner: 's1', parts: text('Set aside') }],
      kept: [
        { id: 'k1', owner: null, project: 'C:\\work\\demo', sessionId: null, time: 600, parts: text('Write  the notes') },
        { id: 'k2', owner: null, project: 'C:\\work\\demo', sessionId: null, time: 610, parts: text('Older idea') },
        { id: 'k3', owner: 'tab:t9', project: 'C:\\work\\demo', sessionId: null, time: 640, parts: text('Lost words') },
        { id: 'k4', owner: 'stash:tab:t1', project: 'C:\\work\\demo', sessionId: null, time: 620, parts: text('Stashed words') },
      ],
    }),
  );
  expect(shown(records.filter((record) => record.place !== 'sent'))).toEqual([
    { key: 'draft:tab:t1', place: 'tab', text: 'Write the notes', sessionId: null, time: 600, first: false },
    { key: 'draft:tab:t2', place: 'closed-tab', text: 'Draw the map', sessionId: null, time: 700, first: false },
    { key: 'draft:tab:t9', place: 'closed-tab', text: 'Lost words', sessionId: null, time: 650, first: false },
    { key: 'draft:s2', place: 'session', text: 'Check the logs', sessionId: 's2', time: 800, first: false },
    { key: 'stash:s1', place: 'stash', text: 'Set aside', sessionId: 's1', time: null, first: false },
    { key: 'kept:k2', place: 'kept', text: 'Older idea', sessionId: null, time: 610, first: false },
    { key: 'kept:stash:tab:t1', place: 'kept', text: 'Stashed words', sessionId: null, time: 620, first: false },
  ]);
  expect(records.find((record) => record.key === 'draft:tab:t1')?.project).toBe('C:\\work\\demo');
  expect(records.find((record) => record.key === 'draft:tab:t9')?.project).toBeNull();
});

test('a Draft hides only when a Prompt with the same trimmed text was sent at or after the time of the Draft', () => {
  const records = mergePrompts(
    sources({
      texts: [{ session: 's1', uuid: 'u1', text: 'Fix the build' }],
      times: [{ uuid: 'u1', sessionId: 's1', time: 500 }],
      kept: [
        { id: 'k1', owner: null, project: 'C:\\work\\demo', sessionId: null, time: 400, parts: text('Fix the build ') },
        { id: 'k2', owner: null, project: 'C:\\work\\demo', sessionId: null, time: 500, parts: text('Fix the build') },
      ],
      drafts: [{ owner: 'tab:t1', parts: text('Fix the build'), savedAt: 600 }],
    }),
  );
  expect(shown(records.filter((record) => record.place !== 'sent'))).toEqual([{ key: 'draft:tab:t1', place: 'closed-tab', text: 'Fix the build', sessionId: null, time: 600, first: false }]);
});

test('a Prompt of a transcript drops the system reminders that came with it, a message of only a reminder shows no row, and a Draft of the same text counts as sent', () => {
  const records = mergePrompts(
    sources({
      texts: [
        { session: 's1', uuid: 'u1', text: '<system-reminder>\nLinked sessions now: none.\n</system-reminder>' },
        { session: 's1', uuid: 'u2', text: '<system-reminder>\nLinked sessions now: none.\n</system-reminder>\nFix the build\nand run the tests' },
      ],
      times: [
        { uuid: 'u1', sessionId: 's1', time: 100 },
        { uuid: 'u2', sessionId: 's1', time: 200 },
      ],
      kept: [{ id: 'k1', owner: null, project: 'C:\\work\\demo', sessionId: 's1', time: 150, parts: text('Fix the build\nand run the tests') }],
    }),
  );
  expect(shown(records)).toEqual([{ key: 'sent:s1:u2', place: 'sent', text: 'Fix the build\nand run the tests', sessionId: 's1', time: 200, first: true }]);
});
