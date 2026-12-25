import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { commentsPrompt, linesOfHunks, type BusyButtonProps, type FileChange, type UiApi, type SelectProps, type SelectValue } from '@harness/extension-api';
import { folderIn, type shared } from './shared.ts';
import { DiffView } from '../../ui/src/diff/DiffView.tsx';
import definition, { movedLine } from './ui.tsx';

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

const controls = { Select: FakeSelect, DiffView };

const file = (path: string, change: Partial<FileChange> = {}): FileChange => ({
  path,
  hunks: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, lines: [' keep', '-old', '+new'] }],
  added: 1,
  removed: 1,
  created: false,
  deleted: false,
  partial: false,
  subagent: false,
  subagentOnly: false,
  outside: false,
  binary: null,
  ...change,
});

const diffs = {
  folder: 'C:\\work',
  session: [file('C:\\work\\a.ts'), file('C:\\work\\Scene.unity.meta'), file('C:\\work\\logo.png', { hunks: [], added: 0, removed: 0, binary: { oldSize: 100, newSize: 2048 } }), file('C:\\work\\big.ts', { added: 400, removed: 200 })],
  turns: [{ id: 'p3', index: 3, prompt: 'Fix the parser', tools: ['toolu_9'], files: [file('C:\\work\\a.ts', { added: 4, removed: 2 })] }],
};

function setup(data: Record<string, unknown> = {}) {
  const api = {
    Icon: () => null,
    name: 'diff-review',
    useData: vi.fn((name: string) => ({ diffs, counts: { session: { files: 2, added: 40, removed: 2, names: ['C:\\work\\a.ts', 'C:\\work\\b.ts'] }, turns: {} }, ...data })[name]),
    openPane: vi.fn(),
    closePane: vi.fn(),
    paneOf: vi.fn(() => null as string | null),
    call: vi.fn(async (..._args: unknown[]): Promise<unknown> => null),
    send: vi.fn(async (..._args: unknown[]): Promise<string | null> => null),
    openRewind: vi.fn(),
    usePhone: () => false as boolean,
    PhoneTitle: () => null,
    PhoneMenu: () => null,
    PhoneActions: () => null,
    openPathMenu: vi.fn(),
    opensPaths: () => true as boolean,
    notice: vi.fn(),
    Wait: ({ text }: { text: string }) => <p role="status">{text}</p>,
    BusyButton: ({ busy, busyText, children, onClick, disabled, ...rest }: BusyButtonProps) => (
      <button type="button" {...rest} disabled={disabled === true || busy === true} onClick={(event) => void onClick?.(event)}>
        {busy === true ? busyText : children}
      </button>
    ),
    guard: { on: true } as { on: true } | { on: false; reason: string },
    useGuard() {
      return () => api.guard;
    },
    ...controls,
  };
  const half = definition.setup(api as unknown as UiApi<typeof shared>);
  return { api, half };
}

function showPane(state: unknown, half: ReturnType<typeof setup>['half'], props: { onFill?: () => void; onClose?: () => void; setState?: (state: unknown) => void } = {}) {
  const Pane = half.panes?.[0]?.component;
  if (Pane === undefined) throw new Error('no pane');
  const setState = props.setState ?? vi.fn();
  render(<Pane sessionId="s1" state={state} setState={setState} fill={false} onFill={props.onFill ?? vi.fn()} onClose={props.onClose ?? vi.fn()} />);
  return setState;
}

test('the pane shows the picker, the file list with counts, and all diffs in one scroll; .meta files, big files, and binary files show apart', () => {
  const { half } = setup();
  showPane({ diff: 'session' }, half);

  expect(screen.getByRole('combobox', { name: 'Diff' })).toHaveProperty('value', 'session');
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Session diff', 'T3 Fix the parser · 1 file +4 −2']);
  expect(within(screen.getByRole('list', { name: 'Files' })).getAllByRole('button').map((button) => button.textContent)).toEqual(['a.ts+1 −1', 'Scene.unity.meta+1 −1', 'logo.pngbinary', 'big.ts+400 −200']);
  const sections = screen.getAllByRole('region');
  expect(sections.map((section) => within(section).getAllByRole('button')[0]?.getAttribute('aria-expanded'))).toEqual(['true', 'false', 'true', 'false']);
  expect(screen.getByTestId('binary-row').textContent).toBe('Binary file: 100 B → 2.0 KB');
  expect(screen.getAllByText('new')[0]?.closest('[data-kind]')?.getAttribute('data-kind')).toBe('+');
});

test('the picker changes the diff, a Turn diff shows its own files, and a tool ID finds its Turn', () => {
  const { half } = setup();
  const setState = showPane({ diff: 'session' }, half);
  fireEvent.change(screen.getByRole('combobox', { name: 'Diff' }), { target: { value: 'p3' } });
  expect(setState).toHaveBeenCalledWith({ diff: 'p3' });
  cleanup();

  showPane({ diff: 'p3' }, half);
  expect(within(screen.getByRole('list', { name: 'Files' })).getByRole('button').textContent).toBe('a.ts+4 −2');
  cleanup();

  const found = showPane({ diff: 'session', tool: 'toolu_9', file: 'C:\\work\\a.ts' }, half);
  expect(found).toHaveBeenCalledWith({ diff: 'p3', file: 'C:\\work\\a.ts' });
});

test('the chip shows the Session counts with the files on hover, or only its icon, and opens the pane with the Session diff', () => {
  const { api, half } = setup();
  const Chip = half.chatHeaderItems?.[0]?.component;
  if (Chip === undefined) throw new Error('no chip');
  render(<Chip sessionId="s1" />);
  const chip = screen.getByTestId('diff-chip');
  expect(chip.textContent).toBe('+40 −2');
  expect(chip.getAttribute('title')).toBe('2 files changed in this Session\nC:\\work\\a.ts\nC:\\work\\b.ts');
  fireEvent.click(chip);
  expect(api.openPane).toHaveBeenCalledWith('s1', 'diff-review.diff', { state: { diff: 'session' }, focus: true });
  cleanup();

  const empty = setup({ counts: { session: { files: 0, added: 0, removed: 0, names: [] }, turns: {} } });
  const EmptyChip = empty.half.chatHeaderItems?.[0]?.component;
  if (EmptyChip === undefined) throw new Error('no chip');
  render(<EmptyChip sessionId="s1" />);
  fireEvent.click(screen.getByTestId('diff-chip'));
  expect(screen.getByTestId('diff-chip').textContent).toBe('');
  expect(screen.getByRole('button', { name: 'No changes' })).toBeTruthy();
  expect(empty.api.openPane).toHaveBeenCalled();
  cleanup();

  const loading = setup({ counts: undefined });
  const LoadingChip = loading.half.chatHeaderItems?.[0]?.component;
  if (LoadingChip === undefined) throw new Error('no chip');
  render(<LoadingChip sessionId="s1" />);
  expect(screen.getByTestId('diff-chip').getAttribute('title')).toBe('Reading the changes…');
});

test('the Turn-end link shows the counts of a Turn that changed files and opens its Turn diff, and a Turn with no changes shows nothing', () => {
  const { api, half } = setup();
  const End = half.turnEndItems?.[0]?.component;
  if (End === undefined) throw new Error('no item');
  const { container } = render(<End sessionId="s1" turn="p1" changes={null} />);
  expect(container.textContent).toBe('');
  render(<End sessionId="s1" turn="p3" changes={{ files: 3, added: 40, removed: 2 }} />);
  fireEvent.click(screen.getByTestId('turn-diff-link'));
  expect(screen.getByTestId('turn-diff-link').textContent).toBe('3 files +40 −2');
  expect(api.openPane).toHaveBeenCalledWith('s1', 'diff-review.diff', { state: { diff: 'p3' }, focus: true });
});

test('the commands toggle the pane, open it at a diff, and open it at one file of the Turn of an inline diff', async () => {
  const { api, half } = setup();
  const run = (name: string, input: { sessionId?: string; args?: string }) => half.commands?.find((command) => command.name === name)?.run(input);
  await run('toggle', { sessionId: 's1' });
  expect(api.openPane).toHaveBeenLastCalledWith('s1', 'diff-review.diff', { focus: true });
  api.paneOf.mockReturnValue('diff-review.diff');
  await run('toggle', { sessionId: 's1' });
  expect(api.closePane).toHaveBeenCalledWith('s1');
  await run('open', { sessionId: 's1', args: 'p3' });
  expect(api.openPane).toHaveBeenLastCalledWith('s1', 'diff-review.diff', { state: { diff: 'p3' }, focus: true });
  await run('open-file', { sessionId: 's1', args: JSON.stringify({ toolUseId: 'toolu_9', file: 'C:\\work\\a.ts' }) });
  expect(api.openPane).toHaveBeenLastCalledWith('s1', 'diff-review.diff', { state: { diff: 'session', file: 'C:\\work\\a.ts', tool: 'toolu_9' }, focus: true });
});

test('the git diffs join the picker, the marks show Subagent edits and changes from outside, F7 steps through the changes into the next file, and find marks the lines', async () => {
  const twoChanges = { oldStart: 1, oldLines: 5, newStart: 1, newLines: 5, lines: ['-a', '+A', ' keep', ' keep', '-b', '+B'] };
  const uncommitted = [file('C:\\work\\x.ts', { hunks: [twoChanges], subagentOnly: true, subagent: true }), file('C:\\work\\y.ts', { outside: true })];
  const { half } = setup({ git: { uncommitted, branch: null } });
  showPane({ diff: 'uncommitted' }, half);

  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Session diff', 'T3 Fix the parser · 1 file +4 −2', 'Uncommitted']);
  expect(within(screen.getByRole('region', { name: 'C:\\work\\x.ts' })).getByText('Rewind does not restore')).toBeTruthy();
  expect(within(screen.getByRole('region', { name: 'C:\\work\\y.ts' })).getByText('changed outside')).toBeTruthy();

  const run = (name: string) => half.commands?.find((command) => command.name === name)?.run({ sessionId: 's1' });
  const current = () => document.querySelector('[data-current]')?.textContent;
  await run('next-change');
  expect(current()).toBe('+1−a');
  await run('next-change');
  expect(current()).toBe('+4−b');
  await run('next-change');
  expect(current()).toBe('+2−old');
  await run('previous-change');
  expect(current()).toBe('+4−b');

  await run('find');
  const box = await screen.findByRole('textbox', { name: 'Find in the diff' });
  fireEvent.change(box, { target: { value: 'KEEP' } });
  expect(document.querySelectorAll('[data-match]')).toHaveLength(3);
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(current()).toBe('+22 keep');
});

test('a click on the + of a line opens a comment field: Enter adds the comment with its quote, Shift+Enter keeps writing, and Esc closes the field', () => {
  const { api, half } = setup({ comments: [] });
  showPane({ diff: 'p3' }, half);
  fireEvent.click(screen.getAllByRole('button', { name: 'Comment on line 2' })[0] as HTMLElement);
  const field = screen.getByRole('textbox', { name: 'Diff comment' });
  fireEvent.change(field, { target: { value: 'Name it.' } });
  fireEvent.keyDown(field, { key: 'Enter', shiftKey: true });
  expect(api.call).not.toHaveBeenCalled();
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(api.call).toHaveBeenCalledWith('saveComment', { sessionId: 's1', comment: { id: expect.any(String), path: 'C:\\work\\a.ts', from: 2, to: 2, side: { from: 'old', to: 'old' }, diff: 'T3', diffId: 'p3', quote: ['old'], text: 'Name it.' } });
  expect(screen.queryByRole('textbox', { name: 'Diff comment' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Comment on a.ts' }));
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Diff comment' }), { key: 'Escape' });
  expect(screen.queryByRole('textbox', { name: 'Diff comment' })).toBeNull();
});

test('a comment that you type stays when you start one at another line: it is added at its own line, and a second click on the same + puts the cursor back into the field with the text', () => {
  const { api, half } = setup({ comments: [] });
  showPane({ diff: 'p3' }, half);
  const plus = (name: string) => screen.getAllByRole('button', { name })[0] as HTMLElement;
  const field = () => screen.getByRole('textbox', { name: 'Diff comment' }) as HTMLTextAreaElement;
  fireEvent.click(plus('Comment on line 2'));
  fireEvent.change(field(), { target: { value: 'Name it.' } });
  field().blur();
  fireEvent.click(plus('Comment on line 2'));
  expect(field().value).toBe('Name it.');
  expect(document.activeElement).toBe(field());
  expect(api.call).not.toHaveBeenCalled();

  fireEvent.click(plus('Comment on a.ts'));
  expect(api.call.mock.calls).toEqual([['saveComment', { sessionId: 's1', comment: expect.objectContaining({ from: 2, to: 2, text: 'Name it.' }) }]]);
  expect(field().value).toBe('');
  fireEvent.click(plus('Comment on line 1'));
  expect(api.call).toHaveBeenCalledTimes(1);
});

test('a drag over the line numbers comments a range, saved comments show with an outdated mark when their lines changed, and Send sends them all as one Prompt', async () => {
  const kept = { id: 'c1', path: 'C:\\work\\a.ts', from: 2, to: 2, diff: 'T3', quote: ['changed since'], text: 'Old note.' };
  const { api, half } = setup({ comments: [kept] });
  showPane({ diff: 'p3' }, half);
  expect(screen.getByTestId('diff-comment').textContent).toContain('Old note.outdated');

  fireEvent.pointerDown(screen.getAllByRole('button', { name: 'Comment on line 1' })[0] as HTMLElement);
  fireEvent.pointerUp(screen.getAllByRole('button', { name: 'Comment on line 2' })[1] as HTMLElement);
  const field = screen.getByRole('textbox', { name: 'Diff comment' });
  fireEvent.change(field, { target: { value: 'Range.' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(api.call).toHaveBeenLastCalledWith('saveComment', { sessionId: 's1', comment: expect.objectContaining({ from: 1, to: 2, quote: ['keep', 'old', 'new'] }) });

  fireEvent.click(screen.getByRole('button', { name: 'Send 1 comment' }));
  expect(api.send).toHaveBeenCalledWith('s1', commentsPrompt([kept]));
  await waitFor(() => expect(api.call).toHaveBeenLastCalledWith('removeComments', { sessionId: 's1', ids: ['c1'] }));
  cleanup();

  const off = setup({ comments: [kept] });
  off.api.guard = { on: false, reason: 'Send is off while the Claude app has this Session open' };
  showPane({ diff: 'p3' }, off.half);
  expect(screen.getByRole('button', { name: 'Send 1 comment' })).toHaveProperty('disabled', true);
  expect(screen.getByText('Send is off while the Claude app has this Session open')).toBeTruthy();
});

test('a comment on a removed line is not outdated and shows under that line; it is outdated after the removed text changes', () => {
  const { api, half } = setup({ comments: [] });
  showPane({ diff: 'p3' }, half);
  fireEvent.click(screen.getAllByRole('button', { name: 'Comment on line 2' })[0] as HTMLElement);
  fireEvent.change(screen.getByRole('textbox', { name: 'Diff comment' }), { target: { value: 'Why remove it?' } });
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Diff comment' }), { key: 'Enter' });
  const saved = (api.call.mock.calls.at(-1)?.[1] as { comment: unknown }).comment;
  cleanup();

  showPane({ diff: 'p3' }, setup({ comments: [saved] }).half);
  const shown = screen.getByTestId('diff-comment');
  expect(shown.textContent).not.toContain('outdated');
  expect(shown.parentElement?.querySelector('[data-kind]')?.getAttribute('data-kind')).toBe('-');
  cleanup();

  const changed = { session: diffs.session, turns: [{ ...diffs.turns[0], files: [file('C:\\work\\a.ts', { hunks: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, lines: [' keep', '-older', '+new'] }] })] }] };
  showPane({ diff: 'p3' }, setup({ comments: [saved], diffs: changed }).half);
  expect(screen.getByTestId('diff-comment').textContent).toContain('outdated');
});

test('a comment of one rewind preview does not show in the rewind preview of another Prompt', async () => {
  const preview = async (...args: unknown[]) => (args[0] === 'rewindPreview' ? [file('C:\\work\\back.ts')] : null) as never;
  const { api, half } = setup({ comments: [] });
  api.call.mockImplementation(preview);
  showPane({ diff: 'rewind:p1' }, half);
  await screen.findByRole('region', { name: 'C:\\work\\back.ts' });
  fireEvent.click(screen.getByRole('button', { name: 'Comment on back.ts' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Diff comment' }), { target: { value: 'Keep this file.' } });
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Diff comment' }), { key: 'Enter' });
  const saved = (api.call.mock.calls.find((call) => call[0] === 'saveComment')?.[1] as { comment: unknown }).comment;
  cleanup();

  const other = setup({ comments: [saved] });
  other.api.call.mockImplementation(preview);
  showPane({ diff: 'rewind:p2' }, other.half);
  await screen.findByRole('region', { name: 'C:\\work\\back.ts' });
  expect(screen.queryByTestId('diff-comment')).toBeNull();
  expect(screen.getByTestId('stray-comment').textContent).toContain('Keep this file.');
  cleanup();

  showPane({ diff: 'rewind:p1' }, other.half);
  await screen.findByRole('region', { name: 'C:\\work\\back.ts' });
  expect(screen.getByTestId('diff-comment').textContent).toContain('Keep this file.');
});

test('comments of another diff, and comments whose line left the diff, show on top of the pane with Discard; a comment belongs to the diff ID, not to its name', () => {
  const other = { id: 'c1', path: 'C:\\work\\a.ts', from: null, to: null, diff: 'Session diff', diffId: 'session', quote: [], text: 'From the Session diff.' };
  const gone = { id: 'c2', path: 'C:\\work\\a.ts', from: 40, to: 40, diff: 'T3', diffId: 'p3', quote: ['x'], text: 'Its line left.' };
  const sameName = { id: 'c3', path: 'C:\\work\\a.ts', from: null, to: null, diff: 'T3', diffId: 'p9', quote: [], text: 'An older T3.' };
  const here = { id: 'c4', path: 'C:\\work\\a.ts', from: null, to: null, diff: 'T3', diffId: 'p3', quote: [], text: 'Right here.' };
  const legacy = { id: 'c5', path: 'C:\\work\\a.ts', from: null, to: null, diff: 'T3', quote: [], text: 'Saved before the ID.' };
  const { api, half } = setup({ comments: [other, gone, sameName, here, legacy] });
  showPane({ diff: 'p3' }, half);

  expect(screen.getAllByTestId('stray-comment').map((item) => item.textContent)).toEqual(['a.ts · Session diff · From the Session diff.Discard', 'a.ts:40 · T3 · Its line left.Discard', 'a.ts · T3 · An older T3.Discard']);
  expect(screen.getAllByTestId('diff-comment').map((item) => item.querySelector('p')?.textContent)).toEqual(['Right here.', 'Saved before the ID.']);
  expect(screen.getByRole('button', { name: 'Send 5 comments' })).toBeTruthy();

  fireEvent.click(within(screen.getAllByTestId('stray-comment')[1] as HTMLElement).getByRole('button', { name: 'Discard' }));
  expect(api.call).toHaveBeenCalledWith('removeComments', { sessionId: 's1', ids: ['c2'] });
});

test('new data during a Turn keeps the scroll place and does not draw unchanged files again; only a new file or diff jumps', () => {
  const scrolls = vi.fn();
  const scrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrolls });
  try {
    const comments: unknown[] = [];
    let data: Record<string, unknown> = { diffs, comments };
    const { api, half } = setup();
    api.useData.mockImplementation((name: string) => data[name] as never);
    const Pane = half.panes?.[0]?.component;
    if (Pane === undefined) throw new Error('no pane');
    const pane = (state: unknown) => <Pane sessionId="s1" state={state} setState={vi.fn()} fill={false} onFill={vi.fn()} onClose={vi.fn()} />;
    const { rerender } = render(pane({ diff: 'session', file: 'C:\\work\\big.ts' }));
    expect(scrolls).toHaveBeenCalledTimes(1);

    const lines = [' keep', '-old', '+new'];
    const map = vi.spyOn(lines, 'map');
    const same = { ...diffs, session: [file('C:\\work\\a.ts', { hunks: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, lines }] }), ...diffs.session.slice(1)] };
    data = { diffs: same, comments };
    rerender(pane({ diff: 'session', file: 'C:\\work\\big.ts' }));
    expect(scrolls).toHaveBeenCalledTimes(1);
    expect(map).not.toHaveBeenCalled();

    rerender(pane({ diff: 'session', file: 'C:\\work\\a.ts' }));
    expect(scrolls).toHaveBeenCalledTimes(2);
  } finally {
    if (scrollIntoView === undefined) delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    else Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', scrollIntoView);
  }
});

test('a send that the server refuses keeps the comments and shows the reason', async () => {
  const kept = { id: 'c1', path: 'C:\\work\\a.ts', from: 2, to: 2, diff: 'T3', quote: ['changed since'], text: 'Old note.' };
  const { api, half } = setup({ comments: [kept] });
  api.send.mockResolvedValueOnce('Send is off while the Claude app has this Session open');
  showPane({ diff: 'p3' }, half);
  fireEvent.click(screen.getByRole('button', { name: 'Send 1 comment' }));
  await waitFor(() => expect(api.notice).toHaveBeenCalledWith('Send is off while the Claude app has this Session open'));
  expect(api.call).not.toHaveBeenCalledWith('removeComments', expect.anything());
});

test('a second Send while the first waits sends nothing, and Send is on again after the answer', async () => {
  const kept = { id: 'c1', path: 'C:\work\a.ts', from: 2, to: 2, diff: 'T3', quote: ['changed since'], text: 'Old note.' };
  const { api, half } = setup({ comments: [kept] });
  let answer: (error: string | null) => void = () => {};
  api.send.mockImplementationOnce(() => new Promise<string | null>((resolve) => (answer = resolve)));
  showPane({ diff: 'p3' }, half);
  const button = screen.getByRole('button', { name: 'Send 1 comment' });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(api.send).toHaveBeenCalledTimes(1);
  expect(button).toHaveProperty('disabled', true);
  answer('Folder trust was refused');
  await waitFor(() => expect(button).toHaveProperty('disabled', false));
  expect(api.notice).toHaveBeenCalledWith('Folder trust was refused');
});

test('each file opens in Rider and has the Path menu, a Turn diff has "Rewind to before this Turn", and the rewind preview shows the files of the restore', async () => {
  const { api, half } = setup({ comments: [] });
  api.call.mockImplementation(async (...args: unknown[]) => { const action = args[0]; return (action === 'openInRider' ? { error: 'No rider64.exe found.' } : action === 'rewindPreview' ? [file('C:\\work\\back.ts')] : null) as never; });
  showPane({ diff: 'p3' }, half);
  fireEvent.click(screen.getByRole('button', { name: 'Open a.ts in Rider' }));
  expect(api.call).toHaveBeenCalledWith('openInRider', { sessionId: 's1', diff: 'p3', file: 'C:\\work\\a.ts' });
  await vi.waitFor(() => expect(api.notice).toHaveBeenCalledWith('No rider64.exe found.'));
  fireEvent.click(screen.getByRole('button', { name: 'Path menu of a.ts' }));
  expect(api.openPathMenu).toHaveBeenCalledWith('C:\\work\\a.ts', expect.objectContaining({ sessionId: 's1', line: 2 }));
  fireEvent.click(screen.getByRole('button', { name: 'Rewind to before this Turn' }));
  expect(api.openRewind).toHaveBeenCalledWith('s1', 'p3');
  expect(screen.queryByRole('button', { name: /Revert/ })).toBeNull();
  cleanup();

  await half.commands?.find((command) => command.name === 'rewind-preview')?.run({ sessionId: 's1', args: 'p1' });
  expect(api.openPane).toHaveBeenLastCalledWith('s1', 'diff-review.diff', { state: { diff: 'rewind:p1' }, focus: true });
  showPane({ diff: 'rewind:p1' }, half);
  expect(await screen.findByRole('region', { name: 'C:\\work\\back.ts' })).toBeTruthy();
  expect(api.call).toHaveBeenCalledWith('rewindPreview', { sessionId: 's1', prompt: 'p1' });
  expect(screen.getByRole('combobox', { name: 'Diff' })).toHaveProperty('value', 'rewind:p1');
  cleanup();

  api.guard = { on: false, reason: 'Rewind is off while the Session runs in the Terminal fallback' };
  showPane({ diff: 'p3' }, half);
  expect(screen.getByRole('button', { name: 'Rewind to before this Turn' })).toHaveProperty('disabled', true);
});

test('the pane shows a wait while the diffs, the git diff, or the rewind preview load, and "No changes" only after the load', () => {
  const { half } = setup({ diffs: undefined, git: undefined });
  showPane({ diff: 'session' }, half);
  expect(screen.getByRole('status').textContent).toBe('Reading the diffs…');
  expect(screen.queryByText('No changes')).toBeNull();
  cleanup();
  const loaded = setup({ git: undefined });
  showPane({ diff: 'uncommitted' }, loaded.half);
  expect(screen.getByRole('status').textContent).toBe('Reading the git diff…');
  expect(screen.queryByText('No changes')).toBeNull();
  cleanup();
  loaded.api.call.mockImplementation(() => new Promise(() => {}));
  showPane({ diff: 'rewind:p3' }, loaded.half);
  expect(screen.getByRole('status').textContent).toBe('Reading the rewind preview…');
  cleanup();
  showPane({ diff: 'uncommitted' }, setup({ git: { uncommitted: [], branch: null } }).half);
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByText('No changes')).toBeTruthy();
});

test('a failed rewind preview ends its wait and tells why', async () => {
  const { api, half } = setup();
  api.call.mockImplementation(() => Promise.reject(new Error('made-up preview error')));
  showPane({ diff: 'rewind:p3' }, half);
  await waitFor(() => expect(api.notice).toHaveBeenCalledWith('The rewind preview could not be read: made-up preview error'));
  expect(screen.queryByRole('status')).toBeNull();
});

test('a comment that you type stays when the pane closes and shows again, and it stays at its line when lines come before it', () => {
  showPane({ diff: 'p3' }, setup({ comments: [] }).half);
  fireEvent.click(screen.getAllByLabelText(/^Comment on line/)[0] as HTMLElement);
  fireEvent.change(screen.getByLabelText('Diff comment'), { target: { value: 'half a thought' } });
  cleanup();
  showPane({ diff: 'p3' }, setup({ comments: [] }).half);
  expect(screen.getByLabelText<HTMLTextAreaElement>('Diff comment').value).toBe('half a thought');
  fireEvent.keyDown(screen.getByLabelText('Diff comment'), { key: 'Escape' });
  cleanup();
  showPane({ diff: 'p3' }, setup({ comments: [] }).half);
  expect(screen.queryByLabelText('Diff comment')).toBeNull();

  const lines = (...texts: string[]) => linesOfHunks([{ oldStart: 1, oldLines: 0, newStart: 1, newLines: texts.length, lines: texts.map((text) => `+${text}`) }]);
  expect(movedLine(lines('a', 'b', 'c'), lines('new', 'a', 'b', 'c'), 1)).toBe(2);
  expect(movedLine(lines('a', 'b', 'c'), lines('b', 'x', 'y', 'b'), 1)).toBe(0);
  expect(movedLine(lines('a', 'b', 'c'), lines('a'), 2)).toBe(0);
});

test('a half-typed comment stays when the page loads again, at its line and with no focus of its own; the text of an incognito Session goes to no storage', () => {
  const type = (text: string): void => {
    fireEvent.click(screen.getAllByLabelText(/^Comment on line/)[2] as HTMLElement);
    fireEvent.change(screen.getByLabelText('Diff comment'), { target: { value: text } });
    window.dispatchEvent(new Event('pagehide'));
    fireEvent.keyDown(screen.getByLabelText('Diff comment'), { key: 'Escape' });
    expect(screen.queryByLabelText('Diff comment')).toBeNull();
    cleanup();
  };
  showPane({ diff: 'p3' }, setup({ comments: [] }).half);
  type('half a thought');
  const longer = { ...diffs, turns: [{ ...diffs.turns[0], files: [file('C:\\work\\a.ts', { hunks: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 3, lines: [' keep', ' more', '-old', '+new'] }] })] }] };
  showPane({ diff: 'p3' }, setup({ comments: [], diffs: longer }).half);
  const field = screen.getByLabelText<HTMLTextAreaElement>('Diff comment');
  expect(field.value).toBe('half a thought');
  expect(document.activeElement).not.toBe(field);
  expect(field.compareDocumentPosition(screen.getByText('new')) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  fireEvent.keyDown(field, { key: 'Escape' });
  cleanup();

  showPane({ diff: 'p3' }, setup({ comments: [], diffs: { ...diffs, incognito: true } }).half);
  type('a secret thought');
  expect(JSON.stringify({ ...sessionStorage })).not.toContain('secret');
  showPane({ diff: 'p3' }, setup({ comments: [] }).half);
  expect(screen.queryByLabelText('Diff comment')).toBeNull();
});

test('on a phone Enter goes on writing, "Add comment" saves, and Send goes back to the chat', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }));
  const { api, half } = setup({ comments: [{ id: 'c1', path: 'C:\\work\\a.ts', from: null, to: null, diff: 'Session diff', diffId: 'session', quote: [], text: 'Keep it.' }] });
  api.usePhone = () => true;
  const onClose = vi.fn();
  showPane({ diff: 'session' }, half, { onClose });
  fireEvent.click(screen.getByLabelText('Comment on big.ts'));
  const field = screen.getByRole('textbox', { name: 'Diff comment' });
  fireEvent.change(field, { target: { value: 'Two lines' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(api.call).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Add comment' }));
  expect(api.call).toHaveBeenCalledWith('saveComment', { sessionId: 's1', comment: expect.objectContaining({ path: 'C:\\work\\big.ts', text: 'Two lines' }) });
  fireEvent.click(screen.getByRole('button', { name: 'Send 1 comment' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  vi.unstubAllGlobals();
});

test('Find counts the hits in folded files, a folded file says how many changed lines it holds, and Enter opens the first one with a hit', async () => {
  const { half } = setup({ diffs: { ...diffs, session: [file('C:\\work\\src\\a.ts'), file('C:\\work\\src\\big.ts', { added: 400, removed: 200, hunks: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, lines: ['-far', '+Far and FAR away', '\\ No far newline'] }] })] } });
  showPane({ diff: 'session' }, half);
  expect(within(screen.getByRole('list', { name: 'Files' })).getAllByRole('button').map((button) => button.textContent)).toEqual(['a.tssrc+1 −1', 'big.tssrc+400 −200']);
  const big = within(screen.getByLabelText('C:\\work\\src\\big.ts'));
  expect(big.getByRole('button', { name: 'Show 600 changed lines' })).toBeTruthy();

  await half.commands?.find((command) => command.name === 'find')?.run({ sessionId: 's1' });
  const box = await screen.findByRole('textbox', { name: 'Find in the diff' });
  fireEvent.change(box, { target: { value: 'far' } });
  expect(box.nextElementSibling?.textContent).toBe('2 in folded files');
  expect(big.getByRole('button', { name: 'Show 600 changed lines · 2 hits' })).toBeTruthy();
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(box.nextElementSibling?.textContent).toBe('2');
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(box.nextElementSibling?.textContent).toBe('1 of 2');
  fireEvent.change(box, { target: { value: 'nowhere' } });
  expect(box.nextElementSibling?.textContent).toBe('No hits');
});

test('Find counts and reaches each hit of a long file, also where the view did not draw the lines yet', async () => {
  const lines = Array.from({ length: 2_000 }, (_, at) => `${at % 400 === 0 ? '+' : ' '}${at === 5 || at === 900 || at === 1_990 ? 'needle' : 'hay'} ${at}`);
  const { half } = setup({ diffs: { ...diffs, session: [file('C:\\work\\long.ts', { hunks: [{ oldStart: 1, oldLines: 1_995, newStart: 1, newLines: 2_000, lines }] })] } });
  showPane({ diff: 'session' }, half);
  const run = (name: string) => half.commands?.find((command) => command.name === name)?.run({ sessionId: 's1' });
  await run('find');
  const box = await screen.findByRole('textbox', { name: 'Find in the diff' });
  expect(document.querySelectorAll('[data-row]').length).toBeLessThan(500);
  fireEvent.change(box, { target: { value: 'needle' } });
  expect(box.nextElementSibling?.textContent).toBe('3');
  for (const count of ['1 of 3', '2 of 3', '3 of 3', '1 of 3']) {
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(box.nextElementSibling?.textContent).toBe(count);
  }
  expect(document.querySelectorAll('[data-change]')).toHaveLength(5);
});

test('a pick in the file list opens a folded file, and a folder shows from the folder of the Session', () => {
  showPane({ diff: 'session' }, setup().half);
  const head = () => within(screen.getByLabelText('C:\\work\\big.ts')).getAllByRole('button')[0];
  expect(head()?.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(within(screen.getByRole('list', { name: 'Files' })).getByRole('button', { name: /^big\.ts/ }));
  expect(head()?.getAttribute('aria-expanded')).toBe('true');

  expect(folderIn('C:\\work\\demo\\src\\a.ts', 'c:/work/demo')).toBe('src');
  expect(folderIn('C:\\work\\demo\\a.ts', 'C:\\work\\demo\\')).toBe('');
  expect(folderIn('C:\\work\\demo-two\\a.ts', 'C:\\work\\demo')).toBe('C:\\work\\demo-two');
  expect(folderIn('C:\\work\\a.ts', null)).toBe('C:\\work');
});
