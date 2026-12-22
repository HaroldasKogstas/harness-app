import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { fullTime, type ListSort, type PageProps, type UiApi } from '@harness/extension-api';
import { defaultFilters, defaultSort, type ListAnswer, type ListRequest, type Row, type shared } from './shared.ts';
import definition, { filterDelayMs, groupHeight, layout, pageLabel, previewFrom, pageSize, rowAt, rowHeight } from './ui.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const now = Date.now();

const row = (key: string, fields: Partial<Row> = {}): Row => ({ key, place: 'sent', text: `Prompt ${key}`, sessionId: 's1', uuid: key, session: 'Fix the build', listed: true, project: { path: 'C:\\work\\demo', name: 'demo' }, time: now - 2 * 60 * 60 * 1000, first: false, ...fields });

const rows: Row[] = [
  row('a', { text: 'Fix the build', first: true }),
  row('b', { place: 'tab', text: 'Write the notes', sessionId: null, uuid: null, session: null, listed: false, time: now - 60_000 }),
  row('c', { text: `Run the tests\n${'and check each log\n'.repeat(4)}`, sessionId: 'gone', session: null, listed: false, project: null, time: null }),
];

const answer = (fields: Partial<ListAnswer> = {}): ListAnswer => ({ version: 1, total: rows.length, sent: 2, drafts: 1, from: 0, rows, groups: [], projects: [{ path: 'C:\\work\\demo', name: 'demo', sessions: 2 }], ...fields });

const noPeers: never[] = [];
const ownProjects = { home: (_device: string, project: { path: string; name: string }) => ({ ...project, here: false }), folders: () => [] };

function setup({ list = (_request: ListRequest): ListAnswer => answer(), state = null as unknown } = {}) {
  const calls: ListRequest[] = [];
  const api = {
    name: 'prompts',
    data: { changes: 0 } as Record<string, unknown>,
    sort: null as ListSort | null,
    useData: (name: string) => api.data[name],
    usePeerDevices: () => noPeers,
    usePeerProjects: () => ownProjects,
    usePeerData: () => noPeers,
    DeviceLines: () => null,
    call: async (action: string, input: ListRequest) => {
      calls.push(input);
      return list(input);
    },
    openPage: vi.fn(),
    openSession: vi.fn(),
    openSessionMenu: vi.fn(),
    openNewSessionPage: vi.fn(),
    copy: vi.fn(),
    useSearchBox: () => () => {},
    useListSort: () => api.sort,
    ProjectFilter: ({ off, onChange }: { off: string[]; onChange(off: string[], none: boolean): void }) => (
      <button type="button" onClick={() => onChange([...off, 'C:\\work\\demo'], false)}>
        Projects filter
      </button>
    ),
    SortMenu: ({ columns }: { columns: Array<{ id: string; name: string }> }) => <span data-testid="sort-menu">{columns.map((column) => column.name).join(',')}</span>,
    Checkbox: ({ checked, onChange, children }: { checked: boolean; onChange(checked: boolean): void; children: React.ReactNode }) => (
      <button type="button" aria-pressed={checked} onClick={() => onChange(!checked)}>
        {children}
      </button>
    ),
    Wait: ({ text }: { text: string }) => <p role="status">{text}</p>,
    GlyphWater: () => null,
  };
  const half = definition.setup(api as unknown as UiApi<typeof shared>);
  const Page = half.pages?.[0]?.component as (props: PageProps) => React.JSX.Element;
  const states: unknown[] = [];
  let showState = (_next: unknown): void => {};
  function Host() {
    const [current, setCurrent] = useState<unknown>(state);
    showState = setCurrent;
    return (
      <Page
        state={current}
        setState={(next) => {
          states.push(next);
          setCurrent(next);
        }}
      />
    );
  }
  const view = render(<Host />);
  return { api, calls, half, states, rerender: () => view.rerender(<Host />), show: (next: unknown) => act(() => showState(next)) };
}

const flush = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

const listed = () => screen.getAllByTestId('prompt-row').map((element) => element.dataset['key']);

test('the page reads the first page fresh with the default view: all Prompts and Drafts of all Projects, the newest first', async () => {
  const { calls } = setup();
  expect(screen.getByRole('status').textContent).toBe('Reading the Prompts…');
  await flush();
  expect(calls[0]).toEqual({ filters: defaultFilters, sort: defaultSort, from: 0, count: pageSize, fresh: true });
  expect(listed()).toEqual(['a', 'b', 'c']);
  expect(screen.getByTestId('count-line').textContent).toBe('2 Prompts · 1 Draft');
  const show = screen.getByRole('group', { name: 'Show' });
  expect(within(show).getAllByRole('button').map((button) => [button.textContent, button.getAttribute('aria-pressed')])).toEqual([
    ['All', 'true'],
    ['Sent', 'false'],
    ['Drafts', 'false'],
  ]);
  expect(screen.getByTestId('sort-menu').textContent).toBe('Date,Project,Session,Length');
  expect(screen.getByRole('searchbox', { name: 'Filter box' })).toBeTruthy();
});

test('each row shows its marks: Sent or Draft with its place, First, the Project, the Session, and the time', async () => {
  setup();
  await flush();
  const [sent, draft, gone] = screen.getAllByTestId('prompt-row').map((element) => within(element));
  expect(sent?.getByText('Sent')).toBeTruthy();
  expect(sent?.getByText('First').getAttribute('title')).toBe('The first Prompt of its Session');
  expect(sent?.getByTestId('prompt-project').getAttribute('title')).toBe('C:\\work\\demo');
  expect(sent?.getByTestId('prompt-session').textContent).toBe('Fix the build');
  expect(sent?.getByTitle(fullTime(rows[0]?.time ?? 0)).textContent).toBe('2h');
  expect(draft?.getByText('Draft')).toBeTruthy();
  expect(draft?.getByText('in an open Tab')).toBeTruthy();
  expect(draft?.getByTestId('prompt-session').textContent).toBe('New Session');
  expect(draft?.queryByRole('button', { name: 'Open' })).toBeNull();
  expect(gone?.getByTestId('prompt-project').textContent).toBe('No Project');
  expect(gone?.getByTestId('prompt-session').textContent).toBe('Session gone');
  expect(gone?.getByTitle('No time is known').textContent).toBe('–');
  expect((gone?.getByRole('button', { name: 'Open' }) as HTMLButtonElement).disabled).toBe(true);
});

test('the Show buttons, the chips, and the Project filter ask for a fresh list with the new filters and keep them in the page state', async () => {
  const { calls, states } = setup();
  await flush();
  fireEvent.click(screen.getByRole('button', { name: 'Drafts' }));
  await flush();
  expect(calls.at(-1)).toMatchObject({ filters: { ...defaultFilters, show: 'drafts' }, from: 0, fresh: true });
  fireEvent.click(screen.getByRole('button', { name: 'First Prompts only' }));
  await flush();
  expect(calls.at(-1)?.filters).toMatchObject({ show: 'drafts', first: true });
  fireEvent.click(screen.getByRole('button', { name: 'Bare commands' }));
  await flush();
  expect(calls.at(-1)?.filters.commands).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Projects filter' }));
  await flush();
  expect(calls.at(-1)?.filters.offProjects).toEqual(['C:\\work\\demo']);
  expect(states.at(-1)).toMatchObject({ show: 'drafts', first: true, commands: true, offProjects: ['C:\\work\\demo'], scroll: 0 });
});

test('the filter box asks for the list after a short delay, and the rows mark the words', async () => {
  vi.useFakeTimers();
  const { calls } = setup({ list: (request) => answer({ rows: request.filters.text === '' ? rows : [rows[0] as Row], total: request.filters.text === '' ? 3 : 1 }) });
  await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Filter box' }), { target: { value: 'build' } });
  await act(async () => void (await vi.advanceTimersByTimeAsync(filterDelayMs - 10)));
  expect(calls.at(-1)?.filters.text).toBe('');
  await act(async () => void (await vi.advanceTimersByTimeAsync(20)));
  expect(calls.at(-1)?.filters.text).toBe('build');
  expect(listed()).toEqual(['a']);
  expect(screen.getByTestId('prompt-text').querySelector('mark')?.textContent).toBe('build');
});

test('a new page state from Back, Forward, or the open command shows its own filter text in the filter box', async () => {
  const { calls, show } = setup({ state: { ...defaultFilters, text: 'build', scroll: 0 } });
  await flush();
  expect(screen.getByRole('searchbox', { name: 'Filter box' })).toHaveProperty('value', 'build');
  await show(undefined);
  await flush();
  expect(calls.at(-1)?.filters.text).toBe('');
  expect(screen.getByRole('searchbox', { name: 'Filter box' })).toHaveProperty('value', '');
  await show({ ...defaultFilters, text: 'tests', scroll: 0 });
  await flush();
  expect(calls.at(-1)?.filters.text).toBe('tests');
  expect(screen.getByRole('searchbox', { name: 'Filter box' })).toHaveProperty('value', 'tests');
});

test('the sort of the Sort menu goes to the server', async () => {
  const { api, calls, rerender } = setup();
  await flush();
  api.sort = { by: 'project', direction: 'asc' };
  rerender();
  await flush();
  expect(calls.at(-1)).toMatchObject({ sort: { by: 'project', direction: 'asc' }, fresh: true });
});

test('Copy copies the text, Use opens a new Tab with the text as its Draft in the Project of the row, and Open opens the Session at the Prompt', async () => {
  const { api } = setup();
  await flush();
  const first = within(screen.getAllByTestId('prompt-row')[0] as HTMLElement);
  fireEvent.click(first.getByRole('button', { name: 'Copy' }));
  expect(api.copy).toHaveBeenCalledWith('Fix the build');
  expect(first.getByRole('button', { name: 'Copied' })).toBeTruthy();
  fireEvent.click(first.getByRole('button', { name: 'Use' }));
  expect(api.openNewSessionPage).toHaveBeenCalledWith({ folder: 'C:\\work\\demo', text: 'Fix the build', newTab: true });
  fireEvent.click(first.getByRole('button', { name: 'Open' }));
  expect(api.openSession).toHaveBeenCalledWith('s1', { newTab: false, at: { kind: 'prompt', uuid: 'a' } });
  fireEvent.click(first.getByRole('button', { name: 'Open' }), { ctrlKey: true });
  expect(api.openSession).toHaveBeenLastCalledWith('s1', { newTab: true, at: { kind: 'prompt', uuid: 'a' } });
  const gone = within(screen.getAllByTestId('prompt-row')[2] as HTMLElement);
  fireEvent.click(gone.getByRole('button', { name: 'Use' }));
  expect(api.openNewSessionPage).toHaveBeenLastCalledWith({ text: rows[2]?.text, newTab: true });
  fireEvent.contextMenu(first.getByText('Fix the build', { selector: 'p' }), { clientX: 5, clientY: 6 });
  expect(api.openSessionMenu).toHaveBeenCalledWith('s1', { x: 5, y: 6 }, { device: null });
});

test('a long text shows two lines with More, and More opens the whole text and keeps it open in the page state', async () => {
  const { states } = setup();
  await flush();
  const long = within(screen.getAllByTestId('prompt-row')[2] as HTMLElement);
  expect(within(screen.getAllByTestId('prompt-row')[0] as HTMLElement).queryByRole('button', { name: 'More' })).toBeNull();
  expect(long.getByTestId('prompt-text').className).toContain('line-clamp-2');
  fireEvent.click(long.getByRole('button', { name: 'More' }));
  expect(long.getByRole('button', { name: 'Less' }).getAttribute('aria-expanded')).toBe('true');
  expect(long.getByTestId('prompt-text').className).not.toContain('line-clamp-2');
  expect(states.at(-1)).toMatchObject({ open: ['c'] });
});

test('a change of the Prompts reads the list again when the list is at the top, and shows a refresh bar when it is scrolled down', async () => {
  const { api, calls, rerender } = setup();
  await flush();
  const before = calls.length;
  api.data = { changes: 1 };
  rerender();
  await flush();
  expect(calls.length).toBe(before + 1);
  expect(calls.at(-1)?.fresh).toBe(true);
  const list = screen.getByTestId('prompt-list');
  list.scrollTop = 1000;
  api.data = { changes: 2 };
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 1100))));
  rerender();
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 1100))));
  expect(calls.length).toBe(before + 1);
  fireEvent.click(screen.getByTestId('changed-bar'));
  await flush();
  expect(calls.length).toBe(before + 2);
  expect(screen.queryByTestId('changed-bar')).toBeNull();
});

test('a later page comes when its rows scroll into view, and a new version of the list reads the first page again', async () => {
  const many = Array.from({ length: 250 }, (_, index) => row(`r${index}`));
  let version = 1;
  const { calls } = setup({ list: (request) => answer({ version, total: many.length, from: request.from, rows: many.slice(request.from, request.from + request.count) }) });
  await flush();
  expect(calls.map((call) => call.from)).toEqual([0]);
  const list = screen.getByTestId('prompt-list');
  list.scrollTop = 120 * rowHeight;
  fireEvent.scroll(list);
  await flush();
  expect(calls.map((call) => [call.from, call.fresh])).toEqual([
    [0, true],
    [100, false],
  ]);
  expect(screen.getAllByTestId('prompt-row').some((element) => element.dataset['key'] === 'r120')).toBe(true);
  version = 2;
  list.scrollTop = 210 * rowHeight;
  fireEvent.scroll(list);
  await flush();
  await flush();
  expect(calls.map((call) => [call.from, call.fresh]).slice(2)).toEqual([
    [200, false],
    [0, true],
    [200, false],
  ]);
  expect(screen.getAllByTestId('prompt-row').some((element) => element.dataset['key'] === 'r210')).toBe(true);
});

test('the arrow keys move the selected row from the filter box, Enter opens it at its Prompt, and Enter on a Draft uses it', async () => {
  const { api } = setup({ list: () => answer({ rows: [row('a'), row('b', { place: 'tab', sessionId: null, uuid: null, listed: false })], total: 2 }) });
  await flush();
  const box = screen.getByRole('searchbox', { name: 'Filter box' });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(api.openSession).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(box, { key: 'ArrowDown' });
  expect(screen.getAllByTestId('prompt-row').map((element) => element.getAttribute('aria-current'))).toEqual([null, 'true']);
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(api.openSession).toHaveBeenCalledTimes(1);
  expect(api.openNewSessionPage).toHaveBeenCalledTimes(1);
});

test('a row of a long Prompt starts near the first hit of the filter, so the hit is in view', () => {
  const long = `First line.\nSecond line.\nThird line with the build in it.`;
  expect(long.slice(previewFrom(long, ['build']))).toBe('Third line with the build in it.');
  expect(previewFrom('Fix the build', ['build'])).toBe(0);
  expect(previewFrom(long, [])).toBe(0);
  const wide = `${'word '.repeat(100)}build`;
  expect(wide.slice(previewFrom(wide, ['build'])).length).toBeLessThan(90);
  expect(wide.slice(previewFrom(wide, ['build'])).startsWith('word ')).toBe(true);
});

test('an empty list says No Prompts, and a failed read says why', async () => {
  setup({ list: () => answer({ total: 0, sent: 0, drafts: 0, rows: [] }) });
  await flush();
  expect(screen.getByTestId('no-prompts').textContent).toBe('No Prompts');
  cleanup();
  setup({
    list: () => {
      throw new Error('The side store is busy');
    },
  });
  await flush();
  expect(screen.getByRole('alert').textContent).toBe('The Prompts could not be read: The side store is busy');
});

test('the rows stand on their tops, with room for each group label and each open row', () => {
  const tops = layout(4, new Map([[0, { at: 0, label: 'demo', count: 2 }], [2, { at: 2, label: 'old', count: 2 }]]), new Map([[1, 40]]));
  expect([...tops]).toEqual([0, rowHeight + groupHeight, 2 * rowHeight + groupHeight + 40, 3 * rowHeight + 2 * groupHeight + 40, 4 * rowHeight + 2 * groupHeight + 40]);
  expect([rowAt(tops, 0), rowAt(tops, rowHeight + groupHeight), rowAt(tops, rowHeight + groupHeight - 1), rowAt(tops, 1e9)]).toEqual([0, 1, 0, 3]);
});

test('the page label is the filter text or the Show choice, and the open command opens the page with Ctrl+Alt+P', () => {
  expect(pageLabel({ ...defaultFilters, scroll: 0 })).toBeNull();
  expect(pageLabel({ ...defaultFilters, show: 'drafts', scroll: 0 })).toBe('Drafts');
  expect(pageLabel({ ...defaultFilters, text: ' build ', scroll: 0 })).toBe('build');
  const { api, half } = setup();
  const open = half.commands?.find((command) => command.name === 'open');
  expect(open?.keys).toEqual({ keys: ['Ctrl+Alt+P'], context: 'Whole window', terminal: 'kept' });
  cleanup();
  void open?.run({ args: undefined } as never);
  expect(api.openPage).toHaveBeenCalledWith('prompts.main');
});

test('the open command on an open Prompts page adds no history entry and puts the focus in the filter box, and with no open page it opens the page', async () => {
  const { api, half, states } = setup({ state: { ...defaultFilters, text: 'build', scroll: 0 } });
  await flush();
  const run = half.commands?.[0]?.run as (input: object) => void;
  act(() => run({}));
  expect(api.openPage).not.toHaveBeenCalled();
  expect(states).toEqual([]);
  expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Filter box' }));
  cleanup();
  run({});
  expect(api.openPage).toHaveBeenCalledWith('prompts.main');
});
