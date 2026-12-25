import { act, cleanup, createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { keyMap } from '@harness/protocol/keys';
import type { ListedSession, MarksView, ProjectView, SessionState } from '@harness/protocol/sessions';
import { KeyMap } from './keys.tsx';
import { formatAgo, Sidebar, type SidebarView } from './Sidebar.tsx';

const dots = vi.hoisted(() => ({ rendered: 0 }));

vi.mock('./StateDot.tsx', async (importOriginal) => {
  const original = await importOriginal<typeof import('./StateDot.tsx')>();
  return {
    ...original,
    StateDot: (props: Parameters<typeof original.StateDot>[0]) => {
      dots.rendered++;
      return original.StateDot(props);
    },
  };
});

afterEach(cleanup);

const now = Date.UTC(2026, 10, 1, 12, 0, 0);
const minute = 60_000;

const session = (sessionId: string, project: string | null, name: string, minutesAgo: number, folderGone = false): ListedSession => ({
  sessionId,
  file: `${sessionId}.jsonl`,
  name,
  project: project === null ? null : { path: `C:/work/${project}`, name: project, folderGone },
  folder: null,
  worktree: null,
  origin: 'cli',
  device: null,
  created: now - minutesAgo * minute,
  lastActivity: now - minutesAgo * minute,
  length: 2,
  link: null,
});

const idle: SessionState = { state: 'idle', needs: null, tasks: false, busy: false, turnEnd: null };
const running: SessionState = { state: 'running', needs: null, tasks: false, busy: true, turnEnd: null };
const needsYou: SessionState = { state: 'needs-you', needs: { kind: 'permission', detail: null }, tasks: false, busy: false, turnEnd: null };
const tasks: SessionState = { state: 'idle', needs: null, tasks: true, busy: true, turnEnd: 1 };

const many = Array.from({ length: 12 }, (_, i) => session(`m${i}`, 'motor', `Motor task ${i}`, 10 + i * 60));
const fixture: ListedSession[] = [
  session('a1', 'Harness', 'Chat view mockups', 5),
  session('a2', 'Harness', 'Fix the build', 120),
  session('g1', 'gone-project', 'Old work', 3 * 24 * 60, true),
  ...many,
];

type Props = Parameters<typeof Sidebar>[0];

function renderSidebar(overrides: Partial<Props> = {}) {
  const handlers = { onOpen: vi.fn(), onProjectView: vi.fn(), onLeave: vi.fn(), onMenu: vi.fn() };
  const props: Props = {
    sessions: fixture,
    states: { a1: running, a2: needsYou, m11: running, m3: tasks, m0: idle },
    held: new Map([['m10', 't2']]),
    activeSessionId: 'a2',
    projectViews: {},
    now,
    ...handlers,
    ...overrides,
  };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <Sidebar {...props} />
    </KeyMap>,
  );
  return handlers;
}

const project = (name: string) => screen.getByRole('region', { name });
const rowNames = (name: string) => within(project(name)).queryAllByRole('option').map((row) => within(row).getByTestId('row-name').textContent);

test('each Project is a Module, by name A to Z, with a folder icon, the name with its path on hover, the count, and a chevron, also when its folder is gone', () => {
  renderSidebar();
  expect(screen.getAllByRole('region').map((region) => region.getAttribute('aria-label'))).toEqual(['gone-project', 'Harness', 'motor']);
  const header = within(project('motor')).getByRole('button', { name: /motor/ });
  expect(within(header).getByText('motor').getAttribute('title')).toBe('C:/work/motor');
  expect(within(header).getByTestId('project-count').textContent).toBe('12');
  expect(rowNames('gone-project')).toEqual(['Old work']);
});

test('the + on a Project line starts a New Session in that Project and leaves the fold as it is; No Project has no +', () => {
  const onNewSessionHere = vi.fn();
  const { onProjectView } = renderSidebar({ onNewSessionHere, sessions: [...fixture, session('n1', null, 'Loose', 9)] });
  fireEvent.click(within(project('motor')).getByRole('button', { name: 'New Session here' }));
  expect(onNewSessionHere).toHaveBeenCalledWith('C:/work/motor');
  expect(onProjectView).not.toHaveBeenCalled();
  expect(within(project('No Project')).queryByRole('button', { name: 'New Session here' })).toBeNull();
});

test('rows sort by last activity, newest first, and show the state dot, the name, and the last activity', () => {
  renderSidebar();
  expect(rowNames('Harness')).toEqual(['Chat view mockups', 'Fix the build']);
  const [first, second] = within(project('Harness')).getAllByRole('option');
  expect(within(first as HTMLElement).getByTestId('state-dot').className).toContain('dot-run');
  expect(within(second as HTMLElement).getByTestId('state-dot').getAttribute('title')).toBe('Needs you: a permission prompt');
  expect(within(first as HTMLElement).getByTestId('row-ago').textContent).toBe('5m');
  expect(within(project('gone-project')).getByTestId('row-ago').textContent).toBe('3d');
});

test('the name has the text color while the Session needs you or runs, and the muted color while it is idle; a tasks icon shows while background tasks run', () => {
  renderSidebar();
  const rows = within(project('motor')).getAllByRole('option');
  const byName = (name: string) => rows.find((row) => within(row).getByTestId('row-name').textContent === name) as HTMLElement;
  expect(byName('Motor task 11').className).toContain('text-text');
  expect(byName('Motor task 0').className).toContain('text-muted');
  expect(within(byName('Motor task 3')).getByTestId('tasks-icon')).toBeTruthy();
});

test('an Unread Session shows the Unread dot and the text color, and a completed Session shows no dot', () => {
  renderSidebar({ states: { m0: { ...idle, turnEnd: 1, unread: true }, m1: { ...idle, completed: true } } });
  const rows = within(project('motor')).getAllByRole('option');
  const byName = (name: string) => rows.find((row) => within(row).getByTestId('row-name').textContent === name) as HTMLElement;
  const dot = within(byName('Motor task 0')).getByTestId('state-dot');
  expect([dot.className, dot.getAttribute('title')]).toEqual(['dot dot-unread', 'Unread']);
  expect(byName('Motor task 0').className).toContain('text-text');
  expect(within(byName('Motor task 1')).queryByTestId('state-dot')).toBeNull();
});

test('each Project shows 5 rows, plus the rows that run, need you, or are in a Tab, then "Show N more"', () => {
  const { onProjectView } = renderSidebar();
  expect(rowNames('motor')).toEqual(['Motor task 0', 'Motor task 1', 'Motor task 2', 'Motor task 3', 'Motor task 4', 'Motor task 10', 'Motor task 11']);
  fireEvent.click(within(project('motor')).getByRole('button', { name: 'Show 5 more' }));
  expect(onProjectView).toHaveBeenCalledWith('C:/work/motor', { more: true });
});

test('"Show less" closes the rest again', () => {
  const { onProjectView } = renderSidebar({ projectViews: { 'C:/work/motor': { collapsed: false, more: true } } });
  expect(rowNames('motor')).toHaveLength(12);
  fireEvent.click(within(project('motor')).getByRole('button', { name: 'Show less' }));
  expect(onProjectView).toHaveBeenCalledWith('C:/work/motor', { more: false });
});

test('a click on the Project header collapses it, and a collapsed Project is a one-line Module', () => {
  const views: Record<string, ProjectView> = { 'C:/work/Harness': { collapsed: true, more: false } };
  const { onProjectView } = renderSidebar({ projectViews: views });
  expect(rowNames('Harness')).toEqual([]);
  fireEvent.click(within(project('Harness')).getByRole('button', { name: /Harness/ }));
  expect(onProjectView).toHaveBeenCalledWith('C:/work/Harness', { collapsed: false });
});

test('the row of the active Tab\'s Session has the gradient edge, and a row that another Tab holds shows the Tab icon', () => {
  renderSidebar();
  const active = within(project('Harness')).getAllByRole('option')[1] as HTMLElement;
  expect(active.className).toContain('edge');
  const held = within(project('motor')).getAllByRole('option').find((row) => within(row).getByTestId('row-name').textContent === 'Motor task 10') as HTMLElement;
  expect(within(held).getByTestId('tab-icon')).toBeTruthy();
});

test('a click opens the Session in the active Tab, and Ctrl+click and a middle-click open it in a new Tab', () => {
  const { onOpen } = renderSidebar();
  const row = within(project('Harness')).getAllByRole('option')[0] as HTMLElement;
  fireEvent.click(row);
  fireEvent.click(row, { ctrlKey: true });
  fireEvent(row, new MouseEvent('auxclick', { bubbles: true, button: 1 }));
  expect(onOpen.mock.calls).toEqual([
    ['a1', false],
    ['a1', true],
    ['a1', true],
  ]);
});

test('in the name edit of a row, Up, Down, Home, and End stay in the field, and Enter keeps the name and opens no Session', () => {
  const onRename = vi.fn();
  const { onOpen } = renderSidebar({ editing: 'a2', onRename });
  const field = screen.getByRole('textbox', { name: 'Session name' });
  for (const code of ['ArrowDown', 'ArrowUp', 'Home', 'End']) expect(fireEvent.keyDown(field, { code, key: code })).toBe(true);
  fireEvent.change(field, { target: { value: 'Fix the build, renamed' } });
  fireEvent.keyDown(field, { code: 'Enter', key: 'Enter' });
  expect(onOpen).not.toHaveBeenCalled();
  expect(onRename).toHaveBeenCalledWith('a2', 'Fix the build, renamed');
});

test('the row that you click has the edge at once, and it loses the edge when the Session does not open', () => {
  vi.useFakeTimers();
  renderSidebar();
  const edged = () => screen.getAllByRole('option').filter((row) => row.className.includes('edge')).map((row) => row.dataset['session']);
  expect(edged()).toEqual(['a2']);
  fireEvent.click(document.querySelector('[data-session="m0"]')!);
  expect(edged()).toEqual(['m0']);
  act(() => void vi.advanceTimersByTime(1600));
  expect(edged()).toEqual(['a2']);
  vi.useRealTimers();
});

test('the focus starts at the row of the active Tab\'s Session; Up and Down move the selection, Enter opens, Ctrl+Enter opens in a new Tab, and Esc leaves', () => {
  const { onOpen, onLeave } = renderSidebar();
  const list = screen.getByTestId('sidebar-list');
  fireEvent.focus(list);
  const selected = () => screen.getAllByRole('option').find((row) => row.getAttribute('aria-selected') === 'true')?.textContent;
  expect(selected()).toContain('Fix the build');
  fireEvent.keyDown(list, { code: 'ArrowUp' });
  expect(selected()).toContain('Chat view mockups');
  fireEvent.keyDown(list, { code: 'ArrowDown' });
  fireEvent.keyDown(list, { code: 'ArrowDown' });
  expect(selected()).toContain('Motor task 0');
  fireEvent.keyDown(list, { code: 'Enter' });
  fireEvent.keyDown(list, { code: 'Enter', ctrlKey: true });
  fireEvent.keyDown(list, { code: 'Escape' });
  expect(onOpen.mock.calls).toEqual([
    ['m0', false],
    ['m0', true],
  ]);
  expect(onLeave).toHaveBeenCalled();
});

test('Home, End, Page Up, and Page Down move the selection; the selected row scrolls into view; a cut name shows its full text on hover', () => {
  const shown = vi.fn();
  Element.prototype.scrollIntoView = shown;
  try {
    renderSidebar();
    const list = screen.getByTestId('sidebar-list');
    const scrolledTo = (): string | null | undefined => (shown.mock.contexts.at(-1) as Element | undefined)?.getAttribute('data-session');
    fireEvent.focus(list);
    const selected = () => screen.getAllByRole('option').find((row) => row.getAttribute('aria-selected') === 'true')?.getAttribute('data-session');
    const [first, second] = screen.getAllByRole('option').map((row) => row.getAttribute('data-session'));
    const last = screen.getAllByRole('option').at(-1)?.getAttribute('data-session');
    fireEvent.keyDown(list, { code: 'End' });
    expect(selected()).toBe(last);
    expect(scrolledTo()).toBe(last);
    fireEvent.keyDown(list, { code: 'Home' });
    expect(selected()).toBe(first);
    fireEvent.keyDown(list, { code: 'PageDown' });
    expect(selected()).toBe(second);
    fireEvent.keyDown(list, { code: 'PageUp' });
    expect(selected()).toBe(first);
    expect(screen.getByText('Chat view mockups').closest('[role="option"]')?.getAttribute('title')).toBe('Chat view mockups\nCLI');
  } finally {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  }
});

test('a row moves only when a turn starts or ends, not at each new line', () => {
  const sessions = [session('x1', 'demo', 'First', 10), session('x2', 'demo', 'Second', 20)];
  const props = { states: {}, held: new Map<string, string>(), activeSessionId: null, projectViews: {}, now, onOpen: () => {}, onProjectView: () => {}, onLeave: () => {}, onMenu: () => {} };
  const { rerender } = render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <Sidebar sessions={sessions} {...props} />
    </KeyMap>,
  );
  const moved = [sessions[0] as ListedSession, { ...(sessions[1] as ListedSession), lastActivity: now }];
  rerender(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <Sidebar sessions={moved} {...props} />
    </KeyMap>,
  );
  expect(rowNames('demo')).toEqual(['First', 'Second']);
  rerender(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <Sidebar sessions={moved} {...props} states={{ x2: running }} />
    </KeyMap>,
  );
  expect(rowNames('demo')).toEqual(['Second', 'First']);
});

test('a Session that starts a Turn goes to the top at once, also while its last activity is still the old one', () => {
  const sessions = [session('x1', 'demo', 'First', 10), session('x2', 'demo', 'Second', 20)];
  const props = { sessions, held: new Map<string, string>(), activeSessionId: null, projectViews: {}, now, onOpen: () => {}, onProjectView: () => {}, onLeave: () => {}, onMenu: () => {} };
  const tree = (states: Props['states']) => (
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <Sidebar {...props} states={states} />
    </KeyMap>
  );
  const { rerender } = render(tree({}));
  expect(rowNames('demo')).toEqual(['First', 'Second']);
  rerender(tree({ x2: running }));
  expect(rowNames('demo')).toEqual(['Second', 'First']);
});

test('the order holds while the pointer moves over the list, and it changes when the pointer leaves', () => {
  const sessions = [session('x1', 'demo', 'First', 10), session('x2', 'demo', 'Second', 20)];
  const props = { held: new Map<string, string>(), activeSessionId: null, projectViews: {}, now, onOpen: () => {}, onProjectView: () => {}, onLeave: () => {}, onMenu: () => {} };
  const tree = (list: ListedSession[], states: Props['states']) => (
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <Sidebar {...props} sessions={list} states={states} />
    </KeyMap>
  );
  const { rerender } = render(tree(sessions, {}));
  const list = screen.getByTestId('sidebar-list');
  fireEvent.pointerMove(list);
  rerender(tree(sessions, { x2: running }));
  const ended = [sessions[0] as ListedSession, { ...(sessions[1] as ListedSession), lastActivity: now }];
  rerender(tree(ended, { x2: idle }));
  expect(rowNames('demo')).toEqual(['First', 'Second']);
  fireEvent.pointerLeave(list);
  expect(rowNames('demo')).toEqual(['Second', 'First']);
});

test('the last activity reads as minutes, hours, days, or weeks', () => {
  expect([formatAgo(now - 20_000, now), formatAgo(now - 5 * minute, now), formatAgo(now - 2 * 60 * minute, now), formatAgo(now - 3 * 24 * 60 * minute, now), formatAgo(now - 15 * 24 * 60 * minute, now)]).toEqual(['now', '5m', '2h', '3d', '2w']);
});

const view = (change: Partial<SidebarView> = {}): SidebarView => ({ grouping: 'project', sessionSort: { by: 'activity', direction: 'desc' }, projectSort: 'name', flairs: {}, sessionsPerProject: 5, showArchived: false, filterMode: 'both', filterActive: false, filterUnread: false, ...change });

test('the default Flairs are Worktree, Origin, and Last activity; Project shows only in None; Device and Created show only when on; the Harness Origin shows no Flair', () => {
  const sessions = [{ ...session('h1', 'Harness', 'In a worktree', 5), origin: 'app' as const, worktree: 'C:\\work\\Harness\\.claude\\worktrees\\calm-fox', device: 'PC-1' }];
  renderSidebar({ sessions, view: view() });
  const row = within(project('Harness')).getByRole('option');
  expect(within(row).getAllByTestId(/^flair-/).map((flair) => [flair.dataset.testid, flair.textContent])).toEqual([
    ['flair-worktree', 'calm-fox'],
    ['flair-origin', 'App'],
  ]);
  expect(within(row).getByTestId('row-ago')).toBeTruthy();
  cleanup();

  renderSidebar({ sessions: sessions.map((item) => ({ ...item, origin: 'harness' as const })), view: view() });
  expect(screen.queryByTestId('flair-origin')).toBeNull();
  cleanup();

  renderSidebar({ sessions, view: view({ flairs: { origin: false, worktree: false, activity: false, device: true, created: true } }) });
  const changed = within(project('Harness')).getByRole('option');
  expect(within(changed).getAllByTestId(/^flair-/).map((flair) => flair.dataset.testid)).toEqual(['flair-device', 'flair-created']);
  expect(within(changed).queryByTestId('row-ago')).toBeNull();
});

test('a right press on a Session row keeps the focus where it is, so the focus never goes back into a remote frame while the menu of the row opens', () => {
  renderSidebar({ sessions: [session('r1', 'Harness', 'Fix the build', 5)] });
  const row = within(project('Harness')).getByRole('option');
  const right = createEvent.mouseDown(row, { button: 2 });
  fireEvent(row, right);
  expect(right.defaultPrevented).toBe(true);
});

test('the row of an imported Session shows the Imported Flair after Created, and its switch hides it', () => {
  const sessions = [{ ...session('i1', 'Harness', 'From a bundle', 5), created: now - minute, imported: { at: now, file: 'a.zip', resumeFailed: null, engineVersion: null } }];
  renderSidebar({ sessions, view: view({ flairs: { created: true } }) });
  const row = within(project('Harness')).getByRole('option');
  expect(within(row).getAllByTestId(/^flair-/).map((flair) => [flair.dataset.testid, flair.textContent]).slice(-2)).toEqual([
    ['flair-created', expect.any(String)],
    ['flair-imported', 'Imported'],
  ]);
  cleanup();

  renderSidebar({ sessions, view: view({ flairs: { imported: false } }) });
  expect(within(within(project('Harness')).getByRole('option')).queryByTestId('flair-imported')).toBeNull();
});

test('None is one flat list with all rows and the Project Flair, sorted by the Session sort', () => {
  renderSidebar({ view: view({ grouping: 'none', sessionSort: { by: 'name', direction: 'asc' } }) });
  expect(screen.queryByRole('button', { name: /motor/ })).toBeNull();
  const rows = within(project('All Sessions')).getAllByRole('option');
  expect(rows).toHaveLength(fixture.length);
  expect(rows.slice(0, 3).map((row) => within(row).getByTestId('row-name').textContent)).toEqual(['Chat view mockups', 'Fix the build', 'Motor task 0']);
  expect(within(rows[0] as HTMLElement).getByTestId('flair-project').textContent).toBe('Harness');
});

test('the By Device grouping shows the Project Flair, as None does', () => {
  renderSidebar({ sessions: [session('a1', 'Harness', 'Fix the build', 5)], view: view({ grouping: 'device' }) });
  expect(screen.getByTestId('flair-project').textContent).toBe('Harness');
});

test('Sessions per Project sets the count of rows, and All shows every row', () => {
  renderSidebar({ view: view({ sessionsPerProject: 2 }), states: {}, held: new Map() });
  expect(rowNames('motor')).toEqual(['Motor task 0', 'Motor task 1']);
  cleanup();
  renderSidebar({ view: view({ sessionsPerProject: 'all' }) });
  expect(rowNames('motor')).toHaveLength(12);
});

test('Projects sort by the drag order, and a drag of a Project Module onto another gives the new order', () => {
  const onProjectOrder = vi.fn();
  const projectViews: Record<string, ProjectView> = { 'C:/work/motor': { collapsed: false, more: false, position: 0 } };
  renderSidebar({ view: view({ projectSort: 'drag' }), projectViews, onProjectOrder });
  expect(screen.getAllByRole('region').map((region) => region.getAttribute('aria-label'))).toEqual(['motor', 'gone-project', 'Harness']);
  fireEvent.dragStart(within(project('Harness')).getByRole('button', { expanded: true }), { dataTransfer: { setData: () => {} } });
  fireEvent.dragOver(project('motor'));
  fireEvent.drop(project('motor'));
  expect(onProjectOrder).toHaveBeenCalledWith(['C:/work/Harness', 'C:/work/motor', 'C:/work/gone-project']);
});

test('a drag of a Project Module down onto another puts it in the place of that Module, also the last place', () => {
  const onProjectOrder = vi.fn();
  const projectViews: Record<string, ProjectView> = { 'C:/work/motor': { collapsed: false, more: false, position: 0 } };
  renderSidebar({ view: view({ projectSort: 'drag' }), projectViews, onProjectOrder });
  fireEvent.dragStart(within(project('motor')).getByRole('button', { expanded: true }), { dataTransfer: { setData: () => {} } });
  fireEvent.dragOver(project('gone-project'));
  fireEvent.drop(project('gone-project'));
  expect(onProjectOrder).toHaveBeenLastCalledWith(['C:/work/gone-project', 'C:/work/motor', 'C:/work/Harness']);
  fireEvent.dragStart(within(project('motor')).getByRole('button', { expanded: true }), { dataTransfer: { setData: () => {} } });
  fireEvent.dragOver(project('Harness'));
  fireEvent.drop(project('Harness'));
  expect(onProjectOrder).toHaveBeenLastCalledWith(['C:/work/gone-project', 'C:/work/Harness', 'C:/work/motor']);
});

const marked = (sessions: MarksView['sessions'], projects: MarksView['projects'] = {}): MarksView => ({ sessions, projects });
const regionNames = (): string[] => screen.getAllByRole('region').map((region) => region.getAttribute('aria-label') ?? '');

test('pinned Sessions leave their Project for the Pinned Module at the top, in drag order, and a drag of a pinned row gives the new order', () => {
  const onPinOrder = vi.fn();
  renderSidebar({ marks: marked({ m5: { pinned: true, unimportant: false, archived: false, position: 1 }, a1: { pinned: true, unimportant: false, archived: false, position: 0 } }), onPinOrder });
  expect(regionNames()[0]).toBe('Pinned');
  expect(rowNames('Pinned')).toEqual(['Chat view mockups', 'Motor task 5']);
  expect(rowNames('Harness')).toEqual(['Fix the build']);
  const pinnedRows = within(project('Pinned')).getAllByRole('option');
  fireEvent.dragStart(pinnedRows[1] as HTMLElement, { dataTransfer: { setData: () => {} } });
  fireEvent.dragOver(pinnedRows[0] as HTMLElement);
  fireEvent.drop(pinnedRows[0] as HTMLElement);
  expect(onPinOrder).toHaveBeenCalledWith(['m5', 'a1']);
});

test('a drag of a pinned row down onto the last row puts it in the last place', () => {
  const onPinOrder = vi.fn();
  renderSidebar({ marks: marked({ m5: { pinned: true, unimportant: false, archived: false, position: 1 }, a1: { pinned: true, unimportant: false, archived: false, position: 0 } }), onPinOrder });
  const pinnedRows = within(project('Pinned')).getAllByRole('option');
  fireEvent.dragStart(pinnedRows[0] as HTMLElement, { dataTransfer: { setData: () => {} } });
  fireEvent.dragOver(pinnedRows[1] as HTMLElement);
  fireEvent.drop(pinnedRows[1] as HTMLElement);
  expect(onPinOrder).toHaveBeenCalledWith(['m5', 'a1']);
});

test('a press on a pinned row or on a row of a Project does not take the focus and does not scroll the list, so the click opens the Session', () => {
  const shown = vi.fn();
  Element.prototype.scrollIntoView = shown;
  try {
    const { onOpen } = renderSidebar({ marks: marked({ a1: { pinned: true, unimportant: false, archived: false, position: 0 } }) });
    const list = screen.getByTestId('sidebar-list');
    for (const id of ['a1', 'm0']) {
      const row = list.querySelector(`[data-session="${id}"]`) as HTMLElement;
      fireEvent.mouseDown(row);
      fireEvent.focus(list);
      expect([id, shown.mock.calls.length]).toEqual([id, 0]);
      fireEvent.click(row);
      expect(onOpen).toHaveBeenLastCalledWith(id, false);
    }
  } finally {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  }
});

test('the Pinned Module shows only while a Session is pinned, and pinned and unimportant Sessions do not count for Sessions per Project', () => {
  renderSidebar({ states: {}, held: new Map(), marks: marked({ m0: { pinned: true, unimportant: false, archived: false }, m1: { pinned: false, unimportant: true, archived: false } }) });
  expect(rowNames('motor')).toEqual(['Motor task 2', 'Motor task 3', 'Motor task 4', 'Motor task 5', 'Motor task 6']);
  cleanup();
  renderSidebar();
  expect(regionNames()).not.toContain('Pinned');
});

test('unimportant Sessions sink into a dimmed fold at the end of their Project, a closed fold still shows a live one, and a click opens it', () => {
  const { onProjectView } = renderSidebar({ states: {}, held: new Map(), marks: marked({ m11: { pinned: false, unimportant: true, archived: false }, m10: { pinned: false, unimportant: true, archived: false } }) });
  const fold = within(project('motor')).getByRole('button', { name: '▸ 2 unimportant' });
  expect(fold.getAttribute('aria-expanded')).toBe('false');
  expect(rowNames('motor')).not.toContain('Motor task 11');
  fireEvent.click(fold);
  expect(onProjectView).toHaveBeenCalledWith('C:/work/motor', { fold: true });
  cleanup();

  renderSidebar({ marks: marked({ m11: { pinned: false, unimportant: true, archived: false } }) });
  expect(rowNames('motor').at(-1)).toBe('Motor task 11');
  const row = within(project('motor')).getAllByRole('option').at(-1) as HTMLElement;
  expect(row.className).toContain('text-text');
  cleanup();

  renderSidebar({ states: {}, held: new Map(), projectViews: { 'C:/work/motor': { collapsed: false, more: false, fold: true } }, marks: marked({ m10: { pinned: false, unimportant: true, archived: false } }) });
  const dimmed = within(project('motor')).getAllByRole('option').at(-1) as HTMLElement;
  expect([within(dimmed).getByTestId('row-name').textContent, dimmed.className.includes('text-faint')]).toEqual(['Motor task 10', true]);
});

test('a pinned Project stays on top, and an unimportant Project goes to the bottom as a one-line Module that a click opens', () => {
  const { onProjectView } = renderSidebar({ marks: marked({}, { 'C:/work/motor': { pinned: true, unimportant: false }, 'C:/work/Harness': { pinned: false, unimportant: true } }) });
  expect(regionNames()).toEqual(['motor', 'gone-project', 'Harness']);
  expect(within(project('Harness')).queryAllByRole('option')).toHaveLength(0);
  fireEvent.click(within(project('Harness')).getByRole('button', { expanded: false }));
  expect(onProjectView).toHaveBeenCalledWith('C:/work/Harness', { opened: true });
  cleanup();

  renderSidebar({ projectViews: { 'C:/work/Harness': { collapsed: false, more: false, opened: true } }, marks: marked({}, { 'C:/work/Harness': { pinned: false, unimportant: true } }) });
  const rows = within(project('Harness')).getAllByRole('option');
  expect(rows.map((row) => row.className.includes('text-faint') || row.className.includes('text-text'))).toEqual([true, true]);
});

test('an archived Session leaves the Sidebar, and Show archived lists it in the Archived Module at the end with the Project Flair', () => {
  renderSidebar({ marks: marked({ a1: { pinned: false, unimportant: false, archived: true } }) });
  expect(rowNames('Harness')).toEqual(['Fix the build']);
  expect(regionNames()).not.toContain('Archived');
  cleanup();
  renderSidebar({ view: view({ showArchived: true }), marks: marked({ a1: { pinned: false, unimportant: false, archived: true } }) });
  expect(regionNames().at(-1)).toBe('Archived');
  expect(rowNames('Archived')).toEqual(['Chat view mockups']);
  expect(within(project('Archived')).getByTestId('flair-project').textContent).toBe('Harness');
});

test('in the None grouping, the unimportant rows sink to the end of the list in one fold', () => {
  renderSidebar({ states: {}, held: new Map(), view: view({ grouping: 'none' }), marks: marked({ a1: { pinned: false, unimportant: true, archived: false } }) });
  expect(within(project('All Sessions')).getByRole('button', { name: '▸ 1 unimportant' })).toBeTruthy();
  expect(rowNames('All Sessions')).not.toContain('Chat view mockups');
});

test('the fold of the None grouping keeps its own state, apart from the No Project Module', () => {
  const { onProjectView } = renderSidebar({ states: {}, held: new Map(), view: view({ grouping: 'none' }), projectViews: { '': { collapsed: false, more: false, fold: true } }, marks: marked({ a1: { pinned: false, unimportant: true, archived: false } }) });
  const fold = within(project('All Sessions')).getByRole('button', { name: '▸ 1 unimportant' });
  expect(fold.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(fold);
  expect(onProjectView).toHaveBeenCalledTimes(1);
  expect(onProjectView.mock.calls[0]?.[0]).not.toBe('');
});

test('Shift+click and Shift+Down select a range of rows; the menu, Alt+Shift+R, and Delete act on all of them, a plain click and Esc end the selection, and one row keeps its own menu', () => {
  const [onManyMenu, onDelete, onMarkRead] = [vi.fn(), vi.fn(), vi.fn()];
  const { onOpen, onMenu, onLeave } = renderSidebar({ onManyMenu, onDelete, onMarkRead });
  const row = (id: string): HTMLElement => document.querySelector(`[data-session="${id}"]`) as HTMLElement;
  const list = screen.getByTestId('sidebar-list');
  const picked = (): string[] => screen.getAllByRole('option').filter((each) => each.getAttribute('aria-selected') === 'true').map((each) => each.dataset['session'] ?? '');
  fireEvent.click(row('m0'));
  fireEvent.click(row('m3'), { shiftKey: true });
  expect(onOpen).toHaveBeenCalledTimes(1);
  expect(picked()).toEqual(['m0', 'm1', 'm2', 'm3']);
  expect(screen.getByTestId('list-bar').textContent).toContain('4 selected');
  fireEvent.click(row('m1'), { shiftKey: true });
  expect(picked()).toEqual(['m0', 'm1']);
  fireEvent.contextMenu(row('m0'));
  expect(onManyMenu.mock.lastCall?.[0]).toEqual(['m0', 'm1']);
  expect(onMenu).not.toHaveBeenCalled();
  fireEvent.keyDown(list, { key: 'ArrowDown', code: 'ArrowDown', shiftKey: true });
  expect(picked()).toEqual(['m0', 'm1', 'm2']);
  fireEvent.keyDown(list, { key: 'r', code: 'KeyR', altKey: true, shiftKey: true });
  expect(onMarkRead.mock.calls.map(([id]) => id)).toEqual(['m0', 'm1', 'm2']);
  fireEvent.keyDown(list, { key: 'Delete', code: 'Delete' });
  expect(onDelete).toHaveBeenLastCalledWith(['m0', 'm1', 'm2']);
  fireEvent.keyDown(list, { key: 'Escape', code: 'Escape' });
  expect(onLeave).not.toHaveBeenCalled();
  expect(screen.queryByTestId('list-bar')).toBeNull();
  fireEvent.keyDown(list, { key: 'Delete', code: 'Delete' });
  expect(onDelete).toHaveBeenLastCalledWith(['m2']);
  fireEvent.click(row('m0'), { shiftKey: true });
  fireEvent.contextMenu(row('a1'));
  expect(onMenu.mock.lastCall?.[0]).toBe('a1');
  expect(screen.queryByTestId('list-bar')).toBeNull();
});

test('Alt+click on a Project header folds each Project of the list', () => {
  const { onProjectView } = renderSidebar();
  fireEvent.click(within(project('motor')).getByRole('button', { expanded: true }), { altKey: true });
  const folded = onProjectView.mock.calls.map(([path, change]) => [path, change]);
  expect(folded).toContainEqual(['C:/work/motor', { collapsed: true }]);
  expect(folded.length).toBeGreaterThan(1);
  expect(folded.every(([, change]) => JSON.stringify(change) === '{"collapsed":true}')).toBe(true);
});

test('a right-click on a Project header opens the Project menu', () => {
  const onProjectMenu = vi.fn();
  renderSidebar({ onProjectMenu });
  fireEvent.contextMenu(within(project('motor')).getByRole('button', { expanded: true }), { clientX: 5, clientY: 6 });
  expect(onProjectMenu).toHaveBeenCalledWith('C:/work/motor', { x: 5, y: 6 });
});

const fork = (sessionId: string, source: string, project: string, name: string, minutesAgo: number): ListedSession => ({ ...session(sessionId, project, name, minutesAgo), link: { kind: 'fork', source, forkPoint: null } });
const child = (sessionId: string, parent: string, project: string, name: string, minutesAgo: number): ListedSession => ({ ...session(sessionId, project, name, minutesAgo), link: { kind: 'child', parent } });

test('Forks, Forks of Forks, and child Sessions fold under their source one level deep, and a click on the fold opens it', () => {
  const sessions = [session('a1', 'Harness', 'Source', 50), fork('f1', 'a1', 'Harness', 'First fork', 40), fork('f2', 'f1', 'Harness', 'Fork of a fork', 30), child('c1', 'a1', 'Harness', 'Child', 20)];
  const { onProjectView } = renderSidebar({ sessions, states: {}, held: new Map() });
  expect(rowNames('Harness')).toEqual(['Source']);
  const fold = within(project('Harness')).getByRole('button', { name: '2 Forks, 1 child Session', expanded: false });
  fireEvent.click(fold);
  expect(onProjectView).toHaveBeenCalledWith('nest:a1', { fold: true });
  cleanup();

  renderSidebar({ sessions, states: {}, held: new Map(), projectViews: { 'nest:a1': { collapsed: false, more: false, fold: true } } });
  expect(rowNames('Harness')).toEqual(['Source', 'Child', 'Fork of a fork', 'First fork']);
  expect(within(project('Harness')).getAllByTestId('nest-arrow')).toHaveLength(3);
});

test('a closed nested fold shows only its Sessions that are Unread or in a Tab', () => {
  const sessions = [session('a1', 'Harness', 'Source', 50), fork('f1', 'a1', 'Harness', 'Unread fork', 40), fork('f2', 'a1', 'Harness', 'Idle fork', 45)];
  renderSidebar({ sessions, states: { f1: { ...idle, turnEnd: 1, unread: true } }, held: new Map() });
  expect(rowNames('Harness')).toEqual(['Source', 'Unread fork']);
  cleanup();
  renderSidebar({ sessions, states: {}, held: new Map([['f1', 't2']]) });
  expect(rowNames('Harness')).toEqual(['Source', 'Unread fork']);
});

test('a Fork shows as a normal row when its source is archived or in another Project, and a pinned Fork moves to the Pinned Module', () => {
  const sessions = [session('a1', 'Harness', 'Source', 50), fork('f1', 'a1', 'Harness', 'Fork of archived', 40), fork('f2', 'm0', 'Harness', 'Fork from motor', 30), session('m0', 'motor', 'Motor source', 60), fork('f3', 'm0', 'motor', 'Pinned fork', 10)];
  renderSidebar({ sessions, states: {}, held: new Map(), marks: marked({ a1: { pinned: false, unimportant: false, archived: true }, f3: { pinned: true, unimportant: false, archived: false } }) });
  expect(rowNames('Harness')).toEqual(['Fork from motor', 'Fork of archived']);
  expect(rowNames('Pinned')).toEqual(['Pinned fork']);
  expect(rowNames('motor')).toEqual(['Motor source']);
  expect(screen.queryByRole('button', { name: /^\d+ Forks?/ })).toBeNull();
});

test('a family sorts by its newest member and counts as one row for Sessions per Project', () => {
  const sessions = [session('old', 'Harness', 'Old source', 500), session('mid', 'Harness', 'Middle', 100), fork('new', 'old', 'Harness', 'Newest fork', 1), session('last', 'Harness', 'Last', 300)];
  renderSidebar({ sessions, states: {}, held: new Map(), view: view({ sessionsPerProject: 2 }) });
  expect(rowNames('Harness')).toEqual(['Old source', 'Middle']);
  expect(within(project('Harness')).getByRole('button', { name: 'Show 1 more' })).toBeTruthy();
});

test('a change of one Session or of its state renders only its row, also when the parent gives new callbacks and a new list', () => {
  const states = { a1: running, a2: needsYou, m11: running, m3: tasks, m0: idle };
  const props = (sessions: ListedSession[], next: Props['states']): Props => ({ sessions: [...sessions], states: next, held: new Map([['m10', 't2']]), activeSessionId: 'a2', projectViews: {}, now, onOpen: () => {}, onProjectView: () => {}, onLeave: () => {}, onMenu: () => {}, inTerminal: new Set() });
  const view = (sessions: ListedSession[], next: Props['states']) => (
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <Sidebar {...props(sessions, next)} />
    </KeyMap>
  );
  const { rerender } = render(view(fixture, states));
  const rows = screen.getAllByRole('option').length;
  expect(rows).toBeGreaterThan(5);

  dots.rendered = 0;
  const renamed = fixture.map((item) => (item.sessionId === 'm2' ? { ...item, name: 'Motor task 2, renamed' } : item));
  rerender(view(renamed, { ...states }));
  expect(dots.rendered).toBe(1);
  expect(screen.getByText('Motor task 2, renamed')).toBeTruthy();

  dots.rendered = 0;
  rerender(view(renamed, { ...states, m3: running }));
  expect(dots.rendered).toBe(1);
});

test('the hover of a row shows the longer text of a short name, else the name', () => {
  renderSidebar({ sessions: [{ ...session('a1', 'Harness', 'Make the beam…', 5), longName: '/grill-with-docs Make the beam brighter and wider' }, session('a2', 'Harness', 'Fix the build', 120)] });
  const rows = within(project('Harness')).getAllByRole('option');
  expect(rows.map((row) => row.getAttribute('title')?.split('\n')[0])).toEqual(['/grill-with-docs Make the beam brighter and wider', 'Fix the build']);
});

test('while the Session list fills, the Sidebar shows a wait above the Sessions that it already has', async () => {
  renderSidebar({ loading: true, sessions: [] });
  expect((await screen.findByText('Reading the Session list…')).closest('[role="status"]')).not.toBeNull();
  cleanup();
  renderSidebar();
  expect(screen.queryByRole('status')).toBeNull();
});

test('while a filter is on, a Project header has no fold arrow, because a click on it folds nothing', () => {
  const headers = (): (string | null)[] => screen.getAllByTestId('project-count').map((count) => count.closest('button')?.getAttribute('aria-expanded') ?? null);
  renderSidebar();
  expect(new Set(headers())).toEqual(new Set(['true']));
  cleanup();
  const { onProjectView } = renderSidebar({ view: view({ filterActive: true }) });
  expect(new Set(headers())).toEqual(new Set([null]));
  const button = screen.getAllByTestId('project-count')[0]?.closest('button') as HTMLElement;
  expect(button.lastElementChild?.className).toContain('invisible');
  fireEvent.click(button);
  expect(onProjectView).not.toHaveBeenCalled();
});

test('the state filter lists only active or unread Sessions, keeps the open Session that passed, and names itself when it finds none', () => {
  const unread: SessionState = { ...idle, unread: true };
  const props = { sessions: fixture, states: { a1: running, a2: needsYou, m3: tasks, m0: unread, m1: idle }, held: new Map<string, string>(), projectViews: {}, now, onOpen: () => {}, onProjectView: () => {}, onLeave: () => {}, onMenu: () => {} };
  const shown = (): string[] => screen.getAllByRole('option').map((row) => within(row).getByTestId('row-name').textContent ?? '');
  const tree = (active: string | null, states: Props['states'], change: Partial<SidebarView>) => (
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <Sidebar {...props} states={states} activeSessionId={active} view={view(change)} />
    </KeyMap>
  );
  const { rerender } = render(tree('m0', props.states, { filterActive: true }));
  expect(shown()).toEqual(['Chat view mockups', 'Fix the build', 'Motor task 3']);
  rerender(tree('m0', props.states, { filterUnread: true }));
  expect(shown()).toEqual(['Motor task 0']);
  rerender(tree('m0', { ...props.states, m0: idle }, { filterUnread: true }));
  expect(shown()).toEqual(['Motor task 0']);
  rerender(tree('m1', { ...props.states, m0: idle }, { filterUnread: true }));
  expect(screen.getByTestId('filter-empty').textContent).toBe('No Session is unread now.');
  rerender(tree('m1', { ...props.states, m0: idle }, { filterActive: true, filterUnread: true }));
  expect(shown()).toEqual(['Chat view mockups', 'Fix the build', 'Motor task 3']);
});

test('a row of a Session that is open elsewhere shows a lock, and its hover says where it is open', () => {
  renderSidebar({ elsewhere: { a1: { program: 'cli', status: 'idle', waitingFor: null }, a2: { program: 'app', status: 'busy', waitingFor: null } } });
  const lockOf = (name: string) => within(screen.getByRole('option', { name: new RegExp(name) })).queryByTestId('lock-icon');
  expect(lockOf('Chat view mockups')?.getAttribute('title')).toBe('Open in a CLI');
  expect(lockOf('Fix the build')?.getAttribute('title')).toBe('Open in the Claude app');
  expect(lockOf('Old work')).toBeNull();
});
