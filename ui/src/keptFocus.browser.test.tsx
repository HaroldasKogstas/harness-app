import { cleanup, render, screen } from '@testing-library/react';
import { useEffect, useRef, useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { keyMap } from '@harness/protocol/keys';
import { KeyMap, useKeyPart } from './keys.tsx';
import { useKeptFocus } from './keptFocus.ts';

afterEach(cleanup);

const home = (): HTMLElement | null => screen.queryByRole('textbox', { name: 'Prompt' });

function PromptBox({ onSend = () => {} }: { onSend?(): void }) {
  return (
    <form ref={useKeyPart('Prompt box', { 'prompt.send': onSend })}>
      <textarea aria-label="Prompt" />
    </form>
  );
}

function Demo({ onSend, onTool }: { onSend?(): void; onTool?(): void }) {
  useKeptFocus(home);
  return (
    <KeyMap rows={keyMap} runCommand={() => {}} home={home}>
      <PromptBox {...(onSend === undefined ? {} : { onSend })} />
      <div data-testid="blank" style={{ height: 60 }} />
      <p>Turn 4 of 4</p>
      <button type="button" onClick={onTool}>
        Thinking
      </button>
      <input aria-label="Name" />
    </KeyMap>
  );
}

test('a click on a blank place, on a text, or on a tool button leaves the focus in the Prompt box, and a click on a field takes it', async () => {
  const onTool = vi.fn();
  render(<Demo onTool={onTool} />);
  const box = home();
  await userEvent.click(box!);
  for (const place of [screen.getByTestId('blank'), screen.getByText('Turn 4 of 4'), screen.getByRole('button', { name: 'Thinking' })]) {
    await userEvent.click(place);
    expect(document.activeElement).toBe(box);
  }
  expect(onTool).toHaveBeenCalledOnce();
  await userEvent.click(screen.getByRole('textbox', { name: 'Name' }));
  expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name' }));
  await userEvent.click(screen.getByTestId('blank'));
  expect(document.activeElement).toBe(box);
});

test('a click between the Modules of the Sidebar list leaves the focus where you type, and a click on a row gives it to the list', async () => {
  render(
    <>
      <Demo />
      <div data-testid="sidebar-list" role="listbox" tabIndex={0} style={{ width: 200 }}>
        <div data-testid="between" style={{ height: 40 }} />
        <div role="option">Fix the build</div>
      </div>
    </>,
  );
  const box = home();
  await userEvent.click(box!);
  await userEvent.click(screen.getByTestId('between'));
  expect(document.activeElement).toBe(box);
  box!.blur();
  await userEvent.click(screen.getByTestId('between'));
  expect(document.activeElement).toBe(box);
  await userEvent.click(screen.getByRole('option'));
  expect(document.activeElement).toBe(screen.getByTestId('sidebar-list'));
});

test('with no focus, a key works as in the Prompt box, but Ctrl+C copies the text that you selected', async () => {
  const onSend = vi.fn();
  render(<Demo onSend={onSend} />);
  const box = home() as HTMLTextAreaElement;
  const lose = (): void => (document.activeElement as HTMLElement | null)?.blur();
  lose();
  await userEvent.keyboard('demo');
  lose();
  await userEvent.keyboard('{Backspace}');
  expect(box.value).toBe('dem');
  lose();
  await userEvent.keyboard('{Enter}');
  expect(onSend).toHaveBeenCalledOnce();
  lose();
  document.getSelection()?.selectAllChildren(screen.getByText('Turn 4 of 4'));
  await userEvent.keyboard('{Control>}c{/Control}{PageDown}');
  expect(document.activeElement).toBe(document.body);
  expect(String(document.getSelection())).toBe('Turn 4 of 4');
});

test('Ctrl+A does not select the text of the whole window', async () => {
  render(<Demo />);
  screen.getByRole('button', { name: 'Thinking' }).focus();
  await userEvent.keyboard('{Control>}a{/Control}');
  expect(String(document.getSelection())).toBe('');
});

test('a click on a Tab or a drag of it gives the focus back to the Prompt box, and a click on a blank place leaves it in the window of another PC', async () => {
  function Tabs() {
    useKeptFocus(home);
    return (
      <>
        <div role="tablist" tabIndex={-1}>
          <div role="tab" draggable>
            Fix the build
          </div>
        </div>
        <textarea aria-label="Prompt" />
        <iframe data-testid="remote-frame" title="travel-laptop" srcDoc="<input>" />
        <div data-testid="blank" style={{ height: 60 }} />
      </>
    );
  }
  render(<Tabs />);
  const box = home();
  await userEvent.click(box!);
  await userEvent.click(screen.getByRole('tab'));
  expect(document.activeElement).toBe(box);
  await userEvent.dragAndDrop(screen.getByRole('tab'), screen.getByTestId('blank'));
  await expect.poll(() => document.activeElement).toBe(box);
  const frame = screen.getByTestId('remote-frame');
  frame.focus();
  await userEvent.click(screen.getByTestId('blank'));
  expect(document.activeElement).toBe(frame);
});

test('a page that opens in the other Tab group takes no focus, until you press in it', async () => {
  function Page() {
    const list = useRef<HTMLDivElement>(null);
    const [asks, setAsks] = useState(false);
    useEffect(() => list.current?.focus(), []);
    return (
      <div ref={list} tabIndex={0}>
        <button type="button" onClick={() => setAsks(true)}>
          Rename
        </button>
        {asks && <input aria-label="Name" autoFocus />}
      </div>
    );
  }
  function Groups({ shows }: { shows: boolean }) {
    useKeptFocus(home);
    return (
      <>
        <div data-group-focus={true}>
          <textarea aria-label="Prompt" />
        </div>
        <div data-group-focus={false}>{shows && <Page />}</div>
      </>
    );
  }
  const { rerender } = render(<Groups shows={false} />);
  await userEvent.click(home()!);
  rerender(<Groups shows />);
  expect(document.activeElement).toBe(home());
  await userEvent.keyboard('{Tab}');
  expect(screen.getByRole('button', { name: 'Rename' }).parentElement).toBe(document.activeElement);
  await userEvent.click(home()!);
  await userEvent.click(screen.getByRole('button', { name: 'Rename' }));
  expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name' }));
});

test('on a touch screen, a button that you tap does not keep the focus, because the page then walks through each hidden row; a key press keeps it', async () => {
  const real = window.matchMedia.bind(window);
  const media = vi.spyOn(window, 'matchMedia').mockImplementation((query) => (query === '(pointer: coarse)' ? ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} } as unknown as MediaQueryList) : real(query)));
  const onTool = vi.fn(() => document.activeElement);
  render(<Demo onTool={onTool} />);
  const button = screen.getByRole('button', { name: 'Thinking' });
  await userEvent.click(home()!);
  await userEvent.click(button);
  expect([onTool.mock.results[0]?.value, document.activeElement]).toEqual([document.body, document.body]);
  button.focus();
  await userEvent.keyboard('{Enter}');
  expect(onTool).toHaveBeenCalledTimes(2);
  expect(document.activeElement).toBe(button);
  media.mockRestore();
});
