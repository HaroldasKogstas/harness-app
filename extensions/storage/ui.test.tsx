import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { stamp, type BusyButtonProps, type PageProps, type UiApi, type SelectProps, type SelectValue, type SegmentsProps, type FilterMenuProps, type CheckProps } from '@harness/extension-api';
import { defaultFilters, type DiskView, type Row, type shared } from './shared.ts';
import definition, { hiddenText, resultText, shownRows } from './ui.tsx';

afterEach(cleanup);

function FakeSelect<V extends SelectValue>({ label, value, options, onChange, disabled, shown }: SelectProps<V>) {
  return (
    <select
      aria-label={label}
      title={typeof shown === 'string' ? shown : undefined}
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

const peerParts = { usePeerDevices: () => noPeers, usePeerData: () => noPeers, DeviceFilter: () => null, DeviceLines: () => null, usePhone: () => false, useSortEntries: () => [] };

const fakeCheck = (type: 'checkbox' | 'radio') =>
  function FakeCheck({ checked, onChange, label, name, children }: CheckProps) {
    return (
      <label>
        <input type={type} name={name} aria-label={label} checked={checked} onChange={(event) => onChange(event.target.checked)} />
        {children}
      </label>
    );
  };

const FakeFilterMenu = ({ groups, count }: FilterMenuProps) => (
  <div role="group" aria-label={count === 0 ? 'Filters' : `Filters, ${count} on`}>
    {groups.flatMap(({ items }) => items).map((item) => (
      <input key={item.id} type="checkbox" aria-label={item.label} checked={item.on} onChange={(event) => item.set(event.target.checked)} />
    ))}
  </div>
);

const FakeSegments = ({ label, value, options, onChange }: SegmentsProps<SelectValue>) => (
  <div role="group" aria-label={label}>
    {options.map((option) => (
      <button key={String(option.value)} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
        {option.label}
      </button>
    ))}
  </div>
);

const controls = { FilterMenu: FakeFilterMenu, Segments: FakeSegments, Select: FakeSelect, Checkbox: fakeCheck('checkbox'), SortHeader: ({ children }: { children: ReactNode }) => <th>{children}</th>, SortMenu: () => null, useListSort: () => null };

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
  expect(hiddenText(rows, defaultFilters, now)).toBe('Not shown: 1 used in the last 30 days, 1 in a Tab, pinned, or in use');
  expect(hiddenText(rows, { ...defaultFilters, inactiveDays: null, origins: ['app'] }, now)).toBe('Not shown: 3 by the filters, 1 in a Tab, pinned, or in use');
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
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all shown' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete 3 Sessions' }));
    await act(async () => {});
    expect(calls.find(([action]) => action === 'plan')?.[1]).toEqual({ sessionIds: ['big', 'gone', 'old-app'] });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm the Delete' }));
    await act(async () => {});
    expect(calls.find(([action]) => action === 'run')?.[1]).toEqual({ sessionIds: ['big', 'gone', 'old-app'] });
    expect(screen.getByRole('status').textContent).toBe('Moved 2 Sessions (9.8 KB) to the Recycle Bin.\nKept old-app-: It is pinned');
    expect(screen.getAllByTestId('storage-row').map((item) => item.dataset.session)).toEqual(['old-app']);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Archived Sessions' }));
    expect(screen.getByRole('group', { name: 'Filters, 1 on' })).toBeTruthy();
    expect(within(screen.getByRole('table')).getAllByTestId('storage-row').map((item) => item.dataset.session)).toEqual(['old-app']);
    expect(calls.at(-1)).toEqual(['remember', { ...defaultFilters, mark: 'archived' }]);
  } finally {
    vi.useRealTimers();
  }
});

test('on the phone, Back ends the selection first, and the result of a Delete shows at the lower edge until its time is over or until OK', async () => {
  const kept: Array<{ sessionId: string; reason: string }> = [];
  const api = {
    ...parts,
    name: 'storage',
    ...peerParts,
    usePhone: () => true,
    PhoneMenu: () => null,
    PhoneTitle: ({ title, back }: { title: string; back?(): void }) => (
      <button type="button" aria-label="Back" disabled={back === undefined} onClick={back}>
        {title}
      </button>
    ),
    useData: () => null,
    call: async (action: string) => {
      if (action === 'list') return rows;
      if (action === 'plan') return { sessions: [], count: 1, size: 9000 };
      return action === 'run' ? { moved: ['big'], kept, size: 9000 } : {};
    },
    DeleteConfirm: ({ onConfirm }: { onConfirm(): void }) => (
      <button type="button" onClick={onConfirm}>
        Confirm the Delete
      </button>
    ),
    ...controls,
  } as unknown as UiApi<typeof shared>;
  const back = (): HTMLButtonElement => screen.getByRole('button', { name: 'Back' }) as HTMLButtonElement;
  const deleteFirst = async (): Promise<void> => {
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select big' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: 'Confirm the Delete' }));
    await act(async () => {});
  };
  vi.useFakeTimers({ now, toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  try {
    const Page = definition.setup(api).pages?.[0]?.component as (props: PageProps) => React.JSX.Element;
    render(<Page state={null} setState={() => {}} />);
    await act(async () => {});
    expect(back().disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select big' }));
    fireEvent.click(back());
    expect((screen.getByRole('checkbox', { name: 'Select big' }) as HTMLInputElement).checked).toBe(false);
    expect(back().disabled).toBe(true);
    await deleteFirst();
    expect(screen.getByRole('status').textContent).toBe('Moved 1 Session (8.8 KB) to the Recycle Bin.OK');
    act(() => vi.advanceTimersByTime(8000));
    expect(screen.queryByRole('status')).toBeNull();
    cleanup();
    kept.push({ sessionId: 'gone', reason: 'It is pinned' });
    render(<Page state={null} setState={() => {}} />);
    await act(async () => {});
    await deleteFirst();
    act(() => vi.advanceTimersByTime(8000));
    expect(screen.getByRole('status').textContent).toContain('Kept gone: It is pinned');
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(screen.queryByRole('status')).toBeNull();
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
  expect(screen.getByTestId('last-walk').textContent).toBe(`Measured ${stamp(now)}`);

  fireEvent.click(screen.getByRole('button', { name: '▸ repo' }));
  expect(screen.getAllByTestId('folder-row').map(cells)).toEqual([
    ['Main foldermaster', '4.0 MB', ''],
    ['fix-a1b2c3claude/fix-a1b2c3 · made by the Harness', '1.0 MB', ''],
  ]);

  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(calls).toContain('refresh');

  fireEvent.click(screen.getByRole('button', { name: 'Harness data' }));
  await act(async () => {});
  expect(screen.getAllByTestId('harness-part').map(cells)).toEqual([
    ['Session factsWhat the Harness keeps for your Sessions, such as Tabs, Marks, and usage', '3.0 KB'],
    ['LogsWhat the Harness did, to find a fault', '1.0 KB'],
  ]);
});

const many = Array.from({ length: 12 }, (_, at) => row(`s${String(at).padStart(2, '0')}`, { size: 1000 - at }));

function deletePage(run: (sessionIds: string[]) => Promise<unknown>, list: () => Promise<Row[]> = async () => many, project: string | null = null) {
  const api = {
    ...parts,
    ...controls,
    name: 'storage',
    ...peerParts,
    useData: () => ({ ...defaultFilters, inactiveDays: null, project }),
    call: (action: string, input: { sessionIds: string[] }) => {
      if (action === 'list') return list();
      if (action === 'plan') return Promise.resolve({ sessions: [], count: input.sessionIds.length, size: 0 });
      return action === 'run' ? run(input.sessionIds) : Promise.resolve({});
    },
    openPage: vi.fn(),
    DeleteConfirm: ({ onConfirm }: { onConfirm(): void }) => (
      <button type="button" onClick={onConfirm}>
        Confirm the Delete
      </button>
    ),
  } as unknown as UiApi<typeof shared>;
  return definition.setup(api).pages?.[0]?.component as (props: PageProps) => React.JSX.Element;
}

const deleteAll = async (): Promise<void> => {
  await act(async () => {});
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select all shown' }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete 12 Sessions' }));
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', { name: 'Confirm the Delete' }));
};

test('a Delete of many Sessions counts, its rows leave the list part by part, also after you leave the page and come back, and Stop keeps the rest', async () => {
  const asked: string[][] = [];
  let answer: () => void = () => {};
  const Page = deletePage(
    (sessionIds) =>
      new Promise((resolve) => {
        asked.push(sessionIds);
        answer = () => resolve({ moved: sessionIds, kept: [], size: 1024 });
      }),
    async () => many.filter((item) => !asked.slice(0, -1).flat().includes(item.sessionId)),
  );
  const first = render(<Page state={null} setState={() => {}} />);
  await deleteAll();
  expect((screen.getByRole('button', { name: 'Moving 0 of 12…' }) as HTMLButtonElement).disabled).toBe(true);
  await act(async () => answer());
  expect(screen.getByRole('button', { name: 'Moving 5 of 12…' })).toBeTruthy();
  expect(screen.getAllByTestId('storage-row')).toHaveLength(7);
  first.unmount();
  render(<Page state={null} setState={() => {}} />);
  await act(async () => {});
  expect(screen.getByRole('button', { name: 'Moving 5 of 12…' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
  expect((screen.getByRole('button', { name: 'Stop' }) as HTMLButtonElement).disabled).toBe(true);
  await act(async () => answer());
  expect(asked.map((part) => part.length)).toEqual([5, 5]);
  expect(screen.getByRole('status').textContent).toBe('Moved 10 Sessions (2.0 KB) to the Recycle Bin. You stopped the Delete, so 2 Sessions stayed.');
  expect(screen.getAllByTestId('storage-row').map((item) => item.dataset.session)).toEqual(['s10', 's11']);
  expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
});

test('a Delete that breaks in the middle tells what moved and why it stopped, and both texts stay when the list is there again', async () => {
  let parts = 0;
  const Page = deletePage(async (sessionIds) => {
    if (parts++ > 0) throw new Error('The connection broke. Try again.');
    return { moved: sessionIds, kept: [], size: 1024 };
  });
  render(<Page state={null} setState={() => {}} />);
  await deleteAll();
  await act(async () => {});
  await act(async () => {});
  expect(screen.getByRole('alert').textContent).toBe('The Delete stopped: The connection broke. Try again.');
  expect(screen.getByRole('status').textContent).toBe('Moved 5 Sessions (1.0 KB) to the Recycle Bin.');
});

test('the Project filter names its Project before the list is there and after its last Session is gone', async () => {
  const Page = deletePage(async () => ({}), undefined, 'P:\\old-game');
  render(<Page state={null} setState={() => {}} />);
  expect(screen.getByRole('combobox', { name: 'Project' }).title).toBe('old-game');
  await act(async () => {});
  expect(screen.getByRole('combobox', { name: 'Project' }).title).toBe('old-game');
  expect(screen.getByText('No Session matches the filters.')).toBeTruthy();
});

test('the result of a Delete names up to three Sessions with the same reason, and counts more of them', () => {
  const kept = (count: number) => Array.from({ length: count }, (_, at) => ({ name: `Session ${at}`, reason: 'It is pinned' }));
  expect(resultText({ moved: 1, bytes: 1024, kept: kept(2), rest: 0 }, ' of travel-laptop')).toBe('Moved 1 Session (1.0 KB) to the Recycle Bin of travel-laptop.\nKept Session 0, Session 1: It is pinned');
  expect(resultText({ moved: 0, bytes: 0, kept: kept(40), rest: 0 })).toBe('Moved 0 Sessions (0 B) to the Recycle Bin.\nKept 40 Sessions: It is pinned');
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
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select all shown' }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete 1 Session' }));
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
