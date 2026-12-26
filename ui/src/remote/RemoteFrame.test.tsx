import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import type { PathMoves } from '@harness/protocol/network-paths';
import type { HostKeys } from '@harness/protocol/remote-frame';
import { frameBar } from '../compact/frameBar.ts';
import { createPhoneScreen, PhoneScreenPart } from '../compact/screen.tsx';
import { Covered } from '../shown.tsx';
import { FramePlace, frameRailEvent, KeptFrame, useFrameNote } from './framePlace.tsx';
import { frameHeld, frameInput } from './newPage.ts';
import { RemoteFrame } from './RemoteFrame.tsx';
import type { HostView } from './useHostView.ts';

const origin = 'http://127.0.0.1:47811';
const hostView: HostView = { view: { groups: [], values: {} }, take: () => {} } as unknown as HostView;
const keys = { combos: [], inTerminal: [] } as unknown as HostKeys;
const ask = async () => ({ url: `${origin}/device/enter` });
const nothing = (): void => {};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const page = (active: boolean, typesAhead = false, paths?: Parameters<typeof RemoteFrame>[0]['paths'], onPath?: Parameters<typeof RemoteFrame>[0]['onPath']) => (
  <>
    <input aria-label="Session name" />
    <RemoteFrame frame="f1" target="t" kind="form" place={{}} device="travel-laptop" online active={active} keys={keys} hostView={hostView} ask={ask} onTitle={nothing} onStatus={nothing} onOpen={nothing} onFollow={nothing} onBack={nothing} onForward={nothing} onMenu={nothing} onShown={nothing} onClosed={nothing} onPressed={nothing} onPlaces={nothing} onClear={nothing} onEnded={nothing} typesAhead={typesAhead} onPath={onPath} {...(paths === undefined ? {} : { paths })} />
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

test('what you do in a frame reaches the window as its own input while the frame shows, and an open menu there as a hold', async () => {
  vi.stubGlobal('ResizeObserver', class { observe = nothing; disconnect = nothing; });
  const { rerender } = render(<>{page(true)}<FramePlace frame="f1" /></>);
  await act(async () => {});
  const frame = screen.getByTestId('remote-frame') as HTMLIFrameElement;
  const heard: string[] = [];
  const hear = (event: Event): void => void heard.push(event.type);
  for (const kind of [frameInput, frameHeld]) window.addEventListener(kind, hear);
  onTestFinished(() => [frameInput, frameHeld].forEach((kind) => window.removeEventListener(kind, hear)));
  const say = (held: boolean): void => act(() => void window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, origin, data: { type: 'harness-remote-active', held } })));
  say(false);
  say(true);
  expect(heard).toEqual([frameInput, frameHeld]);
  rerender(<>{page(false)}</>);
  say(true);
  expect(heard).toHaveLength(2);
});

test('on the phone, the Prompt that you sent to a new Session of the other PC shows until the chat of that PC is there', async () => {
  const width = window.innerWidth;
  window.innerWidth = 412;
  onTestFinished(() => void (window.innerWidth = width));
  render(
    <RemoteFrame frame="f1" target="t" kind="session" place={{}} device="travel-laptop" online active keys={keys} hostView={hostView} ask={ask} sent={<p>Fix the build</p>} onTitle={nothing} onStatus={nothing} onOpen={nothing} onFollow={nothing} onBack={nothing} onForward={nothing} onMenu={nothing} onShown={nothing} onClosed={nothing} onPressed={nothing} onPlaces={nothing} onClear={nothing} onEnded={nothing} />,
  );
  expect(screen.getByText('Fix the build')).toBeTruthy();
  await act(async () => {});
  const frame = screen.getByTestId('remote-frame') as HTMLIFrameElement;
  const say = (data: object): void => act(() => void window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, origin, data })));
  const underBar = (): boolean => screen.getByText('Fix the build').parentElement?.className.includes('pt-[var(--phone-bar)]') === true;
  expect(underBar()).toBe(false);
  say({ type: 'harness-remote-phone', do: 'ready' });
  expect(underBar()).toBe(true);
  vi.useFakeTimers();
  say({ type: 'harness-remote-ready', draft: true });
  act(() => void vi.advanceTimersByTime(3000));
  vi.useRealTimers();
  expect(frame.className).not.toContain('opacity-0');
  expect(screen.queryByText('Fix the build')).toBeNull();
});

test('a PC that does not answer says so after 4 seconds, the Tab tries again by itself, and it goes on when an answer comes', async () => {
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
  vi.stubGlobal('ResizeObserver', class { observe = nothing; disconnect = nothing; });
  const Note = () => (
    <>
      <p data-testid="note">{useFrameNote('f1')?.words ?? ''}</p>
      {useFrameNote('f1')?.failed}
    </>
  );
  const answers: Array<(answer: { url: string } | { error: string }) => void> = [];
  const asks = vi.fn(() => new Promise<{ url: string } | { error: string }>((resolve) => void answers.push(resolve)));
  render(
    <>
      <Note />
      <KeptFrame frame="f1" onDrop={nothing}>
        <RemoteFrame frame="f1" target="t" kind="session" place={{ session: 's1' }} device="travel-laptop" online active keys={keys} hostView={hostView} ask={asks} onTitle={nothing} onStatus={nothing} onOpen={nothing} onFollow={nothing} onBack={nothing} onForward={nothing} onMenu={nothing} onShown={nothing} onClosed={nothing} onPressed={nothing} onPlaces={nothing} onClear={nothing} onEnded={nothing} />
      </KeptFrame>
      <FramePlace frame="f1" chat />
    </>,
  );
  const words = (): string => screen.getByTestId('note').textContent ?? '';
  const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  await pass(1000);
  expect([words(), asks.mock.calls.length]).toEqual(['Connecting to travel-laptop…', 1]);
  await pass(3000);
  expect([words(), asks.mock.calls.length]).toEqual(['travel-laptop does not answer yet. Trying again…', 1]);
  await pass(6000);
  expect([words(), asks.mock.calls.length]).toEqual(['travel-laptop does not answer yet. Trying again…', 2]);
  await act(async () => answers[1]?.({ error: 'travel-laptop does not answer.' }));
  expect(screen.getByTestId('remote-error').textContent).toBe('travel-laptop does not answer.This Tab tries again by itself.Retry');
  await pass(10_000);
  expect(asks).toHaveBeenCalledTimes(3);
  expect(screen.getByTestId('remote-error')).toBeTruthy();
  await act(async () => answers[2]?.({ url: `${origin}/device/enter` }));
  expect(screen.queryByTestId('remote-error')).toBeNull();
  expect(screen.getByTestId('remote-frame')).toBeTruthy();
});

test('a remote window that ended asks for its reason at once, and it opens again by itself when the PC gives its Sessions back', async () => {
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
  const url = { url: `${origin}/device/enter` };
  const reason = { error: 'travel-laptop does not share its Sessions with desk-pc.' };
  const asks = vi.fn(async (): Promise<{ url: string } | { error: string }> => url);
  vi.stubGlobal('ResizeObserver', class { observe = nothing; disconnect = nothing; });
  const view = (shown: boolean) => (
    <>
      <KeptFrame frame="f1" onDrop={nothing}>
        <RemoteFrame frame="f1" target="t" kind="form" place={{}} device="travel-laptop" online active keys={keys} hostView={hostView} ask={asks} onTitle={nothing} onStatus={nothing} onOpen={nothing} onFollow={nothing} onBack={nothing} onForward={nothing} onMenu={nothing} onShown={nothing} onClosed={nothing} onPressed={nothing} onPlaces={nothing} onClear={nothing} onEnded={nothing} />
      </KeptFrame>
      {shown && <FramePlace frame="f1" chat={false} />}
    </>
  );
  const { rerender } = render(view(true));
  const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const say = (data: object): Promise<void> => act(async () => void window.dispatchEvent(new MessageEvent('message', { source: (screen.getByTestId('remote-frame') as HTMLIFrameElement).contentWindow, origin, data })));
  await pass(0);
  await say({ type: 'harness-remote-ready', draft: true });
  await pass(20_000);
  asks.mockResolvedValue(reason);
  await say({ type: 'harness-remote-ended' });
  expect([asks.mock.calls.length, screen.getByTestId('remote-error').textContent]).toEqual([2, `${reason.error}This Tab tries again by itself.Retry`]);
  asks.mockResolvedValue(url);
  await pass(9000);
  expect(screen.queryByTestId('remote-frame')).toBeNull();
  await pass(1000);
  expect([asks.mock.calls.length, screen.queryByTestId('remote-error')]).toEqual([3, null]);
  await say({ type: 'harness-remote-ready', draft: true });
  await say({ type: 'harness-remote-ended' });
  await say({ type: 'harness-remote-ended' });
  expect([asks.mock.calls.length, screen.getByTestId('remote-error').textContent]).toEqual([4, 'The remote window of travel-laptop ended. travel-laptop removed this PC, shares no Sessions now, or has its Device link off.This Tab tries again by itself.Retry']);
  rerender(view(false));
  await pass(60_000);
  expect(asks).toHaveBeenCalledTimes(4);
  rerender(view(true));
  await pass(0);
  expect([asks.mock.calls.length, screen.queryByTestId('remote-error')]).toEqual([5, null]);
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

type Sent = { type: string; n?: number; session?: string; at?: string; text?: string; rest?: boolean; find?: { query: string; at?: string } };

type More = { at?: string; round?: number; parked?: boolean; covered?: boolean; find?: Parameters<typeof RemoteFrame>[0]['find'] };

async function sessionFrame(kind: 'session' | 'page' = 'session', typesAhead = false) {
  vi.stubGlobal('ResizeObserver', class { observe = nothing; disconnect = nothing; });
  const asks = vi.fn(ask);
  const place = createPhoneScreen();
  const view = (session: string | undefined, more: More = {}) => (
    <>
      <KeptFrame frame="f1" onDrop={nothing}>
        <RemoteFrame frame="f1" target={`${kind === 'session' ? session : 'git'}/${more.round ?? 0}`} kind={kind} place={{ session, at: more.at }} find={more.find} device="travel-laptop" online active keys={keys} hostView={hostView} ask={asks} onTitle={nothing} onStatus={nothing} onOpen={nothing} onFollow={nothing} onBack={nothing} onForward={nothing} onMenu={nothing} onShown={nothing} onClosed={nothing} onPressed={nothing} onPlaces={nothing} onClear={nothing} onEnded={nothing} typesAhead={typesAhead} />
      </KeptFrame>
      <PhoneScreenPart screen={place}>
        <Covered covered={more.covered === true}>{more.parked !== true && <FramePlace frame="f1" chat={kind === 'session'} />}</Covered>
      </PhoneScreenPart>
    </>
  );
  const { rerender } = render(view('s1'));
  await act(async () => {});
  const frame = screen.getByTestId('remote-frame') as HTMLIFrameElement;
  const sent: Sent[] = [];
  const listen = (): void => void vi.spyOn(frame.contentWindow as Window, 'postMessage').mockImplementation((message: unknown) => void sent.push(message as Sent));
  listen();
  return {
    listen,
    frame,
    asks,
    waits: () => place.get().waits,
    places: () => sent.filter((message) => message.type === 'harness-host-place'),
    typed: () => sent.flatMap((message) => (message.type === 'harness-host-typed' ? [[message.session, message.text, message.rest]] : [])),
    say: (data: object): void => act(() => void window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, origin, data }))),
    show: async (session: string | undefined, more: More = {}) => {
      rerender(view(session, more));
      await act(async () => {});
    },
  };
}

const hidden = (frame: HTMLElement): boolean => frame.className.includes('opacity-0');

test('on a slow line a Session keeps its stand-in until its chat shows, and a page that never says so shows after 6 seconds', async () => {
  const { frame, say } = await sessionFrame();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    say({ type: 'harness-remote-ready', places: true });
    await act(async () => void vi.advanceTimersByTime(5_000));
    expect(hidden(frame)).toBe(true);
    await act(async () => void vi.advanceTimersByTime(1_100));
    expect(hidden(frame)).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

test('the next Session goes into the loaded frame with no new page, and the frame shows only when it says that the chat is there', async () => {
  const { frame, asks, places, say, show } = await sessionFrame();
  say({ type: 'harness-remote-ready', places: true });
  expect(places()).toEqual([{ type: 'harness-host-place', n: 1, session: 's1' }]);
  expect(hidden(frame)).toBe(true);
  say({ type: 'harness-remote-shown', n: 1 });
  expect(hidden(frame)).toBe(false);
  await show('s2');
  await show('s1', { at: 'turn:u7', round: 1 });
  expect(places().slice(1)).toEqual([{ type: 'harness-host-place', n: 2, session: 's2' }, { type: 'harness-host-place', n: 3, session: 's1', at: 'turn:u7' }]);
  expect(asks).toHaveBeenCalledTimes(1);
  say({ type: 'harness-remote-ready', places: true });
  expect(hidden(frame)).toBe(true);
  say({ type: 'harness-remote-shown', n: 3 });
  expect(hidden(frame)).toBe(true);
  say({ type: 'harness-remote-shown', n: 4 });
  expect(hidden(frame)).toBe(false);
});

test('a jump to a message goes to the frame that still holds the chat in the back, and a found text goes with it one time', async () => {
  const { places, say, show } = await sessionFrame();
  say({ type: 'harness-remote-ready', places: true });
  say({ type: 'harness-remote-shown', n: 1 });
  await show('s1', { covered: true });
  const find = { id: 5, query: 'the clock', at: 'u9' };
  await show('s1', { at: 'u9', find });
  const jump = places().find((place) => place.at !== undefined);
  expect(jump).toEqual({ type: 'harness-host-place', n: expect.any(Number), session: 's1', at: 'u9', find: { query: 'the clock', at: 'u9' } });
  say({ type: 'harness-remote-shown', n: places().at(-1)?.n });
  await show('s1', { find, covered: true });
  await show('s1', { find });
  expect(places().filter((place) => place.at !== undefined || place.find !== undefined)).toEqual([jump]);

  await show('s1', { find: { id: 6, query: 'the build' } });
  expect(places().at(-1)).toMatchObject({ session: 's1', find: { query: 'the build' } });
});

test('on the phone, the opening frame of the host stays until the chat is there, also for a chat that the Session list covered', async () => {
  const width = window.innerWidth;
  window.innerWidth = 412;
  onTestFinished(() => void (window.innerWidth = width));
  const { frame, places, waits, say, show } = await sessionFrame();
  expect(waits()).toBe(1);
  say({ type: 'harness-remote-ready', places: true });
  say({ type: 'harness-remote-shown', n: 1 });
  expect([hidden(frame), waits()]).toEqual([false, 0]);
  await show('s1', { covered: true });
  expect(waits()).toBe(0);
  await show('s1');
  expect(places().at(-1)).toEqual({ type: 'harness-host-place', n: 2, session: 's1' });
  expect([hidden(frame), waits()]).toEqual([true, 1]);
  say({ type: 'harness-remote-shown', n: 2 });
  expect([hidden(frame), waits()]).toEqual([false, 0]);
  await show('s2');
  expect([hidden(frame), waits()]).toEqual([true, 1]);
  say({ type: 'harness-remote-shown', n: 3 });
  expect([hidden(frame), waits()]).toEqual([false, 0]);
});

test('the phone bar of the host stays until the frame shows, also when the frame has its own bar before that', async () => {
  const { frame, say } = await sessionFrame();
  say({ type: 'harness-remote-phone', do: 'ready' });
  say({ type: 'harness-remote-ready', places: true });
  say({ type: 'harness-remote-phone', do: 'shown' });
  expect([hidden(frame), frameBar.get()]).toEqual([true, 'over']);
  say({ type: 'harness-remote-shown', n: 1 });
  expect([hidden(frame), frameBar.get()]).toEqual([false, 'own']);
});

test('the text that you type while a Session opens goes to its Prompt box, an Enter sends nothing, and the frame gets the keyboard when the text is in the box', async () => {
  const { frame, places, typed, say, show } = await sessionFrame('session', true);
  const early = (): HTMLElement => screen.getByRole('textbox', { name: 'Prompt for travel-laptop' });
  const type = (value: string): void => void fireEvent.change(early(), { target: { value } });
  expect(document.activeElement).toBe(early());
  type('Fix the');
  expect(fireEvent.keyDown(early(), { key: 'Enter' })).toBe(false);
  say({ type: 'harness-remote-ready', typed: true, places: true });
  expect(typed()).toEqual([]);
  say({ type: 'harness-remote-box', session: 's1' });
  expect(typed()).toEqual([['s1', 'Fix the', false]]);
  type(' build');
  expect(document.activeElement).toBe(early());
  say({ type: 'harness-remote-typed', session: 's1' });
  expect(typed().slice(1)).toEqual([['s1', ' build', true]]);
  expect(document.activeElement).toBe(frame);
  fireEvent.keyDown(frame, { key: '!' });
  expect(typed().slice(2)).toEqual([['s1', '!', true]]);

  await show('s2');
  expect(document.activeElement).toBe(early());
  type('for s2');
  say({ type: 'harness-remote-box', session: 's1' });
  expect(typed()).toHaveLength(3);
  await show('s1', { round: 1 });
  expect(typed().slice(3)).toEqual([['s2', 'for s2', false]]);
  type('for s1');
  say({ type: 'harness-remote-shown', n: 2 });
  expect(typed()).toHaveLength(4);
  say({ type: 'harness-remote-shown', n: places().at(-1)?.n });
  expect(typed().slice(4)).toEqual([['s1', 'for s1', false]]);
  say({ type: 'harness-remote-typed', session: 's2' });
  expect(document.activeElement).toBe(early());
  say({ type: 'harness-remote-typed', session: 's1' });
  expect(document.activeElement).toBe(frame);
});

test('an older build of the other PC gets the text with no answer, and then the keyboard', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const { frame, typed, say } = await sessionFrame('session', true);
    say({ type: 'harness-remote-ready', typed: true });
    fireEvent.change(screen.getByRole('textbox', { name: 'Prompt for travel-laptop' }), { target: { value: 'Fix the build' } });
    say({ type: 'harness-remote-box' });
    expect(typed()).toEqual([['s1', 'Fix the build', false]]);
    act(() => void vi.advanceTimersByTime(1000));
    expect(document.activeElement).toBe(frame);
  } finally {
    vi.useRealTimers();
  }
});

test('the loaded Git page goes to the next Session with no new page, only one time for each open, also when it waited in the back', async () => {
  const { frame, asks, places, say, show, listen } = await sessionFrame('page');
  say({ type: 'harness-remote-ready', places: true });
  expect(places()).toEqual([{ type: 'harness-host-place', n: 1 }]);
  say({ type: 'harness-remote-shown', n: 1 });
  await show(undefined);
  expect(places()).toHaveLength(1);
  await show('s2', { round: 1, at: 'changes' });
  await show(undefined, { round: 1 });
  expect(places().slice(1)).toEqual([{ type: 'harness-host-place', n: 2, session: 's2', at: 'changes' }]);
  await show(undefined, { round: 1, parked: true });
  listen();
  await show('s2', { parked: true });
  expect(places().slice(2)).toEqual([{ type: 'harness-host-place', n: 3, session: 's2' }]);
  await show('s2');
  listen();
  expect(hidden(frame)).toBe(true);
  say({ type: 'harness-remote-shown', n: 4 });
  expect(hidden(frame)).toBe(false);
  expect(asks).toHaveBeenCalledTimes(1);
});

test('a Session that you pick while the frame still loads comes up in it, and an older build of the PC loads a new page for it', async () => {
  const first = await sessionFrame();
  await first.show('s2');
  expect(first.asks).toHaveBeenCalledTimes(1);
  first.say({ type: 'harness-remote-ready', places: true });
  expect(first.places()).toEqual([{ type: 'harness-host-place', n: 1, session: 's2' }]);
  cleanup();
  const older = await sessionFrame();
  await older.show('s2');
  older.say({ type: 'harness-remote-ready' });
  await act(async () => {});
  expect(older.places()).toEqual([]);
  expect(older.asks).toHaveBeenCalledTimes(2);
});

test('a file of the other PC opens on this PC only while its frame has the keyboard, and the frame gets the answer', async () => {
  const onPath = vi.fn(async () => ({ error: null, note: 'made-up note' }));
  vi.stubGlobal('ResizeObserver', class { observe = nothing; disconnect = nothing; });
  render(<>{page(true, false, undefined, onPath)}<FramePlace frame="f1" /></>);
  await act(async () => {});
  const frame = screen.getByTestId('remote-frame') as HTMLIFrameElement;
  const sent: Array<{ type: string }> = [];
  vi.spyOn(frame.contentWindow as Window, 'postMessage').mockImplementation((message: unknown) => void sent.push(message as { type: string }));
  const say = (data: object): Promise<void> => act(async () => void window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, origin, data })));
  await say({ type: 'harness-remote-ready', draft: true });
  expect(sent.find((message) => message.type === 'harness-host-keys')).toMatchObject({ opens: true });
  const ask = { action: 'open', path: 'C:\\work\\list.md', line: null, session: 's1' };
  act(() => screen.getByRole('textbox', { name: 'Session name' }).focus());
  await say({ type: 'harness-remote-path', id: 1, ...ask });
  expect(onPath).not.toHaveBeenCalled();
  act(() => frame.focus());
  await say({ type: 'harness-remote-path', id: 2, ...ask });
  expect(onPath.mock.calls).toEqual([[ask]]);
  expect(sent.filter((message) => message.type === 'harness-host-path')).toEqual([{ type: 'harness-host-path', id: 1, error: 'The file did not open. Click it again.' }, { type: 'harness-host-path', id: 2, error: null, note: 'made-up note' }]);
});

test('a paste in a frame gets the paths of this PC in their form for the other PC only while the frame has the keyboard, one ask at a time, and a file that the other PC cannot open shows here and not in the frame', async () => {
  const picture = { index: 0, path: 'C:\\work\\shot 1.png', to: '\\\\desk-pc\\work\\shot 1.png' };
  const plan = { path: 'C:\\private\\plan.txt', file: 'C:\\private\\plan.txt', folder: false };
  const answers: Array<(found: PathMoves) => void> = [];
  const move = vi.fn(() => new Promise<PathMoves>((resolve) => void answers.push(resolve)));
  render(page(true, false, { here: 'desk-pc', move }));
  await act(async () => {});
  const frame = screen.getByTestId('remote-frame') as HTMLIFrameElement;
  const sent: Array<{ type: string }> = [];
  vi.spyOn(frame.contentWindow as Window, 'postMessage').mockImplementation((message: unknown) => void sent.push(message as { type: string }));
  const say = (data: object): Promise<void> => act(async () => void window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, origin, data })));
  const moves = (): unknown[] => sent.filter((message) => message.type === 'harness-host-moves');
  await say({ type: 'harness-remote-ready', draft: true });
  expect(moves()).toEqual([{ type: 'harness-host-moves', id: 0, moves: [] }]);

  act(() => screen.getByRole('textbox', { name: 'Session name' }).focus());
  await say({ type: 'harness-remote-paths', id: 1, text: 'C:\\work\\shot 1.png' });
  expect(move).not.toHaveBeenCalled();
  expect(moves().at(-1)).toEqual({ type: 'harness-host-moves', id: 1, moves: [] });

  act(() => frame.focus());
  await say({ type: 'harness-remote-paths', id: 2, text: 'C:\\work\\shot 1.png C:\\private\\plan.txt' });
  await say({ type: 'harness-remote-paths', id: 3, text: 'C:\\work\\shot 1.png' });
  expect(move.mock.calls).toEqual([['C:\\work\\shot 1.png C:\\private\\plan.txt']]);
  expect(moves().at(-1)).toEqual({ type: 'harness-host-moves', id: 3, moves: [] });
  await act(async () => answers[0]?.({ moves: [picture], stays: [plan] }));
  expect(moves().at(-1)).toEqual({ type: 'harness-host-moves', id: 2, moves: [picture] });
  expect(screen.getByTestId('path-stays').textContent).toContain('travel-laptop cannot open plan.txt: no shared folder of desk-pc holds it.');
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByTestId('path-stays')).toBeNull();
});
