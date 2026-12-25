import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { keyMap } from '@harness/protocol/keys';
import './index.css';
import { KeyMap } from './keys.tsx';
import { createTerminalOutputs, type TerminalOutputs } from './terminalOutputs.ts';
import { XtermView, type XtermProps } from './XtermView.tsx';

const fast = vi.hoisted(() => ({ card: true }));

vi.mock(import('./glCanvas.ts'), async (original) => ({ ...(await original()), cardIsFast: () => Promise.resolve(fast.card) }));

beforeAll(async () => {
  await page.viewport(1000, 700);
  await new Promise((done) => setTimeout(done, 100));
});

afterEach(cleanup);

function renderView(outputs: TerminalOutputs) {
  const props: XtermProps = { id: 't1', outputs, shown: true, asleep: false, focus: 0, handlers: {}, onInput: vi.fn(), onResize: vi.fn(), onTitle: vi.fn(), onWake: vi.fn(), onAddToPrompt: vi.fn() };
  render(
    <div style={{ display: 'flex', width: 600, height: 300 }}>
      <KeyMap rows={keyMap} runCommand={() => {}}>
        <XtermView {...props} />
      </KeyMap>
    </div>,
  );
  return props;
}

const title = (text: string): string => `\x1b]0;${text}\x07`;

test('a replay of old output renames nothing, live output renames the Terminal, and each live part is acked after xterm wrote it', async () => {
  const acks: Array<[string, number]> = [];
  const outputs = createTerminalOutputs((id, bytes) => acks.push([id, bytes]));
  outputs.add('t1', Array.from({ length: 300 }, (_, index) => `${title(`old ${index}`)}line ${index}\r\n`).join(''), true);
  const props = renderView(outputs);

  const live = `${title('npm run dev')}ready\r\n`;
  outputs.add('t1', live, false);

  await vi.waitFor(() => expect(acks).toEqual([['t1', live.length]]));
  expect(props.onTitle).toHaveBeenCalledTimes(1);
  expect(props.onTitle).toHaveBeenCalledWith('npm run dev');
});

test('a key that you press while the kept output still draws goes to the program, and the old questions in that output get no answer', async () => {
  fast.card = false;
  const outputs = createTerminalOutputs();
  outputs.add('t1', `\x1b[c\x1b[>c\x1b[6n\x1b[5n\x1b[?2004$p${'line of a build\r\n'.repeat(4000)}\x1b[c\x1b[6nend`, true);
  const props = renderView(outputs);
  const area = await vi.waitFor(() => {
    const found = document.querySelector<HTMLTextAreaElement>('textarea.xterm-helper-textarea');
    if (found === null) throw new Error('no Terminal yet');
    return found;
  });

  for (const [key, keyCode] of [['Enter', 13], ['ArrowUp', 38], ['Escape', 27]] as const) area.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true }));
  const drawn = (): boolean => document.querySelector('.xterm-rows')?.textContent?.includes('end') === true;
  expect(drawn()).toBe(false);
  await vi.waitFor(() => expect(drawn()).toBe(true), { timeout: 10_000 });

  expect(vi.mocked(props.onInput).mock.calls.map(([data]) => data)).toEqual(['\r', '\x1b[A', '\x1b']);
  fast.card = true;
});

test('a view that closes before xterm wrote its output still acks it', () => {
  const acks: Array<[string, number]> = [];
  const outputs = createTerminalOutputs((id, bytes) => acks.push([id, bytes]));
  renderView(outputs);

  outputs.add('t1', 'x'.repeat(100_000), false);
  cleanup();

  expect(acks).toEqual([['t1', 100_000]]);
});

test('with no fast graphics card, a full row of letters is as wide as the Terminal', async () => {
  fast.card = false;
  const outputs = createTerminalOutputs();
  renderView(outputs);
  outputs.add('t1', 'x'.repeat(300), false);
  const row = (): number => document.querySelector('.xterm-rows span')?.getBoundingClientRect().width ?? 0;
  await vi.waitFor(() => expect(row()).toBeGreaterThan(300));
  expect(Math.abs(row() - (document.querySelector('.xterm-screen')?.getBoundingClientRect().width ?? 0))).toBeLessThan(2);
  fast.card = true;
});

test('a URL in the output is a link that opens through the window', async () => {
  const acks: Array<[string, number]> = [];
  const outputs = createTerminalOutputs((id, bytes) => acks.push([id, bytes]));
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  renderView(outputs);
  outputs.add('t1', 'https://example.com/docs\r\n', false);
  const area = document.querySelector('.xterm-screen') as HTMLElement;
  await vi.waitFor(() => expect(acks).toHaveLength(1), { timeout: 10_000 });
  await vi.waitFor(() => expect(area.getBoundingClientRect().width).toBeGreaterThan(0), { timeout: 10_000 });

  await userEvent.hover(area, { position: { x: 30, y: 6 } });
  await vi.waitFor(() => expect(document.querySelector('.xterm-cursor-pointer')).not.toBeNull(), { timeout: 10_000 });
  await userEvent.click(area, { position: { x: 30, y: 6 } });

  expect(open).toHaveBeenCalledWith('https://example.com/docs', '_blank');
});

test('the Terminal menu offers Copy with a selection, Paste, and Add to Prompt', async () => {
  const outputs = createTerminalOutputs();
  outputs.add('t1', 'hello world\r\n', true);
  const props = renderView(outputs);
  const read = vi.spyOn(navigator.clipboard, 'readText').mockResolvedValue('pasted text');
  await vi.waitFor(() => expect(document.querySelector('textarea.xterm-helper-textarea')).not.toBeNull());
  const screenArea = screen.getByTestId('terminal');

  screenArea.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
  const items = await screen.findAllByRole('menuitem');
  expect(items.map((item) => item.textContent)).toEqual(['CopyCtrl+C', 'PasteCtrl+V', 'Add to Prompt', 'Select all', 'Find in the outputCtrl+F', 'Scroll bar▸']);
  expect(items[0]?.getAttribute('aria-disabled')).toBe('true');
  items[1]?.click();

  await vi.waitFor(() => expect(props.onInput).toHaveBeenCalledWith(expect.stringContaining('pasted text')));
  expect(read).toHaveBeenCalled();
});

test('a paste of many lines asks first, and it goes out only after Paste, but a shell that takes a paste as one text gets it at once', async () => {
  const outputs = createTerminalOutputs();
  const props = renderView(outputs);
  const area = await vi.waitFor(() => document.querySelector<HTMLTextAreaElement>('textarea.xterm-helper-textarea') as HTMLTextAreaElement);
  const paste = (text: string): void => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    area.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  };
  const show = async (data: string): Promise<void> => {
    await new Promise<void>((done) => {
      const stop = outputs.subscribe('t1', () => {
        stop();
        setTimeout(done, 50);
      });
      outputs.add('t1', data, false);
    });
  };
  await show('ready');

  paste('npm test\n');
  expect(props.onInput).toHaveBeenLastCalledWith('npm test\r');

  paste('cd demo\r\nnpm test\r\n');
  expect((await screen.findByRole('dialog')).textContent).toContain('Paste 2 lines?');
  expect(props.onInput).toHaveBeenCalledTimes(1);
  screen.getByRole('button', { name: 'Cancel' }).click();
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(props.onInput).toHaveBeenCalledTimes(1);

  paste('cd demo\r\nnpm test');
  (await screen.findByRole('button', { name: 'Paste' })).click();
  await vi.waitFor(() => expect(props.onInput).toHaveBeenLastCalledWith('cd demo\rnpm test'));
  await vi.waitFor(() => expect(document.activeElement).toBe(area));

  await show('\x1b[?2004h');
  paste('cd demo\nnpm test');
  expect(props.onInput).toHaveBeenLastCalledWith('\x1b[200~cd demo\rnpm test\x1b[201~');
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('each letter of a soft keyboard goes out one time and in its order, also when it comes late, in a word that changes, and after a delete', async () => {
  const coarse = window.matchMedia.bind(window);
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => (query === '(pointer: coarse)' ? Object.assign(coarse('all'), {}) : coarse(query)));
  const outputs = createTerminalOutputs();
  const props = renderView(outputs);
  await new Promise<void>((done) => {
    outputs.subscribe('t1', () => setTimeout(done, 50));
    outputs.add('t1', 'ready', false);
  });
  const area = await vi.waitFor(() => document.querySelector<HTMLTextAreaElement>('textarea.xterm-helper-textarea') as HTMLTextAreaElement);
  const tap = async (value: string, inputType: string, late = false): Promise<void> => {
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Unidentified', keyCode: 229, bubbles: true, composed: true }));
    if (late) await new Promise((done) => setTimeout(done, 20));
    area.dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true, composed: true }));
    const old = area.value;
    area.value = value;
    area.dispatchEvent(new InputEvent('input', { inputType, data: value.slice(old.length) || null, bubbles: true, composed: true }));
  };
  const sent = (): string => vi.mocked(props.onInput).mock.calls.map(([data]) => data).join('');
  vi.mocked(props.onInput).mockClear();

  await tap('e', 'insertText');
  await tap('ec', 'insertText', true);
  await tap('echo', 'insertCompositionText', true);
  await tap('ech', 'deleteContentBackward');
  await tap('each ', 'insertReplacementText');
  await new Promise((done) => setTimeout(done, 30));
  expect(sent()).toBe('echo\x7f\x7f\x7fach ');

  await tap('each \n', 'insertLineBreak');
  expect(sent()).toBe('echo\x7f\x7f\x7fach \r');
  expect(area.value).toBe('');
  vi.restoreAllMocks();
});
