import { act, cleanup, render, screen } from '@testing-library/react';
import { useLayoutEffect, useRef, useState } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { oneClickEach, usePopup, viewChanged } from './popups.ts';

let stop = (): void => {};

beforeEach(() => {
  stop = oneClickEach();
});

afterEach(() => {
  stop();
  cleanup();
});

function Row({ onRun, onClose }: { onRun(): void; onClose(): void }) {
  usePopup(onClose);
  return (
    <button
      type="button"
      style={{ position: 'fixed', inset: 0, width: 300, height: 200 }}
      onClick={() => {
        onRun();
        onClose();
      }}
    >
      Undo the last commit
    </button>
  );
}

function Demo({ onRun, onUnder, over = true }: { onRun(): void; onUnder(): void; over?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-expanded={open} style={{ position: 'fixed', left: 20, top: 20, width: 80, height: 30 }} onClick={() => (open ? setOpen(false) : setOpen(true))}>
        More
      </button>
      <button type="button" style={{ position: 'fixed', left: 110, top: 80, width: 80, height: 40 }} onClick={onUnder}>
        Send
      </button>
      <p style={{ position: 'fixed', left: 20, top: 220 }}>lantern</p>
      {open && over && <Row onRun={onRun} onClose={() => setOpen(false)} />}
      {open && !over && <Aside onClose={() => setOpen(false)} />}
    </>
  );
}

function Aside({ onClose }: { onClose(): void }) {
  usePopup(onClose);
  return <p role="note">Aside</p>;
}

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

test('the second click of a double-click never runs what the first one opened, and a click after a short wait or after a move of the pointer does', async () => {
  const onRun = vi.fn();
  const onUnder = vi.fn();
  render(<Demo onRun={onRun} onUnder={onUnder} />);
  await userEvent.dblClick(screen.getByRole('button', { name: 'More' }));
  expect(onRun).not.toHaveBeenCalled();
  await wait(550);
  await userEvent.click(screen.getByRole('button', { name: 'Undo the last commit' }), { position: { x: 60, y: 35 } });
  expect(onRun).toHaveBeenCalledOnce();
  await wait(550);
  await userEvent.click(screen.getByRole('button', { name: 'More' }));
  await userEvent.click(screen.getByRole('button', { name: 'Undo the last commit' }), { position: { x: 200, y: 150 } });
  expect(onRun).toHaveBeenCalledTimes(2);
  expect(onUnder).not.toHaveBeenCalled();
});

test('the second click of a double-click on a row that closes its list never runs what lies behind the list', async () => {
  const onRun = vi.fn();
  const onUnder = vi.fn();
  render(<Demo onRun={onRun} onUnder={onUnder} />);
  await userEvent.click(screen.getByRole('button', { name: 'More' }));
  await userEvent.dblClick(screen.getByRole('button', { name: 'Undo the last commit' }), { position: { x: 150, y: 100 } });
  expect(onRun).toHaveBeenCalledOnce();
  expect(onUnder).not.toHaveBeenCalled();
  await wait(550);
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(onUnder).toHaveBeenCalledOnce();
});

test('a double-click on a menu button leaves its menu open, also when the menu lies beside the button, and a double-click on a word still selects it', async () => {
  render(<Demo over={false} onRun={() => {}} onUnder={() => {}} />);
  await userEvent.dblClick(screen.getByRole('button', { name: 'More' }));
  expect(screen.queryByRole('note')).not.toBeNull();
  await wait(350);
  await userEvent.click(screen.getByRole('button', { name: 'More' }));
  expect(screen.queryByRole('note')).toBeNull();
  await userEvent.dblClick(screen.getByText('lantern'));
  expect(window.getSelection()?.toString().trim()).toBe('lantern');
});

function Views({ onOpen }: { onOpen(): void }) {
  const [chat, setChat] = useState(false);
  useLayoutEffect(viewChanged, [chat]);
  const place = { position: 'fixed', left: 20, top: 20, width: 200, height: 30 } as const;
  return chat ? (
    <button type="button" style={place} onClick={onOpen}>
      part-4.ts
    </button>
  ) : (
    <p style={place} onClick={() => setChat(true)}>
      Fix the build
    </p>
  );
}

test('the second click of a double-click on a row that opens a Session never clicks into the chat that shows then', async () => {
  const onOpen = vi.fn();
  render(<Views onOpen={onOpen} />);
  await userEvent.dblClick(screen.getByText('Fix the build'));
  expect(onOpen).not.toHaveBeenCalled();
  await wait(550);
  await userEvent.click(screen.getByRole('button', { name: 'part-4.ts' }));
  expect(onOpen).toHaveBeenCalledOnce();
});

test('a click that follows a key is a click of its own, so a menu that Esc closed opens again at once', async () => {
  render(<Demo over={false} onRun={() => {}} onUnder={() => {}} />);
  await userEvent.click(screen.getByRole('button', { name: 'More' }));
  await userEvent.keyboard('{Escape}');
  await userEvent.click(screen.getByRole('button', { name: 'More' }));
  expect(screen.queryByRole('note')).toBeNull();
});

function Pictures({ first = ['lamp', 'clock', 'door', 'roof'] }: { first?: string[] }) {
  const [names, setNames] = useState(first);
  return names.map((name, at) => (
    <button key={name} type="button" style={{ position: 'fixed', left: 20 + at * 70, top: 20, width: 60, height: 30 }} onClick={() => setNames(names.filter((other) => other !== name))}>
      {name}
    </button>
  ));
}

test('a double-click on a button that takes its row away never takes the next row, which moves under the pointer, and two slower clicks take two rows', async () => {
  const left = (): Array<string | null> => screen.queryAllByRole('button').map((button) => button.textContent);
  render(<Pictures />);
  await userEvent.dblClick(screen.getByRole('button', { name: 'lamp' }));
  expect(left()).toEqual(['clock', 'door', 'roof']);
  await wait(350);
  await userEvent.click(screen.getByRole('button', { name: 'clock' }));
  await wait(350);
  await userEvent.click(screen.getByRole('button', { name: 'door' }));
  expect(left()).toEqual(['roof']);
});

function Beside({ onClose }: { onClose(): void }) {
  const root = useRef<HTMLParagraphElement>(null);
  usePopup(onClose, () => [root.current]);
  return (
    <p ref={root} role="note" style={{ position: 'fixed', left: 150, top: 80 }}>
      Beside
    </p>
  );
}

function Steps({ onStep }: { onStep(): void }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" style={{ position: 'fixed', left: 20, top: 20, width: 90, height: 30 }} onClick={onStep}>
        Older Turn
      </button>
      {open && <Beside onClose={() => setOpen(false)} />}
    </>
  );
}

test('two fast clicks on a step button take two steps, also when the first one closes a menu that stands beside it', async () => {
  const onStep = vi.fn();
  render(<Steps onStep={onStep} />);
  await userEvent.dblClick(screen.getByRole('button', { name: 'Older Turn' }));
  expect(screen.queryByRole('note')).toBeNull();
  expect(onStep).toHaveBeenCalledTimes(2);
});

test('five fast clicks at one place take four rows: only the second one may belong to a double-click', () => {
  render(<Pictures first={['lamp', 'clock', 'door', 'roof', 'wall', 'gate']} />);
  const from = performance.now();
  for (let click = 0; click < 5; click++) {
    const place = { bubbles: true, clientX: 50, clientY: 35, detail: 1 };
    const down = new PointerEvent('pointerdown', { ...place, pointerType: 'mouse' });
    Object.defineProperty(down, 'timeStamp', { value: from + click * 170 });
    act(() => {
      const target = document.elementFromPoint(50, 35);
      target?.dispatchEvent(down);
      target?.dispatchEvent(new MouseEvent('click', place));
    });
  }
  expect(screen.queryAllByRole('button').map((button) => button.textContent)).toEqual(['wall', 'gate']);
});

function Pages() {
  const [steps, setSteps] = useState(0);
  useLayoutEffect(viewChanged, [steps]);
  useLayoutEffect(() => {
    const back = (event: MouseEvent): void => void (event.button === 3 && setSteps((count) => count + 1));
    window.addEventListener('mousedown', back);
    return () => window.removeEventListener('mousedown', back);
  }, []);
  return (
    <p key={steps} style={{ position: 'fixed', inset: 0 }}>
      {steps} steps back
    </p>
  );
}

test('each fast press of the Back button of the mouse goes back one step more', () => {
  render(<Pages />);
  const from = performance.now();
  for (let press = 0; press < 3; press++) {
    const place = { bubbles: true, clientX: 50, clientY: 35, button: 3 };
    const down = new PointerEvent('pointerdown', { ...place, pointerType: 'mouse' });
    Object.defineProperty(down, 'timeStamp', { value: from + press * 160 });
    act(() => {
      const target = document.elementFromPoint(50, 35);
      target?.dispatchEvent(down);
      target?.dispatchEvent(new MouseEvent('mousedown', place));
    });
  }
  expect(screen.getByText('3 steps back')).toBeTruthy();
});

test('fast clicks at the place of the × of a Tab close one Tab each', async () => {
  render(
    <div role="tablist">
      <Pictures />
    </div>,
  );
  await userEvent.tripleClick(screen.getByRole('button', { name: 'lamp' }));
  expect(screen.queryAllByRole('button').map((button) => button.textContent)).toEqual(['roof']);
});
