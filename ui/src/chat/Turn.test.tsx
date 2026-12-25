import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MenuEntry } from '@harness/extension-api';
import type { ChatQuestion, ChatToolCall, ChatTurn } from '@harness/protocol/chat';
import { ChatContext } from './context.ts';
import { Turn } from './Turn.tsx';
import type { ReactNode } from 'react';

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

const tool = (id: string, name: string, error = false): ChatToolCall => ({ kind: 'tool', id, name, label: name, argument: '', result: null, error, errorText: null, quiet: false, subagent: null, details: null, time: null, outputFile: null, tail: null });

const finished: ChatTurn = {
  kind: 'turn',
  id: 'turn-p1',
  work: [
    { kind: 'thinking', id: 'a1', text: 'Look at the timers first.', ms: 6000 },
    { kind: 'note', id: 'a2', text: 'I will look at the **test** timers first.' },
    tool('t1', 'Grep', false),
    { kind: 'thinking', id: 'a4', text: '', ms: null },
    tool('t2', 'Bash', true),
    tool('t3', 'Agent', false),
  ],
  counts: { tools: 2, subagents: 1, thinking: 2, thinkingMs: 6000, errors: 1 },
  reply: '## The slow test\n\nThe `clock` test waited for a **real** timer.',
  end: 'reply',
  ms: 597000,
  model: 'claude-opus-5-5',
  finished: '2026-10-02T12:49:56.000Z',
  outputTokens: 48200,
  started: '2026-10-02T12:40:00.000Z',
};

const workLine = (): HTMLElement => screen.getByRole('button', { name: /^Worked/ });
const facts = (index = 0): Array<string | null> => [...(screen.getAllByTestId('turn-footer')[index]?.querySelectorAll('.fact-row > span') ?? [])].map((fact) => fact.textContent);

test('a finished Turn shows its Work line folded, the reply in full as Markdown, and the footer with the finish time, the model, the tokens, Copy, and a place for Fork', () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  render(<Turn turn={finished} live={false} />);

  expect(workLine().getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByText('Look at the timers first.')).toBeNull();
  expect(screen.getByRole('heading', { name: 'The slow test' }).tagName).toBe('H2');
  expect(screen.getByText('clock').tagName).toBe('CODE');
  const footer = screen.getByTestId('turn-footer');
  expect(facts()).toEqual(['2 Oct 12:49', 'Opus 5.5', '48.2k tokens']);
  expect(within(footer).getByTestId('fork-place')).toBeDefined();

  fireEvent.click(within(footer).getByRole('button', { name: 'Copy' }));

  expect(writeText).toHaveBeenCalledWith(finished.reply);
  vi.unstubAllGlobals();
});

test('the footer shows the effort after the model when the transcript records it, and a hover on the model shows the full model ID and fast mode', () => {
  render(<Turn turn={{ ...finished, effort: 'high' }} live={false} />);
  expect(facts()).toEqual(['2 Oct 12:49', 'Opus 5.5', 'high', '48.2k tokens']);
  expect(screen.getByTestId('reply-model').title).toBe('claude-opus-5-5');
  cleanup();

  render(<Turn turn={{ ...finished, effort: 'max', fast: true }} live={false} />);
  expect(screen.getByTestId('reply-model').title).toBe('claude-opus-5-5 · fast mode');
  cleanup();

  render(<Turn turn={finished} live={false} />);
  expect(screen.queryByTestId('reply-effort')).toBeNull();
});

test('the reply time in the footer is the 24-hour time for today, with the month and day for another day, and the full date with seconds on hover', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-02T20:00:00.000Z'));
  render(<Turn turn={finished} live={false} />);
  render(<Turn turn={{ ...finished, id: 'turn-p2', finished: '2026-09-30T23:01:02.000Z' }} live={false} />);

  const [today, before] = screen.getAllByTestId('reply-time');
  expect(today?.textContent).toBe('12:49');
  expect(today?.getAttribute('title')).toBe('Fri 2 Oct 2026 12:49:56');
  expect(before?.textContent).toBe('30 Sep 23:01');
  expect(facts()).toEqual(['12:49', 'Opus 5.5', '48.2k tokens']);
  vi.useRealTimers();
});

test('the Work line shows Worked with the time and the facts, the most important first: the errors in red, the tokens, the kinds of tool calls, the Subagents, and the thinking time', () => {
  render(<Turn turn={finished} live={false} />);

  const chips = within(workLine())
    .getAllByTestId('work-chip')
    .map((chip) => chip.textContent);
  expect(workLine().textContent).toContain('Worked 9m 57s');
  expect(chips).toEqual(['1 error', '48.2k tokens', '1 command', '1 search', '1 subagent', 'thought 6s']);
  expect(within(workLine()).getByText('1 error').className).toContain('text-red');
});

test('the Work line counts the calls of a kind that it does not know as other calls, and as tool calls when it knows none', () => {
  const chips = (names: string[]): Array<string | null> => {
    cleanup();
    render(<Turn turn={{ ...finished, work: names.map((name, index) => tool(`t${index}`, name)), counts: { tools: names.length, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 }, outputTokens: null }} live={false} />);
    return screen.getAllByTestId('work-chip').map((chip) => chip.textContent);
  };
  expect(chips(['Bash', 'PowerShell', 'Read', 'Edit', 'Write', 'Grep', 'Glob', 'Skill'])).toEqual(['2 commands', '1 read', '2 edits', '2 searches', '1 other call']);
  expect(chips(['Skill', 'mcp__demo__run'])).toEqual(['2 tool calls']);
});

test('a click opens the Work line: the thinking lines, the text between tool calls with an orange edge, and the tool calls with the errors in red', () => {
  render(<Turn turn={finished} live={false} />);

  fireEvent.click(workLine());

  expect(workLine().getAttribute('aria-expanded')).toBe('true');
  const body = screen.getByTestId('work-body');
  expect(within(body).getByText('Thought for 6s')).toBeDefined();
  expect(within(body).getByText('Thought')).toBeDefined();
  expect(within(body).getByTestId('note').className).toContain('note-edge');
  expect(within(body).getByText('test').tagName).toBe('STRONG');
  expect(within(body).getAllByTestId('tool-call').map((call) => call.textContent)).toEqual(['Grep', 'Bash', 'Agent']);
  expect(within(body).getByText('Bash').className).toContain('text-red');
});

test('a thinking line opens its text on a click when the transcript has it, and else it has nothing to open', () => {
  render(<Turn turn={finished} live={false} />);
  fireEvent.click(workLine());

  const withText = screen.getByRole('button', { name: 'Thought for 6s' });
  expect(screen.queryByText('Look at the timers first.')).toBeNull();
  fireEvent.click(withText);
  expect(screen.getByText('Look at the timers first.')).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Thought' })).toBeNull();
});

test('open thinking text renders as Markdown and has Copy', () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  render(<Turn turn={{ ...finished, work: [{ kind: 'thinking', id: 'a1', text: 'Check the **timers** first.', ms: 6000 }] }} live={false} />);
  fireEvent.click(workLine());
  fireEvent.click(screen.getByRole('button', { name: 'Thought for 6s' }));

  expect(screen.getByText('timers').tagName).toBe('STRONG');
  fireEvent.click(within(screen.getByTestId('work-body')).getByRole('button', { name: 'Copy' }));
  expect(writeText).toHaveBeenCalledWith('Check the **timers** first.');
  vi.unstubAllGlobals();
});

test('a Turn that you stopped or that an API error ended has Copy for the text that it wrote', () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  render(<Turn turn={{ ...finished, end: 'interrupt', reply: 'Half a reply.' }} live={false} />);
  render(<Turn turn={{ ...finished, id: 'turn-p2', end: 'api-error', reply: 'Cut off.' }} live={false} />);

  for (const footer of screen.getAllByTestId('turn-footer')) fireEvent.click(within(footer).getByRole('button', { name: 'Copy' }));
  expect(writeText.mock.calls).toEqual([['Half a reply.'], ['Cut off.']]);
  vi.unstubAllGlobals();
});

test('the line that says you interrupted Claude stands after the text that Claude wrote before it', () => {
  render(<Turn turn={{ ...finished, end: 'interrupt', reply: 'Half a reply.', work: [{ kind: 'interrupt', id: 'i1', time: '2026-10-02T12:49:00.000Z' }] }} live={false} />);

  expect(screen.queryByTestId('work-body')).toBeNull();
  expect(screen.getByTestId('reply').compareDocumentPosition(screen.getByTestId('interrupt')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

const inView = (view: 'normal' | 'thinking' | 'verbose', node: ReactNode) => (
  <ChatContext.Provider value={{ output: async () => null, openSession: () => {}, load: () => {}, focus: null, view, page: () => {}, sessionId: `s-${view}` }}>{node}</ChatContext.Provider>
);

test('the Work line of the running Turn stays folded in the Normal view and opens on a click; the Thinking view opens each Work line with the thinking text open and the tool output folded', () => {
  const running: ChatTurn = { ...finished, work: [{ kind: 'thinking', id: 'a1', text: 'Look at the timers first.', ms: 6000 }, { ...tool('t1', 'Bash'), result: 'exit 0' }], end: null, reply: '', model: null, finished: null };
  render(inView('normal', <Turn turn={running} live />));
  const line = screen.getByRole('button', { name: /^Working/ });
  expect(line.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByTestId('work-body')).toBeNull();
  fireEvent.click(line);
  expect(line.getAttribute('aria-expanded')).toBe('true');
  expect(within(screen.getByTestId('work-body')).getByText('Bash')).toBeDefined();
  cleanup();

  render(inView('thinking', <Turn turn={running} live />));
  expect(screen.getByRole('button', { name: /^Working/ }).getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByText('Look at the timers first.')).toBeDefined();
  expect(screen.getByRole('button', { name: /Bash/ }).getAttribute('aria-expanded')).toBe('false');
  cleanup();

  render(inView('thinking', <Turn turn={finished} live={false} />));
  expect(workLine().getAttribute('aria-expanded')).toBe('true');
  cleanup();

  render(inView('verbose', <Turn turn={running} live />));
  expect(screen.getByRole('button', { name: /^Working/ }).getAttribute('aria-expanded')).toBe('true');
  cleanup();

  render(<Turn turn={{ ...finished, end: 'interrupt', reply: '' }} live={false} />);
  const stopped = screen.getByRole('button', { name: /^Stopped by you/ });
  expect(stopped.getAttribute('aria-expanded')).toBe('true');
  expect(screen.queryByTestId('turn-footer')).toBeNull();
});

test('the running Turn of a Harness Session shows Working with its counts, and no time and no tokens, because the Activity line shows them, the current tool call with its run time, and the reply as Claude writes it, with no activity row in the Work line', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-02T12:41:12.000Z'));
  const running = { ...finished, work: [tool('t1', 'Bash')], counts: { ...finished.counts, tools: 1, subagents: 0, thinking: 0, errors: 0 }, end: null, reply: '', model: null, finished: null };
  render(inView('thinking', <Turn turn={running} live overlay={{ startedAt: Date.parse('2026-10-02T12:40:00.000Z'), outputTokens: 48200, now: 'Bash(npm run build)', reply: 'The build **runs**.', toolSeconds: 41, waiting: null, activity: { text: 'Build the made-up app', since: Date.parse('2026-10-02T12:41:00.000Z') } }} />));

  const line = screen.getByRole('button', { name: /^Working/ });
  expect(within(line).getAllByTestId('work-chip').map((chip) => chip.textContent)).toEqual(['1 command']);
  expect(line.textContent).toBe('Working1 command');
  expect(screen.queryByText('Build the made-up app')).toBeNull();
  expect(screen.getAllByTestId('tool-call')[0]?.textContent).toContain('running · 41s');
  expect(screen.getByText('runs').tagName).toBe('STRONG');
  vi.useRealTimers();
});

test('the running Turn of another program shows Working, the current tool call from the transcript, and the last lines of a background call', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-02T12:40:30.000Z'));
  const call = { ...tool('t1', 'Bash'), argument: 'npm test', activity: 'Run npm test', time: '2026-10-02T12:40:20.000Z', outputFile: 'C:/tasks/b1.output', tail: ['4 passed', '5 passed'] };
  const running = { ...finished, work: [call], end: null, reply: '', model: null, finished: null, started: '2026-10-02T12:40:00.000Z' };
  render(inView('thinking', <Turn turn={running} live overlay={null} />));

  const line = screen.getByRole('button', { name: /^Working/ });
  expect(line.textContent).toContain('Working');
  expect(within(line).getAllByTestId('work-chip').some((chip) => chip.textContent?.startsWith('now:'))).toBe(false);
  expect(screen.getAllByTestId('tool-call')[0]?.textContent).toContain('running · 10s');
  expect(screen.getByTestId('tool-tail').textContent).toBe('4 passed\n5 passed');
  vi.useRealTimers();
});

test('while a Turn runs with its Work line folded, the newest note stays under it until newer text or the reply comes; an open Work line or an ended Turn shows no note there', () => {
  const running: ChatTurn = {
    ...finished,
    work: [{ kind: 'note', id: 'n1', text: 'First I read the timers.' }, { ...tool('t1', 'Read'), result: '20 lines' }, { kind: 'note', id: 'n2', text: 'Now I run the **tests**.' }, tool('t2', 'Bash')],
    end: null,
    reply: '',
    model: null,
    finished: null,
  };
  const live = { startedAt: Date.now(), outputTokens: 10, now: null, toolSeconds: null, waiting: null, activity: null };
  const { rerender } = render(inView('normal', <Turn turn={running} live overlay={{ ...live, reply: '' }} />));
  expect(screen.getByTestId('reply').textContent).toBe('Now I run the tests.');
  expect(screen.queryByText('First I read the timers.')).toBeNull();

  rerender(inView('normal', <Turn turn={running} live overlay={{ ...live, reply: 'The tests pass.' }} />));
  expect(screen.getByTestId('reply').textContent).toBe('The tests pass.');

  rerender(inView('normal', <Turn turn={running} live overlay={{ ...live, reply: '' }} />));
  fireEvent.click(screen.getByRole('button', { name: /^Working/ }));
  expect(screen.queryByTestId('reply')).toBeNull();
  expect(within(screen.getByTestId('work-body')).getAllByTestId('note').map((note) => note.textContent)).toEqual(['First I read the timers.', 'Now I run the tests.']);
  cleanup();

  render(inView('normal', <Turn turn={{ ...running, work: running.work.slice(0, 3), end: 'reply', reply: 'All done.' }} live={false} />));
  expect(screen.getByTestId('reply').textContent).toBe('All done.');
  expect(screen.queryByText('Now I run the tests.')).toBeNull();
});

test('while Claude waits for you, the open call says that it waits, not that it runs', () => {
  const live = { startedAt: Date.now(), outputTokens: 10, now: null, toolSeconds: null, waiting: { kind: 'permission' as const, text: 'npm test' }, activity: null, reply: '' };
  render(inView('normal', <Turn turn={{ ...finished, end: null, reply: '', finished: null, work: [tool('t1', 'Bash')] }} live overlay={live} />));
  fireEvent.click(screen.getByRole('button', { name: /^Waiting for you/ }));
  expect(screen.getByTestId('tool-call').textContent).toContain('waiting');
  expect(screen.getByTestId('tool-call').textContent).not.toContain('running');
});

test('a text for you stays under the folded Work line of a finished or a running Turn, in the order of the Turn, and shows only inside an open Work line', () => {
  const work: ChatTurn['work'] = [
    { kind: 'note', id: 'n1', text: 'Should I keep the old key?', forYou: true },
    { ...tool('t1', 'Read'), result: '20 lines' },
    { kind: 'note', id: 'n2', text: 'Now I run the tests.' },
    { kind: 'note', id: 'n3', text: '## Status', forYou: true },
    tool('t2', 'Bash'),
  ];
  const texts = (id: string): Array<string | null> => screen.queryAllByTestId(id).map((item) => item.textContent);
  render(inView('normal', <Turn turn={{ ...finished, work }} live={false} />));
  expect(texts('for-you')).toEqual(['Should I keep the old key?', 'Status']);
  expect(screen.getAllByTestId('for-you')[0]?.className).toBe('reply-edge');
  expect(screen.queryByText('Now I run the tests.')).toBeNull();

  fireEvent.click(workLine());
  expect(texts('for-you')).toEqual([]);
  expect(texts('note')).toEqual(['Should I keep the old key?', 'Now I run the tests.', 'Status']);
  cleanup();

  const live = { startedAt: Date.now(), outputTokens: 10, now: null, toolSeconds: null, waiting: null, activity: null, reply: '' };
  const running = { ...finished, end: null, reply: '', finished: null };
  const { rerender } = render(inView('normal', <Turn turn={{ ...running, work: work.slice(0, 3) }} live overlay={live} />));
  expect(texts('for-you')).toEqual(['Should I keep the old key?']);
  expect(texts('reply')).toEqual(['Now I run the tests.']);

  rerender(inView('normal', <Turn turn={{ ...running, work }} live overlay={live} />));
  expect(texts('for-you')).toEqual(['Should I keep the old key?', 'Status']);
  expect(texts('reply')).toEqual([]);
});

test('a question of Claude stays under the folded Work line in the Normal view, in the order of the Turn, and shows one time at its place inside an open Work line', () => {
  const question = (id: string, picked: string[]): ChatQuestion => ({
    kind: 'question',
    id,
    time: null,
    state: picked.length === 0 ? 'waits' : 'answered',
    note: null,
    questions: [{ header: 'Library', question: `Which library? (${id})`, multiSelect: false, options: [{ label: 'dayjs', description: '' }, { label: 'Luxon', description: '' }], answer: picked.length === 0 ? null : { picked, text: null, note: null } }],
  });
  const work: ChatTurn['work'] = [question('q1', ['dayjs']), { ...tool('t1', 'Read'), result: '20 lines' }, { kind: 'note', id: 'n1', text: 'Should I keep the old key?', forYou: true }, question('q2', [])];
  const kinds = (): Array<string | null> => screen.queryAllByTestId(/^(question|for-you)$/).map((item) => item.getAttribute('data-testid'));
  render(inView('normal', <Turn turn={{ ...finished, work }} live={false} />));
  expect(kinds()).toEqual(['question', 'for-you', 'question']);
  expect(screen.getAllByTestId('asked-state').map((state) => state.textContent)).toEqual(['Answered', 'Waits for your answer']);

  fireEvent.click(workLine());
  const body = screen.getByTestId('work-body');
  expect(within(body).getAllByTestId('question')).toHaveLength(2);
  expect(screen.getAllByTestId('question')).toHaveLength(2);
  expect(within(body).getAllByTestId('tool-call').map((call) => call.textContent)).toEqual(['Read20 lines']);
});

test('a question that waits on its docked card has no box in the chat, and an answered question and a wait of another program keep theirs', () => {
  const question = (id: string, state: ChatQuestion['state']): ChatQuestion => ({ kind: 'question', id, time: null, state, note: null, questions: [{ header: 'Library', question: `Which library? (${id})`, multiSelect: false, options: [{ label: 'dayjs', description: '' }], answer: state === 'answered' ? { picked: ['dayjs'], text: null, note: null } : null }] });
  const running = { ...finished, work: [question('q1', 'answered'), question('q2', 'waits')], end: null, reply: '', model: null, finished: null };
  const live = { startedAt: Date.now(), outputTokens: 10, now: null, reply: '', toolSeconds: null, activity: null };
  const boxes = (): Array<string | undefined> => screen.queryAllByTestId('question').map((item) => item.dataset.find);
  const { rerender } = render(<Turn turn={running} live overlay={{ ...live, waiting: { kind: 'question', text: 'Which library?' } }} />);
  expect(boxes()).toEqual(['q1']);
  rerender(<Turn turn={running} live overlay={null} />);
  expect(boxes()).toEqual(['q1', 'q2']);
});

test('a Turn that waits on a card shows Waiting for you in its Work line header and no waiting row in its body', () => {
  const running = { ...finished, work: [tool('t1', 'Bash')], end: null, reply: '', model: null, finished: null };
  render(<Turn turn={running} live overlay={{ startedAt: Date.now(), outputTokens: 10, now: 'Bash(git push)', reply: '', toolSeconds: null, waiting: { kind: 'permission', text: 'git push' }, activity: { text: 'Run git push', since: Date.now() } }} />);

  expect(screen.getByRole('button', { name: /^Waiting for you/ })).toBeDefined();
  expect(screen.queryByText('git push')).toBeNull();
});

test('a Turn that changed files shows the files chip, which opens its Turn diff, and the Turn-end items get its counts; with no diff command the chip hides', () => {
  const turnDiff = vi.fn();
  const End = vi.fn(({ turn, changes }: { turn: string; changes: { files: number } | null }) => <span data-testid="end-item">{`${turn}:${changes?.files ?? 'none'}`}</span>);
  const changed: ChatTurn = { ...finished, changes: { files: 3, added: 40, removed: 2 } };
  const actions = { output: async () => null, openSession: () => {}, load: () => {}, focus: null, view: 'normal' as const, page: () => {}, sessionId: 's1' };
  render(
    <ChatContext.Provider value={{ ...actions, turnDiff, turnEnds: [{ id: 'diff-review.counts', extension: 'diff-review', component: End }] }}>
      <Turn turn={changed} live={false} />
    </ChatContext.Provider>,
  );
  fireEvent.click(screen.getByTestId('files-chip'));
  expect(screen.getByTestId('files-chip').textContent).toBe('3 files');
  expect(turnDiff).toHaveBeenCalledWith('p1');
  expect(screen.getByTestId('end-item').textContent).toBe('p1:3');
  cleanup();

  render(
    <ChatContext.Provider value={{ ...actions, turnDiff, turnEnds: [{ id: 'diff-review.counts', extension: 'diff-review', component: End }] }}>
      <Turn turn={{ ...changed, id: 'turn-q1', diff: 'p1' }} live={false} />
    </ChatContext.Provider>,
  );
  fireEvent.click(screen.getByTestId('files-chip'));
  expect(turnDiff).toHaveBeenLastCalledWith('p1');
  expect(screen.getByTestId('end-item').textContent).toBe('p1:3');
  cleanup();

  render(
    <ChatContext.Provider value={actions}>
      <Turn turn={changed} live={false} />
    </ChatContext.Provider>,
  );
  expect(screen.queryByTestId('files-chip')).toBeNull();
});

test('a right-click on a reply offers its actions, one on a text of the Work line or on code copies that part, and one on a link or on selected text keeps the menu of the window', () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  const openMenu = vi.fn();
  const fork = vi.fn();
  const turn: ChatTurn = { ...finished, endLine: 'e1', reply: 'See [the docs](https://example.com/docs).\n\n```ts\nconst a = 1;\nconst b = 2;\n```' };
  render(
    <ChatContext.Provider value={{ output: async () => null, openSession: () => {}, load: () => {}, focus: null, view: 'thinking', page: () => {}, sessionId: 's-menu', openMenu, fork, toPrompt: () => {} }}>
      <Turn turn={turn} live={false} />
    </ChatContext.Provider>,
  );
  const last = (): MenuEntry[] => openMenu.mock.lastCall?.[2].flat() ?? [];

  fireEvent.contextMenu(screen.getByRole('link', { name: 'the docs' }));
  expect(openMenu).not.toHaveBeenCalled();
  document.getSelection()?.selectAllChildren(screen.getByTestId('reply'));
  fireEvent.contextMenu(screen.getByTestId('reply'));
  expect(openMenu).not.toHaveBeenCalled();
  document.getSelection()?.removeAllRanges();

  fireEvent.contextMenu(screen.getByTestId('reply'), { clientX: 40, clientY: 50 });
  expect(openMenu.mock.lastCall?.slice(0, 2)).toEqual(['Actions of the reply', { x: 40, y: 50 }]);
  expect(last().map((item) => item.label)).toEqual(['Copy the reply', 'Fork from here', 'Go to your Prompt']);
  last()[1]?.run?.();
  expect(fork).toHaveBeenCalledWith({ kind: 'turn', uuid: 'e1' }, false);

  fireEvent.contextMenu(screen.getByTestId('code-block'));
  expect(last()[0]?.label).toBe('Copy the code');
  last()[0]?.run?.();
  expect(writeText).toHaveBeenLastCalledWith('const a = 1;\nconst b = 2;');

  fireEvent.contextMenu(screen.getByTestId('note'));
  last()[0]?.run?.();
  expect(writeText).toHaveBeenLastCalledWith('I will look at the **test** timers first.');
  vi.unstubAllGlobals();
});

test('a Final reply has the strong accent edge, with a "Final reply" label only after Interim replies; an Interim reply has the faint edge, normal text, and an "Interim reply" label', () => {
  const look = (answer: ChatTurn['replyKind']) => {
    cleanup();
    render(<Turn turn={{ ...finished, ...(answer === undefined ? {} : { replyKind: answer }) }} live={false} />);
    const reply = screen.getByTestId('reply');
    return {
      answer: screen.getByTestId('turn').dataset.replyKind,
      edge: reply.className,
      muted: reply.firstElementChild?.classList.contains('text-muted'),
      label: screen.queryByTestId('reply-label')?.textContent ?? null,
    };
  };

  expect(look('final')).toEqual({ answer: 'final', edge: 'reply-edge reply-edge-final', muted: false, label: 'Final reply' });
  expect(look('only')).toEqual({ answer: 'only', edge: 'reply-edge reply-edge-final', muted: false, label: null });
  expect(look('interim')).toEqual({ answer: 'interim', edge: 'reply-edge', muted: false, label: 'Interim reply' });
  expect(look(undefined)).toEqual({ answer: undefined, edge: '', muted: false, label: null });
});
