import { expect, test } from 'vitest';
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import { draftOf, type Draft, type DraftPart, type FilePart } from '@harness/protocol/draft';
import { emptyNewSession, type Ask } from '@harness/protocol/launch';
import type { Tab } from '@harness/protocol/tabs';
import { filesProblem, formWindow, startAway, type AwayFormOptions } from './forms.ts';

const file = (name: string, size = 3): FilePart => ({ kind: 'file', text: '', name, path: `C:\\files\\${name}`, size, mime: 'image/png' });

const turn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

function start(options: { draft?: Draft; left?: DraftPart[]; tab?: Partial<Tab>; command?: string; admin?: boolean } = {}) {
  const sent: ClientMessage[] = [];
  const asks: Array<Ask | null> = [];
  let on: { message(message: ServerMessage): void; end(error: string): void } = { message: () => {}, end: () => {} };
  let closed = false;
  let opened: string | null = null;
  const tab: Tab = { id: 't1', sessionId: null, page: null, ...options.tab };
  const run: AwayFormOptions['run'] = options.command === undefined ? { draft: options.draft ?? draftOf('Fix the build'), id: 'p1', left: () => options.left ?? [], ...(options.admin === undefined ? {} : { admin: options.admin }) } : { command: options.command };
  const form = startAway({
    channels: {
      window: async (_device, name, _viewer, listener) => {
        opened = name;
        on = listener;
        return { send: (message) => void sent.push(message), close: () => (closed = true) };
      },
    },
    device: 'laptop',
    name: 'travel-laptop',
    window: formWindow('a1b2c3d4'),
    viewer: null,
    state: { ...emptyNewSession, folder: 'D:\\code\\demo' },
    run,
    show: (ask) => void asks.push(ask),
    read: async (path) => (path.includes('gone') ? Promise.reject(new Error('no file')) : Buffer.from('abc')),
    waits: { show: 0, answer: 200 },
  });
  const say = async (message: unknown): Promise<void> => {
    on.message(message as ServerMessage);
    await turn();
  };
  const tabs = (next: Partial<Tab>) => ({ tabs: [{ ...tab, ...next }], active: 't1', closed: [] });
  return { form, sent, asks, say, tabs, end: (error: string) => on.end(error), open: () => say({ type: 'snapshot', tabs: tabs({}) }), opened: () => opened, closed: () => closed };
}

test('a start on another PC sends the options, each file, and then the Prompt, and ends with the Session that its Tab holds; text that you typed meanwhile is the Draft of that Session', async () => {
  const run = start({ draft: { parts: [{ kind: 'text', text: 'Look at this' }, file('one.png')], cursor: 12 }, left: [{ kind: 'text', text: 'And the tests' }] });
  await turn();
  expect(run.opened()).toBe('p-new-session-a1b2c3d4');
  await run.open();
  expect(run.sent).toEqual([
    { type: 'tab-page-state', tab: 't1', page: 'new-session', state: { ...emptyNewSession, folder: 'D:\\code\\demo' } },
    { type: 'attach-data', id: 1, owner: 'tab:t1', name: 'one.png', mime: 'image/png', data: Buffer.from('abc').toString('base64') },
  ]);
  const there = { ...file('one.png'), path: 'D:\\attachments\\one.png' };
  await run.say({ type: 'attached', id: 1, part: there, error: null });
  expect(run.sent.at(-1)).toEqual({ type: 'send-prompt', tab: 't1', id: 'p1', draft: { parts: [{ kind: 'text', text: 'Look at this' }, there], cursor: 12 } });
  await run.say({ type: 'tabs', tabs: run.tabs({ sessionId: 's-new' }) });
  expect(await run.form.done).toEqual({ sessionId: 's-new' });
  expect(await run.form.asked).toBe(false);
  expect(run.sent.at(-1)).toEqual({ type: 'save-draft', owner: 's-new', draft: { parts: [{ kind: 'text', text: 'And the tests' }], cursor: 13 } });
  expect(run.asks.at(-1)).toBeNull();
});

test('the Prompt of a form with Admin mode on asks the other PC for it, a form without it does not, and a refusal of that PC brings the Prompt back', async () => {
  const run = start({ admin: true });
  await turn();
  await run.open();
  expect(run.sent.at(-1)).toMatchObject({ type: 'send-prompt', tab: 't1', admin: true });
  await run.say({ type: 'remote-refused', kind: 'send-prompt', share: 'terminal', text: 'travel-laptop does not share Terminal with this Device.' });
  expect(await run.form.done).toEqual({ error: 'travel-laptop does not share Terminal with this Device.' });
  const plain = start({ admin: false });
  await turn();
  await plain.open();
  expect(plain.sent.at(-1)).not.toHaveProperty('admin');
  plain.form.stop();
});

test('a question of the other PC shows here with the name of that PC, its answer goes there, and No ends the start with no error text', async () => {
  const run = start();
  await turn();
  await run.open();
  await run.say({ type: 'ask', tab: 't1', ask: { kind: 'trust', project: 'D:\\code\\demo' } });
  expect(run.asks.at(-1)).toEqual({ kind: 'trust', project: 'D:\\code\\demo', on: 'travel-laptop' });
  expect(await run.form.asked).toBe(true);
  run.form.answer('no');
  expect(await run.form.done).toEqual({ error: null });
  expect(run.sent.slice(2)).toEqual([
    { type: 'ask-answer', tab: 't1', yes: false },
    { type: 'save-draft', owner: 'tab:t1', draft: { parts: [], cursor: 0 } },
    { type: 'tab-close', tab: 't1' },
  ]);
});

test('a refusal and a file that cannot be read end the start with the reason, and the Prompt does not go out', async () => {
  const refused = start();
  await turn();
  await refused.open();
  await refused.say({ type: 'notice', sessionId: 'tab:t1', text: 'Not sent: the folder D:\\code\\demo does not exist. Pick another folder.' });
  expect(await refused.form.done).toEqual({ error: 'the folder D:\\code\\demo does not exist. Pick another folder.' });
  const gone = start({ draft: { parts: [file('gone.png')], cursor: 0 } });
  await turn();
  await gone.open();
  expect(await gone.form.done).toEqual({ error: 'gone.png cannot be read, so it did not go to travel-laptop.' });
  expect(gone.sent.some((message) => message.type === 'send-prompt')).toBe(false);
});

test('a connection that ends after the Prompt went out is lost, not failed, and the next start in the same window takes the Session that already runs and sends nothing', async () => {
  const run = start();
  await turn();
  await run.open();
  run.end('The connection ended.');
  expect(await run.form.done).toMatchObject({ lost: true });
  expect(run.sent.some((message) => message.type === 'tab-close')).toBe(false);
  const again = start({ tab: { sessionId: 's-new' } });
  await turn();
  await again.open();
  expect(await again.form.done).toEqual({ sessionId: 's-new' });
  expect(again.sent).toEqual([]);
});

test('a Terminal runs its command line there and ends when the Tab there is a Terminal Tab', async () => {
  const run = start({ command: 'npm test' });
  await turn();
  await run.open();
  expect(run.sent.at(-1)).toEqual({ type: 'terminal-run', tab: 't1', command: 'npm test' });
  await run.say({ type: 'tabs', tabs: run.tabs({ page: { id: 'terminal', state: { owner: 'run:1', folder: 'D:\\code\\demo', project: null, command: 'npm test', shell: 'powershell' } } }) });
  expect(await run.form.done).toEqual({ sessionId: null });
});

test('files that are too large for the way to the other PC stop the start before it begins', () => {
  const mb = 1024 * 1024;
  expect(filesProblem([file('a.png', 20 * mb)], 'travel-laptop')).toBeNull();
  expect(filesProblem([file('film.mp4', 21 * mb)], 'travel-laptop')).toContain('film.mp4 is larger than 20 MB');
  expect(filesProblem(Array.from({ length: 6 }, (_, index) => file(`${index}.png`, 18 * mb)), 'travel-laptop')).toContain('larger than 100 MB together');
});
