import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { keyMap } from '@harness/protocol/keys';
import type { ChatRow, ChatUpdate } from '@harness/protocol/chat';
import '../index.css';
import './phone.css';
import './chat.css';
import { ChatView } from '../chat/ChatView.tsx';
import { KeyMap } from '../keys.tsx';
import { slideWithKeyboard } from './keyboardSlide.ts';

const rows = Array.from({ length: 30 }, (_, index): ChatRow => ({ kind: 'prompt', id: `p${index}`, text: `Question ${index}`, time: null, pastes: [] }));

const touch = { on: true };

beforeAll(async () => {
  await page.viewport(720, 800);
  slideWithKeyboard();
});

beforeEach(() => {
  const real = window.matchMedia.bind(window);
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => (query === '(pointer: coarse)' ? ({ matches: touch.on, media: query, addEventListener: () => {}, removeEventListener: () => {} } as unknown as MediaQueryList) : real(query)));
  document.documentElement.dataset['phone'] = '';
  touch.on = true;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete document.documentElement.dataset['phone'];
});

function renderChat(footer: ReactNode = <input aria-label="Prompt" style={{ height: 80 }} />): HTMLElement {
  let listener: ((update: ChatUpdate) => void) | undefined;
  const link = {
    output: async () => null,
    jump: () => {},
    view: () => {},
    scroll: () => {},
    watch(_sessionId: string, next: (update: ChatUpdate) => void) {
      listener = next;
      return { stop: () => {}, load: () => {}, find: async () => [], jump: () => {} };
    },
  };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <div data-testid="page" style={{ display: 'flex', flexDirection: 'column' }}>
        <ChatView link={link} sessionId="s1" footer={footer} />
      </div>
    </KeyMap>,
  );
  act(() => listener?.({ header: { project: { path: 'C:\\work\\demo', name: 'demo', folderGone: false }, branch: 'main', origin: 'cli', start: null, version: null }, rows, order: rows.map((row) => row.id), live: null, focus: null, view: 'normal', width: 'text' }));
  return screen.getByTestId('chat-scroll');
}

const frames = async (count = 3): Promise<void> => {
  for (let i = 0; i < count; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
};

async function resizeTo(height: number, width = 360): Promise<string[]> {
  const shell = screen.getByTestId('page');
  const slides = vi.spyOn(Element.prototype, 'animate');
  vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(height);
  vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(width);
  Object.assign(shell.style, { height: `${height}px`, width: `${width}px` });
  shell.style.setProperty('--page', `${height}px`);
  window.dispatchEvent(new Event('resize'));
  await frames();
  const foot = document.querySelector('.chat-foot');
  const names = slides.mock.contexts.map((element, index) => {
    const name = element === foot ? 'foot' : (element as Element).parentElement?.dataset['testid'] === 'chat-scroll' ? 'rows' : null;
    return name === null ? '' : `${name} ${((slides.mock.calls[index]?.[0] as Keyframe[])[0] as Keyframe)['transform']}`;
  });
  slides.mockRestore();
  return names.filter((name) => name !== '');
}

const slid = (): Promise<void> => vi.waitFor(() => expect(document.querySelector('[data-slides]')).toBeNull());

const fromEnd = (scroll: HTMLElement): number => scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight;

test('on the phone, the Prompt box and the end of the chat slide with the soft keyboard from their old place to the new one', async () => {
  const scroll = renderChat();
  await resizeTo(800);
  const foot = document.querySelector('.chat-foot') as HTMLElement;
  const before = foot.getBoundingClientRect().top;

  expect(await resizeTo(500)).toEqual(['foot translateY(300px)', 'rows translateY(300px)']);
  await slid();
  expect(foot.getBoundingClientRect().top).toBe(before - 300);
  expect(fromEnd(scroll)).toBeLessThan(2);

  expect(await resizeTo(800)).toEqual(['foot translateY(-300px)', 'rows translateY(-300px)']);
  await slid();
  expect(foot.getBoundingClientRect().top).toBe(before);
  expect(fromEnd(scroll)).toBeLessThan(2);
});

test('the end of the chat slides also when the browser gives the new scroll place before the slide starts', async () => {
  const scroll = renderChat();
  await resizeTo(800);
  await resizeTo(500);
  await slid();
  window.addEventListener('resize', () => scroll.scrollHeight > 0 && fireEvent.scroll(scroll), { once: true });

  expect(await resizeTo(800)).toEqual(['foot translateY(-300px)', 'rows translateY(-300px)']);
});

test('the rows of a chat that you scrolled up stay at their place while the Prompt box slides, and nothing slides when the phone turns or folds, or on a PC', async () => {
  const scroll = renderChat();
  await resizeTo(800);
  scroll.scrollTop = 200;
  fireEvent.scroll(scroll);
  await frames();

  expect(await resizeTo(500)).toEqual(['foot translateY(300px)']);
  expect(scroll.scrollTop).toBe(200);
  await slid();
  expect(await resizeTo(800)).toEqual(['foot translateY(-300px)']);

  expect(await resizeTo(500, 720)).toEqual([]);
  touch.on = false;
  expect(await resizeTo(800, 720)).toEqual([]);
});

test('a box over the navigation slides from its old place too: the navigation hides while the soft keyboard is open', async () => {
  render(
    <div data-testid="page" style={{ display: 'flex', flexDirection: 'column' }}>
      <div style={{ flex: 1 }} />
      <div className="keyboard-dock chat-foot" style={{ flex: 'none' }}>
        <input aria-label="Commit subject" style={{ height: 80 }} />
      </div>
      <nav data-testid="nav" style={{ flex: 'none', height: 52 }} />
    </div>,
  );
  const hideNav = (): void => void (screen.getByTestId('nav').style.display = window.innerHeight < 800 ? 'none' : '');
  window.addEventListener('resize', hideNav);
  await resizeTo(800);
  screen.getByRole('textbox').focus();
  await frames();

  expect(await resizeTo(500)).toEqual(['foot translateY(248px)']);
  await slid();
  expect(await resizeTo(800)).toEqual(['foot translateY(-248px)']);
  window.removeEventListener('resize', hideNav);
});

test('the top of a card that takes all the room over the Prompt box moves by the change of its room, not by the height of the soft keyboard', async () => {
  renderChat(<input aria-label="Prompt" style={{ height: 'calc(var(--page) * .6)' }} />);
  await resizeTo(800);
  screen.getByRole('textbox').focus();
  await frames();

  expect(await resizeTo(500)).toEqual(['foot translateY(120px)', 'rows translateY(120px)']);
  await slid();
  expect(await resizeTo(800)).toEqual(['foot translateY(-120px)', 'rows translateY(-120px)']);
});
