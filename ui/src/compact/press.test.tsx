import { useState } from 'react';
import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { usePopup } from '../popups.ts';
import { holdMs, useGlideTap, useLongPress, useSecondTap } from './press.ts';

afterEach(cleanup);

function Place() {
  useLongPress();
  return <p onContextMenu={(event) => event.preventDefault()}>CPU</p>;
}

test('the late mouse events of a long press reach nobody, so its release does not close the menu, and the next tap counts again', () => {
  vi.useFakeTimers();
  const pressed = vi.fn();
  window.addEventListener('mousedown', pressed);
  onTestFinished(() => {
    window.removeEventListener('mousedown', pressed);
    vi.useRealTimers();
  });
  render(<Place />);
  const part = screen.getByText('CPU');
  const at = { clientX: 40, clientY: 20 };
  const touch = (ms: number): void => {
    fireEvent.pointerDown(part, { ...at, pointerId: 1, pointerType: 'touch', isPrimary: true });
    vi.advanceTimersByTime(ms);
    fireEvent.pointerUp(part, { ...at, pointerId: 1, pointerType: 'touch', isPrimary: true });
    fireEvent.mouseDown(part, at);
  };
  touch(holdMs + 100);
  touch(holdMs + 2000);
  expect(pressed).not.toHaveBeenCalled();
  touch(50);
  expect(pressed).toHaveBeenCalledOnce();
});

test('a finger never starts a drag of the browser, because the web view of the phone app takes no input after one, and the mouse still does', () => {
  const dragged = vi.fn();
  function Row() {
    useLongPress();
    return (
      <div draggable onDragStart={dragged}>
        <a href="#guide">The guide</a>
      </div>
    );
  }
  render(<Row />);
  const link = screen.getByRole('link');
  const starts = (pointerType: string): boolean => {
    fireEvent.pointerDown(link, { pointerId: 1, pointerType, isPrimary: true });
    const starting = fireEvent.dragStart(link);
    fireEvent.pointerUp(link, { pointerId: 1, pointerType, isPrimary: true });
    return starting;
  };
  expect(starts('touch')).toBe(false);
  expect(dragged).not.toHaveBeenCalled();
  expect(starts('mouse')).toBe(true);
  expect(dragged).toHaveBeenCalledOnce();
});

test('the second of two fast taps reaches nothing when the first one changed what lies under the finger', () => {
  function Frame() {
    useSecondTap();
    return (
      <>
        <button>Options</button>
        <button>Keep warm</button>
      </>
    );
  }
  render(<Frame />);
  const button = (name: string): HTMLElement => screen.getByRole('button', { name });
  let under = button('Options');
  document.elementFromPoint = () => under;
  onTestFinished(() => void Reflect.deleteProperty(document, 'elementFromPoint'));
  const counts = (name: string, clientY = 40): boolean => fireEvent.touchEnd(button(name), { changedTouches: [{ clientX: 100, clientY }] });
  fireEvent.click(button('Options'), { clientX: 100, clientY: 40 });
  expect(counts('Options')).toBe(true);
  under = button('Keep warm');
  expect(counts('Keep warm')).toBe(false);
  expect(counts('Keep warm', 140)).toBe(true);
});

test('a slow second tap does nothing on a question that the first one opened, and counts when you had the time to see it', async () => {
  function Question() {
    usePopup(() => {});
    return <button>Move to the Recycle Bin</button>;
  }
  function Frame() {
    useSecondTap();
    const [asks, setAsks] = useState(false);
    return asks ? <Question /> : <button onClick={() => setAsks(true)}>Delete</button>;
  }
  render(<Frame />);
  document.elementFromPoint = () => screen.getByRole('button');
  onTestFinished(() => void Reflect.deleteProperty(document, 'elementFromPoint'));
  const at = performance.now();
  const fire = (event: Event, ms: number): boolean => fireEvent(screen.getByRole('button'), Object.defineProperty(event, 'timeStamp', { value: at + ms }));
  const countsAfter = (ms: number): boolean => fire(createEvent.touchEnd(screen.getByRole('button'), { changedTouches: [{ clientX: 100, clientY: 40 }] }), ms);
  fire(createEvent.click(screen.getByRole('button'), { clientX: 100, clientY: 40 }), 0);
  expect(screen.getByRole('button').textContent).toBe('Move to the Recycle Bin');
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(countsAfter(450)).toBe(false);
  expect(countsAfter(900)).toBe(true);
});

test('a tap on a button while a list still glides counts one time, because the browser drops its click, and a tap on the list only stops it; after a swipe that the app moves itself, a tap counts anywhere', () => {
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
  const opened = vi.fn();
  const picked = vi.fn();
  function Frame() {
    useGlideTap();
    return (
      <>
        <div data-testid="list">
          <button onClick={picked}>Row</button>
        </div>
        <button onClick={opened}>Inbox</button>
      </>
    );
  }
  render(<Frame />);
  const tap = (name: string): void => {
    const button = screen.getByRole('button', { name });
    const at = { clientX: 40, clientY: 20, pointerId: 1, pointerType: 'touch', isPrimary: true };
    fireEvent.pointerDown(button, at);
    vi.advanceTimersByTime(50);
    fireEvent.pointerUp(button, at);
    vi.advanceTimersByTime(500);
  };
  const fling = (): void => {
    const list = screen.getByTestId('list');
    fireEvent.pointerDown(list, { pointerId: 1, pointerType: 'touch', isPrimary: true });
    fireEvent.pointerCancel(list, { pointerId: 1, pointerType: 'touch', isPrimary: true });
    fireEvent.scroll(list);
    fireEvent.touchEnd(list);
    vi.advanceTimersByTime(300);
  };
  tap('Inbox');
  expect(opened).not.toHaveBeenCalled();
  fling();
  tap('Inbox');
  expect(opened).toHaveBeenCalledOnce();
  fling();
  tap('Row');
  expect(picked).not.toHaveBeenCalled();

  const swipe = (partStays: boolean): void => {
    const row = screen.getByRole('button', { name: 'Row' });
    const finger = { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 40 };
    fireEvent.pointerDown(row, { ...finger, clientY: 20 });
    fireEvent.pointerMove(row, { ...finger, clientY: 220 });
    fireEvent.pointerUp(row, { ...finger, clientY: 220 });
    if (partStays) fireEvent.touchEnd(row);
    vi.advanceTimersByTime(300);
  };
  swipe(true);
  expect(picked).not.toHaveBeenCalled();
  tap('Row');
  expect(picked).toHaveBeenCalledOnce();
  swipe(false);
  tap('Row');
  expect(picked).toHaveBeenCalledTimes(2);
});
