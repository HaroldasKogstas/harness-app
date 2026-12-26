import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MenuEntry } from '@harness/extension-api';
import type { ChatNotice, ChatToolCall, ToolDetail } from '@harness/protocol/chat';
import { resetTime } from '@harness/protocol/usage';
import { ChatContext, type ChatActions } from './context.ts';
import { Child, Command, Compaction, Interrupt, Message, Notice, Report, Shell, Tasks, ToolCalls } from './rows.tsx';

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

const tool = (id: string, extra: Partial<ChatToolCall> = {}): ChatToolCall => ({
  kind: 'tool',
  id,
  name: 'Read',
  label: 'Read',
  argument: 'src/app.ts',
  result: '212 lines',
  error: false,
  errorText: null,
  quiet: false,
  subagent: null,
  details: null,
  time: null,
  outputFile: null,
  tail: null,
  ...extra,
});

function withActions(node: ReactNode, actions: Partial<ChatActions> = {}) {
  return render(<ChatContext value={{ output: async () => null, openSession: () => {}, load: () => {}, focus: null, view: 'normal', page: () => {}, ...actions }}>{node}</ChatContext>);
}

test('a tool call is one line with its icon, name, argument, and result, and a click opens its raw output', async () => {
  const output = vi.fn(async () => 'one\ntwo');
  withActions(<ToolCalls calls={[tool('t1')]} />, { output });

  const line = screen.getByRole('button', { name: /Read/ });
  expect(line.textContent).toBe('Readsrc/app.ts212 lines');
  fireEvent.click(line);

  await waitFor(() => expect(screen.getByTestId('tool-output').textContent).toBe('one\ntwo'));
  expect(output).toHaveBeenCalledWith('t1');
});

test('a right-click on a file call opens the menu of that file with its whole path, and one on a command offers to copy the whole command and its output', async () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  const openMenu = vi.fn();
  const menu = vi.fn();
  const inputs: Record<string, Record<string, unknown>> = { t1: { file_path: 'C:\\work\\demo\\src\\app.ts' }, t2: { command: 'npm test &&\n  npm run lint' } };
  const actions = { openMenu, files: { previewHeight: 100, resize: () => {}, open: () => {}, program: () => {}, show: () => {}, menu }, detail: async (id: string) => ({ input: inputs[id] ?? {}, result: null }) as unknown as ToolDetail, output: async () => 'all good' };
  withActions(<ToolCalls calls={[tool('t1'), tool('t2', { name: 'Bash', label: 'Bash', argument: 'npm test &&…', result: 'exit 0' })]} />, actions);

  fireEvent.contextMenu(screen.getByRole('button', { name: /Read/ }), { clientX: 10, clientY: 20 });
  await waitFor(() => expect(menu).toHaveBeenCalledWith('C:\\work\\demo\\src\\app.ts', { x: 10, y: 20 }, { image: false, preview: false }));

  fireEvent.contextMenu(screen.getByRole('button', { name: /Bash/ }));
  const entries: MenuEntry[] = openMenu.mock.lastCall?.[2].flat() ?? [];
  expect(entries.map((item) => item.label)).toEqual(['Copy the command', 'Copy the output']);
  await entries[0]?.run?.();
  expect(writeText).toHaveBeenLastCalledWith('npm test &&\n  npm run lint');
  await entries[1]?.run?.();
  expect(writeText).toHaveBeenLastCalledWith('all good');
  vi.unstubAllGlobals();
});

test('an error turns its line red and keeps its text open, a faint call is faint, and an Agent call asks for the lines of its Subagent when it opens and at each change of its facts', async () => {
  const sub = tool('s1', { name: 'Grep', label: 'Grep', argument: 'setTimeout', result: '3 matches' });
  const later = tool('s2', { name: 'Read', label: 'Read', argument: 'src/late.ts', result: null });
  const tools = [sub];
  const detail = vi.fn(async () => ({ input: {}, result: null, error: false, meta: null, files: [], tools: [...tools] }));
  const actions = { output: async () => null, openSession: () => {}, load: () => {}, focus: null, view: 'normal' as const, page: () => {}, detail };
  const shown = (uses: number) => (
    <ChatContext value={actions}>
    <ToolCalls
      calls={[
        tool('t1', { name: 'Bash', label: 'Bash', argument: 'npm test', result: 'exit 1', error: true, errorText: 'The made-up test failed.' }),
        tool('t2', { name: 'ToolSearch', label: 'ToolSearch', argument: 'select:Read', result: null, quiet: true }),
        tool('t3', { name: 'Agent', label: 'Agent', argument: 'Check the suites', result: null, subagent: { agentId: 'a1', type: 'Explore', name: 'Check the suites', uses, tokens: null, context: null, ms: null, running: true, now: null } }),
      ]}
    />
    </ChatContext>
  );
  const { rerender } = render(shown(1));

  expect(screen.getByText('Bash').className).toContain('text-red');
  expect(screen.getByText('The made-up test failed.')).toBeDefined();
  expect(screen.getAllByTestId('tool-call')[1]?.className).toContain('opacity-55');
  expect(screen.queryByText('setTimeout')).toBeNull();
  expect(detail).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /Agent/ }));
  expect((await screen.findByRole('button', { name: /Grep/ })).textContent).toBe('GrepsetTimeout3 matches');
  tools.push(later);
  rerender(shown(2));
  expect(await screen.findByRole('button', { name: /late/ })).toBeDefined();
});

test('a task update is one line', () => {
  render(<Tasks item={{ kind: 'tasks', id: 't1', done: 2, total: 7, now: 'Writing the test' }} />);

  expect(screen.getByTestId('tasks').textContent).toBe('Tasks updated · 2 of 7 done · now: Writing the test');
});

test('a notice is a bar with a colored edge, and a Limit shows its reset time', () => {
  render(
    <>
      <Notice item={{ kind: 'notice', id: 'n1', tone: 'warn', text: 'Five hour limit reached', resetsAt: Date.parse('2026-10-02T14:05:00.000Z') / 1000 }} />
      <Notice item={{ kind: 'notice', id: 'n2', tone: 'error', text: 'API Error: 529 overloaded', resetsAt: null }} />
    </>,
  );

  const [limit, error] = screen.getAllByRole('note');
  expect(limit?.textContent).toBe(`Five hour limit reached · resets ${resetTime(Date.parse('2026-10-02T14:05:00.000Z'), Date.now())}`);
  expect(limit?.className).toContain('border-l-acc');
  expect(error?.className).toContain('border-l-red');
});

test('an interrupt shows "Interrupted by you" with its time', () => {
  render(<Interrupt item={{ kind: 'interrupt', id: 'i1', time: '2026-10-02T22:06:00.000Z' }} />);

  expect(screen.getByText('Interrupted by you · 2 Oct 22:06')).toBeDefined();
});

test('a message from another Session is a quote block with its sender and its text', () => {
  render(<Message item={{ kind: 'message', id: 'm1', from: 'Build manager', text: 'Made-up **order**.' }} />);

  expect(screen.getByTestId('message').tagName).toBe('BLOCKQUOTE');
  expect(screen.getByTestId('message').textContent).toBe('Message from Build managerMade-up order.');
});

test('a Subagent report is a folded line, and a click opens the report', () => {
  render(<Report item={{ kind: 'report', id: 'r1', title: 'helper reported back', text: 'The made-up check passed.', time: '2026-10-02T15:00:00.000Z' }} />);

  expect(screen.queryByText('The made-up check passed.')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /helper reported back/ }));
  expect(screen.getByText('The made-up check passed.')).toBeDefined();
});

test('a child Session line names the child Session, and Open opens it', () => {
  const openSession = vi.fn();
  withActions(<Child item={{ kind: 'child', id: 'child-b', sessionId: 'b', name: 'Second helper' }} />, { openSession });

  expect(screen.getByTestId('child').textContent).toBe('Started the child Session Second helperOpen');
  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
  expect(openSession).toHaveBeenCalledWith('b', { newTab: false });
});

test('the compaction divider shows the tokens before and after, the time, and the trigger, with the summary folded', () => {
  render(<Compaction item={{ kind: 'compaction', id: 'k1', preTokens: 349100, postTokens: 19300, ms: 121000, trigger: 'manual', summary: 'The made-up summary.' }} />);

  const divider = screen.getByRole('button', { name: /Conversation compacted/ });
  expect(divider.textContent).toBe('Conversation compacted · 349.1k → 19.3k tokens · 2m 1s · manual');
  expect(screen.queryByText('The made-up summary.')).toBeNull();
  fireEvent.click(divider);
  expect(screen.getByText('The made-up summary.')).toBeDefined();
});

test('a change of the model or the effort is one quiet line with the name of the model', () => {
  const { rerender } = render(<Command row={{ kind: 'command', id: 'c1', command: '/model claude-opus-5-6', output: 'Set model to `claude-opus-5-6`', time: null }} />);
  expect(screen.getByTestId('setting-line').textContent).toBe('Model: Opus 5.6');
  expect(screen.queryByTestId('command')).toBeNull();
  const lines: Array<[string, string, string]> = [
    ['/model', 'Set model to `Sonnet 5.5` and saved as your default for new sessions with `high` effort', 'Model: Sonnet 5.5 · effort high · also the default for new Sessions'],
    ['/model opus', 'Set model to Opus.\nSaved as the default.', 'Model: Opus · also the default for new Sessions'],
    ['/model', 'Set the model to opus.', 'Model: Opus'],
    ['/model', 'Kept the model.', 'Model: not changed'],
    ['/effort high', 'Set effort level to high (this session only): Comprehensive', 'Effort: high'],
  ];
  for (const [command, output, line] of lines) {
    rerender(<Command row={{ kind: 'command', id: 'c1', command, output, time: null }} />);
    expect(screen.getByTestId('setting-line').textContent).toBe(line);
  }
});

test('a slash command is a mono bubble with the first line of its output under it, and a click opens the rest', () => {
  render(<Command row={{ kind: 'command', id: 'c1', command: '/review opus', output: 'Set model to Opus.\nSaved as the default.', time: null }} />);

  const name = screen.getByText('/review');
  expect(name.className).toContain('text-acc2');
  expect(name.parentElement?.textContent).toBe('/review opus');
  expect(name.parentElement?.parentElement?.className).toContain('font-mono');
  expect(screen.queryByText('Saved as the default.')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^Set model to Opus\.\s?· 1 more line$/ }));
  expect(screen.getByText('Saved as the default.')).toBeDefined();
});

test('a ! command is a mono bubble with an orange !, and its output is a dark block with the time and the folder', () => {
  render(<Shell row={{ kind: 'shell', id: 's1', command: 'git log -1', output: '4c1d2ab Made-up commit', error: false, time: '2026-10-02T15:01:00.000Z', folder: 'C:\\work\\demo' }} />);

  expect(screen.getByText('!').className).toContain('text-acc');
  expect(screen.getByText('4c1d2ab Made-up commit').className).toContain('bg-well');
  expect(screen.getByText('2 Oct 15:01 · ran in C:\\work\\demo')).toBeDefined();
});

test('the output of a ! command scrolls in the max height of tool output, and the outputs of a tool call, a slash command, and a ! command each have Copy', async () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  withActions(
    <>
      <ToolCalls calls={[tool('t1')]} />
      <Command row={{ kind: 'command', id: 'c1', command: '/review opus', output: 'Set model to Opus.\nSaved.', time: null }} />
      <Shell row={{ kind: 'shell', id: 's1', command: 'git log -1', output: '4c1d2ab Made-up commit', error: false, time: null, folder: null }} />
    </>,
    { output: async () => 'one\ntwo' },
  );
  fireEvent.click(screen.getByRole('button', { name: /Read/ }));
  await waitFor(() => expect(screen.getByTestId('tool-output').textContent).toBe('one\ntwo'));

  expect(screen.getByTestId('shell-output').className).toContain('max-h-80 overflow-auto');
  for (const button of screen.getAllByRole('button', { name: 'Copy' })) fireEvent.click(button);
  expect(writeText.mock.calls).toEqual([['one\ntwo'], ['Set model to Opus.\nSaved.'], ['4c1d2ab Made-up commit']]);
  vi.unstubAllGlobals();
});

test('the output of a web search has no raw list of links, because its card shows them as links', async () => {
  withActions(<ToolCalls calls={[tool('t1', { name: 'WebSearch', label: 'WebSearch', argument: 'clock format' })]} />, { output: async () => 'Web search results for query: "clock format"\n\nLinks: [{"title":"A page","url":"https://example.com/a"}]\n\nThe format has 24 hours.' });
  fireEvent.click(screen.getByRole('button', { name: /Web search/ }));
  await waitFor(() => expect(screen.getByTestId('tool-output').textContent).toBe('Web search results for query: "clock format"\n\nThe format has 24 hours.'));
});

test('a call that gave only a picture shows no empty output box under it, and a call that gave nothing says so with no Copy button', async () => {
  withActions(<ToolCalls calls={[tool('t1', { images: 1, result: 'picture' }), tool('t2', { name: 'mcp__docs__save', label: 'docs: save' })]} />, { output: async () => '' });
  fireEvent.click(screen.getByRole('button', { name: /Read/ }));
  await waitFor(() => expect(screen.queryByTestId('tool-output')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: /docs: save/ }));
  await waitFor(() => expect(screen.getByTestId('tool-output').textContent).toBe('No output.'));
  expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
});

test('an open tool call shows a wait while its output loads', async () => {
  withActions(<ToolCalls calls={[tool('t1')]} />, { output: () => new Promise(() => {}) });
  fireEvent.click(screen.getByRole('button', { name: /Read/ }));
  expect(await within(screen.getByTestId('tool-output')).findByText('Reading the output…')).toBeTruthy();
});

test('a tool call that is open while it runs reads its output again when its result comes', async () => {
  const output = vi.fn(async (): Promise<string | null> => null);
  const running = tool('t1', { name: 'Bash', label: 'Bash', argument: 'npm test', result: null, activity: 'npm test' });
  const view = withActions(<ToolCalls calls={[running]} />, { output });
  fireEvent.click(screen.getByRole('button', { name: /Bash/ }));
  await waitFor(() => expect(screen.getByTestId('tool-output').textContent).toBe('No output yet. The tool call still runs.'));

  output.mockImplementation(async () => 'all tests pass');
  const { activity: _activity, ...done } = running;
  view.rerender(<ChatContext value={{ output, openSession: () => {}, load: () => {}, focus: null, view: 'normal', page: () => {} }}><ToolCalls calls={[{ ...done, result: 'exit 0' }]} /></ChatContext>);
  await waitFor(() => expect(screen.getByTestId('tool-output').textContent).toBe('all tests pass'));
});

test('a notice that needs a sign-in has Sign in; after the sign-in works it says so and offers to send the last Prompt again', () => {
  const start = vi.fn();
  const resend = vi.fn();
  const item: ChatNotice = { kind: 'notice', id: 'n1', tone: 'error', text: 'Failed to authenticate. API Error: 403 Attention Required! | Cloudflare', resetsAt: null, signIn: true };
  const show = (state: 'ready' | 'running' | 'done' | 'sent', notice = item) =>
    render(
      <ChatContext value={{ output: async () => null, openSession: () => {}, load: () => {}, focus: null, view: 'normal', page: () => {}, signIn: { state: () => state, start, resend } }}>
        <Notice item={notice} />
      </ChatContext>,
    );

  show('ready');
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(start).toHaveBeenCalledWith('n1');
  expect(screen.getByRole('note').className).toContain('border-l-red');
  cleanup();

  show('done');
  expect(screen.getByRole('note').textContent).toContain('The sign-in worked.');
  expect(screen.getByRole('note').className).toContain('border-l-green');
  expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Send the last Prompt again' }));
  expect(resend).toHaveBeenCalledTimes(1);
  cleanup();

  show('sent');
  expect(screen.getByRole('note').textContent).toContain('The sign-in worked.');
  expect(screen.queryAllByRole('button')).toHaveLength(0);
  cleanup();

  const { signIn: _, ...plain } = item;
  show('ready', plain);
  expect(screen.queryAllByRole('button')).toHaveLength(0);
});

test('the newest error has Try again and Mark as read, an error that you saw keeps Try again, an error that needs a sign-in has no Try again, and an older error has no button', () => {
  const again = vi.fn(async () => {});
  const run = vi.fn();
  const item: ChatNotice = { kind: 'notice', id: 'n1', tone: 'error', text: 'API Error: 529 Overloaded', resetsAt: null };
  const show = (notice: string, own = item, read = false) =>
    render(
      <ChatContext value={{ output: async () => null, openSession: () => {}, load: () => {}, focus: null, view: 'normal', page: () => {}, signIn: { state: () => 'ready', start: vi.fn(), resend: vi.fn() }, markRead: { notice, run: read ? undefined : run, again } }}>
        <Notice item={own} />
      </ChatContext>,
    );
  const names = (): Array<string | null> => screen.queryAllByRole('button').map((button) => button.textContent);

  show('n1');
  expect(names()).toEqual(['Try again', 'Mark as read']);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(again).toHaveBeenCalledTimes(1);
  cleanup();
  show('n1', item, true);
  expect(names()).toEqual(['Try again']);
  cleanup();
  show('n1', { ...item, signIn: true });
  expect(names()).toEqual(['Sign in', 'Mark as read']);
  cleanup();
  show('n2');
  expect(names()).toEqual([]);
});

test('a sign-in that runs shows its wait next to Sign in until the sign-in ends', () => {
  const item: ChatNotice = { kind: 'notice', id: 'n1', tone: 'error', text: 'Failed to authenticate.', resetsAt: null, signIn: true };
  render(
    <ChatContext value={{ output: async () => null, openSession: () => {}, load: () => {}, focus: null, view: 'normal', page: () => {}, signIn: { state: () => 'running', start: vi.fn(), resend: vi.fn() } }}>
      <Notice item={item} />
    </ChatContext>,
  );
  expect(screen.getByRole('status').textContent).toBe('The sign-in runs in the terminal pane…');
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
});

test('a web address in a notice is a link, without the punctuation after it', () => {
  render(<Notice item={{ kind: 'notice', id: 'n1', tone: 'error', text: 'Manage it at https://example.com/usage?from=a, or look at (https://example.com/help).', resetsAt: null }} />);
  expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['https://example.com/usage?from=a', 'https://example.com/help']);
  expect(screen.getByRole('note').textContent).toBe('Manage it at https://example.com/usage?from=a, or look at (https://example.com/help).');
});
