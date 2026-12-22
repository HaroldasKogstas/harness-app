import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { emptyNewSession } from '@harness/protocol/launch';
import { LaunchOptions } from './LaunchOptions.tsx';

afterEach(cleanup);

const projects = [
  { path: 'C:/work/motor', name: 'motor' },
  { path: 'C:/work/demo', name: 'demo' },
];
const defaults = { model: 'opus', effort: 'xhigh', permissionMode: 'auto' };

test('the folder list shows the Projects in their order, and a pick, a name, and an extra folder change the page state', () => {
  const onChange = vi.fn();
  render(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/demo' }} defaults={defaults} projects={projects} onChange={onChange} />);
  const folder = screen.getByRole('combobox', { name: 'Folder' });
  expect([folder.textContent, folder.getAttribute('data-value')]).toEqual(['demoC:/work/demo', 'C:/work/demo']);
  fireEvent.click(folder);
  expect(screen.getAllByRole('option').map((option) => [option.textContent, option.title])).toEqual([
    ['motorC:/work/motor', 'C:/work/motor'],
    ['demoC:/work/demo', 'C:/work/demo'],
  ]);
  fireEvent.click(screen.getByRole('option', { name: /motor/ }));
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'C:/work/motor' });
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Fix the motor' } });
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'C:/work/demo', name: 'Fix the motor' });
  fireEvent.change(screen.getByRole('textbox', { name: 'Extra folder' }), { target: { value: 'C:/work/shared' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'C:/work/demo', extraFolders: ['C:/work/shared'] });
});

test('Add skips an extra folder that the list already has in another form, with a trailing slash, other slashes, or another case', () => {
  const onChange = vi.fn();
  render(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/demo', extraFolders: ['C:\\work\\shared'] }} defaults={defaults} projects={projects} onChange={onChange} />);
  for (const same of ['C:\\work\\shared\\', 'c:/work/shared']) {
    fireEvent.change(screen.getByRole('textbox', { name: 'Extra folder' }), { target: { value: same } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  }
  expect(onChange).not.toHaveBeenCalled();
});

test('× removes an extra folder, Browse picks a folder, and the defaults of the Engine show', async () => {
  const onChange = vi.fn();
  render(<LaunchOptions state={{ ...emptyNewSession, folder: 'D:/elsewhere', extraFolders: ['C:/work/shared'] }} defaults={defaults} projects={projects} onChange={onChange} onBrowse={async () => 'E:/picked'} git={false} />);
  fireEvent.click(screen.getByRole('combobox', { name: 'Folder' }));
  expect(screen.getAllByRole('option')[0]?.textContent).toBe('D:/elsewhere');
  fireEvent.click(screen.getByRole('combobox', { name: 'Folder' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove C:/work/shared' }));
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'D:/elsewhere', extraFolders: [] });
  fireEvent.click(screen.getByRole('button', { name: 'Browse' }));
  await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'E:/picked', extraFolders: ['C:/work/shared'] }));
  expect(screen.getByTestId('engine-defaults').textContent).toBe('model opus · effort xhigh · mode auto');
});

const worktrees = [
  { path: 'C:\\work\\motor', name: 'motor', branch: 'main', commit: null, main: true, off: null },
  { path: 'C:\\work\\motor-worktree-01', name: 'motor-worktree-01', branch: 'feature/bell', commit: null, main: false, off: null },
  { path: 'C:\\work\\motor-worktree-02', name: 'motor-worktree-02', branch: null, commit: 'a1b2c3d', main: false, off: null },
  { path: 'C:\\work\\motor-worktree-03', name: 'motor-worktree-03', branch: 'old', commit: null, main: false, off: 'The folder is gone' },
];

test('the Worktree row is off outside a git repo; in a repo it lists the main folder, each linked worktree with its branch or short commit, an off row for a gone folder, and a new worktree', () => {
  const onChange = vi.fn();
  const { rerender } = render(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/demo' }} defaults={defaults} projects={projects} onChange={onChange} git={false} />);
  const button = screen.getByRole<HTMLButtonElement>('combobox', { name: 'Worktree' });
  expect([button.disabled, button.title, button.textContent]).toEqual([true, 'The folder is not a git repo', 'Not a git repo']);

  rerender(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/motor' }} defaults={defaults} projects={projects} onChange={onChange} git worktrees={worktrees} />);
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

  rerender(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/motor', worktree: true }} defaults={defaults} projects={projects} onChange={onChange} git worktrees={worktrees} />);
  expect(screen.getByRole('combobox', { name: 'Worktree' }).textContent).toBe('New worktree and branchclaude/…');
});

test('a Folder that is itself a linked worktree shows that worktree as the pick, and a new Folder clears the pick', () => {
  const onChange = vi.fn();
  render(<LaunchOptions state={{ ...emptyNewSession, folder: 'c:/work/motor-worktree-02/', worktreeFolder: null }} defaults={defaults} projects={projects} onChange={onChange} git worktrees={worktrees} />);
  expect(screen.getByRole('combobox', { name: 'Worktree' }).textContent).toBe('motor-worktree-02detached at a1b2c3d');
  fireEvent.click(screen.getByRole('combobox', { name: 'Folder' }));
  fireEvent.click(screen.getByRole('option', { name: /demo/ }));
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'C:/work/demo', worktreeFolder: null });
});

test('the Start command row shows only for a Project with a Start command, and its switch skips it for this Session', () => {
  const onChange = vi.fn();
  const { rerender } = render(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/motor' }} defaults={defaults} projects={projects} onChange={onChange} git />);
  expect(screen.queryByRole('switch', { name: 'Start command' })).toBeNull();
  rerender(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/motor' }} defaults={defaults} projects={projects} onChange={onChange} git start="powershell -File start-demo.ps1 -NoWait" />);
  const toggle = screen.getByRole<HTMLInputElement>('switch', { name: 'Start command' });
  expect(toggle.checked).toBe(true);
  expect(screen.getByText('powershell -File start-demo.ps1 -NoWait')).toBeTruthy();
  fireEvent.click(toggle);
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'C:/work/motor', runStart: false });
});

test('the Worktree row shows a wait while the git facts of the folder load, and the defaults line shows a wait too', async () => {
  const { rerender } = render(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/motor' }} defaults={defaults} projects={projects} onChange={vi.fn()} />);
  const place = screen.getByLabelText('Worktree');
  expect(await within(place).findByText('Reading the worktrees…')).toBeTruthy();
  expect(place.textContent).not.toContain('Not a git repo');
  expect(await within(screen.getByTestId('engine-defaults')).findByText('Reading the defaults of the Project…')).toBeTruthy();
});

test('the Claude and Terminal switch starts on Claude; Terminal mode keeps the Folder and the Worktree rows, with existing worktrees only, and hides the Claude rows', () => {
  const onChange = vi.fn();
  const { rerender } = render(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/motor' }} defaults={defaults} projects={projects} onChange={onChange} git worktrees={worktrees} start="start-demo" />);
  const kind = screen.getByRole('group', { name: 'New Session kind' });
  expect(within(kind).getAllByRole('button').map((button) => [button.textContent, button.getAttribute('aria-pressed')])).toEqual([
    ['Claude', 'true'],
    ['Terminal', 'false'],
  ]);
  fireEvent.click(within(kind).getByRole('button', { name: 'Terminal' }));
  expect(onChange).toHaveBeenLastCalledWith({ ...emptyNewSession, folder: 'C:/work/motor', mode: 'terminal' });

  rerender(<LaunchOptions state={{ ...emptyNewSession, folder: 'C:/work/motor', mode: 'terminal', worktree: true }} defaults={defaults} projects={projects} onChange={onChange} git worktrees={worktrees} start="start-demo" />);
  expect(screen.getByRole('combobox', { name: 'Folder' })).toBeTruthy();
  for (const name of ['Name', 'Extra folder', 'Start command']) expect(screen.queryByLabelText(name)).toBeNull();
  expect(screen.queryByTestId('engine-defaults')).toBeNull();
  expect(screen.getByRole('combobox', { name: 'Worktree' }).textContent).toBe('Main foldermain');
  fireEvent.click(screen.getByRole('combobox', { name: 'Worktree' }));
  expect(within(screen.getByRole('listbox', { name: 'Worktrees' })).getAllByRole('option').map((option) => option.textContent)).toEqual(['Main foldermain', 'motor-worktree-01feature/bell', 'motor-worktree-02detached at a1b2c3d', 'motor-worktree-03The folder is gone']);
});
