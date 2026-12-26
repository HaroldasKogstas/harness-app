import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { peerWaitMs, type BusyButtonProps, type ListSort, type MenuSpec, type PageProps, type PeerAnswer, type UiApi, type CheckProps, type RangeProps, type SelectProps } from '@harness/extension-api';
import { Segments } from '../../ui/src/controls.tsx';
import { usePeerHold } from '../../ui/src/devices/peerHooks.tsx';
import { Icon } from '../../ui/src/icons.tsx';
import { Covered } from '../../ui/src/shown.tsx';
import { defaultFilters, type Alert, type List, type Row, type shared } from './shared.ts';
import definition, { dayLabel, openAt } from './ui.tsx';

afterEach(cleanup);

const noPeers: never[] = [];
const ownProjects = { home: (_device: string, project: { path: string; name: string }) => ({ ...project, here: false }), folders: () => [], list: () => [] };

const parts = {
  usePeerDevices: () => noPeers,
  usePeerProjects: () => ownProjects,
  usePeerData: () => noPeers,
  usePeerCall: () => noPeers,
  usePeerHold,
  DeviceFilter: () => null,
  DeviceLines: () => null,
  usePhone: () => false,
  useHandheld: () => false,
  useSortEntries: () => [],
  Icon,
  Segments,
  Wait: ({ text }: { text: string }) => <p role="status">{text}</p>,
  BusyButton: ({ busy, busyText, children, onClick, disabled, ...rest }: BusyButtonProps) => (
    <button type="button" {...rest} disabled={disabled === true || busy === true} onClick={(event) => void onClick?.(event)}>
      {busy === true ? busyText : children}
    </button>
  ),
};

const fakeCheck = (type: 'checkbox' | 'radio') =>
  function FakeCheck({ checked, onChange, label, name, children }: CheckProps) {
    return (
      <label>
        <input type={type} name={name} aria-label={label} checked={checked} onChange={(event) => onChange(event.target.checked)} />
        {children}
      </label>
    );
  };

const FakeRange = ({ label, value, min, max, onChange }: RangeProps) => <input type="range" aria-label={label} value={value} min={min} max={max} onChange={(event) => onChange(Number(event.target.value))} />;

function FakeSelect({ label, value, options, onChange }: SelectProps) {
  return (
    <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.detail === undefined ? option.label : `${option.label} · ${option.detail}`}
        </option>
      ))}
    </select>
  );
}

const FakeRow = ({ name, changed, onReset, children }: { name: string; changed?: boolean; onReset?(): void; children: ReactNode }) => (
  <div role="group" aria-label={name}>
    {children}
    {changed && (
      <button type="button" aria-label={`Reset ${name}`} onClick={onReset}>
        Reset
      </button>
    )}
  </div>
);

const controls = { SettingRow: FakeRow, Checkbox: fakeCheck('checkbox'), Switch: fakeCheck('checkbox'), Range: FakeRange, Select: FakeSelect, SortHeader: ({ children }: { children: ReactNode }) => <th>{children}</th>, SortMenu: () => null, useListSort: () => null };

const now = Date.now();
const day = 24 * 60 * 60 * 1000;

const row = (id: number, fields: Partial<Row>): Row => ({
  id,
  kind: 'finished',
  sessionId: 's1',
  at: now - id * 1000,
  text: `Event ${id}`,
  open: false,
  outcome: null,
  unread: false,
  late: false,
  turnStart: null,
  target: null,
  project: { name: 'motor', path: 'P:/motor' },
  name: 'Fix the parser',
  sessions: [],
  counts: null,
  state: { state: 'idle', needs: null, tasks: false, busy: false, turnEnd: null },
  ...fields,
});

const waiting = [row(1, { kind: 'permission', text: 'Bash: npm test', open: true, unread: true, target: 'toolu_1' }), row(2, { kind: 'error', text: 'API error', open: true, target: 'e2' })];
const listed = [row(4, { text: 'Done.', unread: true, target: 'p4' }), row(3, { kind: 'prompt', text: 'Go.', target: 'p3', at: now - day - 10 }), row(5, { kind: 'question', text: 'Which file?', outcome: 'Answered', target: 'toolu_5', at: now - 5 * day })];

async function renderPage(first: List = { waiting, list: listed, more: false, projects: [{ path: 'P:/motor', name: 'motor', sessions: 1 }] }, state: unknown = null, commands: readonly string[] = ['diff-review.open'], places: unknown[] = []) {
  const calls: Array<[string, unknown]> = [];
  const opened: unknown[] = [];
  const states: unknown[] = [];
  const menus: MenuSpec[] = [];
  let list = first;
  let changes = 0;
  const api = {
    ...parts,
    name: 'inbox',
    useData: (name: string) => (name === 'changes' ? changes : name === 'last' ? null : 1),
    openMenu: (menu: MenuSpec) => menus.push(menu),
    call: async (action: string, input: unknown) => {
      calls.push([action, input]);
      return action === 'list' ? list : action === 'markAll' ? { sessions: ['s1'], events: [] } : {};
    },
    openSession: (sessionId: string, options: unknown) => opened.push([sessionId, options]),
    openSessionMenu: (sessionId: string) => opened.push(['menu', sessionId]),
    hasCommand: (name: string) => commands.includes(name),
    useSetting: () => undefined,
    openPage: (id: string) => places.push(['page', id]),
    openSettings: (section: string) => places.push(['settings', section]),
    openPath: (file: string) => places.push(['path', file]),
    runCommand: async (name: string, input: unknown) => (opened.push([name, input]), true),
    useSearchBox: () => () => {},
    usePopup: () => {},
    ProjectFilter: () => <button type="button">All Projects</button>,
    StartedMark: () => null,
    StateDot: ({ state: dot }: { state: Row['state'] | undefined }) => <span data-testid="state-dot" data-state={dot?.state} />,
    ...controls,
  } as unknown as UiApi<typeof shared>;
  const page = definition.setup(api).pages?.[0];
  if (page === undefined) throw new Error('The Inbox has no page.');
  const Page = page.component;
  const props: PageProps = { state, setState: (next: unknown) => states.push(next) };
  let rerender = (_page: ReactNode): void => {};
  await act(async () => {
    ({ rerender } = render(<Page {...props} />));
  });
  const next = async (value: List): Promise<void> => {
    list = value;
    changes += 1;
    await act(async () => rerender(<Page {...props} />));
  };
  return { page, calls, opened, states, menus, next };
}

test('the Inbox page is the Inbox button with the unread count and the chip in its Tab label; the block comes before the list, which has day lines', async () => {
  const { page, calls } = await renderPage();
  expect(page).toMatchObject({ id: 'main', title: 'Inbox', button: { count: 'unread' } });
  expect([page.label?.(null), page.label?.({ ...defaultFilters, chip: 'needs-you' })]).toEqual([null, 'Needs you']);
  expect(calls[0]).toEqual(['list', { filters: defaultFilters, limit: 200, sort: null }]);

  const block = screen.getByRole('region', { name: 'Waiting for you' });
  expect(within(block).getAllByTestId('inbox-text').map((item) => item.textContent)).toEqual(['Bash: npm test', 'API error']);
  const list = screen.getByRole('list', { name: 'Events' });
  expect(within(list).getAllByTestId('inbox-text').map((item) => item.textContent)).toEqual(['Done.', 'Go.', 'Which file?']);
  expect(within(list).getAllByTestId('day-line').map((item) => item.textContent)).toEqual(['Today', 'Yesterday', dayLabel(now - 5 * day, now)]);
  expect(block.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('a chip, Unread only, and Mark all as read go to the page state and the side store, and Needs you shows only the block', async () => {
  const { calls, states } = await renderPage(undefined, { ...defaultFilters, chip: 'needs-you' });
  expect(screen.queryByRole('list', { name: 'Events' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Needs you' }).getAttribute('aria-pressed')).toBe('true');

  fireEvent.click(screen.getByRole('button', { name: 'Errors' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Unread only' }));
  fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));
  expect(states).toEqual([
    { ...defaultFilters, chip: 'errors' },
    { ...defaultFilters, chip: 'needs-you', unread: true },
  ]);
  expect(calls.filter(([action]) => action !== 'list')).toEqual([
    ['remember', { ...defaultFilters, chip: 'errors' }],
    ['remember', { ...defaultFilters, chip: 'needs-you', unread: true }],
    ['markAll', {}],
  ]);
});

test('a double-click on Mark all as read marks all as read: its second click does not press Undo, which takes the place of the button', async () => {
  const { calls } = await renderPage();
  const done = (): unknown[] => calls.map(([action]) => action).filter((action) => action !== 'list');
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' }), { detail: 1 }));
  const undo = screen.getByRole('button', { name: 'Undo: 1 marked as read' });
  await act(async () => void fireEvent.click(undo, { detail: 2 }));
  expect(done()).toEqual(['markAll']);
  await act(async () => void fireEvent.click(undo, { detail: 1 }));
  expect(done()).toEqual(['markAll', 'undoMarkAll']);
});

test('a row shows its parts, unread rows are bold with a dot, and a click opens the Session at the event; Ctrl+click and a middle-click open a new Tab; a right-click opens the Session menu', async () => {
  const { opened, calls } = await renderPage();
  const [wait, , done, prompt] = screen.getAllByTestId('inbox-row') as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  expect(within(done).getByRole('img', { name: 'Finished' })).toBeTruthy();
  expect(done.textContent).toContain('motor');
  expect(done.textContent).toContain('Fix the parser');
  expect(within(done).getByText('Fix the parser').className).toContain('font-semibold');
  expect(within(done).getByTestId('unread-dot')).toBeTruthy();
  expect(within(prompt).getByText('Fix the parser').className).not.toContain('font-semibold');

  fireEvent.click(wait);
  fireEvent.click(done, { ctrlKey: true });
  fireEvent(prompt, new MouseEvent('auxclick', { bubbles: true, button: 1 }));
  fireEvent.contextMenu(done);
  expect(opened).toEqual([
    ['s1', { newTab: false, at: { kind: 'card' } }],
    ['s1', { newTab: true, at: { kind: 'turn', uuid: 'p4' } }],
    ['s1', { newTab: true, at: { kind: 'prompt', uuid: 'p3' } }],
    ['menu', 's1'],
  ]);

  fireEvent.click(within(done).getByRole('button', { name: 'Mark as read' }));
  fireEvent.click(within(prompt).getByRole('button', { name: 'Mark as unread' }));
  fireEvent.click(within(wait).getByRole('button', { name: 'Mark as completed' }));
  expect(calls.filter(([action]) => action === 'mark')).toEqual([
    ['mark', { sessionId: 's1', action: 'read' }],
    ['mark', { sessionId: 's1', action: 'unread' }],
    ['mark', { sessionId: 's1', action: 'completed' }],
  ]);
  expect(opened).toHaveLength(4);
});

test('a row that stands for more unread events of its Session shows how many more, and a click opens the Session as for any row', async () => {
  const { opened } = await renderPage({ waiting: [row(1, { kind: 'error', text: 'API error', open: true, unread: true, target: 'e1', moreUnread: 2 })], list: [row(2, { text: 'Done.', unread: true, target: 'p2' })], more: false, projects: [] });
  const [error, done] = screen.getAllByTestId('inbox-row') as [HTMLElement, HTMLElement];
  expect(within(error).getByTestId('inbox-more').textContent).toBe('+2');
  expect(within(error).getByTestId('inbox-more').getAttribute('title')).toBe('2 more unread events of this Session');
  expect(within(done).queryByTestId('inbox-more')).toBeNull();
  fireEvent.click(error);
  expect(opened).toEqual([['s1', { newTab: false, at: { kind: 'notice', uuid: 'e1' } }]]);
});

test('when the row with the focus leaves the list, the focus goes to the row that takes its place', async () => {
  const rows = [1, 2, 3].map((id) => row(id, { sessionId: `s${id}`, name: `Session ${id}`, unread: true }));
  const { next } = await renderPage({ waiting: [], list: rows, more: false, projects: [] });
  screen.getAllByTestId('inbox-row')[1]?.focus();
  await next({ waiting: [], list: [rows[0] as Row, rows[2] as Row], more: false, projects: [] });
  expect(document.activeElement?.textContent).toContain('Session 3');
  await next({ waiting: [], list: [rows[0] as Row], more: false, projects: [] });
  expect(document.activeElement?.textContent).toContain('Session 1');
  await next({ waiting: [], list: [], more: false, projects: [] });
  expect(document.activeElement).toBe(screen.getByTestId('inbox-list'));
});

test('the jump of each event: an open wait at its card, a closed wait at its tool call, a Finished event at its Turn, a Prompt at the Prompt, and an Error at its notice', () => {
  expect(openAt(row(1, { kind: 'question', open: true, target: 'toolu_1' }))).toEqual({ kind: 'card' });
  expect(openAt(row(1, { kind: 'permission', target: 'toolu_1' }))).toEqual({ kind: 'tool', toolUseId: 'toolu_1' });
  expect(openAt(row(1, { kind: 'finished', target: 'p1' }))).toEqual({ kind: 'turn', uuid: 'p1' });
  expect(openAt(row(1, { kind: 'prompt', target: 'p2' }))).toEqual({ kind: 'prompt', uuid: 'p2' });
  expect(openAt(row(1, { kind: 'error', open: true, target: 'e1' }))).toEqual({ kind: 'notice', uuid: 'e1' });
  expect(openAt(row(1, { kind: 'error', target: null }))).toEqual({ kind: 'card' });
  expect(openAt(row(1, { kind: 'plan', target: null }))).toBeUndefined();
});

test('a Finished row of a Turn that changed files shows its counts, a click on them opens the Session and that Turn diff, and the link hides while diff-review is off', async () => {
  const counted = { waiting: [], list: [row(1, { text: 'Done.', target: 'p1', counts: { files: 3, added: 40, removed: 2 } })], more: false, projects: [] };
  const { opened } = await renderPage(counted);
  fireEvent.click(screen.getByTestId('inbox-counts'));
  expect(screen.getByTestId('inbox-counts').textContent).toBe('3 files +40 −2');
  expect(opened).toEqual([
    ['s1', { newTab: false }],
    ['diff-review.open', { sessionId: 's1', args: 'p1' }],
  ]);
  cleanup();

  await renderPage(counted, null, []);
  expect(screen.queryByTestId('inbox-counts')).toBeNull();
});

test('Limit and Harness rows show Limits or Harness in place of a Session; a Limit click marks it read and opens the Stats page; a right-click shows only Mark as read; a Harness click opens its place', async () => {
  const other = row(0, { sessionId: null, project: null, state: null });
  const rows = [
    { ...other, id: 1, kind: 'limit' as const, name: 'Limits', text: '5-hour limit reached · resets 14:05', sessions: ['Fix the parser'], unread: true },
    { ...other, id: 2, kind: 'harness' as const, name: 'Harness', text: 'settings.json has an error.', target: 'settings' },
    { ...other, id: 3, kind: 'harness' as const, name: 'Harness', text: 'Build 12 failed and rolled back', target: 'builds' },
    { ...other, id: 4, kind: 'harness' as const, name: 'Harness', text: 'Electron 44.8.0 is out', target: 'https://releases.electronjs.org/release/v44.8.0' },
    { ...other, id: 5, kind: 'harness' as const, name: 'Harness', text: 'The engine server crashed', target: 'C:/data/logs' },
  ];
  const places: unknown[] = [];
  const opened = vi.spyOn(window, 'open').mockImplementation((url) => (places.push(['window', url]), null));
  const { calls, opened: runs, menus } = await renderPage({ waiting: [], list: rows, more: false, projects: [] }, null, [], places);
  const [limit, settings, builds, version, crash] = screen.getAllByTestId('inbox-row') as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  expect(limit.textContent).toContain('Limits');
  expect(limit.textContent).toContain('Fix the parser');
  expect(settings.textContent).toContain('Harness');
  expect(within(limit).queryByTestId('state-dot')).toBeNull();

  fireEvent.click(limit);
  fireEvent.contextMenu(limit);
  fireEvent.contextMenu(settings);
  expect(menus.map((menu) => menu.groups.map((group) => group.map((item) => item.label)))).toEqual([[['Mark as read']]]);
  void menus[0]?.groups[0]?.[0]?.run?.();
  for (const item of [settings, builds, version, crash]) fireEvent.click(item);
  opened.mockRestore();

  expect(calls.filter(([action]) => action === 'markEvent')).toEqual([
    ['markEvent', { id: 1, read: true }],
    ['markEvent', { id: 1, read: true }],
  ]);
  expect(runs).toEqual([['stats.open', undefined]]);
  expect(places).toEqual([['page', 'settings'], ['settings', 'builds'], ['window', 'https://releases.electronjs.org/release/v44.8.0'], ['path', 'C:/data/logs']]);
});

test('the Alert player of the hidden UI plays only the Alerts that come after it starts, and only those that alert', async () => {
  let current: Alert[] = [{ run: 'r1', seq: 1, id: 1, kind: 'finished', sessionId: 's1', project: null, name: 's1', text: 'Old.', at: 0, seen: false, elsewhere: false, unimportant: false, mutedSession: false, quiet: false, late: false, reminder: false, away: false, focused: false, open: false, target: null }];
  const played: Array<[string, number]> = [];
  const api = {
    ...parts,
    name: 'inbox',
    useData: (name: string) => (name === 'alerts' ? current : name === 'muted' ? null : name === 'heard' ? { run: 'r1', seq: 1 } : []),
    useSetting: (name: string) => (name === 'volume' ? 50 : undefined),
    call: async (_action: string, input: { kind: string }) => ({ files: [`C:/sounds/${input.kind}.wav`] }),
    playSound: async (file: string, volume: number) => (played.push([file, volume]), true),
    setMuted: () => {},
    setVolume: () => {},
    onMuteToggle: () => () => {},
    onNotificationClick: () => () => {},
    notify: () => {},
    closeNotification: () => {},
    ...controls,
  } as unknown as UiApi<typeof shared>;
  const Player = definition.setup(api).background;
  if (Player === undefined) throw new Error('The Inbox has no background.');
  const { rerender } = render(<Player />);
  current = [...current, { ...current[0]!, seq: 2, id: 2, kind: 'error', text: 'New.' }, { ...current[0]!, seq: 3, id: 3, text: 'Seen.', seen: true }];
  rerender(<Player />);
  await vi.waitFor(() => expect(played).toEqual([['C:/sounds/error.wav', 0.5]]));
});

test('after a reload, the Alert player plays the recent Alerts that the UI before it did not hear, and reports each decision', async () => {
  const base: Alert = { run: 'r1', seq: 1, id: 1, kind: 'finished', sessionId: 's1', project: null, name: 's1', text: 'Heard.', at: Date.now(), seen: false, elsewhere: false, unimportant: false, mutedSession: false, quiet: false, late: false, reminder: false, away: false, focused: true, open: false, target: null };
  const current: Alert[] = [base, { ...base, seq: 2, id: 2, kind: 'error', text: 'Old.', at: Date.now() - 10 * 60 * 1000 }, { ...base, seq: 3, id: 3, kind: 'question', text: 'During the reload.' }, { ...base, seq: 4, id: 4, text: 'Seen.', seen: true }];
  const played: string[] = [];
  const reports: unknown[] = [];
  const api = {
    ...parts,
    name: 'inbox',
    useData: (name: string) => (name === 'alerts' ? current : name === 'muted' ? null : name === 'heard' ? { run: 'r1', seq: 1 } : []),
    useSetting: () => undefined,
    call: async (action: string, input: { kind?: string; seq?: number; result?: string }) => (action === 'alerted' ? (reports.push([input.seq, input.result]), {}) : { files: [`C:/sounds/${input.kind}.wav`] }),
    playSound: async (file: string) => (played.push(file), true),
    onMuteToggle: () => () => {},
    onNotificationClick: () => () => {},
    notify: () => {},
    closeNotification: () => {},
    ...controls,
  } as unknown as UiApi<typeof shared>;
  const Player = definition.setup(api).background;
  if (Player === undefined) throw new Error('The Inbox has no background.');
  render(<Player />);
  await vi.waitFor(() => expect(reports).toContainEqual([3, 'played']));
  expect(played).toEqual(['C:/sounds/question.wav']);
  expect(reports).toEqual([
    [2, 'stale'],
    [3, 'queued'],
    [4, 'seen'],
    [3, 'played'],
  ]);
});

function player(options: { muted?: number | null; focused?: boolean } = {}) {
  let current: Alert[] = [];
  let viewing: string[] = [];
  const log: unknown[] = [];
  const clicks: Array<(id: string) => void> = [];
  const api = {
    ...parts,
    name: 'inbox',
    useData: (name: string) => (name === 'alerts' ? current : name === 'muted' ? (options.muted ?? null) : name === 'viewing' ? viewing : name === 'heard' ? { run: 'r1', seq: 0 } : undefined),
    useSetting: () => undefined,
    call: async (action: string, input: unknown) => (log.push(['call', action, input]), action === 'soundFiles' ? { files: ['C:/sounds/a.wav'] } : {}),
    playSound: async (file: string) => (log.push(['play', file]), true),
    setMuted: (until: number | null) => log.push(['tray-muted', until !== null]),
    setVolume: () => {},
    onMuteToggle: () => () => {},
    onNotificationClick: (listener: (id: string) => void) => (clicks.push(listener), () => {}),
    notify: (notice: unknown) => log.push(['notify', notice]),
    closeNotification: (id: string) => log.push(['close', id]),
    openSession: (sessionId: string, at: unknown) => log.push(['open', sessionId, at]),
    runCommand: async (name: string) => (log.push(['command', name]), true),
    ...controls,
  } as unknown as UiApi<typeof shared>;
  const half = definition.setup(api);
  const Player = half.background;
  const MuteLink = half.windowBackground;
  if (Player === undefined || MuteLink === undefined) throw new Error('The Inbox has no background.');
  render(<MuteLink />);
  const view = render(<Player />);
  return {
    log,
    click: (id: string) => clicks.forEach((listener) => listener(id)),
    next(alerts: Alert[], seen: string[] = []) {
      current = alerts;
      viewing = seen;
      view.rerender(<Player />);
    },
  };
}

const newAlert = (fields: Partial<Alert>): Alert => ({ run: 'r1', seq: 2, id: 7, kind: 'permission', sessionId: 's1', project: 'motor', name: 'Fix the parser', text: 'Bash: npm test', at: 0, seen: false, elsewhere: false, unimportant: false, mutedSession: false, quiet: false, late: false, reminder: false, away: false, focused: false, open: true, target: 'toolu_1', ...fields });

test('an Alert while no Harness window is focused shows one silent Windows notification for its Session; a click opens the Session at the event, and a look at the Session closes it', async () => {
  const run = player();
  const both = [newAlert({}), newAlert({ seq: 3, id: 8, sessionId: 's2', name: 's2', project: null, text: 'Done.', kind: 'finished', open: false, target: 'p9' })];
  run.next(both);
  run.next([...both], ['s2']);
  run.click('s1');
  expect(run.log.filter((item) => ['notify', 'close', 'open'].includes((item as string[])[0] ?? ''))).toEqual([
    ['notify', { id: 's1', title: 'Fix the parser · motor', body: 'Bash: npm test' }],
    ['notify', { id: 's2', title: 's2', body: 'Done.' }],
    ['close', 's2'],
    ['open', 's1', { at: { kind: 'card' } }],
  ]);
  vi.restoreAllMocks();
});

test('after a restart of the engine server, the Alerts of the new run play and notify, though their counts start again', async () => {
  const run = player();
  run.next([]);
  run.next([1, 2, 3].map((seq) => newAlert({ seq, id: seq, sessionId: `s${seq}`, kind: 'finished', open: false })));
  run.next([newAlert({ run: 'r2', seq: 1, id: 9, sessionId: 's9', kind: 'finished', open: false })]);
  await vi.waitFor(() => expect(run.log).toContainEqual(['notify', expect.objectContaining({ id: 's9' })]));
  expect(run.log.filter((item) => (item as string[])[0] === 'notify')).toHaveLength(4);
  vi.restoreAllMocks();
});

test('a click on a notification that this page did not show opens its Session, and the Limits one opens Stats and reads the newest Limit event', async () => {
  const run = player();
  run.next([]);
  run.click('s9');
  run.click('limits');
  await vi.waitFor(() => expect(run.log).toContainEqual(['command', 'stats.open']));
  expect(run.log).toContainEqual(['open', 's9', {}]);
  expect(run.log).toContainEqual(['call', 'readNewestLimit', {}]);
  vi.restoreAllMocks();
});

test('while sounds are muted the tray gets the mute mark and no sound plays, but the Windows notification still shows', async () => {
  const run = player({ muted: Date.now() + 60_000 });
  run.next([newAlert({ kind: 'finished', open: false })]);
  await vi.waitFor(() => expect(run.log).toContainEqual(['notify', expect.objectContaining({ id: 's1' })]));
  expect(run.log).toContainEqual(['tray-muted', true]);
  expect(run.log.some((item) => (item as string[])[0] === 'play')).toBe(false);
  vi.restoreAllMocks();
});

test('on a phone, the Audio section shows only the setting that a phone follows, and it says where the notifications of the phone are', () => {
  const api = {
    ...parts,
    name: 'inbox',
    useHandheld: () => true,
    useData: () => undefined,
    useSetting: () => undefined,
    setSetting: vi.fn(),
    call: vi.fn(),
    ...controls,
    SettingRow: ({ desk, ...row }: { desk?: boolean; name: string; children: ReactNode }) => (desk === true ? null : <FakeRow {...row} />),
  } as unknown as UiApi<typeof shared>;
  const half = definition.setup(api);
  const Section = half.settings?.component as () => ReactNode;
  render(<Section />);
  expect(screen.getAllByRole('group').map((row) => row.getAttribute('aria-label'))).toEqual(['Notifications of Sessions that an agent started']);
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.getByText(/Alerts on this phone/)).toBeTruthy();
  expect(half.settings?.names.filter((name) => half.settings?.deskNames?.includes(name) !== true)).toEqual(['Audio', 'Notifications of Sessions that an agent started']);
});

test('the Audio section shows, for each Alert kind, the sound switch, the pick, Play, Open folder, and the notification switch; a missing file says so, and Choose a file sets the pick', async () => {
  const calls: Array<[string, unknown]> = [];
  const opened: string[] = [];
  const played: string[] = [];
  const set: unknown[] = [];
  const builtIn = [{ id: 'message-1', name: 'Message 1', file: 'C:/b/message-1.wav' }];
  const api = {
    ...parts,
    name: 'inbox',
    useData: () => undefined,
    useSetting: (name: string) => (name === 'sounds' ? { error: false } : name === 'soundPicks' ? { finished: 'message-1', limit: 'C:/gone.wav' } : undefined),
    setSetting: (name: string, value: unknown) => set.push([name, value]),
    call: async (action: string, input: { kind?: string; pick?: string | null }) => {
      calls.push([action, input]);
      if (action === 'openFolder') return { path: `C:/s/${input.kind}` };
      const random = input.kind === 'error' ? ['C:/s/error/x.wav'] : ['C:/s/a.wav'];
      return { builtIn, files: random, random, picked: input.pick === 'message-1' ? { files: ['C:/b/message-1.wav'], missing: false } : { files: random, missing: input.pick === 'C:/gone.wav' } };
    },
    openPath: (file: string) => opened.push(file),
    openDialog: async () => 'C:/mine/ding.mp3',
    playSound: async (file: string) => (played.push(file), true),
    ...controls,
  } as unknown as UiApi<typeof shared>;
  const half = definition.setup(api);
  expect(half.settings?.title).toBe('Audio');
  expect(['audio', 'sound', 'notification'].every((word) => half.settings?.names.some((name) => name.toLowerCase().includes(word)))).toBe(true);
  const Section = half.settings?.component;
  if (Section === undefined) throw new Error('The Inbox has no settings section.');
  await act(async () => {
    render(<Section />);
  });
  const rows = screen.getAllByTestId('sound-kind');
  expect(rows.map((row) => row.dataset.kind)).toEqual(['permission', 'question', 'plan', 'finished', 'error', 'limit']);
  const [plan, finished, error, limit] = [rows[2], rows[3], rows[4], rows[5]] as HTMLElement[];
  expect((within(error!).getByRole('combobox', { name: 'Error sound file' }) as HTMLSelectElement).value).toBe(':random');
  expect((within(finished!).getByRole('combobox', { name: 'Finished sound file' }) as HTMLSelectElement).value).toBe('message-1');
  expect(within(limit!).getByText('The file is missing, so Random plays.')).toBeTruthy();
  expect(within(limit!).getByRole('option', { name: 'gone.wav · Missing' })).toBeTruthy();
  expect((within(error!).getByRole('checkbox', { name: 'Error sound' }) as HTMLInputElement).checked).toBe(false);
  expect((within(error!).getByRole('checkbox', { name: 'Error Windows notification' }) as HTMLInputElement).checked).toBe(true);
  fireEvent.click(within(finished!).getByRole('button', { name: 'Play' }));
  fireEvent.click(within(error!).getByRole('checkbox', { name: 'Error sound' }));
  fireEvent.change(within(error!).getByRole('combobox', { name: 'Error sound file' }), { target: { value: ':choose' } });
  fireEvent.change(within(finished!).getByRole('combobox', { name: 'Finished sound file' }), { target: { value: ':random' } });
  fireEvent.click(within(plan!).getByRole('button', { name: 'Open folder' }));
  await vi.waitFor(() => expect(opened).toEqual(['C:/s/plan']));
  expect(played).toEqual(['C:/b/message-1.wav']);
  expect(set).toEqual([
    ['sounds', { error: true }],
    ['soundPicks', { limit: 'C:/gone.wav' }],
    ['soundPicks', { finished: 'message-1', limit: 'C:/gone.wav', error: 'C:/mine/ding.mp3' }],
  ]);
  expect(calls).toContainEqual(['openFolder', { folder: null, kind: 'plan' }]);
});

test('the Inbox shows a wait while the events load and never "No events yet" before the answer, a filter change shows the wait again, and the sound section waits for each file count', async () => {
  const answers: Array<(list: List) => void> = [];
  const api = {
    ...parts,
    ...controls,
    name: 'inbox',
    useData: (name: string) => (name === 'changes' ? 0 : name === 'last' ? null : undefined),
    useSetting: () => undefined,
    call: (action: string) => (action === 'list' ? new Promise((resolve) => answers.push(resolve)) : action === 'soundChoices' ? new Promise(() => {}) : Promise.resolve({})),
    useSearchBox: () => () => {},
    usePopup: () => {},
    ProjectFilter: () => <button type="button">All Projects</button>,
  } as unknown as UiApi<typeof shared>;
  const half = definition.setup(api);
  const Page = half.pages?.[0]?.component as (props: PageProps) => React.JSX.Element;
  const { rerender } = render(<Page state={null} setState={() => {}} />);
  expect(screen.getByRole('status').textContent).toBe('Reading the events…');
  expect(screen.queryByText(/No event/)).toBeNull();
  await act(async () => answers[0]?.({ waiting: [], list: [], more: false, projects: [] }));
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByText(/^No events yet/)).toBeTruthy();
  rerender(<Page state={{ ...defaultFilters, chip: 'errors' }} setState={() => {}} />);
  expect(screen.getByRole('status').textContent).toBe('Reading the events…');
  expect(screen.queryByText(/No event/)).toBeNull();
  cleanup();
  const Section = half.settings?.component as () => React.JSX.Element;
  render(<Section />);
  expect(within(screen.getAllByTestId('sound-kind')[0] as HTMLElement).getByRole('status').textContent).toBe('Reading the files…');
});

test('while the list for another sort is on its way, the rows stay as they were, so no day line shows two times and no row of the old order stays', async () => {
  const old = 5 * day;
  const byKind = [row(1, { text: 'A' }), row(2, { text: 'B', at: now - old }), row(3, { kind: 'prompt', text: 'C' }), row(4, { kind: 'prompt', text: 'D', at: now - old - 1 })];
  const byTime = [byKind[0], byKind[2], byKind[1], byKind[3]] as Row[];
  let sort: ListSort | null = { by: 'kind', direction: 'asc' };
  const answers: Array<(list: List) => void> = [];
  const api = {
    ...parts,
    ...controls,
    name: 'inbox',
    useListSort: () => sort,
    useData: () => null,
    call: () => new Promise<List>((resolve) => answers.push(resolve)),
    hasCommand: () => false,
    useSearchBox: () => () => {},
    ProjectFilter: () => null,
    StartedMark: () => null,
    StateDot: () => null,
  } as unknown as UiApi<typeof shared>;
  const Page = definition.setup(api).pages?.[0]?.component;
  if (Page === undefined) throw new Error('The Inbox has no page.');
  const props: PageProps = { state: null, setState: () => {} };
  const texts = () => screen.getAllByTestId('inbox-text').map((item) => item.textContent);
  const days = () => screen.queryAllByTestId('day-line').map((item) => item.textContent);
  const answer = (rows: Row[]) => act(async () => answers.at(-1)?.({ waiting: [], list: rows, more: false, projects: [] }));
  const { rerender } = render(<Page {...props} />);
  await answer(byKind);
  expect([texts(), days()]).toEqual([['A', 'B', 'C', 'D'], []]);

  sort = null;
  rerender(<Page {...props} />);
  expect([texts(), days()]).toEqual([['A', 'B', 'C', 'D'], []]);
  await answer(byTime);
  expect([texts(), days()]).toEqual([['A', 'C', 'B', 'D'], ['Today', dayLabel(now - old, now)]]);
});

test('the events of another PC come in one step with the own ones, also after the page was covered, and a PC that gives no answer holds them only a short time', async () => {
  vi.useFakeTimers();
  const asking: Array<PeerAnswer<List>> = [{ device: 'd2', name: 'travel-laptop', state: 'asking' }];
  const theirs: Array<PeerAnswer<List>> = [{ device: 'd2', name: 'travel-laptop', state: 'ok', value: { waiting: [], list: [row(1, { text: 'Theirs' })], more: false, projects: [] }, late: false }];
  let answers = asking;
  const api = {
    ...parts,
    ...controls,
    name: 'inbox',
    useData: () => null,
    usePeerData: () => answers,
    call: async () => ({ waiting: [], list: [row(2, { text: 'Own' })], more: false, projects: [] }),
    hasCommand: () => false,
    useSearchBox: () => () => {},
    ProjectFilter: () => null,
    DeviceIcon: () => null,
    StartedMark: () => null,
    StateDot: () => null,
  } as unknown as UiApi<typeof shared>;
  const Page = definition.setup(api).pages?.[0]?.component;
  if (Page === undefined) throw new Error('The Inbox has no page.');
  const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const texts = () => screen.queryAllByTestId('inbox-text').map((item) => item.textContent);
  const all: PageProps = { state: null, setState: () => {} };
  const { rerender } = render(<Page {...all} />);
  await pass(peerWaitMs - 50);
  expect(texts()).toEqual([]);
  answers = theirs;
  rerender(<Page {...all} />);
  await pass(0);
  expect(texts()).toEqual(['Theirs', 'Own']);

  cleanup();
  answers = [...asking];
  render(<Page state={{ ...defaultFilters, chip: 'finished' }} setState={() => {}} />);
  await pass(0);
  await pass(peerWaitMs - 50);
  expect(texts()).toEqual([]);
  await pass(60);
  expect(texts()).toEqual(['Own']);

  cleanup();
  answers = [...asking];
  const covered = (on: boolean) => (
    <Covered covered={on}>
      <Page state={{ ...defaultFilters, chip: 'errors' }} setState={() => {}} />
    </Covered>
  );
  const { rerender: uncover } = render(covered(true));
  await pass(5 * peerWaitMs);
  uncover(covered(false));
  await pass(50);
  expect(texts()).toEqual([]);
  answers = theirs;
  uncover(covered(false));
  await pass(0);
  expect(texts()).toEqual(['Theirs', 'Own']);
  vi.useRealTimers();
});

test('with a slow connection, the wait for another PC counts from the own events, so its rows do not push the own ones down a moment later', async () => {
  vi.useFakeTimers();
  let answers: Array<PeerAnswer<List>> = [{ device: 'd2', name: 'travel-laptop', state: 'asking' }];
  const api = {
    ...parts,
    ...controls,
    name: 'inbox',
    useData: () => null,
    usePeerData: () => answers,
    call: () => new Promise((done) => setTimeout(() => done({ waiting: [], list: [row(2, { text: 'Own' })], more: false, projects: [] }), 2 * peerWaitMs)),
    hasCommand: () => false,
    useSearchBox: () => () => {},
    ProjectFilter: () => null,
    DeviceIcon: () => null,
    StartedMark: () => null,
    StateDot: () => null,
  } as unknown as UiApi<typeof shared>;
  const Page = definition.setup(api).pages?.[0]?.component;
  if (Page === undefined) throw new Error('The Inbox has no page.');
  const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const texts = () => screen.queryAllByTestId('inbox-text').map((item) => item.textContent);
  const page = <Page state={{ ...defaultFilters, chip: 'prompts' }} setState={() => {}} />;
  const { rerender } = render(page);
  await pass(2 * peerWaitMs + 40);
  expect(texts()).toEqual([]);
  answers = [{ device: 'd2', name: 'travel-laptop', state: 'ok', value: { waiting: [], list: [row(1, { text: 'Theirs' })], more: false, projects: [] }, late: false }];
  rerender(<Page state={{ ...defaultFilters, chip: 'prompts' }} setState={() => {}} />);
  await pass(0);
  expect(texts()).toEqual(['Theirs', 'Own']);
  vi.useRealTimers();
});

test('a failed read of the events shows its error in place of the wait and of "No events yet"', async () => {
  const api = {
    ...parts,
    ...controls,
    name: 'inbox',
    useData: (name: string) => (name === 'changes' ? 0 : name === 'last' ? null : undefined),
    useSetting: () => undefined,
    call: (action: string) => (action === 'list' ? Promise.reject(new Error('made-up list error')) : Promise.resolve({})),
    useSearchBox: () => () => {},
    usePopup: () => {},
    ProjectFilter: () => <button type="button">All Projects</button>,
  } as unknown as UiApi<typeof shared>;
  const Page = definition.setup(api).pages?.[0]?.component as (props: PageProps) => React.JSX.Element;
  await act(async () => {
    render(<Page state={null} setState={() => {}} />);
  });
  expect(screen.getByRole('alert').textContent).toBe('The events could not be read: made-up list error');
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.queryByText(/No event/)).toBeNull();
});
