import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { emptyNewSession, type NewSessionState } from '@harness/protocol/launch';
import type { FormPlaces, FormRow } from './devices/formPlaces.ts';
import type { RowDevice } from './devices/sidebar.ts';
import { LaunchOptions } from './LaunchOptions.tsx';

afterEach(cleanup);

const projects = [
  { path: 'C:/work/motor', name: 'motor' },
  { path: 'C:/work/demo', name: 'demo' },
];

test('the folder list shows the Projects in their order, and a pick, a name, and an extra folder change the page state', () => {
  const onChange = vi.fn();
  render(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/demo' }} projects={projects} onChange={onChange} />);
  const folder = screen.getByRole('combobox', { name: 'Folder' });
  expect([folder.textContent, folder.getAttribute('data-value')]).toEqual(['demo', 'C:/work/demo']);
  expect(screen.getByTestId('folder-path').textContent).toBe('C:/work/demo');
  fireEvent.click(folder);
  expect(screen.getAllByRole('option').map((option) => [option.textContent, option.title])).toEqual([
    ['motorC:/work/motor', 'C:/work/motor'],
    ['demoC:/work/demo', 'C:/work/demo'],
  ]);
  fireEvent.click(screen.getByRole('option', { name: /motor/ }));
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'C:/work/motor' });
  expect([screen.queryByRole('textbox', { name: 'Name' }), screen.queryByRole('textbox', { name: 'Extra folder' })]).toEqual([null, null]);
  fireEvent.click(screen.getByRole('button', { name: '+ Name' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Fix the motor' } });
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'C:/work/demo', name: 'Fix the motor' });
  fireEvent.click(screen.getByRole('button', { name: '+ Extra folder' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Extra folder' }), { target: { value: 'C:/work/shared' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'C:/work/demo', extraFolders: ['C:/work/shared'] });
});

test('Add skips an extra folder that the list already has in another form, with a trailing slash, other slashes, or another case', () => {
  const onChange = vi.fn();
  render(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/demo', extraFolders: ['C:\\work\\shared'] }} projects={projects} onChange={onChange} />);
  for (const same of ['C:\\work\\shared\\', 'c:/work/shared']) {
    fireEvent.change(screen.getByRole('textbox', { name: 'Extra folder' }), { target: { value: same } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  }
  expect(onChange).not.toHaveBeenCalled();
});

test('× removes an extra folder, and Browse picks a folder', async () => {
  const onChange = vi.fn();
  render(<LaunchOptions state={{ ...emptyNewSession, folder: 'D:/elsewhere', extraFolders: ['C:/work/shared'] }} projects={projects} onChange={onChange} onBrowse={async () => 'E:/picked'} git={false} />);
  fireEvent.click(screen.getByRole('combobox', { name: 'Folder' }));
  expect(screen.getAllByRole('option')[0]?.textContent).toBe('elsewhereD:/elsewhere');
  fireEvent.click(screen.getByRole('combobox', { name: 'Folder' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove C:/work/shared' }));
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'D:/elsewhere', extraFolders: [] });
  fireEvent.click(screen.getByRole('button', { name: 'Browse' }));
  await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'E:/picked', extraFolders: ['C:/work/shared'] }));
});

const device = (id: string, name: string, online = true): RowDevice => ({ id, name, icon: id === 'laptop' ? 'laptop' : 'tower', color: 'blue', kind: 'desktop', self: id === 'desk', online });
const desk = device('desk', 'desk-pc');
const laptop = device('laptop', 'travel-laptop');
const row = (of: RowDevice, path: string, name: string, home = path): FormRow => ({ key: of.self ? path : `peer:${of.id}:${path}`, device: of, path, name, home, newest: 0 });
const placesOf = (other = laptop): FormPlaces => ({ devices: [desk, other], rows: [row(desk, 'C:/work/motor', 'motor'), row(desk, 'C:/work/demo', 'demo'), row(other, 'D:/code/motor', 'motor', 'C:/work/motor'), row(other, 'D:/code/notes', 'notes')] });

test('Runs on names the PC of the Session, and a pick of the other PC moves the Folder to the same Project there, with its full path', () => {
  const onChange = vi.fn();
  const { rerender } = render(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/motor' }} projects={projects} onChange={onChange} places={placesOf()} git worktrees={[]} />);
  const runs = screen.getByRole('group', { name: 'Runs on' });
  expect(within(runs).getAllByRole('button').map((button) => [button.textContent, button.getAttribute('aria-pressed')])).toEqual([
    ['desk-pc', 'true'],
    ['travel-laptop', 'false'],
  ]);
  fireEvent.click(within(runs).getByRole('button', { name: /travel-laptop/ }));
  const moved = { ...emptyNewSession, folder: 'C:/work/motor', away: { device: 'laptop', folder: 'D:/code/motor', worktreeFolder: null, extraFolders: [] } };
  expect(onChange).toHaveBeenLastCalledWith({ ...moved, moved: { to: 'peer:laptop:D:/code/motor' } });
  rerender(<LaunchOptions state={moved} projects={projects} onChange={onChange} onBrowse={async () => null} places={placesOf()} git worktrees={[]} />);
  expect(within(screen.getByRole('group', { name: 'Runs on' })).getByRole('button', { name: /travel-laptop/ }).getAttribute('aria-pressed')).toBe('true');
  expect([screen.getByRole('combobox', { name: 'Folder' }).textContent, screen.getByTestId('folder-path').textContent]).toEqual(['motor', 'D:/code/motor']);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Browse' }).disabled).toBe(true);
  fireEvent.click(screen.getByRole('combobox', { name: 'Folder' }));
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['motorD:/code/motor', 'notesD:/code/notes', 'demoC:/work/demo']);
  fireEvent.click(screen.getByRole('option', { name: /demo/ }));
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'C:/work/demo' });
});

test('a click on a PC that is offline moves nothing and says why, until the PC is back', () => {
  const onChange = vi.fn();
  const form = (places: FormPlaces) => <LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/motor' }} projects={projects} onChange={onChange} places={places} git worktrees={[]} />;
  const { rerender } = render(form(placesOf(device('laptop', 'travel-laptop', false))));
  fireEvent.click(within(screen.getByRole('group', { name: 'Runs on' })).getByRole('button', { name: /travel-laptop/ }));
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByRole('status').textContent).toContain('travel-laptop is offline');
  rerender(form(placesOf()));
  expect(screen.queryByRole('status')).toBeNull();
});

test('a form for a PC that is off shows no wait for its worktrees', async () => {
  const away = { device: 'laptop', folder: 'D:/code/notes', worktreeFolder: null, extraFolders: [] };
  const form = (online: boolean) => <LaunchOptions state={{ ...emptyNewSession, away }} projects={[]} onChange={() => {}} places={placesOf(device('laptop', 'travel-laptop', online))} git={null} />;
  const { rerender } = render(form(true));
  expect(screen.getByLabelText('Worktree')).toBeTruthy();
  rerender(form(false));
  expect(screen.queryByLabelText('Worktree')).toBeNull();
  expect(screen.getByRole('status').textContent).toContain('travel-laptop is offline');
});

test('the way back to this PC is free when this PC has no Project yet', () => {
  const onChange = vi.fn();
  const away = { device: 'laptop', folder: 'D:/code/notes', worktreeFolder: null, extraFolders: [] };
  render(<LaunchOptions state={{ ...emptyNewSession, away }} projects={[]} onChange={onChange} places={{ devices: [desk, laptop], rows: [row(laptop, 'D:/code/notes', 'notes')] }} git worktrees={[]} />);
  fireEvent.click(within(screen.getByRole('group', { name: 'Runs on' })).getByRole('button', { name: /desk-pc/ }));
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, moved: { to: null, left: away } });
  expect(screen.queryByRole('status')).toBeNull();
});

test('a Folder that is gone says so, and the line goes away when the folder is back', async () => {
  let there = false;
  const isFolder = async () => there;
  render(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/motor' }} projects={projects} onChange={() => {}} isFolder={isFolder} git={false} />);
  expect((await screen.findByRole('status')).textContent).toBe('This folder is gone.');
  there = true;
  fireEvent.focus(window);
  await vi.waitFor(() => expect(screen.queryByRole('status')).toBeNull());
});

const worktrees = [
  { path: 'C:\\work\\motor', name: 'motor', branch: 'main', commit: null, main: true, off: null },
  { path: 'C:\\work\\motor-worktree-01', name: 'motor-worktree-01', branch: 'feature/bell', commit: null, main: false, off: null },
  { path: 'C:\\work\\motor-worktree-02', name: 'motor-worktree-02', branch: null, commit: 'a1b2c3d', main: false, off: null },
  { path: 'C:\\work\\motor-worktree-03', name: 'motor-worktree-03', branch: 'old', commit: null, main: false, off: 'The folder is gone' },
];

test('a path in the Folder list is a choice of its own: a folder that is there, the Project at that path, and a network path with no check; a path with no folder is off', async () => {
  const onChange = vi.fn();
  render(<LaunchOptions state={{ ...emptyNewSession, folder: '\\\\demo-nas\\work' }} projects={projects} onChange={onChange} isFolder={async (path) => path === 'C:\\work\\demo-app'} />);
  await act(async () => {});
  expect(screen.queryByText('This folder is gone.')).toBeNull();
  fireEvent.click(screen.getByRole('combobox', { name: 'Folder' }));
  const paste = async (text: string): Promise<unknown> => {
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: text } });
    await act(async () => {});
    return screen.queryAllByRole('option').map((option) => [option.textContent, option.getAttribute('aria-disabled')]);
  };
  expect(await paste('C:\\work\\demo-ap')).toEqual([['demo-apNo such folder', 'true']]);
  expect(await paste('C:\\work\\demo\\')).toEqual([['demoC:/work/demo', null]]);
  expect(await paste('\\\\demo-nas\\tools')).toEqual([['tools\\\\demo-nas\\tools', null]]);
  expect(await paste('"C:\\work\\demo-app"')).toEqual([['demo-appC:\\work\\demo-app', null]]);
  fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' });
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'C:\\work\\demo-app' });
});

test('a path that you type while the Session runs on another PC stays on that PC, also when this PC has a Project at the same path', async () => {
  const onChange = vi.fn();
  const places: FormPlaces = { devices: [desk, laptop], rows: [row(desk, 'C:\\work\\demo', 'demo'), row(laptop, 'C:\\work\\motor', 'motor')] };
  const away = { device: 'laptop', folder: 'C:\\work\\motor', worktreeFolder: null, extraFolders: [] };
  render(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:\\work\\demo', away }} projects={projects} onChange={onChange} places={places} isFolder={async () => true} />);
  fireEvent.click(screen.getByRole('combobox', { name: 'Folder' }));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'C:\\work\\demo' } });
  await act(async () => {});
  fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' });
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'C:\\work\\demo', away: { ...away, folder: 'C:\\work\\demo' } });
});

test('the Worktree row shows only in a git repo; in a repo it lists the main folder, each linked worktree with its branch or short commit, an off row for a gone folder, and a new worktree', () => {
  const onChange = vi.fn();
  const { rerender } = render(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/demo' }} projects={projects} onChange={onChange} git={false} />);
  expect(screen.queryByRole('combobox', { name: 'Worktree' })).toBeNull();

  rerender(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/motor' }} projects={projects} onChange={onChange} git worktrees={worktrees} />);
  expect(screen.getByRole('combobox', { name: 'Worktree' }).textContent).toBe('Main foldermain');
  fireEvent.click(screen.getByRole('combobox', { name: 'Worktree' }));
  const list = screen.getByRole('listbox', { name: 'Worktrees' });
  expect(within(list).getAllByRole('option').map((option) => [option.textContent, option.getAttribute('aria-selected'), option.getAttribute('aria-disabled')])).toEqual([
    ['Main foldermain', 'true', null],
    ['motor-worktree-01feature/bell', 'false', null],
    ['motor-worktree-02detached at a1b2c3d', 'false', null],
    ['motor-worktree-03The folder is gone', 'false', 'true'],
    ['New worktree and branchclaude/…', 'false', null],
  ]);
  fireEvent.click(within(list).getByRole('option', { name: /motor-worktree-03/ }));
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(within(list).getByRole('option', { name: /motor-worktree-01/ }));
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'C:/work/motor', worktreeFolder: 'C:\\work\\motor-worktree-01' });
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.click(screen.getByRole('combobox', { name: 'Worktree' }));
  fireEvent.click(screen.getByRole('option', { name: /New worktree/ }));
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'C:/work/motor', worktree: true });

  rerender(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/motor', worktree: true }} projects={projects} onChange={onChange} git worktrees={worktrees} />);
  expect(screen.getByRole('combobox', { name: 'Worktree' }).textContent).toBe('New worktree and branchclaude/…');
});

test('a Folder that is itself a linked worktree shows that worktree as the pick, and a new Folder clears the pick', () => {
  const onChange = vi.fn();
  render(<LaunchOptions state={{ ...emptyNewSession, folder: 'c:/work/motor-worktree-02/', worktreeFolder: null }} projects={projects} onChange={onChange} git worktrees={worktrees} />);
  expect(screen.getByRole('combobox', { name: 'Worktree' }).textContent).toBe('motor-worktree-02detached at a1b2c3d');
  fireEvent.click(screen.getByRole('combobox', { name: 'Folder' }));
  fireEvent.click(screen.getByRole('option', { name: /demo/ }));
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'C:/work/demo', worktreeFolder: null });
});

test('the Start command row shows only for a Project with a Start command, and its switch skips it for this Session', () => {
  const onChange = vi.fn();
  const { rerender } = render(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/motor' }} projects={projects} onChange={onChange} git />);
  expect(screen.queryByRole('switch', { name: 'Start command' })).toBeNull();
  rerender(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/motor' }} projects={projects} onChange={onChange} git start="powershell -File start-demo.ps1 -NoWait" />);
  const toggle = screen.getByRole<HTMLInputElement>('switch', { name: 'Start command' });
  expect(toggle.checked).toBe(true);
  expect(screen.getByText('powershell -File start-demo.ps1 -NoWait')).toBeTruthy();
  fireEvent.click(toggle);
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'C:/work/motor', runStart: false });
});

test('the Worktree row shows a wait while the git facts of the folder load', async () => {
  render(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/motor' }} projects={projects} onChange={vi.fn()} />);
  const place = screen.getByLabelText('Worktree');
  expect(await within(place).findByText('Reading the worktrees…')).toBeTruthy();
  expect(place.textContent).not.toContain('Not a git repo');
});

test('the Start row starts on New; Terminal mode keeps the Folder and the Worktree rows, with existing worktrees only, and hides the rows of a Session', () => {
  const onChange = vi.fn();
  const { rerender } = render(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/motor' }} projects={projects} onChange={onChange} git worktrees={worktrees} start="start-demo" />);
  const kind = screen.getByRole('group', { name: 'New Session kind' });
  expect(within(kind).getAllByRole('button').map((button) => [button.textContent, button.getAttribute('aria-pressed')])).toEqual([
    ['New', 'true'],
    ['Terminal', 'false'],
  ]);
  fireEvent.click(within(kind).getByRole('button', { name: 'Terminal' }));
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'C:/work/motor', mode: 'terminal' });

  rerender(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/motor', mode: 'terminal', worktree: true }} projects={projects} onChange={onChange} git worktrees={worktrees} start="start-demo" />);
  expect(screen.getByRole('combobox', { name: 'Folder' })).toBeTruthy();
  for (const name of ['Name', 'Extra folder', 'Start command']) expect(screen.queryByLabelText(name)).toBeNull();
  expect(screen.getByRole('combobox', { name: 'Worktree' }).textContent).toBe('Main foldermain');
  fireEvent.click(screen.getByRole('combobox', { name: 'Worktree' }));
  expect(within(screen.getByRole('listbox', { name: 'Worktrees' })).getAllByRole('option').map((option) => option.textContent)).toEqual(['Main foldermain', 'motor-worktree-01feature/bell', 'motor-worktree-02detached at a1b2c3d', 'motor-worktree-03The folder is gone']);
});

const network = { computer: 'travel-laptop', folders: [{ name: 'D', path: 'D:\\' }] };
const linked: FormPlaces = { ...placesOf(), networks: { own: { computer: 'desk-pc', folders: [{ name: 'C', path: 'C:\\' }] }, drives: [{ letter: 'Q', target: '\\\\travel-laptop\\D' }], pcs: [{ device: 'laptop', network }] } };
const awayAt = (folder: string | null, extraFolders: string[] = []) => ({ device: 'laptop', folder, worktreeFolder: null, extraFolders });

test('Browse to a folder on a drive of another PC moves the form to that PC, and from there Browse starts in the folder and comes back with a folder of this PC', async () => {
  const onChange = vi.fn();
  const onBrowse = vi.fn(async (_start?: string | null): Promise<string | null> => 'Q:\\new');
  const form = (state: NewSessionState) => <LaunchOptions state={state} projects={projects} onChange={onChange} onBrowse={onBrowse} places={linked} git={false} />;
  const { rerender } = render(form({ ...emptyNewSession, folder: 'C:/work/motor' }));
  fireEvent.click(screen.getByRole('button', { name: 'Browse' }));
  const moved = { ...emptyNewSession, folder: 'C:/work/motor', away: awayAt('D:\\new') };
  await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith(moved));
  rerender(form(moved));
  expect(screen.getByRole('combobox', { name: 'Folder' }).textContent).toBe('new');
  onBrowse.mockResolvedValue('\\\\desk-pc\\C\\work\\other');
  fireEvent.click(screen.getByRole('button', { name: 'Browse' }));
  expect(onBrowse).toHaveBeenLastCalledWith('Q:\\new');
  await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'C:\\work\\other' }));
});

test('a path of another PC in the Folder list has the icon of that PC, and a pick runs the Session there', async () => {
  const onChange = vi.fn();
  const isFolder = vi.fn(async () => true);
  render(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/motor' }} projects={projects} onChange={onChange} isFolder={isFolder} places={linked} git={false} />);
  fireEvent.click(screen.getByRole('combobox', { name: 'Folder' }));
  expect(screen.getAllByRole('option').every((option) => option.querySelector('svg') !== null)).toBe(true);
  fireEvent.change(screen.getByLabelText('Find in Folder'), { target: { value: 'q:\\code\\fresh' } });
  const option = await screen.findByRole('option', { name: /fresh/ });
  expect(option.textContent).toBe('freshD:\\code\\fresh');
  expect(within(option).getByLabelText('travel-laptop')).toBeTruthy();
  expect(isFolder).toHaveBeenLastCalledWith('Q:\\code\\fresh', null);
  fireEvent.click(option);
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'C:/work/motor', away: awayAt('D:\\code\\fresh') });
});

test('Enter right after a pasted path waits for the look at the folder: it picks that folder, never a Project below it, and the list does not say "No match" before the answer', async () => {
  const onChange = vi.fn();
  const answers: ((there: boolean) => void)[] = [];
  const isFolder = (): Promise<boolean> => new Promise((resolve) => answers.push(resolve));
  render(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/motor' }} projects={projects} onChange={onChange} isFolder={isFolder} places={linked} git={false} />);
  const paste = (text: string): void => {
    if (screen.queryByRole('listbox') === null) fireEvent.click(screen.getByRole('combobox', { name: 'Folder' }));
    fireEvent.change(screen.getByLabelText('Find in Folder'), { target: { value: text } });
    fireEvent.keyDown(screen.getByLabelText('Find in Folder'), { key: 'Enter' });
  };
  paste('Q:\\gone');
  expect(screen.getByRole('listbox').textContent).toBe('');
  await act(async () => answers.at(-1)?.(false));
  expect(screen.getByRole('option').textContent).toBe('goneNo such folder on travel-laptop');
  paste('Q:\\code\\old');
  paste('Q:\\code');
  expect(onChange).not.toHaveBeenCalled();
  await act(async () => answers.forEach((answer) => answer(true)));
  expect(onChange.mock.calls).toEqual([[{ ...emptyNewSession, folder: 'C:/work/motor', away: awayAt('D:\\code') }]]);
  expect(screen.queryByRole('listbox')).toBeNull();
  paste('C:/work');
  expect([screen.getAllByRole('option').length, onChange.mock.calls.length]).toEqual([2, 1]);
  await act(async () => answers.at(-1)?.(true));
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'C:\\work' });
});

test('a path with the tailnet address of another PC is looked at with the path that this PC can read', async () => {
  const isFolder = vi.fn(async () => true);
  const named = [{ device: 'laptop', network, names: ['100.64.0.1'] }];
  const form = (drives: { letter: string; target: string }[]) => <LaunchOptions key={drives.length} state={{ ...emptyNewSession, folder: 'C:/work/motor' }} projects={projects} onChange={() => {}} isFolder={isFolder} places={{ ...linked, networks: { own: null, drives, pcs: named } }} git={false} />;
  const typed = async (text: string) => {
    fireEvent.click(screen.getByRole('combobox', { name: 'Folder' }));
    fireEvent.change(screen.getByLabelText('Find in Folder'), { target: { value: text } });
    return await screen.findByRole('option', { name: /fresh/ });
  };
  const { rerender } = render(form([]));
  const option = await typed('\\\\100.64.0.1\\D\\code\\fresh');
  expect(option.textContent).toBe('freshD:\\code\\fresh');
  expect(isFolder).toHaveBeenLastCalledWith('\\\\travel-laptop\\D\\code\\fresh', null);
  rerender(form([{ letter: 'Q', target: '\\\\100.64.0.1\\D' }]));
  await typed('\\\\100.64.0.1\\D\\code\\fresh');
  expect(isFolder).toHaveBeenLastCalledWith('Q:\\code\\fresh', null);
});

test('an extra folder from Browse gets the path that works on the PC of the form, and Browse is off for a PC with no shared folder', async () => {
  const onChange = vi.fn();
  const state = { ...emptyNewSession, away: awayAt('D:/code/motor') };
  const form = (places: FormPlaces, picked: string) => <LaunchOptions key={picked} state={state} projects={projects} onChange={onChange} onBrowse={async () => picked} places={places} git={false} />;
  const { rerender } = render(form(linked, 'C:\\work\\art'));
  const pick = (): void => {
    fireEvent.click(screen.getByRole('button', { name: '+ Extra folder' }));
    fireEvent.click(screen.getByRole('button', { name: 'Browse for an extra folder' }));
  };
  pick();
  await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ ...state, away: awayAt('D:/code/motor', ['\\\\desk-pc\\C\\work\\art']) }));
  rerender(form(linked, 'Q:\\art'));
  pick();
  await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ ...state, away: awayAt('D:/code/motor', ['D:\\art']) }));
  rerender(form(placesOf(), 'C:\\x'));
  const browse = screen.getByRole<HTMLButtonElement>('button', { name: 'Browse' });
  expect([browse.disabled, browse.title]).toEqual([true, 'travel-laptop shares no folder with this PC, so Browse cannot show its folders. Paste a path into the list instead.']);
});
