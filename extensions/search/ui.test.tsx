import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { PageProps, SearchList, SearchResult, UiApi } from '@harness/extension-api';
import { defaultChoices, upgraded, type shared } from './shared.ts';
import definition, { askAtOnce, marksOf, pickScope, searchDelayMs, searchingAfterMs } from './ui.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const now = Date.now();

const result = (sessionId: string, fields: Partial<SearchResult> = {}): SearchResult => ({
  sessionId,
  origin: 'harness',
  name: 'Tune the alpha filter',
  archived: true,
  unimportant: true,
  project: { name: 'motor', path: 'C:\\work\\motor' },
  lastActivity: now - 2 * 60 * 60 * 1000,
  created: null,
  length: 12,
  size: 2048,
  hits: 3,
  snippets: [{ kind: 'reply', text: '…the alpha filter is next…', marks: [[5, 10]], sidePath: true }],
  ...fields,
});

function setup({ list = { results: [result('s1')], total: 1, resultProjects: 1, part: 0, projects: [] } as SearchList | (() => SearchList), progress = { building: false, done: 0, total: 0 } as { building: boolean; done: number; total: number; down?: boolean }, state = null as unknown, data: extraData = {} as Record<string, unknown> } = {}) {
  const calls: Array<[string, unknown]> = [];
  const openSession = vi.fn();
  const openSessionMenu = vi.fn();
  const data: Record<string, unknown> = { progress, last: null, changes: 0, ...extraData };
  const api = {
    name: 'search',
    useData: (name: string) => data[name],
    call: async (action: string, input: unknown) => {
      calls.push([action, input]);
      return action === 'list' ? (typeof list === 'function' ? list() : list) : {};
    },
    openPage: vi.fn(),
    openSession,
    openSessionMenu,
    useSearchBox: () => () => {},
    ProjectFilter: ({ off, onChange }: { off: string[]; onChange(off: string[], none: boolean): void }) => (
      <button type="button" onClick={() => onChange([...off, 'P:/motor'], false)}>
        Projects filter
      </button>
    ),
    DateFilter: () => <span>Date filter</span>,
    Checkbox: ({ checked, onChange, children }: { checked: boolean; onChange(checked: boolean): void; children: React.ReactNode }) => (
      <button type="button" aria-pressed={checked} onClick={() => onChange(!checked)}>
        {children}
      </button>
    ),
    Spinner: () => <span data-testid="spinner" />,
    Wait: ({ text }: { text: string }) => <p role="status">{text}</p>,
    GlyphWater: () => null,
    ModelChips: () => <span data-testid="model-chips" />,
    usePeerDevices: () => [],
    useThisPc: () => 'this PC',
    usePeerProjects: () => ({ home: (_device: string, project: object) => project, folders: () => [] }),
  } as unknown as UiApi<typeof shared>;
  const half = definition.setup(api);
  const Page = half.pages?.[0]?.component as (props: PageProps) => React.JSX.Element;
  function Host() {
    const [current, setCurrent] = useState<unknown>(state);
    return <Page state={current} setState={setCurrent} />;
  }
  const view = render(<Host />);
  return { calls, openSession, openSessionMenu, half, data, rerender: () => view.rerender(<Host />) };
}

const flush = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

test('the boxes show their hints, and the scope row shows All and each kind, with All picked by default', async () => {
  setup();
  expect(screen.getByRole('searchbox', { name: 'Main box' }).getAttribute('placeholder')).toBe('Text: word "exact phrase" -without');
  expect(screen.getByRole('searchbox', { name: 'Name box' }).getAttribute('placeholder')).toBe('Name: word -without');
  const scope = screen.getByRole('group', { name: 'Search scope' });
  expect(within(scope).getAllByRole('button').map((button) => [button.textContent, button.getAttribute('aria-pressed')])).toEqual([
    ['All', 'true'],
    ['My messages', 'false'],
    ["Claude's replies", 'false'],
    ['Names', 'false'],
    ['Thinking', 'false'],
    ['Tool calls', 'false'],
    ['Tool output', 'false'],
    ['Subagents', 'false'],
  ]);
  await flush();
});

test('an empty Search scope that an older build saved loads as All', async () => {
  setup({ data: { last: { ...defaultChoices, scope: [] } } });
  const scope = screen.getByRole('group', { name: 'Search scope' });
  expect(within(scope).getAllByRole('button', { pressed: true }).map((button) => button.textContent)).toEqual(['All']);
  await flush();
});

test('a click picks one kind, Ctrl+click adds or removes a kind but never the last one, and All picks every kind', () => {
  const all = ['name', 'prompt', 'reply', 'thinking', 'tool-call', 'tool-output', 'subagent'] as const;
  expect(pickScope(all, 'prompt', false)).toEqual(['prompt']);
  expect(pickScope(['prompt', 'reply'], 'thinking', false)).toEqual(['thinking']);
  expect(pickScope(all, 'prompt', true)).toEqual(['prompt']);
  expect(pickScope(['prompt'], 'reply', true)).toEqual(['prompt', 'reply']);
  expect(pickScope(['reply'], 'name', true)).toEqual(['name', 'reply']);
  expect(pickScope(['prompt', 'reply'], 'prompt', true)).toEqual(['reply']);
  expect(pickScope(['prompt'], 'prompt', true)).toEqual(['prompt']);
  expect(pickScope(['prompt'], 'all', false)).toEqual([...all]);
  expect(pickScope(['prompt'], 'all', true)).toEqual([...all]);
  expect(pickScope(all.filter((kind) => kind !== 'subagent'), 'subagent', true)).toEqual([...all]);
});

test('a row shows the Origin, the name with the Name box terms marked and the Marks, the snippets with their chip and side path, the Project, the activity, the Messages, the Size, and the Hits', async () => {
  setup({ state: { scope: ['name', 'reply'], sort: 'activity', reversed: false, filters: { projects: null, offProjects: [], from: null, to: null, origins: ['app', 'cli', 'rider', 'harness'], archived: true, unimportant: true }, noProjects: false, date: { range: 'all', from: null, to: null }, main: 'alpha', name: 'filter', scroll: 0, parts: 1 } });
  await flush();
  const row = await screen.findByTestId('search-result');
  expect(within(row).getByTestId('result-name').innerHTML).toBe('Tune the <mark class="bg-tint text-text">alpha</mark> <mark class="bg-tint text-text">filter</mark>');
  expect(row.textContent).toContain('Archived');
  expect(row.textContent).toContain('Unimportant');
  const snippet = within(row).getByTestId('snippet');
  expect(snippet.textContent).toBe("Claude's repliesside path…the alpha filter is next…");
  expect(within(snippet).getByText('alpha').tagName).toBe('MARK');
  expect(within(row).getByText('motor').getAttribute('title')).toBe('C:\\work\\motor');
  expect(row.textContent).toContain('2h');
  expect(row.textContent).toContain('2.0 KB');
  expect(screen.getByTestId('count-line').textContent).toBe('1 Session in 1 Project');
});

test('a click opens the Session, Ctrl+click and a middle-click open it in a new Tab, and a right-click opens the Session menu', async () => {
  const { openSession, openSessionMenu } = setup();
  await flush();
  const row = await screen.findByTestId('search-result');
  fireEvent.click(row);
  fireEvent.click(row, { ctrlKey: true });
  fireEvent(row, new MouseEvent('auxclick', { bubbles: true, button: 1 }));
  fireEvent.contextMenu(row, { clientX: 3, clientY: 4 });
  expect(openSession.mock.calls).toEqual([
    ['s1', { newTab: false }],
    ['s1', { newTab: true }],
    ['s1', { newTab: true }],
  ]);
  fireEvent.change(screen.getByRole('searchbox', { name: 'Main box' }), { target: { value: 'alpha' } });
  fireEvent.click(row);
  expect(openSession.mock.calls.at(-1)).toEqual(['s1', { newTab: false, at: { kind: 'hit', query: 'alpha' } }]);
  expect(openSessionMenu).toHaveBeenCalledWith('s1', { x: 3, y: 4 });
});

test('while the index builds, the count line shows the build progress, and the empty state says that the index is not complete', async () => {
  setup({ list: { results: [], total: 0, resultProjects: 0, part: 0, projects: [] }, progress: { building: true, done: 12, total: 40 } });
  await flush();
  expect(screen.getByTestId('count-line').textContent).toBe('Building the index: 12 of 40 transcripts. Search works on the built part.');
  expect(await screen.findByText('No matches yet. The index is still being built.')).toBeTruthy();
  expect(screen.queryByText('No matches')).toBeNull();
});

const empty: SearchList = { results: [], total: 0, resultProjects: 0, part: 0, projects: [] };

function held() {
  const answers: Array<(list: SearchList) => void> = [];
  return { list: () => new Promise<SearchList>((resolve) => answers.push(resolve)) as unknown as SearchList, answer: (list: SearchList) => act(async () => answers.splice(0).forEach((resolve) => resolve(list))) };
}

const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));

test('while the answer for the first query, a new text, or a filter change is not there, the page shows Searching after a short wait and never "No matches", and the old rows stay as busy rows', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const pending = held();
  setup({ list: pending.list });
  await wait(searchingAfterMs - 10);
  expect(screen.queryByTestId('searching')).toBeNull();
  expect(screen.queryByText('No matches')).toBeNull();
  expect(screen.queryAllByTestId('search-result')).toHaveLength(0);
  await wait(10);
  expect(screen.getByRole('status').textContent).toBe('Searching');
  await pending.answer(empty);
  expect(screen.queryByTestId('searching')).toBeNull();
  expect(screen.getByText('No matches')).toBeTruthy();

  fireEvent.change(screen.getByRole('searchbox', { name: 'Main box' }), { target: { value: 'alpha' } });
  expect(screen.queryByText('No matches')).toBeNull();
  await wait(searchingAfterMs);
  expect(screen.getByTestId('searching')).toBeTruthy();
  await pending.answer({ results: [result('s1')], total: 1, resultProjects: 1, part: 0, projects: [] });
  expect(screen.getAllByTestId('search-result')).toHaveLength(1);

  fireEvent.click(screen.getByRole('button', { name: 'Rider' }));
  await wait(searchingAfterMs);
  expect(screen.getByTestId('count-line').textContent).toBe('Searching');
  expect(screen.getAllByTestId('search-result')).toHaveLength(1);
  expect(screen.getByRole('table').getAttribute('aria-busy')).toBe('true');
  await pending.answer(empty);
  expect(screen.queryByTestId('searching')).toBeNull();
  expect(screen.getByText('No matches')).toBeTruthy();
});

test('a fast answer never shows Searching, and the index build progress does not show it either', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const { data, rerender } = setup({ progress: { building: true, done: 1, total: 40 } });
  const seen: boolean[] = [];
  const look = async (ms: number) => {
    await wait(ms);
    seen.push(screen.queryByTestId('searching') !== null);
  };
  await look(0);
  fireEvent.change(screen.getByRole('searchbox', { name: 'Main box' }), { target: { value: 'al' } });
  await look(100);
  fireEvent.change(screen.getByRole('searchbox', { name: 'Main box' }), { target: { value: 'alpha' } });
  await look(searchDelayMs);
  await look(searchingAfterMs);
  data.progress = { building: true, done: 30, total: 40 };
  rerender();
  await look(0);
  await look(2000);
  expect(seen).toEqual([false, false, false, false, false, false]);
  expect(screen.getAllByTestId('search-result')).toHaveLength(1);
});

test('while the search worker is down, the table shows an error line in place of "No matches"', async () => {
  setup({ list: { results: [], total: 0, resultProjects: 0, part: 0, projects: [] }, progress: { building: false, done: 40, total: 40, down: true } });
  await flush();

  expect((await screen.findByRole('alert')).textContent).toBe('Search does not work now: its worker stopped. The Harness starts it again.');
  expect(screen.queryByText('No matches')).toBeNull();
});

test('a search runs 160 ms after the last key, and at once after a chip change', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const { calls } = setup();
  await act(async () => void vi.advanceTimersByTime(0));
  const lists = (): number => calls.filter(([action]) => action === 'list').length;
  const before = lists();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Main box' }), { target: { value: 'al' } });
  fireEvent.change(screen.getByRole('searchbox', { name: 'Main box' }), { target: { value: 'alpha' } });
  await act(async () => void vi.advanceTimersByTime(searchDelayMs - 10));
  expect(lists()).toBe(before);
  await act(async () => void vi.advanceTimersByTime(20));
  expect(lists()).toBe(before + 1);
  expect(calls.at(-1)?.[1]).toMatchObject({ query: { main: 'alpha' } });
  fireEvent.click(screen.getByRole('button', { name: 'Thinking' }));
  await act(async () => void vi.advanceTimersByTime(0));
  expect(lists()).toBe(before + 2);
});

test('the commands open the page with All or Names, and the Tab label shows the query', () => {
  const { half } = setup();
  expect(half.commands?.map((command) => [command.name, command.keys?.keys])).toEqual([
    ['open', undefined],
    ['everything', ['Ctrl+Shift+F']],
    ['names', ['Ctrl+,']],
    ['down', ['Down']],
    ['up', ['Up']],
    ['openSelected', ['Enter']],
    ['openSelectedNewTab', ['Ctrl+Enter']],
  ]);
  expect(half.pages?.[0]?.label?.({ main: 'alpha', name: '', scope: [], sort: 'activity', reversed: false, filters: { projects: null, offProjects: [], from: null, to: null, origins: [], archived: true, unimportant: true }, noProjects: false, date: { range: 'all', from: null, to: null }, scroll: 0, parts: 1 })).toBe('alpha');
  expect(marksOf('build-script build', ['build', 'build-script'])).toEqual([
    [0, 12],
    [13, 18],
  ]);
});

test('the filters, the sort, and the Marks run the search at once and keep the last choices; a second click on a column header reverses it', async () => {
  const { calls } = setup();
  await flush();
  const lastList = (): Record<string, unknown> => calls.filter(([action]) => action === 'list').at(-1)?.[1] as Record<string, unknown>;
  fireEvent.click(screen.getByRole('button', { name: 'Projects filter' }));
  await flush();
  expect(lastList()).toMatchObject({ filters: { offProjects: ['P:/motor'], projects: null } });
  fireEvent.click(screen.getByRole('button', { name: 'Rider' }));
  await flush();
  expect((lastList().filters as { origins: string[] }).origins).toEqual(['app', 'cli', 'harness']);
  fireEvent.click(screen.getByRole('button', { name: 'Show Archived' }));
  await flush();
  expect(lastList()).toMatchObject({ filters: { archived: false } });
  fireEvent.click(screen.getByRole('button', { name: 'Size' }));
  await flush();
  expect(lastList()).toMatchObject({ sort: 'size', reversed: false });
  fireEvent.click(screen.getByRole('button', { name: /^Size/ }));
  await flush();
  expect(lastList()).toMatchObject({ sort: 'size', reversed: true });
  expect(calls.filter(([action]) => action === 'remember').at(-1)?.[1]).toMatchObject({ sort: 'size', reversed: true, filters: { archived: false, offProjects: ['P:/motor'] } });
});

test('a folded Fork shows as "+1 Fork" under its source, and a click shows its row', async () => {
  const withFork = { ...result('source'), forks: [result('fork-1', { name: 'The copied fork' })] };
  setup({ list: { results: [withFork], total: 1, resultProjects: 1, part: 0, projects: [] } });
  await flush();
  expect(screen.getAllByTestId('search-result')).toHaveLength(1);
  fireEvent.click(await screen.findByRole('button', { name: '+1 Fork' }));
  expect(screen.getAllByTestId('search-result').map((row) => row.dataset.session)).toEqual(['source', 'fork-1']);
});

test('the build progress asks a list at most once a second, not at each finished Session', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 10, 8, 12) });
  try {
    const { calls, data, rerender } = setup({ progress: { building: true, done: 1, total: 600 } });
    await flush();
    const before = calls.filter(([action]) => action === 'list').length;
    for (let done = 2; done <= 51; done++) {
      data.progress = { building: true, done, total: 600 };
      rerender();
      await flush();
    }
    expect(calls.filter(([action]) => action === 'list').length - before).toBeLessThanOrEqual(1);
  } finally {
    vi.useRealTimers();
  }
});

test('new matches show as an "N new · refresh" bar, and the rows do not move until the click', async () => {
  let current: SearchList = { results: [result('s1')], total: 1, resultProjects: 1, part: 0, projects: [] };
  const { data, rerender } = setup({ list: () => current });
  await flush();
  current = { results: [result('s2'), result('s1')], total: 2, resultProjects: 1, part: 0, projects: [] };
  data.changes = 1;
  rerender();
  await flush();
  expect(screen.getByTestId('new-bar').textContent).toBe('1 new · refresh');
  expect(screen.getAllByTestId('search-result').map((row) => row.dataset.session)).toEqual(['s1']);
  fireEvent.click(screen.getByTestId('new-bar'));
  await flush();
  expect(screen.getAllByTestId('search-result').map((row) => row.dataset.session)).toEqual(['s2', 's1']);
  expect(screen.queryByTestId('new-bar')).toBeNull();
});

test('a scroll to the end shows a wait while the next part of the results loads', async () => {
  let release: () => void = () => {};
  let asked = 0;
  setup({
    list: () => {
      asked += 1;
      if (asked === 1) return { results: [result('s1')], total: 2, resultProjects: 1, part: 0, projects: [] };
      return new Promise<SearchList>((resolve) => (release = () => resolve({ results: [result('s2')], total: 2, resultProjects: 1, part: 1, projects: [] }))) as unknown as SearchList;
    },
  });
  await flush();
  await flush();
  fireEvent.scroll(screen.getByTestId('search-results'));
  expect(screen.getByRole('status').textContent).toBe('Reading more results…');
  await act(async () => release());
  expect(screen.queryByRole('status')).toBeNull();
});

test('a refresh after a scroll keeps the loaded parts, so the next scroll reads the next part and skips no rows', async () => {
  const sessions = ['s1', 's2', 's3', 's4'];
  let total = 3;
  let asked: Array<[string, unknown]> = [];
  const { calls, data, rerender } = setup({
    list: () => {
      const { part } = asked.at(-1)?.[1] as { part: number };
      return { results: [result(sessions[part] ?? 'none')], total, resultProjects: 1, part, projects: [] };
    },
  });
  asked = calls;
  await flush();
  fireEvent.scroll(screen.getByTestId('search-results'));
  await flush();
  expect(screen.getAllByTestId('search-result').map((row) => row.dataset.session)).toEqual(['s1', 's2']);
  total = 4;
  data.changes = 1;
  rerender();
  await flush();
  fireEvent.click(screen.getByTestId('new-bar'));
  await flush();
  await flush();
  fireEvent.scroll(screen.getByTestId('search-results'));
  await flush();
  expect(screen.getAllByTestId('search-result').map((row) => row.dataset.session)).toEqual(['s1', 's2', 's3']);
});

test('a failed search shows its error and no Searching wait', async () => {
  setup({ list: () => Promise.reject(new Error('made-up search error')) as unknown as SearchList });
  await flush();
  await flush();
  expect(screen.getByRole('alert').textContent).toBe('The search failed: made-up search error');
  await new Promise((resolve) => setTimeout(resolve, searchingAfterMs + 20));
  expect(screen.queryByTestId('searching')).toBeNull();
});

test('Ask an agent asks the text of the search box at once, but not again while the same ask runs or after it found its answer', () => {
  const idle = { state: 'idle' as const, prompt: '' };
  expect(askAtOnce({ main: ' fix the build ', name: 'demo' }, idle)).toEqual({ ask: 'fix the build', find: true });
  expect(askAtOnce({ main: '', name: 'demo' }, idle)).toEqual({ ask: 'demo', find: true });
  expect(askAtOnce({ main: '', name: ' ' }, idle)).toEqual({ find: false });
  expect(askAtOnce({ main: 'fix the build', name: '' }, { state: 'running', prompt: 'fix the build' })).toEqual({ ask: 'fix the build', find: false });
  expect(askAtOnce({ main: 'fix the build', name: '' }, { state: 'done', prompt: 'fix the build' })).toEqual({ ask: 'fix the build', find: false });
  expect(askAtOnce({ main: 'fix the build', name: '' }, { state: 'failed', prompt: 'fix the build' })).toEqual({ ask: 'fix the build', find: true });
  expect(askAtOnce({ main: 'new words', name: '' }, { state: 'done', prompt: 'old words' })).toEqual({ ask: 'new words', find: true });
});

test('a stored sort by date becomes Best match one time, also after the Match sort of batch 14, and a pick after that stays', () => {
  const { best: _, ...old } = defaultChoices;
  expect(upgraded({ ...old, sort: 'activity', ranked: true })).toMatchObject({ sort: 'match', ranked: true, best: true });
  expect(upgraded({ ...old, sort: 'activity', reversed: true }).sort).toBe('activity');
  expect(upgraded({ ...old, sort: 'hits' }).sort).toBe('hits');
  expect(upgraded({ ...old, sort: 'activity', best: true }).sort).toBe('activity');
  expect(marksOf('We painted it', ['painting'], ['paint'])).toEqual([[3, 10]]);
});

test('the weak matches show under a row with their count, the typo words show in the count line, and Fix typos turns them off', async () => {
  const { calls } = setup({ list: { results: [result('s1'), result('s2', { weak: true }), result('s3', { weak: true })], total: 3, weak: 2, typos: [{ term: 'recieve', words: ['receive'] }], resultProjects: 1, part: 0, projects: [] } });
  await flush();
  const rows = [...document.querySelectorAll<HTMLElement>('[data-testid="search-result"], [data-testid="weak-row"]')].map((row) => row.dataset.session ?? row.dataset.testid);
  expect(rows).toEqual(['s1', 'weak-row', 's2', 's3']);
  expect(screen.getByTestId('weak-row').textContent).toBe('2 weak matches: the terms are far apart, only in tool calls or tool output, or only inside longer words');
  expect(screen.getByTestId('typo-line').textContent).toBe(' · "recieve" also finds "receive"');
  expect(screen.getByRole('button', { name: /^Best match/ })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Fix typos' }));
  await flush();
  expect(calls.filter(([action]) => action === 'list').at(-1)?.[1]).toMatchObject({ query: { typos: false } });
  expect(calls.filter(([action]) => action === 'remember').at(-1)?.[1]).toMatchObject({ typos: false, best: true });
});

test('a click on the text of a hit opens the Session at that message, and the rest of the row opens it at the first hit', async () => {
  const { openSession } = setup({ state: { ...defaultChoices, main: 'alpha', name: '', scroll: 0, parts: 1 }, list: { results: [result('s1', { snippets: [{ kind: 'reply', text: 'the alpha filter', marks: [[4, 9]], sidePath: false, uuid: 'r1' }] })], total: 1, resultProjects: 1, part: 0, projects: [] } });
  await flush();
  fireEvent.click(screen.getByTestId('snippet'));
  fireEvent.click(screen.getByTestId('result-name'));
  expect(openSession.mock.calls).toEqual([
    ['s1', { newTab: false, at: { kind: 'message', uuid: 'r1' } }],
    ['s1', { newTab: false, at: { kind: 'hit', query: 'alpha' } }],
  ]);
});
