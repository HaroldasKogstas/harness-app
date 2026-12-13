import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { sideHistoryMax } from '@harness/protocol/side-chat';
import { migrations } from './migrations.ts';
import { openSideStore, type SideStore } from './side-store.ts';
import { busyText, noAnswerText, openSideChat, SideRefused, sideRefusal, stoppedText, unknownText, type SidePair } from './side-chat.ts';

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-side-chat-'));
  store = openSideStore(path.join(tmp, 'data'), migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const answer = (text: string) => () => Promise.resolve({ response: text, synthetic: false });

test('the thread holds over a new open, sends the answered pairs as history, and Clear starts a new thread but keeps the record', async () => {
  const chat = openSideChat({ db: store.db });
  await chat.ask('s1', 'first?', answer('one'));
  await chat.ask('s1', 'second?', () => Promise.reject(new Error('API Error: overloaded')));
  let seen: readonly SidePair[] = [];
  await chat.ask('s1', 'third?', (history) => {
    seen = history;
    return Promise.resolve({ response: 'three', synthetic: false });
  });
  expect(seen).toEqual([{ question: 'first?', response: 'one' }]);
  const again = openSideChat({ db: store.db });
  expect(again.view('s1').entries.map((entry) => [entry.question, entry.answer, entry.error])).toEqual([
    ['first?', 'one', null],
    ['second?', null, 'The Engine could not answer: API Error: overloaded'],
    ['third?', 'three', null],
  ]);
  expect(again.view('s2').entries).toEqual([]);
  again.clear('s1');
  const cleared = openSideChat({ db: store.db });
  expect(cleared.view('s1')).toEqual({ entries: [], running: null, pick: { model: null, effort: null } });
  expect(cleared.record('s1').entries.map((entry) => entry.question)).toEqual(['first?', 'second?', 'third?']);
  await cleared.ask('s1', 'fourth?', (history) => {
    seen = history;
    return Promise.resolve({ response: 'four', synthetic: false });
  });
  expect(seen).toEqual([]);
  expect(cleared.view('s1').entries.map((entry) => entry.question)).toEqual(['fourth?']);
});

test('the pick holds for the Session, and each answer keeps the model and the effort that answered', async () => {
  const chat = openSideChat({ db: store.db });
  chat.setPick('s1', { model: 'claude-demo-1', effort: 'low' });
  expect(openSideChat({ db: store.db }).pick('s1')).toEqual({ model: 'claude-demo-1', effort: 'low' });
  expect(chat.pick('s2')).toEqual({ model: null, effort: null });
  await chat.ask('s1', 'a?', () => Promise.resolve({ response: 'yes', synthetic: false, model: 'Demo 1' }), { model: 'Other', effort: 'low' });
  await chat.ask('s1', 'b?', answer('no'), { model: 'Session model', effort: 'high' });
  expect(chat.view('s1').entries.map((entry) => [entry.model, entry.effort])).toEqual([
    ['Demo 1', 'low'],
    ['Session model', 'high'],
  ]);
  chat.clear('s1');
  expect(chat.pick('s1')).toEqual({ model: 'claude-demo-1', effort: 'low' });
});

test('the history holds only the last pairs up to the cap', async () => {
  const chat = openSideChat({ db: store.db });
  for (let index = 0; index < sideHistoryMax + 3; index++) await chat.ask('s1', `q${index}`, answer(`a${index}`));
  let seen: readonly SidePair[] = [];
  await chat.ask('s1', 'last?', (history) => {
    seen = history;
    return Promise.resolve(null);
  });
  expect(seen).toHaveLength(sideHistoryMax);
  expect(seen[0]).toEqual({ question: 'q3', response: 'a3' });
  expect(chat.view('s1').entries.at(-1)?.error).toBe(noAnswerText);
});

test('one question runs at a time for each Session, and Stop ends it with a row', async () => {
  const chat = openSideChat({ db: store.db });
  const views: Array<string | null> = [];
  chat.subscribe((_sessionId, view) => views.push(view.running?.question ?? null));
  const asked = chat.ask('s1', 'slow?', (_history, signal) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))));
  let second = 0;
  await chat.ask('s1', 'other?', () => {
    second++;
    return Promise.resolve(null);
  });
  await chat.ask('s2', 'elsewhere?', answer('fine'));
  expect(second).toBe(0);
  expect(chat.view('s1').running?.question).toBe('slow?');
  chat.stop('s1');
  await asked;
  expect(chat.view('s1')).toMatchObject({ running: null, entries: [{ question: 'slow?', answer: null, error: stoppedText }] });
  expect(views[0]).toBe('slow?');
});

test('an error of the Engine shows in plain words, and a refusal shows as it is', async () => {
  const chat = openSideChat({ db: store.db });
  await chat.ask('s1', 'a?', () => Promise.reject(Object.assign(new Error('side question failed'), { errorCode: 'side_question_busy' })));
  await chat.ask('s1', 'b?', () => Promise.reject(new SideRefused('No Side chat: a CLI has this Session open.')));
  await chat.ask('s1', 'c?', () => Promise.resolve({ response: '(No answer available for this side question.)', synthetic: true }));
  expect(chat.view('s1').entries.map((entry) => entry.error)).toEqual([busyText, 'No Side chat: a CLI has this Session open.', noAnswerText]);
});

test('Clear while a question runs stops it, keeps it in the record, and drops the late answer', async () => {
  const chat = openSideChat({ db: store.db });
  let finish: (value: { response: string; synthetic: boolean }) => void = () => {};
  const asked = chat.ask('s1', 'q?', () => new Promise((resolve) => (finish = resolve)));
  chat.clear('s1');
  finish({ response: 'late', synthetic: false });
  await asked;
  expect(chat.view('s1')).toEqual({ entries: [], running: null, pick: { model: null, effort: null } });
  expect(chat.record('s1').entries.map((entry) => [entry.question, entry.answer, entry.error])).toEqual([['q?', null, stoppedText]]);
});

test('a Session whose Engine ended and that the list does not hold yet has a Side chat when its transcript exists, and the guard refusals stay', () => {
  expect(sideRefusal({ on: true }, { engine: false, listed: false, transcript: () => true })).toBeNull();
  expect(sideRefusal({ on: true }, { engine: false, listed: false, transcript: () => false })).toBe(unknownText);
  expect(sideRefusal({ on: false, reason: 'A CLI has this Session open' }, { engine: true, listed: true, transcript: () => true })).toBe('No Side chat: a CLI has this Session open.');
});
