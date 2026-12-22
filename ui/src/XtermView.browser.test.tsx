import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { keyMap } from '@harness/protocol/keys';
import './index.css';
import { KeyMap } from './keys.tsx';
import { createTerminalOutputs, type TerminalOutputs } from './terminalOutputs.ts';
import { XtermView, type XtermProps } from './XtermView.tsx';

vi.mock(import('./glCanvas.ts'), async (original) => ({ ...(await original()), cardIsFast: () => Promise.resolve(true) }));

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

test('a view that closes before xterm wrote its output still acks it', () => {
  const acks: Array<[string, number]> = [];
  const outputs = createTerminalOutputs((id, bytes) => acks.push([id, bytes]));
  renderView(outputs);

  outputs.add('t1', 'x'.repeat(100_000), false);
  cleanup();

  expect(acks).toEqual([['t1', 100_000]]);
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
  const screenArea = screen.getByTestId('terminal');

  screenArea.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
  const items = await screen.findAllByRole('menuitem');
  expect(items.map((item) => item.textContent)).toEqual(['Copy', 'Paste', 'Add to Prompt']);
  expect(items[0]?.getAttribute('aria-disabled')).toBe('true');
  items[1]?.click();

  await vi.waitFor(() => expect(props.onInput).toHaveBeenCalledWith(expect.stringContaining('pasted text')));
  expect(read).toHaveBeenCalled();
});
