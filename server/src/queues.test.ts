import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { agentPrompt } from '@harness/protocol/agent-message';
import { emptyDraft, type Draft, type DraftPart } from '@harness/protocol/draft';
import { migrations } from './migrations.ts';
import { createQueueStore } from './queue.ts';
import { backIntoDraft, createQueues, type Queues, type QueueSession } from './queues.ts';
import { createShutdown } from './shutdown.ts';
import { openSideStore, type SideStore } from './side-store.ts';

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-queues-'));
  store = openSideStore(tmp, migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const text = (value: string): DraftPart[] => [{ kind: 'text', text: value }];
const plain = (parts: readonly DraftPart[]): string => parts.map((part) => part.text).join('');

function fakeSession() {
  const log: string[] = [];
  let running = true;
  let stopped = false;
  const session: QueueSession = {
    view: () => ({ state: stopped ? 'stopped' : running ? 'running' : 'idle' }),
    queue(uuid, parts, priority) {
      if (stopped) return false;
      log.push(`${priority} ${plain(parts)}`);
      return true;
    },
    send(parts) {
      if (stopped) return false;
      log.push(`send ${plain(parts)}`);
      running = true;
      return true;
    },
    cancel(uuid) {
      log.push(`cancel ${uuid}`);
    },
    interrupt() {
      log.push('interrupt');
    },
  };
  return { session, log, idle: () => (running = false), stop: () => (stopped = true) };
}

function setup() {
  const fake = fakeSession();
  const queueStore = createQueueStore(store.db);
  const limited = new Set<string>();
  const queues = createQueues({ store: queueStore, sessions: { get: (sessionId) => (sessionId === 's1' ? fake.session : undefined) }, paused: (sessionId) => limited.has(sessionId) });
  return { ...fake, queues, limited, rows: () => queues.all().s1?.map((row) => row.text) ?? [] };
}

test('Enter during a Turn queues the Prompt and gives it to the Engine for after the running tool calls, and the next tool-call end takes it out of the Queue', () => {
  const { queues, log, rows } = setup();
  queues.add('s1', text('one'));
  queues.add('s1', text('two'));

  expect(log).toEqual(['next one', 'next two']);
  expect(rows()).toEqual(['one', 'two']);
  queues.edge('s1', 'tools');
  expect(rows()).toEqual([]);
});

test('a Prompt that a dead Engine held stays in the Queue: a tool-call end of the next Engine does not take it out, and it goes out at the end of the Turn', () => {
  const { queues, log, rows, idle } = setup();
  queues.add('s1', text('one'));
  queues.ended('s1');

  queues.edge('s1', 'tools');
  expect(rows()).toEqual(['one']);
  idle();
  queues.edge('s1', 'end');
  expect(rows()).toEqual([]);
  expect(log).toEqual(['next one', 'send one']);
});

test('Edit, Remove, and a new order cancel the Prompts that the Engine holds, and the new order goes to the Engine again', () => {
  const { queues, log, rows } = setup();
  queues.add('s1', text('one'));
  queues.add('s1', text('two'));
  queues.add('s1', text('three'));
  const [a, b, c] = queues.all().s1 ?? [];
  log.length = 0;

  expect(plain(queues.edit(b?.uuid ?? '') ?? [])).toBe('two');
  queues.remove(c?.uuid ?? '');
  expect(log).toEqual([`cancel ${b?.uuid}`, `cancel ${c?.uuid}`]);
  queues.add('s1', text('four'));
  const d = queues.all().s1?.at(-1);
  log.length = 0;
  queues.move('s1', [d?.uuid ?? '', a?.uuid ?? '']);

  expect(rows()).toEqual(['four', 'one']);
  expect(log).toEqual([`cancel ${a?.uuid}`, `cancel ${d?.uuid}`, 'next four', 'next one']);
});

test('Send now sends the Queue and the Draft at once with priority now, and a single Send now sends only that Prompt', () => {
  const { queues, log, rows } = setup();
  queues.add('s1', text('one'));
  queues.add('s1', text('two'));
  const [a] = queues.all().s1 ?? [];
  log.length = 0;

  queues.sendNow('s1', a?.uuid);
  expect(log).toEqual([`cancel ${a?.uuid}`, 'now one']);
  expect(rows()).toEqual(['two']);

  log.length = 0;
  queues.sendNow('s1', undefined, text('draft'));
  expect(log.slice(-1)).toEqual(['now two\n\ndraft']);
  expect(rows()).toEqual([]);
});

test('a / or ! command waits for the end of the Turn, Esc stops the Turn and the Queue goes out at once, and take back returns every queued Prompt one per line', () => {
  const { queues, log, rows, idle } = setup();
  queues.add('s1', text('/compact'));
  queues.add('s1', text('one'));
  expect(log).toEqual(['next one']);

  const one = queues.all().s1?.[1]?.uuid;
  queues.stop('s1');
  idle();
  queues.edge('s1', 'end');
  expect(log.slice(1)).toEqual([`cancel ${one}`, 'interrupt', 'send one']);
  expect(rows()).toEqual(['/compact']);

  queues.add('s1', text('two'));
  expect(plain(queues.takeBack('s1'))).toBe('/compact\ntwo');
  expect(rows()).toEqual([]);
});

test('Send now during a Turn leaves a / or ! command in the Queue until the end of the Turn, and a command Draft joins the Queue', () => {
  const { queues, log, rows, idle } = setup();
  queues.add('s1', text('!ls'));
  queues.add('s1', text('one'));
  const [command] = queues.all().s1 ?? [];
  log.length = 0;

  queues.sendNow('s1', command?.uuid);
  queues.sendNow('s1', undefined, text('/compact'));
  expect(log.filter((line) => line.startsWith('now'))).toEqual(['now one']);
  expect(rows()).toEqual(['!ls', '/compact']);

  idle();
  queues.edge('s1', 'end');
  expect(log.at(-1)).toBe('send !ls');
});

test('at a Limit, the Queue keeps its Prompts, also at the end of the Turn that the Limit stopped, until the reset', () => {
  const { queues, log, rows, idle, limited } = setup();
  limited.add('s1');
  queues.add('s1', text('later'));
  idle();
  queues.edge('s1', 'end');
  expect(log).toEqual([]);
  expect(rows()).toEqual(['later']);

  limited.delete('s1');
  expect(queues.flush('s1')).toBe(true);
  expect(log).toEqual(['send later']);
});

test('while the Queue is paused, as in a Quit wait, a turn edge still takes out the Prompts that the Engine took, gives the Engine no new one, and sends nothing', () => {
  const { queues, log, rows, idle, limited } = setup();
  queues.add('s1', text('taken'));
  limited.add('s1');
  queues.add('s1', text('kept'));
  idle();

  queues.edge('s1', 'end');

  expect(log).toEqual(['next taken']);
  expect(rows()).toEqual(['kept']);
});

test('a quiet Full restart that waits for another busy Session pauses no Queue: the queued Prompt goes out at the end of the Turn, and its Engine is not stopped', () => {
  const { session, log, idle } = fakeSession();
  const queues: Queues = createQueues({ store: createQueueStore(store.db), sessions: { get: (sessionId) => (sessionId === 's1' ? session : undefined) }, paused: () => shutdown.holds() });
  const rows = (): string[] => queues.all().s1?.map((row) => row.text) ?? [];
  const holds: Record<string, 'turn' | null> = { s1: 'turn', s2: 'turn' };
  const stopped: string[] = [];
  const listeners = new Set<(sessionId: string) => void>();
  const shutdown = createShutdown({
    engines: {
      ids: () => Object.keys(holds).filter((id) => !stopped.includes(id)),
      hold: (id) => (id === 's1' ? (session.view().state === 'running' ? 'turn' : null) : (holds[id] ?? null)),
      waiting: () => false,
      queued: (id) => queues.pending(id),
      stop: async (id) => void stopped.push(id),
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    toHost: () => {},
  });
  shutdown.start('restart', true);
  queues.add('s1', text('/compact'));
  expect(rows()).toEqual(['/compact']);

  idle();
  for (const listener of listeners) listener('s1');
  expect(stopped).toEqual([]);
  queues.edge('s1', 'end');
  expect(log).toEqual(['send /compact']);
  expect(rows()).toEqual([]);

  idle();
  for (const listener of listeners) listener('s1');
  expect(stopped).toEqual(['s1']);
});

test('a Prompt with a space before its ! is a Prompt, not a command, as the Session sends it', () => {
  const { queues, log } = setup();
  queues.add('s1', text(' !ls'));
  queues.add('s1', [{ kind: 'paste', id: 1, text: '!!! made-up paste' }]);
  expect(log).toEqual(['next  !ls', 'next !!! made-up paste']);
});

test('at a Limit reset, queued Prompts go out first, so the continue Prompt is dropped', () => {
  const { queues, log, idle } = setup();
  expect(queues.flush('s1')).toBe(false);
  queues.add('s1', text('one'));
  idle();
  log.length = 0;

  expect(queues.flush('s1')).toBe(true);
  expect(log).toEqual(['send one']);
});

test('queued / and ! commands go out one at a time, each after the end of the Turn before it', () => {
  const { queues, log, rows, idle } = setup();
  queues.add('s1', text('/a'));
  queues.add('s1', text('/b'));
  idle();
  log.length = 0;

  queues.edge('s1', 'end');
  expect(log).toEqual(['send /a']);
  expect(rows()).toEqual(['/b']);
  queues.edge('s1', 'tools');
  expect(rows()).toEqual(['/b']);

  idle();
  queues.edge('s1', 'end');
  expect(log).toEqual(['send /a', 'send /b']);
  expect(rows()).toEqual([]);
});

test('a queued Prompt stays in the Queue when the Session does not take it, at the end of a Turn and at Send now', () => {
  const { queues, rows, idle, stop } = setup();
  idle();
  stop();
  queues.add('s1', text('one'));
  queues.add('s1', text('/compact'));

  queues.edge('s1', 'end');
  expect(rows()).toEqual(['one', '/compact']);
  queues.sendNow('s1', undefined, text('draft'));
  expect(rows()).toEqual(['one', '/compact']);
});

test('the queue asks again before it hands over the Prompt of an agent: at the add, at the end of a Turn, at Send now, and when the rights of the Session change; a Prompt that may not start leaves the queue and the Engine', () => {
  const fake = fakeSession();
  let allowed = true;
  const queues = createQueues({ store: createQueueStore(store.db), sessions: { get: () => fake.session }, starts: () => allowed });
  const rows = () => queues.all().s1?.map((row) => row.text) ?? [];
  const agent = text(agentPrompt({ sessionId: 'lead', name: 'Plan', device: '1', deviceName: 'desk-pc', mode: 'default' }, 'm1', 'Go on.', true));

  queues.add('s1', agent, 'm1');
  expect(rows()).toEqual(['Message from Plan: Go on.']);
  queues.recheck('s1');
  expect(rows()).toHaveLength(1);
  allowed = false;
  queues.recheck('s1');
  expect(rows()).toEqual([]);
  expect(fake.log.at(-1)).toBe('cancel m1');

  queues.add('s1', agent, 'm2');
  expect(rows()).toEqual([]);
  fake.idle();
  for (const [id, run] of [['m3', () => queues.edge('s1', 'end')], ['m4', () => queues.sendNow('s1', 'm4')]] as const) {
    queues.add('s1', agent, id);
    expect(rows()).toHaveLength(1);
    run();
    expect(rows()).toEqual([]);
  }
  expect(fake.log.filter((entry) => entry.startsWith('send'))).toEqual([]);
  queues.add('s1', text('A Prompt of the user'), 'u1');
  queues.edge('s1', 'end');
  expect(fake.log.at(-1)).toBe('send A Prompt of the user');
});

test('a take back and a Queue Edit number the paste chips of each Prompt and of the Draft one after the other, so no two chips have the same number', () => {
  const { queues } = setup();
  const pasted = (value: string): DraftPart[] => [{ kind: 'text', text: `${value} ` }, { kind: 'paste', id: 1, text: `${value} log\nline 2\nline 3\nline 4` }];
  queues.add('s1', pasted('one'));
  queues.add('s1', pasted('two'));
  const taken = queues.takeBack('s1');
  expect(taken.flatMap((part) => (part.kind === 'paste' ? [part.id] : []))).toEqual([1, 2]);

  const drafts = new Map<string, Draft>([['s1', { parts: pasted('draft'), cursor: 0 }]]);
  const draft = backIntoDraft({ load: (owner) => drafts.get(owner) ?? emptyDraft, save: (owner, next) => void drafts.set(owner, next) }, 's1', taken);
  expect(draft.parts.flatMap((part) => (part.kind === 'paste' ? [`${part.id} ${part.text.split(' ')[0]}`] : []))).toEqual(['1 one', '2 two', '3 draft']);
});

test('a Prompt that you take back has the cursor at its end, and a Prompt that comes back by itself leaves the cursor at its place in the text that you write', () => {
  const back = (current: Draft, asked: boolean): string => {
    const draft = backIntoDraft({ load: () => current, save: () => {} }, 's1', [{ kind: 'text', text: 'Fix ' }, { kind: 'paste', id: 1, text: 'the log' }, { kind: 'file', path: 'C:\\work\\plan.png', name: 'plan.png', mime: 'image/png', size: 1, text: '' }], asked);
    const units = draft.parts.map((part) => (part.kind === 'text' ? part.text : part.kind === 'paste' ? '#' : '')).join('');
    return `${units.slice(0, draft.cursor)}|${units.slice(draft.cursor)}`;
  };
  const typed: Draft = { parts: [{ kind: 'text', text: 'Then test' }], cursor: 4 };

  expect([back(emptyDraft, true), back(typed, true)]).toEqual(['Fix #|', 'Fix #|\nThen test']);
  expect([back(emptyDraft, false), back(typed, false)]).toEqual(['Fix #|', 'Fix #\nThen| test']);
});
