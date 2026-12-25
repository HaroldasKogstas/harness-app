import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ClientMessage } from '@harness/protocol';
import type { ChatHeader, ChatRow, ChatToolCall, ChatTurn, ChatUpdate } from '@harness/protocol/chat';
import { keyMap } from '@harness/protocol/keys';
import { KeyMap } from '../keys.tsx';
import { PromptBox } from '../PromptBox.tsx';
import { ChatView } from './ChatView.tsx';
import { createChatLink, jumpLimitMs, type ChatLink } from './link.ts';

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-01T10:00:00.000Z'));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const tool = (id: string, name: string, error = false): ChatToolCall => ({ kind: 'tool', id, name, label: name, argument: '', result: null, error, errorText: null, quiet: false, subagent: null, details: null, time: null, outputFile: null, tail: null });

const header: ChatHeader = {
  project: { path: 'C:\\work\\demo', name: 'demo', folderGone: false },
  branch: 'feature/chat-view',
  origin: 'cli',
  start: '2026-10-02T12:40:00.000Z',
  version: '2.1.286',
};

const turn = (id: string, reply: string, extra: Partial<ChatTurn> = {}): ChatTurn => ({
  kind: 'turn',
  id,
  work: [tool(`${id}-t1`, 'Grep', false)],
  counts: { tools: 1, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 },
  reply,
  end: 'reply',
  ms: 3000,
  model: 'claude-opus-5-5',
  finished: '2026-10-02T12:40:03.000Z',
  outputTokens: 20,
  started: null,
  ...extra,
});

const rows: ChatRow[] = [
  { kind: 'prompt', id: 'p1', text: 'Find the slow test.', time: '2026-10-02T12:40:00.000Z', pastes: [] },
  turn('turn-p1', 'The clock test was slow.'),
  { kind: 'line', id: 'c1', line: 'command' },
  { kind: 'prompt', id: 'p2', text: 'Thanks.', time: '2026-10-02T12:45:00.000Z', pastes: [] },
  turn('turn-p2', 'You are welcome.'),
];

test('the head of a Session that the list does not hold yet shows the first line of its Prompt, not the word Session', () => {
  const { link, send } = fakeLink();
  const shown = (name: string) => <ChatView link={link} sessionId="s1" name={name} />;
  const view = render(shown('Session'));
  const prompt: ChatRow = { kind: 'prompt', id: 'p1', text: 'Fix the build of the demo.\nThen run the tests.', time: null, pastes: [], sending: true };
  send('s1', { header: { ...header, branch: null, start: null, version: null }, rows: [prompt], order: ['p1'] });
  expect(screen.getByTestId('chat-name').textContent).toBe('Fix the build of the demo.');
  view.rerender(shown('Fix the clock'));
  expect(screen.getByTestId('chat-name').textContent).toBe('Fix the clock');
});

test('a streamed update of a Session does not end the wait of a jump, so the alert shows when the jump does not come', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  const posted: ClientMessage[] = [];
  const link = createChatLink((message) => posted.push(message));
  render(<ChatView link={link} sessionId="s1" />);
  const open = posted.find((message) => message.type === 'chat-open');
  const chat = open?.type === 'chat-open' ? open.chat : 0;
  const stream = (): void => act(() => link.receive({ type: 'chat', chat, header, rows, order: rows.map((row) => row.id), live: null, focus: null, view: 'normal', width: 'text' }));
  stream();
  act(() => link.jump('s1', 'p2'));
  stream();
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.getByText('Going to the message…')).toBeTruthy();
  act(() => vi.advanceTimersByTime(jumpLimitMs - 1000));
  expect(screen.getByRole('alert').textContent).toBe('The message did not come. Try again.');
});

type FakeLink = Pick<ChatLink, 'watch' | 'output' | 'jump' | 'scroll' | 'view'>;

function fakeLink(): { link: FakeLink; send(sessionId: string, update: Omit<ChatUpdate, 'live' | 'focus' | 'view' | 'width'> & Partial<Pick<ChatUpdate, 'live' | 'focus' | 'view' | 'width'>>): void; open: string[]; loads: number[]; jumps: string[]; views: string[] } {
  const listeners = new Map<string, (update: ChatUpdate) => void>();
  const open: string[] = [];
  const loads: number[] = [];
  const jumps: string[] = [];
  const views: string[] = [];
  return {
    link: {
      output: async () => null,
      jump: (_sessionId, target) => jumps.push(target),
      scroll: () => {},
      view: (_sessionId, view) => views.push(view),
      watch(sessionId, listener) {
        listeners.set(sessionId, listener);
        open.push(sessionId);
        return { stop: () => listeners.delete(sessionId), load: (part) => loads.push(part), find: async () => [], jump: (target) => jumps.push(target) };
      },
    },
    send: (sessionId, update) => act(() => listeners.get(sessionId)?.({ live: null, focus: null, view: 'normal', width: 'text', ...update })),
    open,
    loads,
    jumps,
    views,
  };
}

test('the chat view shows the name of the Session with its menu, the Project, and the branch in the chat header with a row of item places, the first row with the start and the Origin, and the Prompts and Turns of its Session', () => {
  const { link, send } = fakeLink();
  const onSessionMenu = vi.fn();
  render(<ChatView link={link} sessionId="s1" name="Find the slow test" onSessionMenu={onSessionMenu} />);

  send('s1', { header, rows, order: rows.map((row) => row.id) });

  const chatHeader = screen.getByTestId('chat-header');
  expect(chatHeader.textContent).toBe('Find the slow testdemofeature/chat-viewNormalNormalThinkingVerbose');
  expect(within(chatHeader).getByTestId('chat-header-items')).toBeDefined();
  fireEvent.click(within(chatHeader).getByTestId('chat-name'));
  expect(onSessionMenu).toHaveBeenCalledWith('s1', expect.anything());
  expect(screen.getByTestId('first-row').textContent).toBe('Session start · Fri 2 Oct 12:40 · started in the CLI (2.1.286)');
  expect(screen.getAllByTestId('prompt-text').map((prompt) => prompt.textContent)).toEqual(['Find the slow test.', 'Thanks.']);
  expect(screen.getAllByTestId('reply').map((reply) => reply.textContent)).toEqual(['The clock test was slow.', 'You are welcome.']);
  expect(screen.getAllByRole('button', { name: /^Worked 3s/ }).map((line) => line.getAttribute('aria-expanded'))).toEqual(['false', 'false']);
});

test('a live update adds and changes rows, and the rows that did not change keep their state; the last open Turn is live, with its Work line folded in the Normal view', () => {
  const { link, send } = fakeLink();
  render(<ChatView link={link} sessionId="s1" />);
  send('s1', { header, rows, order: rows.map((row) => row.id) });
  fireEvent.click(screen.getAllByRole('button', { name: /^Worked/ })[0] as HTMLElement);

  const running = turn('turn-p3', '', { end: null, model: null, finished: null });
  send('s1', { header, rows: [{ kind: 'prompt', id: 'p3', text: 'One more.', time: null, pastes: [] }, running], order: [...rows.map((row) => row.id), 'p3', 'turn-p3'] });

  const lines = screen.getAllByRole('button', { name: /^Work(ed|ing)/ });
  expect(lines.map((line) => line.getAttribute('aria-expanded'))).toEqual(['true', 'false', 'false']);
  expect(screen.getAllByTestId('prompt-text').map((prompt) => prompt.textContent)).toEqual(['Find the slow test.', 'Thanks.', 'One more.']);

  send('s1', { header, rows: [], order: ['p1', 'turn-p1'] });
  expect(screen.getAllByTestId('prompt-text').map((prompt) => prompt.textContent)).toEqual(['Find the slow test.']);
});

test('a row that shows nothing gets no place in the chat column, so it adds no gap', () => {
  const { link, send } = fakeLink();
  render(<ChatView link={link} sessionId="s1" />);
  const hooks: ChatRow = { kind: 'hooks', id: 'h1', text: '' };

  send('s1', { header, rows: [...rows, hooks], order: [...rows.map((row) => row.id), 'h1'] });
  expect([...document.querySelectorAll('[data-row]')].map((row) => row.getAttribute('data-row'))).toEqual(['p1', 'turn-p1', 'p2', 'turn-p2']);

  send('s1', { header, rows: [], order: [...rows.map((row) => row.id), 'h1'], view: 'verbose' });
  expect([...document.querySelectorAll('[data-row]')].map((row) => row.getAttribute('data-row'))).toEqual(['p1', 'turn-p1', 'p2', 'turn-p2', 'h1']);
});

test('a hook run after the last Turn starts no second Working row while the live state of that Turn is still there, and a report after it does', () => {
  const { link, send } = fakeLink();
  render(<ChatView link={link} sessionId="s1" />);
  const hooks: ChatRow = { kind: 'hooks', id: 'h1', text: '' };
  const live = { startedAt: Date.now(), outputTokens: 4, now: null, reply: 'Done.', toolSeconds: null, waiting: null, activity: null };
  const shown = (): Array<string | null> => [...document.querySelectorAll('[data-row]')].map((row) => row.getAttribute('data-row'));

  send('s1', { header, rows: [...rows, hooks], order: [...rows.map((row) => row.id), 'h1'], live });
  expect(shown()).toEqual(['p1', 'turn-p1', 'p2', 'turn-p2']);

  const report: ChatRow = { kind: 'report', id: 'r1', title: 'A task', text: 'Done', time: null };
  send('s1', { header, rows: [report], order: [...rows.map((row) => row.id), 'h1', 'r1'], live });
  expect(shown()).toEqual(['p1', 'turn-p1', 'p2', 'turn-p2', 'r1', 'turn-r1']);
});

test('the row of a Turn that starts stays the same element when the transcript has the Turn, so a selection and an open fold in it stay', () => {
  const { link, send } = fakeLink();
  render(<ChatView link={link} sessionId="s1" />);
  const prompt: ChatRow = { kind: 'prompt', id: 'p3', text: 'One more.', time: null, pastes: [] };
  const live = { startedAt: Date.now(), outputTokens: 4, now: null, reply: 'Here it is.', toolSeconds: null, waiting: null, activity: null };
  const order = [...rows.map((row) => row.id), 'p3'];
  send('s1', { header, rows: [...rows, prompt], order, live });
  const text = screen.getByText('Here it is.');

  send('s1', { header, rows: [turn('turn-p3', 'Here it is.', { work: [] })], order: [...order, 'turn-p3'], live: null });
  expect(screen.getByText('Here it is.')).toBe(text);
});

test('the Work line and the Activity line show together with a Prompt that goes out, and the phrase stays when the Turn starts; with no connection only the Prompt shows', () => {
  const { link, send } = fakeLink();
  const prompt = { kind: 'prompt' as const, id: 'p3', text: 'One more.', time: null, pastes: [], sending: true as const };
  const shown = (sends: readonly (typeof prompt)[], away = false) => <ChatView link={link} sessionId="s1" phrases={Array.from({ length: 50 }, (_, index) => `Phrase ${index}`)} sends={sends} away={away} footer={<div />} />;
  const view = render(shown([]));
  const order = rows.map((row) => row.id);
  send('s1', { header, rows, order });
  expect([screen.queryByText('Working'), screen.queryByTestId('activity-line')]).toEqual([null, null]);

  view.rerender(shown([prompt], true));
  expect([screen.queryByText('Working'), screen.queryByTestId('activity-line')]).toEqual([null, null]);
  view.rerender(shown([prompt]));
  expect(screen.getByText('Working')).toBeTruthy();
  expect(screen.getByTestId('activity-text').textContent).toBe('Waiting for Claude');
  const phrase = screen.getByTestId('activity-phrase').textContent;

  const live = { startedAt: Date.now(), outputTokens: 0, now: null, reply: '', toolSeconds: null, waiting: null, activity: null };
  send('s1', { header, rows: [{ ...prompt, sending: undefined } as never], order: [...order, 'p3'], live });
  expect(screen.getAllByText('Working')).toHaveLength(1);
  expect(screen.getByTestId('activity-phrase').textContent).toBe(phrase);
});

test('an open Work line and an open tool output stay open when their rows leave the page and come back, and when the Tab mounts the chat view again', async () => {
  const { link, send } = fakeLink();
  const view = render(<ChatView link={link} sessionId="s1" />);
  send('s1', { header, rows, order: rows.map((row) => row.id) });
  fireEvent.click(screen.getAllByRole('button', { name: /^Worked/ })[0] as HTMLElement);
  fireEvent.click(screen.getByRole('button', { name: /^Grep/ }));

  send('s1', { header, rows: [], order: ['p2', 'turn-p2'] });
  send('s1', { header, rows: rows.slice(0, 2), order: rows.map((row) => row.id) });
  expect(screen.getAllByRole('button', { name: /^Worked/ }).map((line) => line.getAttribute('aria-expanded'))).toEqual(['true', 'false']);
  view.unmount();

  render(<ChatView link={link} sessionId="s1" />);
  send('s1', { header, rows, order: rows.map((row) => row.id) });
  expect(screen.getAllByRole('button', { name: /^Worked/ }).map((line) => line.getAttribute('aria-expanded'))).toEqual(['true', 'false']);
  expect(screen.getByRole('button', { name: /^Grep/ }).getAttribute('aria-expanded')).toBe('true');
});

test('a tool row asks for the detail of its call once, also when the window renders the chat view again with new callbacks', async () => {
  const { link, send } = fakeLink();
  const detail = vi.fn(async () => ({ input: {}, result: null, error: false, meta: null, files: [] }));
  const renderers = [{ id: 'sample.echo', tools: ['Grep'], component: () => <p data-testid="echo" /> }];
  const withDetail = { ...link, detail };
  const shown = (key: number) => <ChatView link={withDetail} sessionId="s1" renderers={renderers} onRewind={() => key} onTurnDiff={() => key} />;
  const view = render(shown(1));
  send('s1', { header, rows, order: rows.map((row) => row.id) });
  fireEvent.click(screen.getAllByRole('button', { name: /^Worked/ })[0] as HTMLElement);
  await act(async () => {});

  view.rerender(shown(2));
  view.rerender(shown(3));
  await act(async () => {});
  expect(detail).toHaveBeenCalledTimes(1);
});

test('a Session that the Harness does not hold shows a line that says so', () => {
  const { link, send } = fakeLink();
  render(<ChatView link={link} sessionId="s9" />);

  send('s9', { header: null, rows: [], order: [] });

  expect(screen.getByRole('status').textContent).toBe('This Session is not here any more. It was deleted, or its transcript file moved.');
});

test('two chat views show two Sessions at the same time, each with its own rows', () => {
  const { link, send, open } = fakeLink();
  render(
    <>
      <div data-testid="left">
        <ChatView link={link} sessionId="s1" />
      </div>
      <div data-testid="right">
        <ChatView link={link} sessionId="s2" />
      </div>
    </>,
  );

  send('s1', { header, rows: rows.slice(0, 2), order: ['p1', 'turn-p1'] });
  send('s2', { header: { ...header, branch: 'main' }, rows: rows.slice(3), order: ['p2', 'turn-p2'] });

  expect(open).toEqual(['s1', 's2']);
  expect(within(screen.getByTestId('left')).getByTestId('prompt-text').textContent).toBe('Find the slow test.');
  expect(within(screen.getByTestId('right')).getByTestId('prompt-text').textContent).toBe('Thanks.');
  expect(within(screen.getByTestId('right')).getByTestId('chat-header').textContent).toContain('demomain');
});

test('the chat link opens one chat for each watch, gives each chat message to its own watcher, and closes the chat at the end of the watch', () => {
  const posted: ClientMessage[] = [];
  const link = createChatLink((message) => posted.push(message));
  const first = vi.fn();
  const second = vi.fn();

  const stop = link.watch('s1', first).stop;
  link.watch('s2', second);
  link.receive({ type: 'chat', chat: 2, header: null, rows: [], order: [], live: null, focus: null, view: 'normal', width: 'text' });
  stop();

  expect(posted).toEqual([
    { type: 'chat-open', chat: 1, sessionId: 's1' },
    { type: 'chat-open', chat: 2, sessionId: 's2' },
    { type: 'chat-close', chat: 1 },
  ]);
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledWith({ header: null, rows: [], order: [], live: null, focus: null, view: 'normal', width: 'text' });
});

test('a placeholder row stands for the part that is not loaded, and the first row shows only when the start of the Session is loaded', () => {
  const { link, send } = fakeLink();
  render(<ChatView link={link} sessionId="s1" />);

  send('s1', { header, rows: [{ kind: 'gap', id: 'gap-above', part: 3, text: '2 Subagent reports and 1 Turn · not loaded yet · loads as you scroll' }, ...rows], order: ['gap-above', ...rows.map((row) => row.id)] });

  expect(screen.getByTestId('gap').textContent).toBe('2 Subagent reports and 1 Turn · not loaded yet · loads as you scroll');
  expect(screen.queryByTestId('first-row')).toBeNull();
});

test('a focus from a jump opens the fold of its Turn, and Latest loads the end when the end is not loaded', () => {
  const { link, send, jumps } = fakeLink();
  render(<ChatView link={link} sessionId="s1" />);

  send('s1', { header, rows: [...rows, { kind: 'gap', id: 'gap-below', part: 4, text: '3 Turns · not loaded yet · loads as you scroll' }], order: [...rows.map((row) => row.id), 'gap-below'], focus: { id: 1, row: 'turn-p1', offset: null, open: true } });

  expect(screen.getAllByRole('button', { name: /^Worked/ }).map((line) => line.getAttribute('aria-expanded'))).toEqual(['true', 'false']);
  fireEvent.click(screen.getByRole('button', { name: 'Latest' }));
  expect(jumps).toEqual([':end']);
});

const viewRows: ChatRow[] = [
  { kind: 'prompt', id: 'p1', text: 'Plan it.', time: null, pastes: [] },
  {
    ...turn('turn-p1', 'Planned.'),
    work: [{ kind: 'thinking', id: 'k1', text: 'Made-up thinking text.', ms: 2000 }, { ...tool('s1', 'Skill'), details: 'Base directory for this skill: made-up.' }],
  },
  { kind: 'report', id: 'r1', title: 'helper reported back', text: 'Made-up report text.', time: null },
  { kind: 'compaction', id: 'c1', preTokens: 1000, postTokens: 100, ms: 1000, trigger: 'manual', summary: 'Made-up summary text.' },
  { kind: 'hooks', id: 'h1', text: '' },
  { kind: 'side-path', id: 'side-p9', count: 2, time: null, rows: [{ kind: 'prompt', id: 'p9', text: 'A made-up old idea.', time: null, pastes: [] }] },
];

test.each([
  ['normal', { work: 'false', thinking: false, skill: false, report: false, summary: false, hooks: false, side: false }],
  ['thinking', { work: 'true', thinking: true, skill: false, report: false, summary: false, hooks: false, side: false }],
  ['verbose', { work: 'true', thinking: true, skill: true, report: true, summary: true, hooks: true, side: true }],
] as const)('the %s view opens the parts of its fold rules', (view, open) => {
  const { link, send } = fakeLink();
  render(<ChatView link={link} sessionId="s1" />);

  send('s1', { header, rows: viewRows, order: viewRows.map((row) => row.id), view });

  expect(screen.getByRole('button', { name: /^Worked/ }).getAttribute('aria-expanded')).toBe(open.work);
  expect(screen.queryByText('Made-up thinking text.') !== null).toBe(open.thinking);
  expect(screen.queryByText('Base directory for this skill: made-up.') !== null).toBe(open.skill);
  expect(screen.queryByText('Made-up report text.') !== null).toBe(open.report);
  expect(screen.queryByText('Made-up summary text.') !== null).toBe(open.summary);
  expect(screen.queryByTestId('hooks') !== null).toBe(open.hooks);
  expect(screen.queryByText('A made-up old idea.') !== null).toBe(open.side);
  expect(screen.getByRole('button', { name: view.charAt(0).toUpperCase() + view.slice(1) }).getAttribute('aria-pressed')).toBe('true');
});

test('the Thinking view shows the thinking text in the open Work line, and a side path box opens to its dim rows', () => {
  const { link, send } = fakeLink();
  render(<ChatView link={link} sessionId="s1" />);
  send('s1', { header, rows: viewRows, order: viewRows.map((row) => row.id), view: 'thinking' });

  expect(screen.getByText('Made-up thinking text.')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: /^Side path · 2 messages that a rewind left/ }));
  expect(screen.getByText('A made-up old idea.').closest('.opacity-55')).not.toBeNull();
});

test('a Work line that holds only a line of Claude Code, which no view shows, does not open', () => {
  const { link, send } = fakeLink();
  render(<ChatView link={link} sessionId="s1" />);
  send('s1', { header, rows: [turn('p9', 'I go on.', { work: [{ kind: 'line', id: 'g1', line: 'meta' }] })], order: ['p9'], view: 'normal' });

  expect(screen.getByTestId('work-line').querySelector('button')).toBeNull();
});

test('a side path that begins in a Turn names no rewind, because Claude Code left it when the Turn was cut off', () => {
  const { link, send } = fakeLink();
  render(<ChatView link={link} sessionId="s1" />);
  const rows: ChatRow[] = [{ kind: 'side-path', id: 'side-a9', count: 1, time: null, rows: [turn('p9', 'I begin.')] }];
  send('s1', { header, rows, order: ['side-a9'], view: 'normal' });

  expect(screen.getByRole('button', { name: 'Side path · 1 message that was cut off' })).toBeDefined();
});

test('the switch and Ctrl+O change the Transcript view of the Session, and the Prose width Full widens the column', () => {
  const { link, send, views } = fakeLink();
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <ChatView link={link} sessionId="s1" />
    </KeyMap>,
  );
  send('s1', { header, rows, order: rows.map((row) => row.id), view: 'thinking', width: 'full' });

  fireEvent.click(screen.getByRole('button', { name: 'Verbose' }));
  fireEvent.keyDown(screen.getByTestId('chat-scroll'), { key: 'o', code: 'KeyO', ctrlKey: true });

  expect(views).toEqual(['verbose', 'normal']);
  expect(screen.getByTestId('chat-scroll').firstElementChild?.className).toContain('max-w-none');
});

test('Esc in the chat view stops the running Turn, but not in a text field and not while text is composed, and Ctrl+A selects only the text of the chat view', () => {
  const { link, send } = fakeLink();
  const onStop = vi.fn();
  const { rerender } = render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <p>Sidebar text</p>
      <ChatView link={link} sessionId="s1" onStop={onStop} tail={<input aria-label="Field" />} />
    </KeyMap>,
  );
  send('s1', { header, rows, order: rows.map((row) => row.id) });
  const scroll = screen.getByTestId('chat-scroll');

  expect(fireEvent.keyDown(scroll, { key: 'Escape', code: 'Escape' })).toBe(false);
  fireEvent.keyDown(scroll, { key: 'Escape', code: 'Escape', isComposing: true });
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Field' }), { key: 'Escape', code: 'Escape' });
  expect(onStop).toHaveBeenCalledTimes(1);

  expect(fireEvent.keyDown(scroll, { key: 'a', code: 'KeyA', ctrlKey: true })).toBe(false);
  const selected = document.getSelection()?.toString() ?? '';
  expect(selected).toContain('Find the slow test.');
  expect(selected).not.toContain('Sidebar text');

  rerender(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <ChatView link={link} sessionId="s1" />
    </KeyMap>,
  );
  expect(fireEvent.keyDown(screen.getByTestId('chat-scroll'), { key: 'Escape', code: 'Escape' })).toBe(true);
});

test('files dropped anywhere on the chat column join the Draft, with a drop hint while they are dragged', async () => {
  const { link } = fakeLink();
  const onAttach = vi.fn(async (files: File[]) => files.map((file) => ({ kind: 'file' as const, text: '' as const, path: `C:/copies/${file.name}`, name: file.name, mime: file.type, size: file.size })));
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <ChatView link={link} sessionId="s1" footer={<PromptBox draft={{ parts: [], cursor: 0 }} onSend={vi.fn()} onSave={vi.fn()} onAttach={onAttach} />} />
    </KeyMap>,
  );
  const file = new File(['abc'], 'notes.txt', { type: 'text/plain' });

  fireEvent.dragOver(screen.getByTestId('chat-scroll'), { dataTransfer: { types: ['Files'], files: [] } });
  expect(screen.getByTestId('drop-hint')).toBeDefined();
  await act(async () => {
    fireEvent.drop(screen.getByTestId('chat-header'), { dataTransfer: { types: ['Files'], files: [file] } });
  });

  expect(screen.queryByTestId('drop-hint')).toBeNull();
  expect(onAttach).toHaveBeenCalledWith([file]);
  expect(screen.getByTestId('chat-view').textContent).toContain('notes.txt');

  await act(async () => {
    fireEvent.drop(screen.getByRole('textbox', { name: 'Prompt' }), { dataTransfer: { types: ['Files'], files: [file] } });
  });
  expect(onAttach).toHaveBeenCalledTimes(2);
});

test('the Activity line sits under the Task list card and above the Prompt box while a Turn runs, counts the background tasks after the Turn, and goes away when the Session is idle', () => {
  const { link, send } = fakeLink();
  render(<ChatView link={link} sessionId="s1" footer={<div data-testid="prompt-box" />} phrases={['Baking']} />);
  const running = turn('turn-p3', '', { work: [], end: null, model: null, finished: null, started: '2026-11-01T09:59:00.000Z' });
  const tasks = [{ subject: 'Fix the made-up clock', active: 'Fixing the made-up clock', status: 'in_progress' }];
  const order = [...rows.map((row) => row.id), 'turn-p3'];
  send('s1', { header, rows: [...rows, running], order, tasks });

  const line = screen.getByTestId('activity-line');
  expect(line.textContent).toBe('Baking…1m 0sFixing the made-up clock');
  expect(screen.getByTestId('task-card').compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(line.compareDocumentPosition(screen.getByTestId('prompt-box')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByTestId('chat-scroll').contains(line)).toBe(false);

  send('s1', { header, rows: [{ ...running, end: 'reply', reply: 'Done.' }], order, background: [{ id: 'b1', kind: 'shell', title: 'npm run dev', startedAt: null, line: null, toolUseId: 'b1', stoppable: false }, { id: 'b2', kind: 'agent', title: 'Review the diff', startedAt: null, line: null, toolUseId: 'b2', stoppable: false }] });
  expect(screen.getByTestId('activity-text').textContent).toBe('2 background tasks:');

  send('s1', { header, rows: [], order, background: [] });
  expect(screen.queryByTestId('activity-line')).toBeNull();
});

test('a Turn whose Engine ended before its end shows no Activity line and no running work', () => {
  const { link, send } = fakeLink();
  const cutTurn = turn('turn-p3', '', { work: [], end: null, model: null, finished: null, started: '2026-11-01T09:59:00.000Z' });
  const view = render(<ChatView link={link} sessionId="s1" footer={<div />} />);
  send('s1', { header, rows: [...rows, cutTurn], order: [...rows.map((row) => row.id), 'turn-p3'] });
  expect(screen.queryByTestId('activity-line')).not.toBeNull();
  view.rerender(<ChatView link={link} sessionId="s1" footer={<div />} cut />);
  expect(screen.queryByTestId('activity-line')).toBeNull();
});

test('the chat view shows a wait while the Session opens, and a jump shows a wait until the answer comes', async () => {
  const posted: ClientMessage[] = [];
  const link = createChatLink((message) => posted.push(message));
  render(<ChatView link={link} sessionId="s1" />);
  expect((await screen.findByText('Opening the Session…')).closest('[role="status"]')).not.toBeNull();
  const open = posted.find((message) => message.type === 'chat-open');
  const chat = open?.type === 'chat-open' ? open.chat : 0;
  act(() => link.receive({ type: 'chat', chat, header, rows, order: rows.map((row) => row.id), live: null, focus: null, view: 'normal', width: 'text' }));
  expect(screen.queryByText('Opening the Session…')).toBeNull();
  act(() => link.jump('s1', 'p2'));
  expect(await screen.findByText('Going to the message…')).toBeTruthy();
  act(() => link.receive({ type: 'chat', chat, header, rows, order: rows.map((row) => row.id), live: null, focus: { id: 1, row: 'p2', offset: null, open: false }, view: 'normal', width: 'text' }));
  expect(screen.queryByText('Going to the message…')).toBeNull();
});

test('a placeholder row that loads its part shows a wait with what it reads', async () => {
  const observers: Array<(entries: Array<{ isIntersecting: boolean }>) => void> = [];
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
      observers.push(callback);
    }
    observe() {}
    disconnect() {}
  });
  try {
    const { link, send, loads } = fakeLink();
    render(<ChatView link={link} sessionId="s1" />);
    const gap: ChatRow = { kind: 'gap', id: 'gap-above', part: 2, text: '12 Prompts and 30 replies · not loaded yet · loads as you scroll' };
    send('s1', { header, rows: [gap, ...rows], order: [gap.id, ...rows.map((row) => row.id)] });
    expect(screen.getByTestId('gap').textContent).toContain('not loaded yet');
    act(() => observers.forEach((observer) => observer([{ isIntersecting: true }])));
    expect(loads).toEqual([2]);
    expect(await screen.findByText('Reading 12 Prompts and 30 replies…')).toBeTruthy();
  } finally {
    vi.unstubAllGlobals();
  }
});

test('a jump with no answer ends its wait after the time limit and says so', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  const posted: ClientMessage[] = [];
  const link = createChatLink((message) => posted.push(message));
  render(<ChatView link={link} sessionId="s1" />);
  const open = posted.find((message) => message.type === 'chat-open');
  const chat = open?.type === 'chat-open' ? open.chat : 0;
  act(() => link.receive({ type: 'chat', chat, header, rows, order: rows.map((row) => row.id), live: null, focus: null, view: 'normal', width: 'text' }));
  act(() => link.jump('s1', 'p2'));
  act(() => vi.advanceTimersByTime(jumpLimitMs));
  expect(screen.queryByText('Going to the message…')).toBeNull();
  expect(screen.getByRole('alert').textContent).toBe('The message did not come. Try again.');
});

test('a jump from one chat view goes only to that view when two views show the same Session', async () => {
  const posted: ClientMessage[] = [];
  const link = createChatLink((message) => posted.push(message));
  render(
    <>
      <div data-testid="left">
        <ChatView link={link} sessionId="s1" footer={<span />} />
      </div>
      <div data-testid="right">
        <ChatView link={link} sessionId="s1" footer={<span />} />
      </div>
    </>,
  );
  const chats = posted.flatMap((message) => (message.type === 'chat-open' ? [message.chat] : []));
  expect(chats).toHaveLength(2);
  for (const chat of chats) act(() => link.receive({ type: 'chat', chat, header, rows, order: rows.map((row) => row.id), live: null, focus: null, view: 'normal', width: 'text', asked: { target: 'reply:p2', lines: ['Which one?'] } }));
  fireEvent.click(within(screen.getByTestId('left')).getByRole('button', { name: 'Show' }));
  expect(posted.filter((message) => message.type === 'chat-jump')).toEqual([{ type: 'chat-jump', chat: chats[0], target: 'reply:p2' }]);
  expect(within(screen.getByTestId('right')).queryByText('Going to the message…')).toBeNull();
  fireEvent.click(within(within(screen.getByTestId('left')).getByTestId('open-question')).getByRole('button', { name: 'Close' }));
  expect(posted.at(-1)).toEqual({ type: 'chat-ask-close', sessionId: 's1', target: 'reply:p2' });
});
