import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { keyMap } from '@harness/protocol/keys';
import { draftText, type Draft } from '@harness/protocol/draft';
import type { PathMoves } from '@harness/protocol/network-paths';
import { KeyMap } from './keys.tsx';
import { PromptBox, saveDrafts, type PromptBoxProps } from './PromptBox.tsx';
import type { PathLink } from './usePathMoves.ts';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const text = (value: string, cursor = value.length): Draft => ({ parts: value === '' ? [] : [{ kind: 'text', text: value }], cursor });

function renderBox(props: Partial<PromptBoxProps> = {}) {
  const all: PromptBoxProps = { draft: text(''), onSend: vi.fn(), onSave: vi.fn(), onStop: vi.fn(), ...props };
  const view = render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox {...all} />
    </KeyMap>,
  );
  const rerender = (next: Partial<PromptBoxProps>): void =>
    view.rerender(
      <KeyMap rows={keyMap} runCommand={() => {}}>
        <PromptBox {...all} {...next} />
      </KeyMap>,
    );
  return { box: screen.getByRole('textbox', { name: 'Prompt' }), props: all, rerender };
}

function typeInto(box: HTMLElement, value: string): void {
  box.textContent = value;
  fireEvent.input(box);
}

test('starts with the saved Draft and takes the focus', () => {
  const { box } = renderBox({ draft: text('Half a thought') });

  expect(box.textContent).toBe('Half a thought');
  expect(document.activeElement).toBe(box);
});

test('a saved Draft of only a line break shows the empty box and saves nothing, and a line break that you type stays', () => {
  vi.useFakeTimers();
  const { box, props } = renderBox({ draft: text('\n') });
  vi.runAllTimers();

  expect([box.textContent, box.querySelectorAll('br').length]).toEqual(['', 0]);
  expect(props.onSave).not.toHaveBeenCalled();

  typeInto(box, '\n');
  act(() => void vi.runAllTimers());
  expect(box.textContent).toBe('\n');
});

test('a Draft that loads late does not take the focus from a field that you type in', () => {
  const { box, rerender } = renderBox({ draft: null });
  const field = document.body.appendChild(document.createElement('input'));
  try {
    act(() => field.focus());
    rerender({ draft: text('Loaded late') });
    expect([box.textContent, document.activeElement]).toEqual(['Loaded late', field]);
  } finally {
    field.remove();
  }
});

test('sends the Draft with Send, empties the box, and keeps the focus', () => {
  const { box, props } = renderBox();

  typeInto(box, 'Hi there');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));

  expect(props.onSend).toHaveBeenCalledWith(text('Hi there', 0));
  expect(box.textContent).toBe('');
  expect(document.activeElement).toBe(box);
});

test('saves the Draft 0.5 s after the first key that it has not saved, also while you type with no pause, and a send stops the save of the sent text', () => {
  vi.useFakeTimers();
  const { box, props } = renderBox();
  const saved = (): string[] => vi.mocked(props.onSave).mock.calls.map(([draft]) => draftText(draft.parts));

  typeInto(box, 'H');
  act(() => vi.advanceTimersByTime(300));
  typeInto(box, 'Hi');
  act(() => vi.advanceTimersByTime(199));
  expect(props.onSave).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1));
  expect(saved()).toEqual(['Hi']);

  for (let index = 1; index <= 20; index++) {
    typeInto(box, `Hi ${'x'.repeat(index)}`);
    act(() => vi.advanceTimersByTime(100));
  }
  expect(saved()).toEqual(['Hi', ...[5, 10, 15, 20].map((count) => `Hi ${'x'.repeat(count)}`)]);

  typeInto(box, 'Hello');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  act(() => vi.advanceTimersByTime(1000));
  expect(vi.mocked(props.onSave).mock.calls.at(-1)?.[0]).toEqual({ parts: [], cursor: 0 });
});

test('while a card such as the Start command decides when the text goes out, each change of the box is saved at once', () => {
  vi.useFakeTimers();
  const { box, props, rerender } = renderBox({ draft: text('Fix the build') });
  const saved = (): string[] => vi.mocked(props.onSave).mock.calls.map(([draft]) => draftText(draft.parts));

  rerender({ saveSoon: true });
  typeInto(box, 'Fix the build and the tests');
  act(() => vi.advanceTimersByTime(1));
  expect(saved()).toEqual(['Fix the build and the tests']);
});

test('a waiting Draft save goes out at once when the box unmounts, at pagehide, and at saveDrafts(), and a Draft from the engine server drops the save of the old text', () => {
  vi.useFakeTimers();
  const saved = (props: PromptBoxProps): string[] => vi.mocked(props.onSave).mock.calls.map(([draft]) => draftText(draft.parts));
  const first = renderBox();
  typeInto(first.box, 'Typed just before the switch');
  cleanup();
  expect(saved(first.props)).toEqual(['Typed just before the switch']);

  const second = renderBox();
  typeInto(second.box, 'Then the reload');
  window.dispatchEvent(new Event('pagehide'));
  typeInto(second.box, 'Then the queue edit');
  saveDrafts();
  expect(saved(second.props)).toEqual(['Then the reload', 'Then the queue edit']);

  typeInto(second.box, 'Old text');
  second.rerender({ draft: text('Queued\nOld tex') });
  act(() => vi.advanceTimersByTime(1000));
  cleanup();
  expect(second.box.textContent).toBe('Queued\nOld tex');
  expect(saved(second.props)).toEqual(['Then the reload', 'Then the queue edit']);
});

test('Send changes to Stop while a Turn runs; Stop and Esc stop the Turn, Esc never clears the box, and Esc does nothing when no Turn runs', () => {
  const { box, props, rerender } = renderBox({ draft: text('Half a thought'), running: true });

  fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
  fireEvent.keyDown(box, { key: 'Escape', code: 'Escape' });
  expect(props.onStop).toHaveBeenCalledTimes(2);
  expect(box.textContent).toBe('Half a thought');

  rerender({ running: false });
  fireEvent.keyDown(box, { key: 'Escape', code: 'Escape' });
  expect(props.onStop).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('button', { name: 'Send' })).toBeDefined();
});

test('with the focus on a button of the box, Enter presses that button, Shift+Tab moves on, and Up and Ctrl+C leave the Draft', () => {
  const onRowKey = vi.fn();
  const { box, props } = renderBox({ draft: text('Fix the build'), onRowKey });
  const button = screen.getByRole('button', { name: 'Send' });
  button.focus();

  for (const key of [{ code: 'Enter' }, { code: 'Tab', shiftKey: true }, { code: 'ArrowUp' }, { code: 'KeyC', ctrlKey: true }]) expect(fireEvent.keyDown(button, key)).toBe(true);
  expect(props.onSend).not.toHaveBeenCalled();
  expect(onRowKey).not.toHaveBeenCalled();
  expect(box.textContent).toBe('Fix the build');

  fireEvent.keyDown(box, { code: 'Tab', shiftKey: true });
  expect(onRowKey).toHaveBeenCalledWith('nextMode');
});

test('a click on Send leaves the focus in the box', () => {
  renderBox({ draft: text('Fix the build') });
  expect(fireEvent.mouseDown(screen.getByRole('button', { name: 'Send' }))).toBe(false);
});

test('the second click of a double-click on Send does not stop the Turn: Stop takes the place of Send', () => {
  const { props } = renderBox({ draft: text(''), running: true });
  const stop = screen.getByRole('button', { name: 'Stop' });
  expect(fireEvent.mouseDown(stop, { detail: 2 })).toBe(false);
  fireEvent.click(stop, { detail: 2 });
  expect(props.onStop).not.toHaveBeenCalled();
  fireEvent.click(stop, { detail: 1 });
  expect(props.onStop).toHaveBeenCalledTimes(1);
});

test('while a Turn runs, Send shows next to Stop when the box has text, and a click on it sends as Enter does', () => {
  const { box, props } = renderBox({ running: true });

  expect(screen.getByRole('button', { name: 'Stop' })).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
  typeInto(box, 'Also check the tests');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));

  expect(props.onSend).toHaveBeenCalledWith(text('Also check the tests', 0));
  expect(screen.getByRole('button', { name: 'Stop' })).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
});

test('the read-only state turns Send off with a note, keeps the Draft editable and saved, and Send comes back when the state ends', () => {
  vi.useFakeTimers();
  const { box, props, rerender } = renderBox({ readOnly: 'Open in another app' });

  typeInto(box, 'Still writing');
  fireEvent.keyDown(box, { key: 'Enter', code: 'Enter' });
  act(() => vi.advanceTimersByTime(500));

  expect(screen.getByText('Open in another app')).toBeDefined();
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Send' }).disabled).toBe(true);
  expect(props.onSend).not.toHaveBeenCalled();
  expect(vi.mocked(props.onSave).mock.calls.at(-1)?.[0].parts).toEqual([{ kind: 'text', text: 'Still writing' }]);

  rerender({ readOnly: null });
  expect(screen.queryByText('Open in another app')).toBeNull();
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Send' }).disabled).toBe(false);
});

test('text typed before the Draft loads stays in the box, after the loaded text, and is saved', () => {
  vi.useFakeTimers();
  const { box, props, rerender } = renderBox({ draft: null });
  expect(document.activeElement).toBe(box);
  typeInto(box, 'Fast keys');

  rerender({ draft: text('Saved before') });
  act(() => vi.advanceTimersByTime(500));

  expect(box.textContent).toBe('Saved before\nFast keys');
  expect(vi.mocked(props.onSave).mock.calls.at(-1)?.[0].parts).toEqual([{ kind: 'text', text: 'Saved before\nFast keys' }]);
});

test('a `!` in an empty box and a CRLF line end in shell mode keep the attached files and shell mode', () => {
  vi.useFakeTimers();
  const image = { kind: 'file' as const, text: '' as const, name: 'shot.png', path: 'C:/data/attachments/s1/ab-shot.png', size: 2048, mime: 'image/png' };
  const { box, props } = renderBox({ draft: { parts: [image], cursor: 0 } });

  typeInto(box, '!');
  expect(screen.getByTestId('shell-label')).toBeDefined();
  expect(screen.getAllByTestId('file-thumb')).toHaveLength(1);

  typeInto(box, 'ls\r\npwd');
  act(() => vi.advanceTimersByTime(500));
  expect(box.textContent).toBe('ls\npwd');
  expect(screen.getByTestId('shell-label')).toBeDefined();
  expect(vi.mocked(props.onSave).mock.calls.at(-1)?.[0].parts).toEqual([{ kind: 'text', text: '!ls\npwd' }, image]);
});

test('right after Esc stopped a Turn, the hint about Up shows on an empty box, Up or a click on the hint calls the edit, and the hint goes when you type', () => {
  const onUpToEdit = vi.fn();
  const { box } = renderBox({ upHint: true, onUpToEdit });
  expect(screen.getByTestId('up-hint').textContent).toBe('Press Up to edit your last Prompt');
  fireEvent.keyDown(box, { key: 'ArrowUp', code: 'ArrowUp' });
  expect(onUpToEdit).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByTestId('up-hint'));
  expect(onUpToEdit).toHaveBeenCalledTimes(2);
  typeInto(box, 'Something new');
  expect(screen.queryByTestId('up-hint')).toBeNull();
});

test('Esc Esc within 500 ms on an empty box opens the rewind menu only when Claude was idle at the first Esc', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    const onRewindMenu = vi.fn();
    const { box, rerender } = renderBox({ onRewindMenu });
    const esc = (): void => void fireEvent.keyDown(box, { key: 'Escape', code: 'Escape' });
    esc();
    vi.advanceTimersByTime(400);
    esc();
    expect(onRewindMenu).toHaveBeenCalledTimes(1);

    esc();
    vi.advanceTimersByTime(600);
    esc();
    expect(onRewindMenu).toHaveBeenCalledTimes(1);

    rerender({ running: true });
    vi.advanceTimersByTime(1000);
    esc();
    rerender({ running: false });
    vi.advanceTimersByTime(100);
    esc();
    expect(onRewindMenu).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

test('the slash menu and the @ list close on a pointer down outside them and the editor, or when the focus moves away, and the history search closes on a pointer down in the editor too', () => {
  const outside = document.body.appendChild(document.createElement('button'));
  try {
    const { box } = renderBox({
      commands: [{ name: 'model', description: 'Open the model menu', argumentHint: '', skill: false }],
      mentions: [{ kind: 'file', label: 'src/main.ts', insert: '@src/main.ts' }],
      onMentions: vi.fn(),
      searchEntries: [{ parts: [{ kind: 'text', text: 'fix the bug' }], sessionId: 's1', time: 1, unsent: false, scope: 'session' }],
    });
    const list = (name: string): HTMLElement | null => screen.queryByRole('listbox', { name });
    const typeAtEnd = (value: string): void => {
      box.textContent = value;
      document.getSelection()?.collapse(box.firstChild, value.length);
      fireEvent.input(box);
    };

    typeAtEnd('/');
    fireEvent.pointerDown(box);
    expect(list('Commands')).not.toBeNull();
    fireEvent.pointerDown(list('Commands') as HTMLElement);
    expect(list('Commands')).not.toBeNull();
    fireEvent.pointerDown(outside);
    expect(list('Commands')).toBeNull();
    typeAtEnd('/m');
    expect(list('Commands')).not.toBeNull();
    act(() => outside.focus());
    expect(list('Commands')).toBeNull();

    act(() => box.focus());
    typeAtEnd('Read @');
    expect(list('Files and folders')).not.toBeNull();
    fireEvent.pointerDown(outside);
    expect(list('Files and folders')).toBeNull();

    fireEvent.keyDown(box, { key: 'r', code: 'KeyR', ctrlKey: true });
    expect(list('Prompt history')).not.toBeNull();
    fireEvent.pointerDown(box);
    expect(list('Prompt history')).toBeNull();
  } finally {
    outside.remove();
  }
});

test('files that arrive after the box is gone go to its Draft, an attach that fails says so, and the same file attaches one time', async () => {
  const file = { kind: 'file' as const, text: '' as const, name: 'a.pdf', path: 'C:/work/demo/a.pdf', size: 3, mime: 'application/pdf' };
  const settle: Array<{ done(files: (typeof file)[]): void; fail(error: Error): void }> = [];
  const onLateFiles = vi.fn();
  const { box } = renderBox({ onLateFiles, onAttach: () => new Promise((done, fail) => settle.push({ done, fail })) });
  const drop = (): boolean => fireEvent.drop(box, { dataTransfer: { files: [new File(['a'], 'a.pdf')] } });
  drop();
  await act(async () => settle[0]?.done([file, file]));
  expect(screen.getAllByText('a.pdf')).toHaveLength(1);
  drop();
  await act(async () => settle[1]?.fail(new Error('No')));
  expect(screen.getByText('Not attached: the files cannot be read.')).toBeTruthy();
  drop();
  cleanup();
  await act(async () => settle[2]?.done([{ ...file, path: 'C:/work/demo/b.pdf' }]));
  expect(onLateFiles).toHaveBeenCalledWith([{ ...file, path: 'C:/work/demo/b.pdf' }]);
});

test('the @ list waits for its files, the history search waits for its Prompts, and an attach shows a wait until the files come', async () => {
  let attached: (parts: never[]) => void = () => {};
  const { box, rerender } = renderBox({ onMentions: vi.fn(), mentions: null, searchEntries: null, onAttach: () => new Promise((resolve) => (attached = resolve)) });
  box.textContent = 'Read @';
  document.getSelection()?.collapse(box.firstChild, 6);
  fireEvent.input(box);
  expect(screen.getByText('Reading the files and folders…')).toBeTruthy();
  rerender({ mentions: [{ kind: 'file', label: 'src/main.ts', insert: '@src/main.ts' }] });
  expect(screen.queryByText('Reading the files and folders…')).toBeNull();
  expect(screen.getByRole('listbox', { name: 'Files and folders' })).toBeTruthy();
  fireEvent.keyDown(box, { key: 'r', code: 'KeyR', ctrlKey: true });
  expect(await screen.findByText('Reading the Prompt history…')).toBeTruthy();
  cleanup();
  const again = renderBox({ onAttach: () => new Promise((resolve) => (attached = resolve)) });
  fireEvent.drop(again.box, { dataTransfer: { files: [new File(['x'], 'a.png', { type: 'image/png' })], types: ['Files'] } });
  expect(await screen.findByText('Attaching the files…')).toBeTruthy();
  await act(async () => attached([]));
  expect(screen.queryByText('Attaching the files…')).toBeNull();
});

const local = 'C:\\work\\shot 1.png';
const shared = '\\\\desk-pc\\work\\shot 1.png';

test('a switch of the PC changes the paths of the text one time, keeps the caret, and an Enter during the change sends the new text after it', async () => {
  let answer: (found: PathMoves) => void = () => {};
  const switched = vi.fn(() => new Promise<PathMoves>((resolve) => void (answer = resolve)));
  const desk: PathLink = { device: null, name: 'desk-pc', here: 'desk-pc', switched };
  const laptop = (): PathLink => ({ ...desk, device: 'laptop-id', name: 'travel-laptop' });
  const { box, props, rerender } = renderBox({ draft: text(`Look at "${local}" and fix it`), paths: desk });
  rerender({ paths: laptop() });
  await act(async () => {});
  rerender({ paths: laptop() });
  expect(switched.mock.calls).toEqual([[`Look at "${local}" and fix it`, desk]]);
  fireEvent.keyDown(box, { key: 'Enter', code: 'Enter' });
  expect(props.onSend).not.toHaveBeenCalled();
  await act(async () => answer({ moves: [{ index: 9, path: local, to: shared }], stays: [] }));
  expect(props.onSend).toHaveBeenCalledWith(text(`Look at "${shared}" and fix it`, 0));
  expect(box.textContent).toBe('');

  typeInto(box, 'No path here');
  rerender({ paths: desk });
  await act(async () => {});
  expect(switched).toHaveBeenCalledTimes(1);
});

test('a pasted block of paths gets the forms for the other PC, and so does a block that stands in the text at a switch', async () => {
  const block = `Look at these:\n${local}\n${local}\nand fix them.`;
  const there = block.replaceAll(local, shared);
  const movesOf = async (given: string): Promise<PathMoves> => ({ moves: [given.indexOf(local), given.lastIndexOf(local)].map((index) => ({ index, path: local, to: shared })), stays: [] });
  const laptop: PathLink = { device: 'laptop-id', name: 'travel-laptop', here: 'desk-pc', pasted: vi.fn(movesOf) };
  const { box, rerender } = renderBox({ draft: text('Hi '), paths: laptop });
  await act(async () => void fireEvent.paste(box, { clipboardData: { types: ['text/plain'], files: [], getData: () => block } }));
  expect(box.querySelector<HTMLElement>('[data-paste]')?.dataset.text).toBe(there);

  const back = vi.fn(async (given: string): Promise<PathMoves> => ({ moves: [given.indexOf(shared), given.lastIndexOf(shared)].map((index) => ({ index, path: shared, to: local })), stays: [] }));
  rerender({ paths: { device: null, name: 'desk-pc', here: 'desk-pc', switched: back } });
  await act(async () => {});
  expect(back).toHaveBeenCalledTimes(1);
  expect(box.querySelector<HTMLElement>('[data-paste]')?.dataset.text).toBe(block);
});

test('a pasted path gets its form for the other PC, and a file that it cannot open has a line with a button that attaches it and leaves its name in the text', async () => {
  const plan = 'C:\\private\\plan.txt';
  const part = { kind: 'file' as const, text: '' as const, name: 'plan.txt', path: 'C:\\data\\1-plan.txt', mime: 'text/plain', size: 4 };
  const pasted = vi.fn(async (given: string): Promise<PathMoves> => (given === plan ? { moves: [], stays: [{ path: plan, file: plan, folder: false }] } : { moves: [{ index: 1, path: local, to: shared }], stays: [] }));
  const attach = vi.fn(async () => part);
  const { box } = renderBox({ draft: text('Look at '), paths: { device: 'laptop-id', name: 'travel-laptop', here: 'desk-pc', pasted, attach }, onAttach: vi.fn() });
  const paste = (given: string): Promise<void> => act(async () => void fireEvent.paste(box, { clipboardData: { types: ['text/plain'], files: [], getData: () => given } }));
  await paste(`"${local}"`);
  expect(box.textContent).toBe(`Look at "${shared}"`);
  await paste(plan);
  expect(screen.getByTestId('path-stays').textContent).toContain('travel-laptop cannot open plan.txt: no shared folder of desk-pc holds it.');
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Attach the file' })));
  expect(attach).toHaveBeenCalledWith(plan);
  expect(box.textContent).toBe(`Look at "${shared}"plan.txt`);
  expect(screen.queryByTestId('path-stays')).toBeNull();
});
