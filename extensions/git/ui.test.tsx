import { Component, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { BoundaryProps, CheckProps, PageProps, ResizeEdgeProps, SelectProps, SelectValue, UiApi } from '@harness/extension-api';
import definition from './ui.tsx';
import { s1Settings, s2Settings, s3Settings, s4Settings, type shared } from './shared.ts';
import { commandApplies, registerCommand, runRegistered } from './ui/commands.ts';

afterEach(cleanup);

function FakeSelect<V extends SelectValue>({ label, value, options, onChange }: SelectProps<V>) {
  return (
    <button type="button" aria-label={label} onClick={() => onChange((options.find((option) => option.value !== value) ?? options[0])?.value as V)}>
      {String(value)}
    </button>
  );
}

function FakeSwitch({ checked, onChange, label, children }: CheckProps) {
  return (
    <button type="button" role="switch" aria-label={label} aria-checked={checked} onClick={() => onChange(!checked)}>
      {children}
    </button>
  );
}

function FakeEdge({ label, size, onSize }: ResizeEdgeProps) {
  return <div role="separator" aria-label={label} aria-valuenow={size} tabIndex={0} onDoubleClick={() => onSize(null)} onClick={() => onSize(size + 40)} />;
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

class FakeBoundary extends Component<BoundaryProps, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  render(): ReactNode {
    return this.state.error === null ? this.props.children : this.props.fallback(this.state.error, () => this.setState({ error: null }));
  }
}

function fakeApi(settings: Record<string, unknown> = {}) {
  const call = vi.fn(async (_action: string, _input?: unknown): Promise<unknown> => null);
  const setSetting = vi.fn();
  const openPage = vi.fn();
  const api = {
    name: 'git',
    call,
    setSetting,
    openPage,
    useData: (name: string) => (name === 'layout' ? { sidebar: 320, details: null, side: null, columns: {}, panes: {} } : undefined),
    useSetting: (name: keyof typeof s1Settings | keyof typeof s2Settings | keyof typeof s3Settings | keyof typeof s4Settings) => settings[name] ?? { ...s1Settings, ...s2Settings, ...s3Settings, ...s4Settings }[name].parse(undefined),
    Select: FakeSelect,
    Switch: FakeSwitch,
    SettingRow: FakeRow,
    Checkbox: FakeSwitch,
    useSpellCheck: () => true,
    ResizeEdge: FakeEdge,
    Wait: ({ text }: { text: string }) => <span role="status">{text}</span>,
    BusyButton: ({ busy: _busy, busyText: _busyText, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; busyText?: string }) => <button {...props} />,
    CopyButton: ({ text: _text, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { text: string }) => <button {...props} />,
    KeyHint: () => null,
    useKeys: () => () => [],
    Spinner: () => null,
    usePopup: () => {},
    usePcs: () => [],
    usePeerDevices: () => [],
    usePeerData: () => [],
    usePhone: () => false,
    opensPaths: () => true,
    Boundary: FakeBoundary,
  } as unknown as UiApi<typeof shared>;
  return { api, call, setSetting, openPage };
}

function renderPage(state: unknown, settings: Record<string, unknown> = {}) {
  const fake = fakeApi(settings);
  const half = definition.setup(fake.api);
  const Page = half.pages?.[0]?.component as (props: PageProps) => React.JSX.Element;
  const setState = vi.fn();
  render(<Page state={state} setState={setState} />);
  return { ...fake, half, setState };
}

test('the Git page shows its regions: the toolbar, the Repo tab strip, the Git sidebar, and the main view with the open page, and no Details pane while no Repo is open', () => {
  const { half } = renderPage(undefined);
  expect(half.pages?.[0]).toMatchObject({ id: 'main', title: 'Git', button: {}, keyContext: 'Git page' });
  expect(screen.getByRole('toolbar', { name: 'Git toolbar' })).toBeTruthy();
  expect(screen.getByRole('region', { name: 'Repo tabs' })).toBeTruthy();
  expect(screen.getByRole('region', { name: 'Git sidebar' })).toBeTruthy();
  expect(within(screen.getByRole('region', { name: 'Main view' })).getByText('Looking for repositories…')).toBeTruthy();
  expect(screen.queryByRole('region', { name: 'Details pane' })).toBeNull();
  expect(half.pages?.[0]?.label?.({ repo: 'c:/work/motor', name: 'motor', view: 'commits', commit: null })).toBe('motor');
});

test('the page state picks the main view: the commit list for a Repo, Local Changes with no Details pane, and the open page', () => {
  renderPage({ repo: 'c:/work/motor', view: 'commits', commit: null });
  expect(within(screen.getByRole('region', { name: 'Main view' })).getByLabelText('Commit list')).toBeTruthy();
  cleanup();
  renderPage({ repo: 'c:/work/motor', view: 'changes', commit: null });
  expect(within(screen.getByRole('region', { name: 'Main view' })).getByRole('region', { name: 'Local Changes' })).toBeTruthy();
  expect(screen.queryByRole('region', { name: 'Details pane' })).toBeNull();
});

test('a Repo that this window cannot read shows why and a way to the list of the Repos, not a dead page', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { api } = fakeApi();
  const refused = 'desk-pc shares only the files of its Projects.';
  api.useData = ((_name: string, repo?: string | null) => {
    if (repo != null) throw new Error(refused);
  }) as typeof api.useData;
  const Page = definition.setup(api).pages?.[0]?.component as (props: PageProps) => React.JSX.Element;
  const setState = vi.fn();
  render(<Page state={{ repo: 'c:/work/motor', name: 'motor', view: 'commits' }} setState={setState} />);
  vi.restoreAllMocks();
  expect(screen.getByRole('alert').textContent).toContain(`Cannot open motor${refused}`);
  fireEvent.click(screen.getByRole('button', { name: 'All repositories' }));
  expect(setState).toHaveBeenCalledWith(expect.objectContaining({ repo: null, view: 'open' }));
});

test('the edges of the Git sidebar and the Details pane keep their size for all Repos, and a double-click sets the default', () => {
  const { call } = renderPage({ repo: 'c:/work/motor', view: 'commits', commit: null });
  const sidebar = screen.getByRole('separator', { name: 'Width of the Git sidebar' });
  expect(sidebar.getAttribute('aria-valuenow')).toBe('320');
  fireEvent.click(sidebar);
  fireEvent.click(screen.getByRole('separator', { name: 'Height of the Details pane' }));
  fireEvent.doubleClick(sidebar);
  expect((call.mock.calls as unknown[][]).filter(([name]) => name === 'setLayout')).toEqual([
    ['setLayout', { sidebar: 360 }],
    ['setLayout', { details: 360 }],
    ['setLayout', { sidebar: null }],
  ]);
  cleanup();
  renderPage({ repo: 'c:/work/motor', view: 'commits', commit: null }, { layout: 'side-by-side' });
  expect(screen.getByRole('separator', { name: 'Width of the Details pane' }).getAttribute('aria-valuenow')).toBe('480');
});

test('Esc with no popup open stays on the Git page: the page keeps Esc, and the focus starts in the main view, also when the frame of the page had it', () => {
  const fake = fakeApi();
  const Page = definition.setup(fake.api).pages?.[0]?.component as (props: PageProps) => React.JSX.Element;
  const frame = document.body.appendChild(document.createElement('div'));
  frame.tabIndex = -1;
  frame.focus();
  render(<Page state={{ repo: 'c:/work/motor', view: 'commits', commit: null }} setState={() => {}} />, { container: frame });
  expect(screen.getByTestId('git-page').closest('[data-keeps-esc]')).not.toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Main view' }));
  frame.remove();
});

test('Tab and Shift+Tab move the focus between the Git sidebar, the main view, and the Details pane', async () => {
  renderPage({ repo: 'c:/work/motor', view: 'commits', commit: null });
  const [sidebar, main, details] = ['Git sidebar', 'Main view', 'Details pane'].map((name) => screen.getByRole('region', { name }));
  expect(document.activeElement).toBe(main);
  act(() => sidebar?.focus());
  expect(commandApplies('next-region')).toBe(true);
  await act(() => runRegistered('next-region'));
  expect(document.activeElement).toBe(main);
  await act(() => runRegistered('next-region'));
  expect(document.activeElement).toBe(details);
  await act(() => runRegistered('next-region'));
  expect(document.activeElement).toBe(sidebar);
  await act(() => runRegistered('previous-region'));
  expect(document.activeElement).toBe(details);
});

test('each command of slices 1 to 4 has its row, its key applies only while code for it is registered, and the newest code whose when applies runs', async () => {
  const { half } = renderPage(undefined);
  const commands = half.commands ?? [];
  expect(commands.find((command) => command.name === 'open')).toMatchObject({ slash: 'git', keys: { keys: ['Ctrl+Shift+`'], context: 'Whole window', terminal: 'kept' } });
  expect(commands.find((command) => command.name === 'open-session')).toMatchObject({ sessionMenu: true });
  const pageKeys = commands.flatMap((command) => (command.keys === undefined ? [] : 'context' in command.keys ? [command.keys] : command.keys).flatMap((keys) => (keys.context === 'Git page' ? [`${keys.keys.join(' ')}${keys.alone === true ? ' alone' : ''}`] : [])));
  expect(pageKeys).toEqual(['Ctrl+P', 'Ctrl+1 alone', 'Ctrl+0', 'Ctrl+2 alone', 'Ctrl+PageDown', 'Ctrl+Tab alone', 'Ctrl+PageUp', 'Ctrl+Shift+Tab alone', 'Ctrl+T alone', 'Ctrl+W alone', 'Ctrl+Shift+T alone', 'Ctrl+, alone', 'Ctrl+O', 'F5', 'Ctrl+F', 'F3 Enter', 'Shift+F3 Shift+Enter', 'Ctrl+C', 'Ctrl+Shift+C', 'Space', 'F7 Ctrl+Down', 'Shift+F7 Ctrl+Up', 'Ctrl+Shift+A', 'Left', 'Right', 'Ctrl+Alt+O', 'Ctrl+Alt+T', 'Shift+F10 Menu', 'Tab', 'Shift+Tab', 'Ctrl+Enter', 'Ctrl+Shift+S', 'Ctrl+Alt+Shift+S', 'Backspace Ctrl+Alt+Z', 'Ctrl+Shift+H', 'F2', 'Delete', 'Ctrl+Shift+Enter Ctrl+Alt+Enter', 'Ctrl+Shift+B', 'Ctrl+Shift+G', 'Ctrl+B', 'Ctrl+Shift+F alone', 'Ctrl+Alt+Shift+F', 'Ctrl+Shift+L', 'Ctrl+Alt+Shift+L', 'Ctrl+Shift+P', 'Ctrl+Alt+Shift+P', 'Ctrl+N', 'Ctrl+Shift+N', 'Ctrl+V', 'Ctrl+D', 'Ctrl+G', 'P', 'R', 'E', 'S', 'F', 'D', 'Alt+Up', 'Alt+Down']);

  const copy = commands.find((command) => command.name === 'copy');
  expect(copy?.when?.()).toBe(false);
  const ran: string[] = [];
  let list = false;
  const offCommit = registerCommand('copy', { run: () => void ran.push('commit') });
  const offFile = registerCommand('copy', { when: () => list, run: () => void ran.push('file') });
  expect(copy?.when?.()).toBe(true);
  await copy?.run({});
  list = true;
  await copy?.run({});
  offFile();
  offCommit();
  expect(ran).toEqual(['commit', 'file']);
  expect(copy?.when?.()).toBe(false);
});

test('a key of the page does not act behind an open dialog: Ctrl+Enter in the Push dialog or in the conflict resolver makes no commit', () => {
  const { half } = renderPage(undefined);
  const applies = (name: string): boolean | undefined => half.commands?.find((command) => command.name === name)?.when?.();
  const offs = ['commit', 'commit-push', 'push', 'next-change'].map((name) => registerCommand(name, { run: () => {} }));
  const dialog = document.body.appendChild(document.createElement('div'));
  dialog.setAttribute('role', 'dialog');
  dialog.tabIndex = -1;
  expect(applies('commit')).toBe(true);
  dialog.focus();
  expect([applies('commit'), applies('commit-push'), applies('push')]).toEqual([false, false, true]);
  dialog.setAttribute('aria-modal', 'true');
  expect([applies('commit'), applies('push'), applies('next-change')]).toEqual([false, false, true]);
  for (const off of offs) off();
  dialog.remove();
});

test('the ways in open the Repo of the Session folder, and with no folder they open the Git page at the Repo that it showed last', async () => {
  const { half, openPage, call } = renderPage(undefined);
  call.mockImplementation(async (action) => (action === 'sessionFolder' ? { folder: 'C:\\work\\motor\\Assets' } : { repo: 'c:\\work\\motor' }));
  await half.commands?.find((command) => command.name === 'local-changes')?.run({ sessionId: 's1' });
  expect(call).toHaveBeenCalledWith('openRepo', { path: 'C:\\work\\motor\\Assets', activate: true });
  expect(openPage).toHaveBeenLastCalledWith('git.main', { state: { repo: 'c:\\work\\motor', name: 'Assets', view: 'changes', commit: null, commits: [] } });
  call.mockImplementation(async () => ({ folder: null }));
  await half.commands?.find((command) => command.name === 'open-session')?.run({ sessionId: 's1' });
  expect(openPage).toHaveBeenLastCalledWith('git.main', { state: { repo: null, name: null, view: 'commits', commit: null, commits: [] } });
});

test('on the phone, a way in shows Changes when the Repo has changes or when nobody knows it yet, else History', async () => {
  const { half, openPage, call } = renderPage(undefined);
  document.documentElement.toggleAttribute('data-phone', true);
  const views: unknown[] = [];
  for (const [repo, dirty] of [['c:\\work\\one', true], ['c:\\work\\two', false], ['c:\\work\\three', undefined]] as const) {
    call.mockImplementation(async (action) => (action === 'sessionFolder' ? { folder: repo } : { repo, ...(dirty === undefined ? {} : { dirty }) }));
    await half.commands?.find((command) => command.name === 'open-session')?.run({ sessionId: 's1' });
    views.push(openPage.mock.lastCall?.[1]?.state.view);
  }
  document.documentElement.toggleAttribute('data-phone', false);
  expect(views).toEqual(['changes', 'commits', 'changes']);
});

test('the Git settings section writes each pick, also a pick that equals the default', () => {
  const { api, setSetting } = fakeApi({ commitOrder: 'topo' });
  const half = definition.setup(api);
  const Section = half.settings?.component as () => React.JSX.Element;
  render(<Section />);
  fireEvent.click(screen.getByRole('button', { name: 'Commit order' }));
  fireEvent.click(screen.getByRole('switch', { name: 'Syntax colors' }));
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Font size of code (px)' }), { target: { value: '15' } });
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Font size of code (px)' }), { target: { value: '99' } });
  expect(setSetting.mock.calls).toEqual([
    ['commitOrder', 'date'],
    ['syntaxColors', false],
    ['diffFontSize', 15],
  ]);
  expect(half.settings?.names).toContain('Context lines');
});
