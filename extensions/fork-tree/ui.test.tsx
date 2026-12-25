import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { PageProps, SegmentsProps, UiApi } from '@harness/extension-api';
import type { Filters, Row, shared } from './shared.ts';
import { forkTree, type Node } from './tree.ts';
import definition, { defaultFilters } from './ui.tsx';

afterEach(cleanup);

const noPeers: never[] = [];

const peerParts = { usePeerDevices: () => noPeers, usePeerData: () => noPeers, DeviceFilter: () => null, DeviceLines: () => null };

const day = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 10, 8, 12);
const motor = { path: 'P:/motor', name: 'motor' };
const notes = { path: 'P:/notes', name: 'notes' };

const row = (sessionId: string, link: Row['link'], fields: Partial<Row> = {}): Row => ({ sessionId, name: `${sessionId} name`, project: motor, lastActivity: now - day, link, ...fields });

const rows: Row[] = [
  row('source', null, { lastActivity: now - 3 * day }),
  row('harness-fork', { kind: 'fork', source: 'source', point: 'Try the other motor', missing: null }, { lastActivity: now - 2 * day }),
  row('fork-of-fork', { kind: 'fork', source: 'harness-fork', point: 'Then the knobs', missing: null }, { lastActivity: now - 2 * day }),
  row('app-fork', { kind: 'fork', source: 'source', point: null, missing: null }, { lastActivity: now - day }),
  row('child', { kind: 'child', parent: 'source', missing: null }, { lastActivity: now - 4 * day }),
  row('orphan', { kind: 'fork', source: 'gone', point: null, missing: 'deleted' }, { lastActivity: now - 10 * day }),
  row('imported', { kind: 'child', parent: 'far', missing: 'not-here' }, { project: notes, lastActivity: now - 20 * day }),
  row('alone', null, { lastActivity: now }),
];

const shape = (node: Node): unknown => (node.children.length === 0 ? node.row.sessionId : { [node.row.sessionId]: node.children.map(shape) });
const view = (filters: Filters, focus: string | null = null) => forkTree(rows, filters, now, focus).map((group) => [group.project?.name, group.families.map((family) => shape(family.root))]);

test('the tree groups families by Project, newest family first, and shows only the linked Sessions by default', () => {
  expect(view(defaultFilters)).toEqual([
    ['motor', [{ source: ['app-fork', { 'harness-fork': ['fork-of-fork'] }, 'child'] }, 'orphan']],
    ['notes', ['imported']],
  ]);
});

test('All Sessions adds every Session, and the Project and date filters apply to the families', () => {
  expect(view({ ...defaultFilters, all: true })[0]).toEqual(['motor', ['alone', { source: ['app-fork', { 'harness-fork': ['fork-of-fork'] }, 'child'] }, 'orphan']]);
  expect(view({ ...defaultFilters, offProjects: ['P:/motor'] })).toEqual([['notes', ['imported']]]);
  expect(view({ ...defaultFilters, noProjects: true })).toEqual([]);
  expect(view({ ...defaultFilters, date: { range: '7d', from: null, to: null } })).toEqual([['motor', [{ source: ['app-fork', { 'harness-fork': ['fork-of-fork'] }, 'child'] }]]]);
});

test('the family of a focused Session shows even when the filters hide it', () => {
  expect(view({ ...defaultFilters, offProjects: ['P:/motor'] }, 'fork-of-fork')[0]?.[0]).toEqual('motor');
});

function fakeApi(overrides: Partial<UiApi<typeof shared>> = {}): UiApi<typeof shared> {
  return {
    name: 'fork-tree',
    ...peerParts,
    useData: ((name: string) => (name === 'rows' ? rows : null)) as UiApi<typeof shared>['useData'],
    call: vi.fn(async () => ({})) as unknown as UiApi<typeof shared>['call'],
    useSearchBox: () => () => {},
    openSession: vi.fn(),
    openSessionMenu: vi.fn(),
    openPage: vi.fn(),
    ProjectFilter: () => <button type="button">All Projects</button>,
    DateFilter: () => null,
    StartedMark: () => null,
    Wait: ({ text }: { text: string }) => <p role="status">{text}</p>,
    SortMenu: () => null,
    useListSort: () => null,
    useSortEntries: () => [],
    usePhone: () => false,
    Segments: ({ label, value, options, onChange }: SegmentsProps<string>) => (
      <div role="group" aria-label={label}>
        {options.map((option) => (
          <button key={option.value} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
            {option.label}
          </button>
        ))}
      </div>
    ),
    ...overrides,
  } as unknown as UiApi<typeof shared>;
}

function renderPage(api: UiApi<typeof shared>, props: Partial<PageProps> = {}) {
  const half = definition.setup(api);
  const Page = half.pages?.[0]?.component;
  if (Page === undefined) throw new Error('no page');
  render(<Page state={null} setState={() => {}} {...props} />);
  return half;
}

test('the page shows each link with its line style, the fork point, and the missing ends', () => {
  renderPage(fakeApi());
  const fork = screen.getAllByTestId('fork-tree-row').find((item) => item.dataset.session === 'harness-fork');
  expect(fork?.dataset.link).toBe('fork');
  expect(fork?.textContent).toContain('at “Try the other motor”');
  const child = screen.getAllByTestId('fork-tree-row').find((item) => item.dataset.session === 'child');
  expect(child?.dataset.link).toBe('child');
  expect(child?.textContent).toContain('Child Session');
  screen.getByText('Fork of a deleted Session');
  screen.getByText('Child Session of a Session that is not on this PC');
  expect(within(screen.getByRole('region', { name: 'motor' })).getAllByTestId('fork-tree-family')).toHaveLength(2);
  expect(screen.queryByText('alone name')).toBeNull();
});

test('a click opens the Session, Ctrl+click opens a new Tab, a right-click opens the Session menu, and a filter change is kept', () => {
  const api = fakeApi();
  renderPage(api);
  const fork = screen.getByText('harness-fork name');
  fireEvent.click(fork);
  fireEvent.click(fork, { ctrlKey: true });
  fireEvent.contextMenu(fork, { clientX: 5, clientY: 6 });
  expect(api.openSession).toHaveBeenNthCalledWith(1, 'harness-fork', { newTab: false });
  expect(api.openSession).toHaveBeenNthCalledWith(2, 'harness-fork', { newTab: true });
  expect(api.openSessionMenu).toHaveBeenCalledWith('harness-fork', { x: 5, y: 6 }, { device: null });
  fireEvent.click(screen.getByRole('button', { name: 'All Sessions' }));
  expect(api.call).toHaveBeenCalledWith('remember', { ...defaultFilters, all: true });
  screen.getByText('alone name');
});

test('Up and Down move over the rows, and the row that you opened has the focus when you come back', () => {
  const setState = vi.fn();
  const api = fakeApi();
  renderPage(api, { setState });
  const focused = () => (document.activeElement as HTMLElement).dataset['session'];
  const press = (key: string) => fireEvent.keyDown(document.activeElement as Element, { key });
  screen.getByText('source name').closest('button')?.focus();
  press('ArrowDown');
  expect(focused()).toBe('app-fork');
  press('ArrowDown');
  expect(focused()).toBe('harness-fork');
  press('ArrowUp');
  expect(focused()).toBe('app-fork');
  press('End');
  expect(focused()).toBe('imported');
  fireEvent.click(document.activeElement as Element);
  expect(setState).toHaveBeenLastCalledWith({ focus: null, row: 'imported' });
  cleanup();
  renderPage(fakeApi(), { state: { focus: null, row: 'imported' } });
  expect(focused()).toBe('imported');
});

test('an empty tree says why and has the button that helps', () => {
  const alone = fakeApi({ useData: ((name: string) => (name === 'rows' ? rows.slice(-1) : null)) as UiApi<typeof shared>['useData'] });
  renderPage(alone);
  screen.getByText('No Forks yet. Fork a Session from its menu to try another way.');
  fireEvent.click(screen.getByRole('button', { name: 'Show all Sessions' }));
  screen.getByText('alone name');
  cleanup();
  const hidden = fakeApi({ useData: ((name: string) => (name === 'rows' ? rows : { ...defaultFilters, offProjects: ['P:/motor', 'P:/notes'] })) as UiApi<typeof shared>['useData'] });
  renderPage(hidden);
  screen.getByText('No Session matches the filters.');
  fireEvent.click(screen.getByRole('button', { name: 'Turn all filters off' }));
  expect(hidden.call).toHaveBeenCalledWith('remember', defaultFilters);
  screen.getByText('source name');
});

test('Show in Fork tree opens the page at the family of the Session', () => {
  const setState = vi.fn();
  const api = fakeApi({ useData: ((name: string) => (name === 'rows' ? rows : { ...defaultFilters, offProjects: ['P:/motor'] })) as UiApi<typeof shared>['useData'] });
  const half = definition.setup(api);
  const command = half.commands?.find((item) => item.name === 'show-in-fork-tree');
  expect(command?.sessionMenu).toBe(true);
  void command?.run({ sessionId: 'child' });
  expect(api.openPage).toHaveBeenCalledWith('fork-tree.main');
  const Page = half.pages?.[0]?.component;
  if (Page === undefined) throw new Error('no page');
  const { rerender } = render(<Page state={null} setState={setState} />);
  expect(setState).toHaveBeenCalledWith({ focus: 'child' });
  rerender(<Page state={{ focus: 'child' }} setState={setState} />);
  const child = screen.getAllByTestId('fork-tree-row').find((item) => item.dataset.session === 'child');
  expect(child?.getAttribute('aria-current')).toBe('true');
});

test('the Fork tree shows a wait while the links load, and the empty state only after them', () => {
  const Page = definition.setup(fakeApi({ useData: (() => undefined) as UiApi<typeof shared>['useData'] })).pages?.[0]?.component as (props: PageProps) => React.JSX.Element;
  render(<Page state={null} setState={() => {}} />);
  expect(screen.getByRole('status').textContent).toBe('Reading the Fork links…');
  expect(screen.queryByText(/^No Forks yet/)).toBeNull();
});
