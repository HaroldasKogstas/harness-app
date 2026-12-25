import { expect, test } from 'vitest';
import type { ClientMessage } from '@harness/protocol';
import { draftOf } from '@harness/protocol/draft';
import type { Tab } from '@harness/protocol/tabs';
import { createOutbox, goesAgain, type KeptPrompt } from './outbox.ts';

const urgentMs = 60_000;

const prompt = (id: string): KeptPrompt['message'] => ({ type: 'send-prompt', tab: 't1', id, draft: draftOf('Fix the build') });

const read = (texts: string[]) => texts.map((text) => JSON.parse(text) as Record<string, unknown>);

test('a command stays until the other PC has it, and goes out again with the same mark and in the same order', () => {
  const outbox = createOutbox('page');
  const first = JSON.parse(outbox.pack(prompt('p1'))) as { held: string };
  outbox.pack({ type: 'stop', sessionId: 's1' });
  outbox.pack({ type: 'answer', sessionId: 's1', id: 'a1', answer: { kind: 'allow' } } as never);
  expect(JSON.parse(outbox.pack({ type: 'draft-load', owner: 's1' }))).toEqual({ type: 'draft-load', owner: 's1' });
  outbox.got('page:2');
  expect(read(outbox.repack()).map(({ type, held, again }) => [type, held, again])).toEqual([
    ['send-prompt', first.held, true],
    ['answer', 'page:3', true],
  ]);
  expect([outbox.hasPrompt('p1'), outbox.hasPrompt('p2'), outbox.prompts()]).toEqual([true, false, 1]);
  outbox.got(first.held);
  outbox.got('page:3');
  expect([outbox.repack(), outbox.prompts()]).toEqual([[], 0]);
});

test('after a long break only the Prompts go out: an old Stop would stop a later Turn', () => {
  let now = 0;
  const outbox = createOutbox('page', () => now);
  outbox.pack(prompt('p1'));
  outbox.pack({ type: 'stop', sessionId: 's1' });
  now = urgentMs;
  expect(read(outbox.repack()).map(({ type }) => type)).toEqual(['send-prompt', 'stop']);
  now = urgentMs + 1;
  expect(read(outbox.repack()).map(({ type }) => type)).toEqual(['send-prompt']);
});

test('a tap whose view the phone still waits for goes out again after each break, and an old tap that nobody waits for does not', () => {
  let now = 0;
  const outbox = createOutbox('page', () => now);
  outbox.pack({ type: 'open-session', sessionId: 's1' });
  outbox.pack({ type: 'tab-page', page: { id: 'inbox.main', state: null } });
  outbox.pack({ type: 'open-session', sessionId: 's2' });
  now = 60_000;
  expect(read(outbox.repack(true)).map(({ type, sessionId, again }) => [type, sessionId, again])).toEqual([['open-session', 's2', true]]);
  expect(outbox.repack(false)).toEqual([]);
});

test('the letters of a Terminal go out again in their order, and never without the start of their line', () => {
  let now = 0;
  const outbox = createOutbox('page', () => now);
  const letters = (id: string, data: string): string => outbox.pack({ type: 'terminal-input', id, data });
  letters('t1', 'np');
  now = 100;
  letters('t1', 'm test\r');
  letters('t2', 'dir\r');
  expect(read(outbox.repack()).map(({ id, data }) => [id, data])).toEqual([['t1', 'np'], ['t1', 'm test\r'], ['t2', 'dir\r']]);
  now = urgentMs + 50;
  expect(read(outbox.repack()).map(({ id, data }) => [id, data])).toEqual([['t2', 'dir\r']]);
});

test('a question stays until its answer comes, and after five minutes the page gets it back to say that no answer came', () => {
  let now = 0;
  const outbox = createOutbox('page', () => now);
  const call = (id: number): ClientMessage => ({ type: 'ext-call', call: id, extension: 'git', action: 'push', input: {} });
  outbox.pack(call(1));
  outbox.pack(call(2));
  outbox.got('page:1');
  outbox.receive({ type: 'ext-result', call: 2, output: null });
  expect(read(outbox.repack()).map(({ call: id }) => id)).toEqual([1]);
  expect(outbox.late()).toEqual([]);
  now = 300_001;
  expect(outbox.late()).toEqual([call(1)]);
  expect(outbox.repack()).toEqual([]);
});

test('only the newest place of a page goes out, a click goes away after 10 s, and a change of the screen before a Prompt keeps its place before the Prompt', () => {
  let now = 0;
  const outbox = createOutbox('page', () => now);
  const page = (state: string): ClientMessage => ({ type: 'tab-page-state', tab: 't1', page: 'new-session', state });
  outbox.pack(page('one'));
  outbox.pack(page('two'));
  outbox.pack(prompt('p1'));
  outbox.pack(page('three'));
  outbox.pack({ type: 'tab-new' });
  const types = (): unknown[] => read(outbox.repack()).map(({ type, state, id }) => [type, state ?? id].filter((part) => part !== undefined));
  expect(types()).toEqual([['tab-page-state', 'two'], ['send-prompt', 'p1'], ['tab-page-state', 'three'], ['tab-new']]);
  now = 10_001;
  expect(types().at(-1)).toEqual(['tab-page-state', 'three']);
});

test('a Prompt that waits for the connection stays after the end of the app and goes out again with its mark; a Prompt that the PC has does not', () => {
  let rows: readonly KeptPrompt[] = [];
  const shelf = { read: () => [...rows], write: (next: readonly KeptPrompt[]) => void (rows = structuredClone(next)) };
  const before = createOutbox('page', () => 5, shelf);
  before.pack(prompt('p1'), 's1');
  before.pack({ type: 'stop', sessionId: 's1' });
  before.pack(prompt('p2'), 's2');
  before.got('page:3');

  const after = createOutbox('next', () => 10, shelf);
  expect(after.kept().map(({ held, sessionId }) => [held, sessionId])).toEqual([['page:1', 's1']]);
  expect(read(after.repack()).map(({ type, id, held, again }) => [type, id, held, again])).toEqual([['send-prompt', 'p1', 'page:1', true]]);
  after.got('page:1');
  expect(rows).toEqual([]);
});

test('a kept Prompt goes out again only when its Tab still shows the Session where you wrote it, so it never reaches another Session', () => {
  const tab = (sessionId: string | null, page: Tab['page'] = null): Tab => ({ id: 't1', sessionId, page }) as Tab;
  const kept = (sessionId: string | null, message = prompt('p1')): KeptPrompt => ({ held: 'page:1', at: 0, message, sessionId });
  expect(goesAgain([tab('s1')], kept('s1'))).toBe(true);
  expect(goesAgain([tab('s2')], kept('s1'))).toBe(false);
  expect(goesAgain([], kept('s1'))).toBe(false);
  expect(goesAgain([tab(null)], kept(null))).toBe(true);
  expect(goesAgain([tab('s1')], kept(null))).toBe(false);
  expect(goesAgain([tab('s1')], kept('s1', { type: 'send-now', tab: 't1', draft: draftOf('Fix the build') }))).toBe(false);
});
