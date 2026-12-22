import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { HostKeys } from '@harness/protocol/remote-frame';
import { frameRailEvent } from './framePlace.tsx';
import { RemoteFrame } from './RemoteFrame.tsx';
import type { HostView } from './useHostView.ts';

const origin = 'http://127.0.0.1:47811';
const hostView: HostView = { view: { groups: [], values: {} }, take: () => {} } as unknown as HostView;
const keys = { combos: [], inTerminal: [] } as unknown as HostKeys;
const ask = async () => ({ url: `${origin}/device/enter` });
const nothing = (): void => {};

afterEach(cleanup);

const page = (active: boolean, typesAhead = false) => (
  <>
    <input aria-label="Session name" />
    <RemoteFrame target="t" device="travel-laptop" online active={active} keys={keys} hostView={hostView} ask={ask} onTitle={nothing} onStatus={nothing} onOpen={nothing} onFollow={nothing} onBack={nothing} onClosed={nothing} onPressed={nothing} typesAhead={typesAhead} />
  </>
);

test('a frame that finishes loading leaves the keyboard in a field that you type in, and a frame that you go back to takes it', async () => {
  const { rerender } = render(page(true));
  await act(async () => {});
  const frame = screen.getByTestId('remote-frame') as HTMLIFrameElement;
  const field = screen.getByRole('textbox', { name: 'Session name' });
  field.focus();
  act(() => void window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, origin, data: { type: 'harness-remote-ready', draft: true } })));
  expect(frame.className).not.toContain('opacity-0');
  expect(document.activeElement).toBe(field);
  rerender(page(false));
  rerender(page(true));
  expect(document.activeElement).toBe(frame);
});

test('the rail button of the host goes to the active frame, and an older frame leaves it to the host', async () => {
  render(page(true));
  await act(async () => {});
  const frame = screen.getByTestId('remote-frame') as HTMLIFrameElement;
  const sent: unknown[] = [];
  vi.spyOn(frame.contentWindow as Window, 'postMessage').mockImplementation((message: unknown) => void sent.push(message));
  const ready = (data: object): void => act(() => void window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, origin, data: { type: 'harness-remote-ready', draft: true, ...data } })));
  const click = (): boolean => window.dispatchEvent(new Event(frameRailEvent, { cancelable: true }));
  ready({});
  expect(click()).toBe(true);
  ready({ rail: true });
  expect(click()).toBe(false);
  expect(sent).toContainEqual({ type: 'harness-host-rail' });
});

test('the text that you type while a Session loads goes to its Prompt box when the box is there, and an Enter sends nothing', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    render(page(true, true));
    await act(async () => {});
    const frame = screen.getByTestId('remote-frame') as HTMLIFrameElement;
    const sent: unknown[] = [];
    vi.spyOn(frame.contentWindow as Window, 'postMessage').mockImplementation((message: unknown) => void sent.push(message));
    const say = (data: object): void => act(() => void window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, origin, data })));
    const early = screen.getByRole('textbox', { name: 'Prompt for travel-laptop' });
    expect(document.activeElement).toBe(early);
    fireEvent.change(early, { target: { value: 'Fix the' } });
    expect(fireEvent.keyDown(early, { key: 'Enter' })).toBe(false);
    say({ type: 'harness-remote-ready', draft: true, typed: true, status: true });
    const typed = (): unknown[] => sent.filter((message) => (message as { type: string }).type === 'harness-host-typed');
    expect(sent).toContainEqual({ type: 'harness-host-status' });
    expect(typed()).toEqual([]);
    say({ type: 'harness-remote-box' });
    fireEvent.change(early, { target: { value: ' build' } });
    act(() => void vi.advanceTimersByTime(1000));
    expect(typed()).toEqual([{ type: 'harness-host-typed', text: 'Fix the', rest: false }, { type: 'harness-host-typed', text: ' build', rest: true }]);
    expect(document.activeElement).toBe(frame);
  } finally {
    vi.useRealTimers();
  }
});
