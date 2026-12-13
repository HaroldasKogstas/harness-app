import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { useState, type ReactNode } from 'react';
import type { BusyButtonProps, ModuleProps, UiApi } from '@harness/extension-api';
import type { shared } from './shared.ts';
import definition from './ui.tsx';

afterEach(cleanup);

const environment = { pc: 'MADE-UP-PC', project: { name: 'demo', path: 'C:\\work\\demo' }, folder: 'C:\\work\\demo', extraFolders: ['C:\\work\\docs'], branch: 'feature/rail', worktree: 'rail-wt', engine: '2.1.316' };
const outputs = Array.from({ length: 7 }, (_, i) => ({ path: `C:\\notes\\f${i}.md`, name: `f${i}.md`, folder: 'C:\\notes', exists: i !== 1 }));

function FakeBusyButton({ busy, busyText, children, onClick, disabled, ...rest }: BusyButtonProps) {
  const [running, setRunning] = useState(false);
  const on = busy === true || running;
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled === true || on}
      onClick={(event) => {
        const result = onClick?.(event);
        if (result instanceof Promise) {
          setRunning(true);
          void result.finally(() => setRunning(false));
        }
      }}
    >
      {on ? busyText : children}
    </button>
  );
}

const parts = { Wait: ({ text }: { text: string }) => <p role="status">{text}</p>, Spinner: () => <span data-testid="spinner" />, BusyButton: FakeBusyButton, SortHeader: ({ children }: { children: ReactNode }) => <th>{children}</th>, SortMenu: () => null, useListSort: () => null, AutoCompact: () => null };

function setup(data: Record<string, unknown>) {
  const openPathMenu = vi.fn();
  const openPath = vi.fn();
  const showRail = vi.fn();
  const call = vi.fn(async () => ({}));
  const runDialog = vi.fn();
  const read = vi.fn((name: string) => data[name]);
  const popup: { close: (() => void) | null; inside?: (() => ReadonlyArray<Node | null | undefined>) | undefined } = { close: null };
  const usePopup = (close: (() => void) | null, inside?: () => ReadonlyArray<Node | null | undefined>): void => void Object.assign(popup, { close, inside });
  const api = { ...parts, name: 'session-rail', useData: read, openPathMenu, openPath, showRail, call, runDialog, usePopup } as unknown as UiApi<typeof shared>;
  const half = definition.setup(api);
  const part = (id: string, kind: 'component' | 'header') => half.modules?.find((module) => module.id === id)?.[kind] as (props: ModuleProps) => React.JSX.Element;
  return { half, read, openPathMenu, openPath, showRail, call, runDialog, popup, show: (id: string, kind: 'component' | 'header' = 'component') => render(((Part) => <Part sessionId="s1" />)(part(id, kind))) };
}

test('the Extension gives the Context, Environment, and Outputs Modules of the rail', () => {
  expect(setup({}).half.modules?.map((module) => [module.id, module.place, module.title])).toEqual([
    ['context', 'rail', 'Context'],
    ['environment', 'rail', 'Environment'],
    ['mcp', 'rail', 'MCP servers'],
    ['tasks', 'rail', 'Background tasks'],
    ['outputs', 'rail', 'Outputs'],
  ]);
});

test('Environment shows This PC with its name on hover, the Project folder, the extra folders, the branch with the worktree, and the Engine version; a path opens the Path menu', () => {
  const { show, openPathMenu } = setup({ environment });
  show('environment');

  expect(screen.getByText('This PC').getAttribute('title')).toBe('MADE-UP-PC');
  expect(screen.getByRole('button', { name: /demo/ }).textContent).toContain('C:\\work\\demo');
  expect(screen.getByRole('button', { name: /docs/ })).toBeTruthy();
  expect(screen.getByText('feature/rail')).toBeTruthy();
  expect(screen.getByText('rail-wt')).toBeTruthy();
  expect(screen.getByText(/2\.1\.316/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /demo/ }));
  expect(openPathMenu).toHaveBeenCalledWith('C:\\work\\demo', expect.objectContaining({ sessionId: 's1' }));
});

test('Outputs shows 5 files, then "N more"; a click opens the file, the row menu opens the Path menu, a deleted file is marked, and the header gives the count', () => {
  const { show, openPath, openPathMenu } = setup({ outputs });
  show('outputs');

  expect(screen.getAllByRole('listitem')).toHaveLength(5);
  expect(screen.getAllByRole('listitem')[1]?.textContent).toContain('deleted');
  fireEvent.click(screen.getByRole('button', { name: 'f0.md' }));
  fireEvent.contextMenu(screen.getByRole('button', { name: 'f0.md' }), { clientX: 5, clientY: 6 });
  fireEvent.click(screen.getByRole('button', { name: '2 more' }));

  expect(openPath).toHaveBeenCalledWith('C:\\notes\\f0.md');
  expect(openPathMenu).toHaveBeenCalledWith('C:\\notes\\f0.md', { sessionId: 's1', at: { x: 5, y: 6 } });
  expect(screen.getAllByRole('listitem')).toHaveLength(7);
  cleanup();
  show('outputs', 'header');
  expect(screen.getByText('7')).toBeTruthy();
});

test('an executable file in Outputs says that a click shows it in Explorer', () => {
  const { show } = setup({ outputs: [{ path: 'C:\\Users\\me\\Downloads\\setup.exe', name: 'setup.exe', folder: 'C:\\Users\\me\\Downloads', exists: true }, ...outputs.slice(0, 1)] });
  show('outputs');

  const [exe, note] = screen.getAllByRole('listitem');
  expect(exe?.textContent).toContain('shows in Explorer');
  expect(note?.textContent).not.toContain('shows in Explorer');
});

const summary = { length: 93000, window: 1000000, percent: 9.3, usable: 41.833333333333336 };
const detail = {
  categories: [
    { id: 'system_prompt', name: 'System prompt', tokens: 3000, kind: 'used' as const },
    { id: 'mcp_tools', name: 'MCP tools', tokens: 12000, kind: 'used' as const },
    { id: 'messages', name: 'Messages', tokens: 78000, kind: 'used' as const },
    { id: 'mcp_tools_deferred', name: 'MCP tools (deferred)', tokens: 9000, kind: 'deferred' as const },
    { id: 'autocompact_buffer', name: 'Autocompact buffer', tokens: 33000, kind: 'buffer' as const },
    { id: 'free_space', name: 'Free space', tokens: 874000, kind: 'free' as const },
  ],
  totalTokens: 93000,
  maxTokens: 967000,
  rawMaxTokens: 1000000,
  memoryFiles: [],
  mcpTools: Array.from({ length: 30 }, (_, i) => ({ name: `tool${i}`, serverName: 'docs', tokens: 400 })),
  skills: [{ name: 'tdd', tokens: 200 }],
  agents: [],
};

test('Context shows the bar with the free space, the percent of usable, and the compact buffer, then the breakdown with its dots and the deferred rows, and lists that open out', () => {
  const { show } = setup({ context: summary, contextDetail: detail });
  show('context');

  expect(screen.getByRole('img', { name: '9% used' })).toBeTruthy();
  expect(screen.getByText('874k free')).toBeTruthy();
  expect(screen.getByText('41.8% of usable')).toBeTruthy();
  expect(screen.getByText('33k compact buffer')).toBeTruthy();
  const rows = [...(screen.getAllByRole('table')[0]?.querySelectorAll('tbody tr') ?? [])].map((row) => row.textContent);
  expect(rows).toEqual(['System prompt3k0.3%', 'MCP tools12k1.2%', 'Messages78k7.8%', 'MCP tools (deferred)9k0.9%']);
  expect(screen.getByText('MCP tools (30)')).toBeTruthy();
  expect(screen.queryByText(/Memory files \(/)).toBeNull();
  expect(screen.getByText('Skills (1)')).toBeTruthy();
  cleanup();
  show('context', 'header');
  expect(screen.getByText('93k / 1M')).toBeTruthy();
});

test('the Context bar fills to the used percent with the accent gradient, and stays full above 100 %', () => {
  for (const [percent, label, width] of [
    [0, '0% used', '0%'],
    [50, '50% used', '50%'],
    [95, '95% used', '95%'],
    [130, '130% used', '100%'],
  ] as const) {
    const { show } = setup({ context: { ...summary, percent }, contextDetail: null });
    show('context');
    expect(screen.getByRole('img', { name: label }).className).toContain('meter');
    expect(screen.getByTestId('context-fill').className).toBe('meter-fill');
    expect(screen.getByTestId('context-fill').style.width).toBe(width);
    cleanup();
  }
});

test('a context that is larger than its window shows 0 free, not a negative number', () => {
  const { show } = setup({ context: { ...summary, length: 1200000, percent: 120 }, contextDetail: null });
  show('context');

  expect(screen.getByText('0 free')).toBeTruthy();
});

test('the Context header reads only the summary, so a collapsed Module never asks for the breakdown', () => {
  const { show, read } = setup({ context: summary, contextDetail: detail });
  show('context', 'header');
  expect(read.mock.calls.map(([name]) => name)).toEqual(['context']);
});

test('with no Engine, Context shows the bar and the header from the context data, and the breakdown waits for the Session to run here', () => {
  const { show, openPathMenu } = setup({ context: summary, contextDetail: null });
  show('context');

  expect(screen.getByRole('img', { name: '9% used' })).toBeTruthy();
  expect(screen.getByText('Shows when the Session runs here')).toBeTruthy();
  expect(screen.queryAllByRole('row')).toHaveLength(0);
  cleanup();

  const withMemory = setup({ context: summary, contextDetail: { ...detail, memoryFiles: [{ path: 'C:\\work\\demo\\CLAUDE.md', tokens: 1200 }] } });
  withMemory.show('context');
  fireEvent.click(screen.getByRole('button', { name: /CLAUDE\.md/ }));
  expect(withMemory.openPathMenu).toHaveBeenCalledWith('C:\\work\\demo\\CLAUDE.md', expect.objectContaining({ sessionId: 's1' }));
  expect(openPathMenu).not.toHaveBeenCalled();
});

test('the context command, which the status line runs, shows the rail at the Context Module', async () => {
  const { half, showRail } = setup({});
  await half.commands?.find((command) => command.name === 'context')?.run({ sessionId: 's1' });
  expect(showRail).toHaveBeenCalledWith('session-rail.context');
});

const servers = [
  { name: 'docs', status: 'connected' as const, tools: 2, error: null },
  { name: 'tickets', status: 'needs-auth' as const, tools: 0, error: null },
  { name: 'broken', status: 'failed' as const, tools: 0, error: 'The made-up server ended.' },
  { name: 'quiet', status: 'disabled' as const, tools: 0, error: null },
];

test('MCP servers shows a chip with a dot, the name, and the tool count for each server, and the header says how many to fix or how many are on', () => {
  const { show } = setup({ mcp: servers });
  show('mcp');

  expect(screen.getAllByRole('button').map((chip) => [chip.textContent, chip.getAttribute('data-status')])).toEqual([
    ['docs2', 'connected'],
    ['tickets0', 'needs-auth'],
    ['broken0', 'failed'],
    ['quiet0', 'disabled'],
  ]);
  cleanup();
  show('mcp', 'header');
  expect(screen.getByText('2 to fix')).toBeTruthy();
  cleanup();
  setup({ mcp: [servers[0], servers[3]] }).show('mcp', 'header');
  expect(screen.getByText('1 on')).toBeTruthy();
});

test('a chip menu reconnects, turns off or on, signs in through a Terminal, and shows the error', async () => {
  const { show, call, runDialog } = setup({ mcp: servers });
  show('mcp');

  fireEvent.click(screen.getByRole('button', { name: /^docs/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Reconnect' }));
  fireEvent.click(screen.getByRole('button', { name: /^docs/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Turn off' }));
  fireEvent.click(screen.getByRole('button', { name: /^quiet/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Turn on' }));
  fireEvent.click(screen.getByRole('button', { name: /^tickets/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Sign in' }));
  fireEvent.click(screen.getByRole('button', { name: /^broken/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Show error' }));

  expect(call.mock.calls).toEqual([
    ['reconnect', { sessionId: 's1', name: 'docs' }],
    ['toggle', { sessionId: 's1', name: 'docs', enabled: false }],
    ['toggle', { sessionId: 's1', name: 'quiet', enabled: true }],
  ]);
  expect(runDialog).toHaveBeenCalledWith('mcp-login', { sessionId: 's1', server: 'tickets' });
  expect(screen.getByText('The made-up server ended.')).toBeTruthy();
});

test('an open chip menu is a popup that Esc closes, a pointer down outside its chip and itself closes it, and a closed one is not', () => {
  const { show, popup } = setup({ mcp: servers });
  show('mcp');
  expect(popup.close).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: /^docs/ }));
  expect(screen.getByRole('menu', { name: 'docs menu' })).toBeTruthy();
  const inside = (element: Element): boolean => popup.inside?.().some((part) => part?.contains(element) === true) === true;
  expect(inside(screen.getByRole('button', { name: /^docs/ }))).toBe(true);
  expect(inside(screen.getByRole('menuitem', { name: 'Reconnect' }))).toBe(true);
  expect(inside(screen.getByRole('button', { name: /^quiet/ }))).toBe(false);
  act(() => popup.close?.());

  expect(screen.queryByRole('menu')).toBeNull();
  expect(popup.close).toBeNull();
});

test('with no Engine, MCP servers waits for the Session to run here', () => {
  setup({ mcp: null }).show('mcp');
  expect(screen.getByText('Shows when the Session runs here')).toBeTruthy();
});

test('with no data, both Modules shrink to their title line', () => {
  const { show } = setup({ environment: null, outputs: [] });
  const { container } = show('environment');
  expect(container.textContent).toBe('');
  cleanup();
  expect(show('outputs').container.textContent).toBe('');
});

const now = Date.parse('2026-11-08T10:00:00.000Z');
const tasks = {
  running: [
    { id: 'sh1', kind: 'shell' as const, name: 'npm run dev', startedAt: now - 200_000, lastTool: null, summary: null },
    { id: 'ag1', kind: 'agent' as const, name: 'Review the diff', startedAt: now - 12_000, lastTool: 'Read', summary: 'Reading the files' },
  ],
  finished: [{ id: 'ag2', name: 'Check the tests', status: 'completed' as const, summary: 'All tests pass', durationMs: 4000, outputFile: 'C:\\out\\ag2.txt' }],
};

test('Background tasks shows a row for each running task with a live dot, its name, its run time, and Stop, and the header says how many run', () => {
  vi.useFakeTimers({ now, toFake: ['Date'] });
  try {
    const { show, call } = setup({ tasks });
    show('tasks');

    expect(screen.getAllByRole('listitem').map((row) => row.textContent)).toEqual(['npm run dev3m 20sStop', 'Review the diff12sStop']);
    expect(screen.getAllByTestId('live-dot')).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: 'Stop' })[0] as HTMLElement);
    expect(call).toHaveBeenCalledWith('stop', { sessionId: 's1', taskId: 'sh1' });
    cleanup();
    show('tasks', 'header');
    expect(screen.getByText('2 running')).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

test('"N finished" opens out to the finished tasks with their result and run time; a finished task opens in place with "Open output file"', () => {
  const { show, openPathMenu } = setup({ tasks });
  show('tasks');

  expect(screen.queryByText('All tests pass')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '1 finished' }));
  expect(screen.getByText('All tests pass')).toBeTruthy();
  expect(screen.getByText('4s')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Check the tests' }));
  fireEvent.click(screen.getByRole('button', { name: 'Open output file' }));
  expect(openPathMenu).toHaveBeenCalledWith('C:\\out\\ag2.txt', expect.objectContaining({ sessionId: 's1' }));
});

test('a shell opens in place with its last output, and a Subagent with its last tool and its summary', async () => {
  const { show, call } = setup({ tasks });
  call.mockResolvedValue({ text: 'made-up shell output' });
  show('tasks');

  fireEvent.click(screen.getByRole('button', { name: 'npm run dev' }));
  await waitFor(() => expect(screen.getByText('made-up shell output')).toBeTruthy());
  expect(call).toHaveBeenCalledWith('output', { sessionId: 's1', taskId: 'sh1' });
  fireEvent.click(screen.getByRole('button', { name: 'Review the diff' }));
  expect(screen.getByText('Read')).toBeTruthy();
  expect(screen.getByText('Reading the files')).toBeTruthy();
});

test('with no Engine, Background tasks waits for the Session to run here, and with no tasks it shrinks', () => {
  setup({ tasks: null }).show('tasks');
  expect(screen.getByText('Shows when the Session runs here')).toBeTruthy();
  cleanup();
  expect(setup({ tasks: { running: [], finished: [] } }).show('tasks').container.textContent).toBe('');
});

test('each Module of the rail shows a wait while its data loads, and the Session rail with no Session shows none', () => {
  const { show } = setup({});
  const waits: Array<[string, string]> = [
    ['context', 'Reading the context…'],
    ['environment', 'Reading the environment…'],
    ['mcp', 'Reading the MCP servers…'],
    ['tasks', 'Reading the background tasks…'],
    ['outputs', 'Reading the outputs…'],
  ];
  for (const [id, text] of waits) {
    show(id);
    expect(screen.getByRole('status').textContent).toBe(text);
    cleanup();
  }
  setup({ context: { percent: 10, window: 200_000, length: 20_000, usable: 12 } }).show('context');
  expect(screen.getByRole('status').textContent).toBe('Reading the context breakdown…');
});

test('Reconnect shows the spinner in the chip while it runs, Stop is busy while the task stops, and an opened shell waits for its first output', async () => {
  let reconnected: () => void = () => {};
  const { show, call } = setup({ mcp: servers, tasks });
  call.mockImplementation(((action: string) => (action === 'reconnect' ? new Promise<void>((resolve) => (reconnected = resolve)) : new Promise(() => {}))) as never);
  show('mcp');
  fireEvent.click(screen.getByRole('button', { name: /^docs/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Reconnect' }));
  expect(screen.getByRole('button', { name: /^docs/ }).querySelector('[data-testid="spinner"]')).not.toBeNull();
  await act(async () => reconnected());
  expect(screen.getByRole('button', { name: /^docs/ }).querySelector('[data-testid="spinner"]')).toBeNull();
  cleanup();
  show('tasks');
  fireEvent.click(screen.getAllByRole('button', { name: 'Stop' })[0] as HTMLElement);
  expect((screen.getByRole('button', { name: 'Stopping…' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'npm run dev' }));
  expect(screen.getByRole('status').textContent).toBe('Reading the output…');
});

test('a failed Reconnect ends the spinner of its chip and shows the error', async () => {
  const { show, call } = setup({ mcp: servers });
  call.mockImplementation((() => Promise.reject(new Error('made-up reconnect error'))) as never);
  show('mcp');
  fireEvent.click(screen.getByRole('button', { name: /^docs/ }));
  await act(async () => fireEvent.click(screen.getByRole('menuitem', { name: 'Reconnect' })));
  expect(screen.getByRole('button', { name: /^docs/ }).querySelector('[data-testid="spinner"]')).toBeNull();
  expect(screen.getByText('docs: made-up reconnect error')).toBeTruthy();
});
