import { useState, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { peerWaitMs, type FilterMenuProps, type PageProps, type SearchList, type SearchResult, type SelectProps, type UiApi } from '@harness/extension-api';
import { defaultChoices, upgraded, type shared } from './shared.ts';
import definition, { askAtOnce, marksOf, pickScope, plainPart, searchDelayMs, searchingAfterMs } from './ui.tsx';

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

type PageBox = { focus(): void; select?(): void };
let pageBox: PageBox | null = null;

function setup({ list = { results: [result('s1')], total: 1, resultProjects: 1, part: 0, projects: [] } as SearchList | (() => SearchList), progress = { building: false, done: 0, total: 0 } as { building: boolean; done: number; total: number; down?: boolean }, state = null as unknown, data: extraData = {} as Record<string, unknown>, away = undefined as Pick<SearchList, 'results' | 'total' | 'resultProjects'> | undefined, device = undefined as (() => Promise<unknown>) | undefined, awayProjects = [] as SearchList['projects'], phone = false } = {}) {
  const calls: Array<[string, unknown]> = [];
  const openSession = vi.fn();
  const openSessionMenu = vi.fn();
  const data: Record<string, unknown> = { progress, last: null, changes: 0, ...extraData };
  const peers = away === undefined ? [] : [{ deviceId: 'travel-laptop', name: 'travel-laptop', online: true }];
  const api = {
    name: 'search',
    useData: (name: string) => data[name],
    call: async (action: string, input: unknown) => {
      calls.push([action, input]);
      return action === 'list' ? (typeof list === 'function' ? list() : list) : action === 'device' && device !== undefined ? device() : action === 'device' ? { state: 'ok', list: { weak: 0, near: 0, top: null, ...away } } : {};
    },
    openPage: vi.fn(),
    openSession,
    openSessionMenu,
    useSearchBox: () => (box: PageBox | null) => void (pageBox = box ?? pageBox),
    ProjectFilter: ({ projects, off, onChange }: { projects: SearchList['projects']; off: string[]; onChange(off: string[], none: boolean): void }) => (
      <button type="button" title={projects.map((project) => `${project.name} ${project.sessions}`).join(', ')} onClick={() => onChange([...off, 'P:/motor'], false)}>
        Projects filter
      </button>
    ),
    DateFilter: () => <span>Date filter</span>,
    FilterMenu: ({ groups, count }: FilterMenuProps) => (
      <div role="group" aria-label={`Filters ${count}`}>
        {groups.flatMap((group) =>
          group.items.map((item) => (
            <button key={item.id} type="button" aria-pressed={item.on} onClick={() => item.set(!item.on)}>
              {item.label}
            </button>
          )),
        )}
      </div>
    ),
    Select: ({ shown }: SelectProps) => <span>{shown}</span>,
    Icon: () => null,
    usePhone: () => phone,
    PhoneTitle: ({ back }: { back?: (() => void) | undefined }) => (back === undefined ? null : <button type="button" onClick={back}>Back</button>),
    PhoneActions: ({ children }: { children: ReactNode }) => children,
    PhoneMenu: () => null,
    Spinner: () => <span data-testid="spinner" />,
    Wait: ({ text }: { text: string }) => <p role="status">{text}</p>,
    GlyphWater: () => null,
    ModelChips: () => <span data-testid="model-chips" />,
    canCall: () => true,
    DeviceIcon: () => null,
    StartedMark: () => null,
    DeviceFilter: () => null,
    usePeerDevices: () => peers,
    usePeerProjects: () => ({ home: (_device: string, project: object) => project, folders: () => [], list: () => awayProjects }),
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

test('Back to the Search page shows its last results at once, before the search answers again', async () => {
  const found: SearchList = { results: [result('s1')], total: 1, resultProjects: 1, part: 0, projects: [] };
  let answers = true;
  const { half } = setup({ list: () => (answers ? found : (new Promise(() => {}) as never)) });
  await flush();
  expect(screen.getByText('Tune the alpha filter')).toBeTruthy();
  cleanup();
  answers = false;
  const Page = half.pages?.[0]?.component as (props: PageProps) => React.JSX.Element;
  render(<Page state={undefined} setState={() => {}} />);
  expect(screen.getByText('Tune the alpha filter')).toBeTruthy();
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

test('a row shows the name with the Name box terms marked and the Marks, the Origin, the snippets with their label and side path, the Project, the activity, the Messages, the Size, and the Hits', async () => {
  setup({ state: { scope: ['name', 'reply'], sort: 'activity', reversed: false, filters: { projects: null, offProjects: [], from: null, to: null, origins: ['app', 'cli', 'rider', 'harness'], archived: true, unimportant: true }, noProjects: false, date: { range: 'all', from: null, to: null }, main: 'alpha', name: 'filter', scroll: 0, parts: 1 } });
  await flush();
  const row = await screen.findByTestId('search-result');
  expect(within(row).getByTestId('result-name').innerHTML).toBe('Tune the <mark class="bg-tint text-text">alpha</mark> <mark class="bg-tint text-text">filter</mark>');
  expect(row.textContent).toContain('Archived');
  expect(row.textContent).toContain('Unimportant');
  const snippet = within(row).getByTestId('snippet');
  expect(snippet.textContent).toBe('Claudeside path…the alpha filter is next…');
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
  expect(openSessionMenu).toHaveBeenCalledWith('s1', { x: 3, y: 4 }, {});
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
  expect(screen.getByText(/^Nothing to search yet/)).toBeTruthy();

  fireEvent.change(screen.getByRole('searchbox', { name: 'Main box' }), { target: { value: 'alpha' } });
  expect(screen.queryByTestId('no-matches')).toBeNull();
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

  expect((await screen.findByRole('alert')).textContent).toBe('Search stopped. It starts again by itself.');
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

test('the text of the Session list replaces the text and the name that the page held, also while the page shows', async () => {
  const { calls, half } = setup();
  await flush();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Main box' }), { target: { value: 'alpha' } });
  fireEvent.change(screen.getByRole('searchbox', { name: 'Name box' }), { target: { value: 'motor' } });
  await act(async () => void half.commands?.find((command) => command.name === 'open')?.run({ args: 'beta' }));
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, searchDelayMs + 20))));
  expect(screen.getByRole('searchbox', { name: 'Main box' })).toHaveProperty('value', 'beta');
  expect(screen.getByRole('searchbox', { name: 'Name box' })).toHaveProperty('value', '');
  expect(calls.filter(([action]) => action === 'list').at(-1)?.[1]).toMatchObject({ query: { main: 'beta', name: '' } });
});

test('on the phone, back from Ask an agent shows the results at the place that you left, with no focus in the box', async () => {
  setup({ phone: true, list: { results: ['s1', 's2', 's3'].map((id) => result(id)), total: 3, resultProjects: 1, part: 0, projects: [] } });
  await flush();
  screen.getByTestId('search-results').scrollTop = 420;
  fireEvent.click(screen.getByRole('button', { name: 'Ask an agent' }));
  expect(screen.queryByTestId('search-results')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByTestId('search-results').scrollTop).toBe(420);
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 40))));
  expect(document.activeElement?.tagName).not.toBe('INPUT');
});

test('from Ask an agent, the Search button and the search key of the page go back to the list, with the cursor in the box', async () => {
  setup();
  await flush();
  for (const again of [false, true]) {
    fireEvent.click(screen.getByRole('button', { name: 'Ask an agent' }));
    expect(screen.getByRole('heading', { name: 'Ask an agent' })).toBeTruthy();
    act(() => {
      pageBox?.focus();
      if (again) pageBox?.select?.();
    });
    expect(screen.getByRole('heading', { name: 'Search' })).toBeTruthy();
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 60))));
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Main box' }));
  }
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
  fireEvent.click(screen.getByRole('button', { name: 'Archived Sessions' }));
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

test('while a check for new matches runs, new lines start no second one, and the last lines get one check after it', async () => {
  let release: Array<() => void> = [];
  let slow = false;
  const answer: SearchList = { results: [result('s1')], total: 1, resultProjects: 1, part: 0, projects: [] };
  const { calls, data, rerender } = setup({ list: () => (slow ? (new Promise<SearchList>((resolve) => release.push(() => resolve(answer))) as unknown as SearchList) : answer) });
  await flush();
  const lists = (): number => calls.filter(([action]) => action === 'list').length;
  const before = lists();
  slow = true;
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'performance'] });
  try {
    for (const changes of [1, 2, 3, 4]) {
      data.changes = changes;
      rerender();
      await act(async () => void (await vi.advanceTimersByTimeAsync(1500)));
    }
    expect(lists()).toBe(before + 1);
    await act(async () => {
      for (const done of release.splice(0)) done();
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(lists()).toBe(before + 2);
  } finally {
    vi.useRealTimers();
  }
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

test('the button of the list tells that the agent still searches or is done until you look, and a click shows that run and asks nothing', async () => {
  const run = { prompt: 'the microphone', queries: [], results: [], error: null, startedAt: Date.now() + 60_000 };
  const { calls, data, rerender } = setup();
  await flush();
  const show = async (agent: unknown): Promise<void> => {
    data['agent'] = agent;
    rerender();
    await flush();
  };
  await show({ ...run, state: 'done', startedAt: 1 });
  expect(screen.getByRole('button', { name: 'Ask an agent' })).toBeTruthy();
  await show({ ...run, state: 'running' });
  expect(screen.getByRole('button', { name: 'The agent searches' })).toBeTruthy();
  await show({ ...run, state: 'done' });
  fireEvent.click(screen.getByRole('button', { name: 'The agent is done' }));
  await flush();
  expect((screen.getByRole('textbox', { name: 'Describe what you are looking for' }) as HTMLTextAreaElement).value).toBe('the microphone');
  fireEvent.click(screen.getByRole('button', { name: 'Back to the results' }));
  await flush();
  expect(screen.getByRole('button', { name: 'Ask an agent' })).toBeTruthy();
  expect(calls.some(([action]) => action === 'agentFind')).toBe(false);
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
  const { calls } = setup({ state: { ...defaultChoices, main: 'recieve', name: '', scroll: 0, parts: 1 }, list: { results: [result('s1'), result('s2', { weak: true }), result('s3', { weak: true })], total: 3, weak: 2, typos: [{ term: 'recieve', words: ['receive'] }], resultProjects: 1, part: 0, projects: [] } });
  await flush();
  const rows = [...document.querySelectorAll<HTMLElement>('[data-testid="search-result"], [data-testid="weak-row"]')].map((row) => row.dataset.session ?? row.dataset.testid);
  expect(rows).toEqual(['s1', 'weak-row', 's2', 's3']);
  expect(screen.getByTestId('weak-row').textContent).toBe('2 weaker matches');
  expect(screen.getByTestId('typo-line').textContent).toBe(' · "recieve" also finds "receive"');
  expect(screen.getByRole('button', { name: /^Best match/ })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Fix typos' }));
  await flush();
  expect(calls.filter(([action]) => action === 'list').at(-1)?.[1]).toMatchObject({ query: { typos: false } });
  expect(calls.filter(([action]) => action === 'remember').at(-1)?.[1]).toMatchObject({ typos: false, best: true });
});

test('the columns for the matches show only while a box holds words, and they come and go together with the rows', async () => {
  setup();
  await flush();
  const heads = () => screen.getAllByRole('columnheader').map((head) => head.textContent?.replace(/[↑↓]$/, ''));
  expect(heads()).not.toContain('Hits');
  expect(heads()).not.toContain('Best match');
  const type = (value: string): void => {
    fireEvent.change(screen.getByRole('searchbox', { name: 'Main box' }), { target: { value } });
  };
  const answered = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, searchDelayMs + 20))));
  type('boat');
  expect(heads()).not.toContain('Hits');
  await answered();
  expect(heads()).toContain('Hits');
  expect(heads()).toContain('Best match');
  type('');
  expect(heads()).toContain('Hits');
  await answered();
  expect(heads()).not.toContain('Hits');
});

test('a click on the text of a hit opens the Session at the hit in that message, and the rest of the row opens it at the first hit', async () => {
  const { openSession } = setup({ state: { ...defaultChoices, main: 'alpha', name: '', scroll: 0, parts: 1 }, list: { results: [result('s1', { snippets: [{ kind: 'reply', text: 'the alpha filter', marks: [[4, 9]], sidePath: false, uuid: 'r1' }] })], total: 1, resultProjects: 1, part: 0, projects: [] } });
  await flush();
  fireEvent.click(screen.getByTestId('snippet'));
  fireEvent.click(screen.getByTestId('result-name'));
  expect(openSession.mock.calls).toEqual([
    ['s1', { newTab: false, at: { kind: 'hit', query: 'alpha', uuid: 'r1' } }],
    ['s1', { newTab: false, at: { kind: 'hit', query: 'alpha' } }],
  ]);
});

test('a result of another PC opens on that PC at the text of its hit, and a right-click opens its Session menu', async () => {
  const hit = { kind: 'reply' as const, text: 'the alpha filter', marks: [[4, 9]] as Array<[number, number]>, sidePath: false, uuid: 'r9' };
  const { openSession, openSessionMenu } = setup({ state: { ...defaultChoices, main: 'alpha', name: '', scroll: 0, parts: 1 }, list: empty, away: { results: [result('far', { snippets: [hit] }), result('named', { snippets: [] }), result('deep', { snippets: [{ kind: 'subagent', text: 'the alpha run', marks: [[4, 9]], sidePath: false }] })], total: 3, resultProjects: 1 } });
  await flush();
  await flush();
  const [far, named, deep] = screen.getAllByTestId('search-result') as [HTMLElement, HTMLElement, HTMLElement];
  fireEvent.click(far);
  fireEvent.click(named);
  fireEvent.click(deep);
  fireEvent.contextMenu(far, { clientX: 3, clientY: 4 });
  expect(openSession.mock.calls).toEqual([
    ['far', { newTab: false, device: 'travel-laptop', at: { kind: 'hit', query: 'alpha', uuid: 'r9' } }],
    ['named', { newTab: false, device: 'travel-laptop' }],
    ['deep', { newTab: false, device: 'travel-laptop', at: { kind: 'hit', query: 'alpha' } }],
  ]);
  expect(openSessionMenu).toHaveBeenCalledWith('far', { x: 3, y: 4 }, { device: 'travel-laptop' });
});

test('the text of a reply shows without its Markdown signs', () => {
  expect(['…confusion, then the setup. **', "Two `parts`: ```ts code ## Zero setup: C# and #5 stay"].map(plainPart)).toEqual(['…confusion, then the setup. ', 'Two parts:  code Zero setup: C# and #5 stay']);
  expect(['| Model | Price | |---|:---:| | Opus | 5 | | Haiku | 1 |', '…-|---| | Opus', 'a || b --- c', 'git log | head - 3'].map(plainPart)).toEqual(['| Model | Price | Opus | 5 | Haiku | 1 |', '… | Opus', 'a || b --- c', 'git log | head - 3']);
});

test('Back shows the results at the scroll place and with the row that was open', async () => {
  const rows = ['s1', 's2', 's3'].map((id) => result(id));
  setup({ state: { ...defaultChoices, main: 'alpha', name: '', scroll: 420, parts: 1, row: 's2' }, list: { results: rows, total: 3, resultProjects: 1, part: 0, projects: [] } });
  await flush();
  expect(screen.getByTestId('search-results').scrollTop).toBe(420);
  expect(screen.getAllByTestId('search-result').map((row) => row.getAttribute('aria-current'))).toEqual([null, 'true', null]);
});

const shownRows = () => screen.queryAllByTestId('search-result').map((row) => row.dataset.session);

const found = (...results: SearchResult[]): SearchList => ({ results, total: results.length, resultProjects: 1, part: 0, projects: [] });

const ago = (id: string, minutes: number) => result(id, { lastActivity: now - minutes * 60_000 });

const answered = (...results: SearchResult[]) => ({ state: 'ok', list: { ...found(...results), weak: 0, near: 0, top: null } });

test('with a slow PC, the picked row and the scroll place stay when its rows come in above', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  let answer: (list: unknown) => void = () => {};
  setup({
    state: { ...defaultChoices, sort: 'activity', main: '', name: '', scroll: 420, parts: 1, row: 's2' },
    list: found(ago('s1', 1), ago('s2', 3), ago('s3', 5)),
    away: { results: [], total: 0, resultProjects: 1 },
    device: () => new Promise((resolve) => (answer = resolve)),
  });
  await wait(0);
  expect(shownRows()).toEqual([]);
  await wait(peerWaitMs);
  const picked = () => screen.getAllByTestId('search-result').find((row) => row.getAttribute('aria-current') === 'true')?.dataset.session;
  const list = screen.getByTestId('search-results');
  expect([shownRows(), picked(), list.scrollTop]).toEqual([['s1', 's2', 's3'], 's2', 420]);
  expect(screen.getByTestId('count-line').textContent).toBe('3 Sessions in 1 Project · asking travel-laptop');
  list.scrollTop = 777;
  await act(async () => answer(answered(ago('far1', 0), ago('far2', 2))));
  expect([shownRows(), picked(), list.scrollTop]).toEqual([['far1', 's1', 'far2', 's2', 's3'], 's2', 420]);
  expect(screen.getByTestId('count-line').textContent).toBe('5 Sessions in 2 Projects');
});

test('the Project filter holds the Projects of each PC that the page asks, with a joined Project as one entry', async () => {
  const own = { ...found(ago('s1', 1)), projects: [{ path: 'P:/motor', name: 'motor', sessions: 2 }, { path: 'P:/notes', name: 'notes', sessions: 1 }] };
  const awayProjects = [{ path: 'P:/motor', name: 'motor', sessions: 3 }, { path: 'D:/demo-game', name: 'demo-game', sessions: 4 }];
  const away = { results: [], total: 0, resultProjects: 0 };
  const entries = () => screen.getByRole('button', { name: 'Projects filter' }).title;
  const { rerender } = setup({ list: own, away, awayProjects });
  await flush();
  rerender();
  expect(entries()).toBe('motor 5, notes 1, demo-game 4');
  cleanup();
  setup({ list: own, away, awayProjects, state: { ...defaultChoices, device: 'travel-laptop', main: '', name: '', scroll: 0, parts: 1 } });
  await flush();
  expect(entries()).toBe('motor 3, demo-game 4');
});

test('a new text keeps the rows of both PCs until the new rows of both are there', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const answers: Array<(list: unknown) => void> = [];
  let own = found(ago('s1', 1));
  setup({ state: { ...defaultChoices, sort: 'activity', main: '', name: '', scroll: 0, parts: 1 }, list: () => own, away: { results: [], total: 0, resultProjects: 1 }, device: () => new Promise((resolve) => answers.push(resolve)) });
  await wait(0);
  await act(async () => answers.shift()?.(answered(ago('far1', 0))));
  expect(shownRows()).toEqual(['far1', 's1']);

  own = found(ago('s2', 1));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Main box' }), { target: { value: 'alpha' } });
  await wait(searchDelayMs);
  expect(shownRows()).toEqual(['far1', 's1']);
  await act(async () => answers.shift()?.(answered(ago('far2', 0))));
  expect(shownRows()).toEqual(['far2', 's2']);
});

test('Enter before the new rows are there opens the first new row, and more text takes it back', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const pending = held();
  const { openSession, half } = setup({ list: pending.list });
  const enter = () => act(async () => void half.commands?.find((command) => command.name === 'openSelected')?.run({}));
  await wait(0);
  await pending.answer(found(result('old')));
  const box = screen.getByRole('searchbox', { name: 'Main box' });
  fireEvent.change(box, { target: { value: 'al' } });
  await enter();
  expect(openSession).not.toHaveBeenCalled();
  fireEvent.change(box, { target: { value: 'alpha' } });
  await wait(searchDelayMs);
  await pending.answer(found(result('s1')));
  expect(openSession).not.toHaveBeenCalled();

  fireEvent.change(box, { target: { value: 'alphabet' } });
  await enter();
  await wait(searchDelayMs);
  await pending.answer(found(result('s2'), result('s3')));
  expect(openSession.mock.calls).toEqual([['s2', { newTab: false, at: { kind: 'hit', query: 'alphabet' } }]]);
});
