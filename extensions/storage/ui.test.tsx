import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { stamp, type BusyButtonProps, type PageProps, type UiApi, type SelectProps, type SelectValue, type CheckProps } from '@harness/extension-api';
import { defaultFilters, type DiskView, type Row, type shared } from './shared.ts';
import definition, { hiddenText, shownRows } from './ui.tsx';

afterEach(cleanup);

function FakeSelect<V extends SelectValue>({ label, value, options, onChange, disabled }: SelectProps<V>) {
  return (
    <select
      aria-label={label}
      value={String(value)}
      disabled={disabled}
      onChange={(event) => {
        const option = options.find((item) => String(item.value) === event.target.value);
        if (option !== undefined) onChange(option.value);
      }}
    >
      {options.map((option) => (
        <option key={String(option.value)} value={String(option.value)}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

const noPeers: never[] = [];

const peerParts = { usePeerDevices: () => noPeers, usePeerData: () => noPeers, DeviceFilter: () => null, DeviceLines: () => null };

const fakeCheck = (type: 'checkbox' | 'radio') =>
  function FakeCheck({ checked, onChange, label, name, children }: CheckProps) {
    return (
      <label>
        <input type={type} name={name} aria-label={label} checked={checked} onChange={(event) => onChange(event.target.checked)} />
        {children}
      </label>
    );
  };

const controls = { Select: FakeSelect, Checkbox: fakeCheck('checkbox'), SortHeader: ({ children }: { children: ReactNode }) => <th>{children}</th>, SortMenu: () => null, useListSort: () => null };

const day = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 10, 8, 12);

const row = (sessionId: string, fields: Partial<Row> = {}): Row => ({
  sessionId,
  name: sessionId,
  created: null,
  project: { name: 'motor', path: 'P:/motor', folderGone: false },
  origin: 'cli',
  lastActivity: now - 40 * day,
  size: 1000,
  archived: false,
  unimportant: false,
  leftOut: null,
  ...fields,
});

const rows = [
  row('big', { size: 9000 }),
  row('recent', { lastActivity: now - 10 * day }),
  row('old-app', { origin: 'app', lastActivity: now - 100 * day, size: 500, archived: true }),
  row('gone', { project: { name: 'gone', path: 'P:/gone', folderGone: true }, unimportant: true }),
  row('in-tab', { leftOut: 'It is in a Tab', size: 99999 }),
];

const ids = (list: readonly Row[]): string[] => list.map((item) => item.sessionId);

const parts = {
  Spinner: () => <span data-testid="spinner" />,
  Wait: ({ text }: { text: string }) => <p role="status">{text}</p>,
  BusyButton: ({ busy, busyText, children, onClick, disabled, className }: BusyButtonProps) => (
    <button type="button" className={className} disabled={disabled === true || busy === true} onClick={(event) => void onClick?.(event)}>
      {busy === true ? busyText : children}
    </button>
  ),
};

test('the list leaves out protected Sessions, sorts largest first, and applies each filter', () => {
  expect(ids(shownRows(rows, defaultFilters, now))).toEqual(['big', 'gone', 'old-app']);
  expect(ids(shownRows(rows, { ...defaultFilters, inactiveDays: 90 }, now))).toEqual(['old-app']);
  expect(ids(shownRows(rows, { ...defaultFilters, inactiveDays: null }, now))).toEqual(['big', 'recent', 'gone', 'old-app']);
  expect(ids(shownRows(rows, { ...defaultFilters, mark: 'archived' }, now))).toEqual(['old-app']);
  expect(ids(shownRows(rows, { ...defaultFilters, mark: 'unimportant' }, now))).toEqual(['gone']);
  expect(ids(shownRows(rows, { ...defaultFilters, project: 'P:/motor' }, now))).toEqual(['big', 'old-app']);
  expect(ids(shownRows(rows, { ...defaultFilters, folderGone: true }, now))).toEqual(['gone']);
  expect(ids(shownRows(rows, { ...defaultFilters, origins: ['app'] }, now))).toEqual(['old-app']);
});

test('the page tells how many Sessions are not in the list, and why', () => {
  expect(hiddenText(rows, defaultFilters, now)).toBe('Not in the list: 1 with activity in the last 30 days, 1 that is in a Tab, pinned, or in use.');
  expect(hiddenText(rows, { ...defaultFilters, inactiveDays: null, origins: ['app'] }, now)).toBe('Not in the list: 3 by the other filters, 1 that is in a Tab, pinned, or in use.');
  expect(hiddenText(rows.slice(0, 1), defaultFilters, now)).toBe('');
});

test('Select all shown and Delete run the plan and the confirm, and the page tells how much went to the bin', async () => {
  const calls: Array<[string, unknown]> = [];
  const api = {
    ...parts,
    name: 'storage',
    ...peerParts,
    useData: () => null,
    call: async (action: string, input: unknown) => {
      calls.push([action, input]);
      if (action === 'list') return rows;
      if (action === 'plan') return { sessions: [], count: 3, size: 10500 };
      if (action === 'run') return { moved: ['big', 'gone'], kept: [{ sessionId: 'old-app-x', reason: 'It is pinned' }], size: 10000 };
      return {};
    },
    openPage: vi.fn(),
    DeleteConfirm: ({ onConfirm }: { onConfirm(): void }) => (
      <button type="button" onClick={onConfirm}>
        Confirm the Delete
      </button>
    ),
    ...controls,
  } as unknown as UiApi<typeof shared>;
  vi.useFakeTimers({ now, toFake: ['Date'] });
  try {
    const Page = definition.setup(api).pages?.[0]?.component as (props: PageProps) => React.JSX.Element;
    render(<Page state={null} setState={() => {}} />);
    await act(async () => {});
    expect(screen.getAllByTestId('storage-row').map((item) => item.dataset.session)).toEqual(['big', 'gone', 'old-app']);
    fireEvent.click(screen.getByRole('button', { name: 'Select all shown' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await act(async () => {});
    expect(calls.find(([action]) => action === 'plan')?.[1]).toEqual({ sessionIds: ['big', 'gone', 'old-app'] });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm the Delete' }));
    await act(async () => {});
    expect(calls.find(([action]) => action === 'run')?.[1]).toEqual({ sessionIds: ['big', 'gone', 'old-app'] });
    expect(screen.getByRole('status').textContent).toBe('Moved 2 Sessions (9.8 KB) to the Recycle Bin.\nKept old-app-: It is pinned');
    expect(screen.getAllByTestId('storage-row').map((item) => item.dataset.session)).toEqual(['old-app']);
    fireEvent.change(screen.getByRole('combobox', { name: 'Mark' }), { target: { value: 'archived' } });
    expect(within(screen.getByRole('table')).getAllByTestId('storage-row').map((item) => item.dataset.session)).toEqual(['old-app']);
    expect(calls.at(-1)).toEqual(['remember', { ...defaultFilters, mark: 'archived' }]);
  } finally {
    vi.useRealTimers();
  }
});

test('the Disk use section shows the two sizes of each Project with totals and the last walk, a row opens into its folders, and Refresh asks for a walk', async () => {
  const view: DiskView = {
    projects: [
      { path: 'P:/small', name: 'small', folderSize: 2048, walkedAt: 1, sessionSize: 100, insideOf: null, folders: [{ path: 'P:/small', branch: null, size: 2048, maker: null }] },
      {
        path: 'P:/repo',
        name: 'repo',
        folderSize: 5 * 1024 * 1024,
        walkedAt: 1,
        sessionSize: 2048,
        insideOf: null,
        folders: [
          { path: 'P:/repo', branch: 'master', size: 4 * 1024 * 1024, maker: null },
          { path: 'P:/repo/.claude/worktrees/fix-a1b2c3', branch: 'claude/fix-a1b2c3', size: 1024 * 1024, maker: 'harness' },
        ],
      },
    ],
    totals: { folders: 5 * 1024 * 1024 + 2048, sessions: 2148 },
    lastWalk: now,
    walking: false,
    sessionsRead: true,
  };
  const calls: string[] = [];
  const api = {
    ...parts,
    name: 'storage',
    ...peerParts,
    useData: (name: string) => (name === 'disk' ? view : null),
    call: async (action: string) => {
      calls.push(action);
      if (action === 'list') return [];
      if (action === 'harnessData') return [{ part: 'side-store', size: 3072 }, { part: 'logs', size: 1024 }];
      return {};
    },
    openPage: vi.fn(),
    ...controls,
  } as unknown as UiApi<typeof shared>;
  const Page = definition.setup(api).pages?.[0]?.component as (props: PageProps) => React.JSX.Element;
  render(<Page state={null} setState={() => {}} />);
  await act(async () => {});

  fireEvent.click(screen.getByRole('button', { name: 'Disk use' }));
  const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map((cell) => cell.textContent);
  expect(screen.getAllByTestId('disk-row').map(cells)).toEqual([
    ['▸ repo', '5.0 MB', '2.0 KB'],
    ['▸ small', '2.0 KB', '100 B'],
  ]);
  expect(cells(screen.getByTestId('disk-total'))).toEqual(['Total', '5.0 MB', '2.1 KB']);
  expect(screen.getByTestId('last-walk').textContent).toBe(`Last walk: ${stamp(now)}`);

  fireEvent.click(screen.getByRole('button', { name: '▸ repo' }));
  expect(screen.getAllByTestId('folder-row').map(cells)).toEqual([
    ['P:/repomaster · main folder', '4.0 MB', ''],
    ['P:/repo/.claude/worktrees/fix-a1b2c3claude/fix-a1b2c3 · made by the Harness', '1.0 MB', ''],
  ]);

  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(calls).toContain('refresh');

  fireEvent.click(screen.getByRole('button', { name: 'Harness data' }));
  await act(async () => {});
  expect(screen.getAllByTestId('harness-part').map(cells)).toEqual([
    ['Side store', '3.0 KB'],
    ['Logs', '1.0 KB'],
  ]);
});

test('each section of the Storage page shows a wait while its data loads, the Session list never shows its count before the list, and Delete shows the move to the Recycle Bin', async () => {
  let list: (rows: Row[]) => void = () => {};
  let moved: (result: unknown) => void = () => {};
  let disk: DiskView | undefined;
  const api = {
    ...parts,
    ...controls,
    name: 'storage',
    ...peerParts,
    useData: (name: string) => (name === 'disk' ? disk : null),
    call: (action: string) => {
      if (action === 'list') return new Promise((resolve) => (list = resolve));
      if (action === 'plan') return Promise.resolve({ sessions: [], count: 1, size: 9000 });
      if (action === 'run') return new Promise((resolve) => (moved = resolve));
      if (action === 'harnessData') return new Promise(() => {});
      return Promise.resolve({});
    },
    openPage: vi.fn(),
    DeleteConfirm: ({ onConfirm }: { onConfirm(): void }) => (
      <button type="button" onClick={onConfirm}>
        Confirm the Delete
      </button>
    ),
  } as unknown as UiApi<typeof shared>;
  const Page = definition.setup(api).pages?.[0]?.component as (props: PageProps) => React.JSX.Element;
  const { rerender } = render(<Page state={null} setState={() => {}} />);
  expect(screen.getByRole('status').textContent).toBe('Reading the Session files…');
  expect(screen.getByTestId('storage-count').textContent).toBe('');
  await act(async () => list([row('big', { size: 9000 })]));
  expect(screen.queryByRole('status')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Select all shown' }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', { name: 'Confirm the Delete' }));
  const busy = screen.getByRole('button', { name: 'Moving to the Recycle Bin…' }) as HTMLButtonElement;
  expect(busy.disabled).toBe(true);
  await act(async () => moved({ moved: ['big'], kept: [], size: 9000 }));
  expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Disk use' }));
  expect(screen.getByRole('status').textContent).toBe('Reading the Project folders…');
  disk = { projects: [{ path: 'P:/repo', name: 'repo', folderSize: null, walkedAt: null, sessionSize: 0, insideOf: null, folders: [] }], totals: { folders: 0, sessions: 0 }, lastWalk: null, walking: true, sessionsRead: false };
  rerender(<Page state={null} setState={() => {}} />);
  expect(screen.getAllByRole('status').map((item) => item.textContent)).toEqual(['Measuring the Project folders…', 'Reading the Session files…']);
  expect((screen.getByRole('button', { name: 'Measuring…' }) as HTMLButtonElement).disabled).toBe(true);
  expect(within(screen.getByTestId('disk-row')).getAllByTitle('Measuring')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: '▸ repo' }));
  expect(within(screen.getByTestId('folder-row')).getByRole('status').textContent).toBe('Measuring the folders of the Project…');
  disk = { ...disk, walking: false, sessionsRead: true };
  rerender(<Page state={null} setState={() => {}} />);
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByTestId('folder-row').textContent).toBe('Not measured yet. Refresh measures it.');

  fireEvent.click(screen.getByRole('button', { name: 'Harness data' }));
  expect(screen.getByRole('status').textContent).toBe('Reading the sizes of the Harness data…');
});

test('a failed read of the Session list or of the Harness data shows its error in place of the wait', async () => {
  const api = {
    ...parts,
    ...controls,
    name: 'storage',
    ...peerParts,
    useData: () => null,
    call: (action: string) => Promise.reject(new Error(`made-up ${action} error`)),
    openPage: vi.fn(),
  } as unknown as UiApi<typeof shared>;
  const Page = definition.setup(api).pages?.[0]?.component as (props: PageProps) => React.JSX.Element;
  render(<Page state={null} setState={() => {}} />);
  await act(async () => {});
  expect(screen.getByRole('alert').textContent).toBe('The Session list could not be read: made-up list error');
  expect(screen.queryByRole('status')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Harness data' }));
  await act(async () => {});
  expect(screen.getByRole('alert').textContent).toBe('The sizes could not be read: made-up harnessData error');
});
