import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import type { ReactNode } from 'react';
import { keyMap, type KeyRow } from '@harness/protocol/keys';
import type { ChatRow, ChatUpdate } from '@harness/protocol/chat';
import '../index.css';
import { KeyMap } from '../keys.tsx';
import { PromptBox } from '../PromptBox.tsx';
import { ChatView } from './ChatView.tsx';
import { Prompt } from './Prompt.tsx';

afterEach(cleanup);

const header = { project: { path: 'C:\\work\\demo', name: 'demo', folderGone: false }, branch: 'main', origin: 'cli' as const, start: null, version: null };

function rowsOf(turns: number): ChatRow[] {
  return Array.from({ length: turns }, (_, index): ChatRow[] => [
    { kind: 'prompt', id: `p${index}`, text: `Question ${index}`, time: null, pastes: [] },
    {
      kind: 'turn',
      id: `turn-p${index}`,
      work: [],
      counts: { tools: 0, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 },
      reply: Array.from({ length: 6 }, (_, line) => `Line ${line} of the made-up answer ${index}.`).join('\n\n'),
      end: 'reply',
      ms: 1000,
      model: 'claude-opus-5-5',
      finished: null,
      outputTokens: 10,
      started: null,
    },
  ]).flat();
}

function renderChat(rows: ChatRow[], focus: ChatUpdate['focus'] = null, loads: number[] = [], saved: Array<[string | null, number]> = [], footer: ReactNode = <div data-testid="prompt-box" style={{ height: '80px' }} />, keyRows: readonly KeyRow[] = keyMap): HTMLElement {
  let listener: ((update: ChatUpdate) => void) | undefined;
  const link = {
    output: async () => null,
    jump: () => {},
    view: () => {},
    scroll: (_sessionId: string, row: string | null, offset: number) => {
      saved.push([row, offset]);
    },
    watch(_sessionId: string, next: (update: ChatUpdate) => void) {
      listener = next;
      return { stop: () => {}, load: (part: number) => loads.push(part), find: async () => [], jump: () => {} };
    },
  };
  render(
    <KeyMap rows={keyRows} runCommand={() => {}}>
      <div style={{ display: 'flex', height: '600px', width: '900px' }}>
        <ChatView link={link} sessionId="s1" footer={footer} />
      </div>
    </KeyMap>,
  );
  act(() => listener?.({ header, rows, order: rows.map((row) => row.id), live: null, focus, view: 'normal', width: 'text' }));
  return screen.getByTestId('chat-scroll');
}

const fromEnd = (scroll: HTMLElement): number => scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight;

async function scrollTo(scroll: HTMLElement, distance: number): Promise<void> {
  scroll.scrollTop = scroll.scrollHeight - scroll.clientHeight - distance;
  fireEvent.scroll(scroll);
  await vi.waitFor(() => expect(Math.abs(fromEnd(scroll) - distance)).toBeLessThan(2));
}

test('the chat view opens at the end, and when you scroll more than 500 px up from the end a Latest button shows above the Prompt box; a click goes to the end', async () => {
  await page.viewport(1280, 800);
  const scroll = renderChat(rowsOf(12));

  expect(fromEnd(scroll)).toBeLessThan(2);
  expect(screen.queryByRole('button', { name: 'Latest' })).toBeNull();

  await scrollTo(scroll, 400);
  expect(screen.queryByRole('button', { name: 'Latest' })).toBeNull();

  await scrollTo(scroll, 700);
  const latest = await vi.waitFor(() => screen.getByRole('button', { name: 'Latest' }));
  expect(latest.getBoundingClientRect().bottom).toBeLessThanOrEqual(screen.getByTestId('prompt-box').getBoundingClientRect().top);

  fireEvent.click(latest);

  await vi.waitFor(() => expect(fromEnd(scroll)).toBeLessThan(2));
  await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Latest' })).toBeNull());
});

test('a row that grows after the open keeps the chat view at the end, and a row that grows while you read above the end does not move the view', async () => {
  await page.viewport(1280, 800);
  const scroll = renderChat(rowsOf(12));
  expect(fromEnd(scroll)).toBeLessThan(2);

  const grow = (row: string): void => {
    const extra = document.createElement('div');
    extra.style.height = '60px';
    scroll.querySelector(`[data-row="${row}"]`)?.append(extra);
  };
  grow('turn-p11');
  await vi.waitFor(() => expect(fromEnd(scroll)).toBeLessThan(2));

  await scrollTo(scroll, 700);
  grow('turn-p11');
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(Math.abs(fromEnd(scroll) - 760)).toBeLessThan(2);
});

test('a Prompt of more than 5 lines folds, with "Show the full Prompt", and a Prompt of 5 lines does not', async () => {
  await page.viewport(1280, 800);
  const seven = Array.from({ length: 7 }, (_, line) => `Line ${line + 1}`).join('\n');
  const five = Array.from({ length: 5 }, (_, line) => `Line ${line + 1}`).join('\n');
  render(
    <div style={{ display: 'flex', flexDirection: 'column', width: '800px' }}>
      <Prompt prompt={{ kind: 'prompt', id: 'p1', text: seven, time: null, pastes: [] }} />
      <Prompt prompt={{ kind: 'prompt', id: 'p2', text: five, time: null, pastes: [] }} />
    </div>,
  );

  const [long, short] = screen.getAllByTestId('prompt-text') as [HTMLElement, HTMLElement];
  const button = await vi.waitFor(() => screen.getByRole('button', { name: 'Show the full Prompt' }));
  expect(screen.getAllByRole('button', { name: 'Show the full Prompt' })).toHaveLength(1);
  expect(long.clientHeight).toBe(short.clientHeight);

  fireEvent.click(button);

  await vi.waitFor(() => expect(long.clientHeight).toBeGreaterThan(short.clientHeight));
  expect(screen.queryByRole('button', { name: 'Show the full Prompt' })).toBeNull();
});

test('"Show the full Prompt" shows only while text is hidden: not for 5 lines with a paste chip or a trailing newline, and it follows a reflow of the text after a resize or a zoom change', async () => {
  await page.viewport(1280, 800);
  const words = ['a', 'bb', 'word', 'longer', 'wrapping', 'i', 'Mmm', 'the'];
  const wrapped = Array.from({ length: 90 }, (_, index) => words[(index * 7) % words.length]).join(' ');
  render(
    <div id="column" style={{ display: 'flex', flexDirection: 'column', width: '800px' }}>
      <Prompt prompt={{ kind: 'prompt', id: 'p1', text: 'Line 1\nLine 2\nLine 3\nLine 4\nLine 5 made-up paste', time: null, pastes: ['made-up paste'] }} />
      <Prompt prompt={{ kind: 'prompt', id: 'p2', text: 'Line 1\nLine 2\nLine 3\nLine 4\nLine 5\n', time: null, pastes: [] }} />
      <Prompt prompt={{ kind: 'prompt', id: 'p3', text: wrapped, time: null, pastes: [] }} />
    </div>,
  );
  const column = document.getElementById('column') as HTMLElement;
  const links = (): boolean[] => screen.getAllByTestId('prompt').map((prompt) => within(prompt).queryByRole('button', { name: 'Show the full Prompt' }) !== null);
  const hidden = (): boolean[] => screen.getAllByTestId('prompt-text').map((text) => text.scrollHeight > text.clientHeight + 1);
  const settle = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

  await settle();
  expect(hidden()).toEqual([false, false, false]);
  expect(links()).toEqual([false, false, false]);

  act(() => {
    column.style.letterSpacing = '2px';
  });
  await vi.waitFor(() => expect(links()).toEqual([false, false, true]));
  act(() => {
    column.style.letterSpacing = '';
  });
  await vi.waitFor(() => expect(links()).toEqual([false, false, false]));

  act(() => {
    column.style.width = '400px';
  });
  await vi.waitFor(() => expect(links()).toEqual([false, false, true]));
  act(() => {
    column.style.width = '800px';
  });
  await vi.waitFor(() => expect(links()).toEqual([false, false, false]));

  for (const zoom of ['0.67', '1.5']) {
    act(() => {
      column.style.zoom = zoom;
    });
    await settle();
    expect(links(), `zoom ${zoom}`).toEqual(hidden());
  }
});

test('a placeholder row near the screen loads its part, a kept scroll position comes back at its row, and a scroll keeps the new position', async () => {
  await page.viewport(1280, 800);
  const loads: number[] = [];
  const saved: Array<[string | null, number]> = [];
  const gap: ChatRow = { kind: 'gap', id: 'gap-above', part: 2, text: '30 Turns · not loaded yet · loads as you scroll' };
  const scroll = renderChat([gap, ...rowsOf(12)], { id: 0, row: 'p5', offset: 30, open: false }, loads, saved);

  const row = scroll.querySelector<HTMLElement>('[data-row="p5"]');
  await vi.waitFor(() => expect(Math.round((row?.getBoundingClientRect().top ?? 0) - scroll.getBoundingClientRect().top)).toBe(-30));
  expect(loads).toEqual([]);

  await vi.waitFor(() => expect(scroll.querySelectorAll('[data-row]')).toHaveLength(25));
  scroll.scrollTop = 0;
  fireEvent.scroll(scroll);
  await vi.waitFor(() => expect(loads).toEqual([2]));
  await vi.waitFor(() => expect(saved.at(-1)?.[0]).toBe('gap-above'), { timeout: 3000 });
});

const lateObserver = (ms: number) =>
  class {
    private live = true;
    private readonly own: ResizeObserver;
    constructor(run: ResizeObserverCallback) {
      this.own = new Observer((entries) => void setTimeout(() => this.live && run(entries, this.own), ms));
    }
    observe(target: Element): void {
      this.own.observe(target);
    }
    unobserve(target: Element): void {
      this.own.unobserve(target);
    }
    disconnect(): void {
      this.live = false;
      this.own.disconnect();
    }
  };

const Observer = ResizeObserver;

test.each([0, 150])('a jump to a tool call opens the Work of its Turn and shows that call at the top of the chat view, not the top of the Turn, also when the first frame comes %i ms late', async (ms) => {
  if (ms > 0) vi.stubGlobal('ResizeObserver', lateObserver(ms));
  onTestFinished(() => void vi.unstubAllGlobals());
  await page.viewport(1280, 800);
  const rows = rowsOf(6);
  const tools = Array.from({ length: 60 }, (_, index) => ({ kind: 'tool' as const, id: `toolu_${index}`, name: 'Read', label: 'Read', argument: `made-up-${index}.ts`, result: null, error: false, errorText: null, quiet: false, subagent: null, details: null, time: null, outputFile: null, tail: null }));
  const turn = rows.findIndex((row) => row.id === 'turn-p2');
  rows[turn] = { ...(rows[turn] as Extract<ChatRow, { kind: 'turn' }>), work: tools, counts: { tools: 60, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 } };
  const scroll = renderChat(rows, { id: 1, row: 'turn-p2', offset: null, open: true, folds: ['toolu_45'], mark: 'toolu_45' });

  await vi.waitFor(() => {
    const call = scroll.querySelector<HTMLElement>('[data-find="toolu_45"]');
    expect(Math.round((call?.getBoundingClientRect().top ?? 0) - scroll.getBoundingClientRect().top)).toBe(16);
  });
});

test('a kept scroll position stays at its row while the row grows above the kept point, as tool output loads after a Tab visit', async () => {
  await page.viewport(1280, 800);
  const scroll = renderChat(rowsOf(12), { id: 0, row: 'turn-p5', offset: 120, open: false });
  const row = scroll.querySelector<HTMLElement>('[data-row="turn-p5"]') as HTMLElement;
  const top = (): number => Math.round(row.getBoundingClientRect().top - scroll.getBoundingClientRect().top);
  await vi.waitFor(() => expect(top()).toBe(-120));

  const output = document.createElement('div');
  output.style.height = '300px';
  act(() => row.prepend(output));
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  await vi.waitFor(() => expect(top()).toBe(-120));
});

test('the typing keys of the chat view are a row of the key map: a key that the row does not hold stays in the chat view', async () => {
  const rows = keyMap.map((row) => (row.action === 'chat.toBox' ? { ...row, keys: ['Ctrl+V' as const] } : row));
  const scroll = renderChat(rowsOf(4), null, [], [], <PromptBox draft={{ parts: [], cursor: 0 }} onSend={() => {}} onSave={() => {}} />, rows);

  scroll.focus();
  await userEvent.keyboard('h');
  expect(document.activeElement).toBe(scroll);
  await userEvent.keyboard('{Control>}v{/Control}');
  expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Prompt' }));
});

test('typing in the chat view goes to the Prompt box, Ctrl+V pastes into it, and PageUp and PageDown in the box scroll the chat view', async () => {
  await page.viewport(1280, 800);
  const scroll = renderChat(rowsOf(40), null, [], [], <PromptBox draft={{ parts: [], cursor: 0 }} onSend={() => {}} onSave={() => {}} />);
  const box = screen.getByRole('textbox', { name: 'Prompt' });

  scroll.focus();
  await userEvent.keyboard('h');
  expect(document.activeElement).toBe(box);
  await userEvent.keyboard('i');
  expect(box.textContent).toBe('hi');

  scroll.focus();
  await userEvent.keyboard('{Control>}v{/Control}');
  expect(document.activeElement).toBe(box);

  box.focus();
  await vi.waitFor(() => expect(scroll.querySelectorAll('[data-row]').length).toBeGreaterThanOrEqual(80));
  const end = scroll.scrollTop;
  await userEvent.keyboard('{PageUp}');
  await vi.waitFor(() => expect(scroll.scrollTop).toBeLessThan(end - 300));
  await userEvent.keyboard('{PageDown}');
  await vi.waitFor(() => expect(scroll.scrollTop).toBe(end));
});

test('the Activity line above the Prompt box keeps the chat view at the end when it shows and hides, and it does not move the rows while you read above the end', async () => {
  await page.viewport(1280, 800);
  let listener: ((update: ChatUpdate) => void) | undefined;
  const link = { output: async () => null, jump: () => {}, view: () => {}, scroll: () => {}, watch: (_sessionId: string, next: (update: ChatUpdate) => void) => ((listener = next), { stop: () => {}, load: () => {}, find: async () => [], jump: () => {} }) };
  render(
    <div style={{ display: 'flex', height: '600px', width: '900px' }}>
      <ChatView link={link} sessionId="s1" footer={<div data-testid="prompt-box" style={{ height: '80px' }} />} phrases={['Baking']} />
    </div>,
  );
  const rows = rowsOf(12);
  const send = (live: ChatUpdate['live']): void => act(() => listener?.({ header, rows, order: rows.map((row) => row.id), live, focus: null, view: 'normal', width: 'text' }));
  const live = { startedAt: Date.now(), outputTokens: 10, now: null, reply: '', toolSeconds: null, waiting: null, activity: { text: 'Run the made-up checks', since: Date.now() } };
  send(null);
  const scroll = screen.getByTestId('chat-scroll');
  expect(fromEnd(scroll)).toBeLessThan(2);

  send(live);
  const line = await vi.waitFor(() => screen.getByTestId('activity-line'));
  expect(line.getBoundingClientRect().bottom).toBeLessThanOrEqual(screen.getByTestId('prompt-box').getBoundingClientRect().top);
  await vi.waitFor(() => expect(fromEnd(scroll)).toBeLessThan(2));
  send(null);
  expect(screen.queryByTestId('activity-line')).toBeNull();
  await vi.waitFor(() => expect(fromEnd(scroll)).toBeLessThan(2));

  await scrollTo(scroll, 700);
  const row = scroll.querySelector<HTMLElement>('[data-row="p8"]');
  const top = row?.getBoundingClientRect().top;
  send(live);
  await vi.waitFor(() => screen.getByTestId('activity-line'));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(row?.getBoundingClientRect().top).toBe(top);
});

test('a Keep warm row after the running Turn adds no second starting Turn, and the running Turn keeps its live reply', async () => {
  await page.viewport(1280, 800);
  let listener: ((update: ChatUpdate) => void) | undefined;
  const link = { output: async () => null, jump: () => {}, view: () => {}, scroll: () => {}, watch: (_sessionId: string, next: (update: ChatUpdate) => void) => ((listener = next), { stop: () => {}, load: () => {}, find: async () => [], jump: () => {} }) };
  render(
    <div style={{ display: 'flex', height: '600px', width: '900px' }}>
      <ChatView link={link} sessionId="s1" footer={<div data-testid="prompt-box" style={{ height: '80px' }} />} />
    </div>,
  );
  const [prompt, turn] = rowsOf(1) as [ChatRow, ChatRow & { kind: 'turn' }];
  const rows: ChatRow[] = [prompt, { ...turn, reply: '', end: null }, { kind: 'warm-switch', id: 'warm-switch-1', at: Date.now(), on: true, until: Date.now() + 3_600_000, minutes: 55, cause: 'you' }];
  const live = { startedAt: Date.now(), outputTokens: 10, now: null, reply: 'The made-up streamed reply.', toolSeconds: null, waiting: null, activity: null };
  act(() => listener?.({ header, rows, order: rows.map((row) => row.id), live, focus: null, view: 'verbose', width: 'text' }));
  await vi.waitFor(() => screen.getByText('The made-up streamed reply.'));
  expect(screen.getAllByTestId('turn')).toHaveLength(1);
  expect(screen.getByTestId('warm-switch-row')).toBeTruthy();
});

test('a side question row after the running Turn adds no second starting Turn, sits inside the Turn, and the Turn keeps its live reply', async () => {
  await page.viewport(1280, 800);
  let listener: ((update: ChatUpdate) => void) | undefined;
  const link = { output: async () => null, jump: () => {}, view: () => {}, scroll: () => {}, watch: (_sessionId: string, next: (update: ChatUpdate) => void) => ((listener = next), { stop: () => {}, load: () => {}, find: async () => [], jump: () => {} }) };
  render(
    <div style={{ display: 'flex', height: '600px', width: '900px' }}>
      <ChatView link={link} sessionId="s1" footer={<div data-testid="prompt-box" style={{ height: '80px' }} />} />
    </div>,
  );
  const [prompt, turn] = rowsOf(1) as [ChatRow, ChatRow & { kind: 'turn' }];
  const rows: ChatRow[] = [prompt, { ...turn, reply: '', end: null }, { kind: 'side-question', id: 'side-question-running', question: 'Which file?', answer: null, error: null, running: true, at: Date.now(), model: null, effort: null, turn: turn.id }];
  const live = { startedAt: Date.now(), outputTokens: 10, now: null, reply: 'The made-up streamed reply.', toolSeconds: null, waiting: null, activity: null };
  act(() => listener?.({ header, rows, order: rows.map((row) => row.id), live, focus: null, view: 'normal', width: 'text' }));
  await vi.waitFor(() => screen.getByText('The made-up streamed reply.'));
  expect(screen.getAllByTestId('turn')).toHaveLength(1);
  expect(screen.getByTestId('side-question').closest('[data-testid="turn"]')).not.toBeNull();
});

test('in the Normal view, a notice that comes while a Turn runs with no reply sits inside that Turn, also when a hidden Keep warm row comes after the Turn', async () => {
  await page.viewport(1280, 800);
  let listener: ((update: ChatUpdate) => void) | undefined;
  const link = { output: async () => null, jump: () => {}, view: () => {}, scroll: () => {}, watch: (_sessionId: string, next: (update: ChatUpdate) => void) => ((listener = next), { stop: () => {}, load: () => {}, find: async () => [], jump: () => {} }) };
  const [prompt, turn] = rowsOf(1) as [ChatRow, ChatRow & { kind: 'turn' }];
  const rows: ChatRow[] = [prompt, { ...turn, reply: '', end: null }, { kind: 'warm-switch', id: 'warm-switch-2', at: Date.now(), on: true, until: Date.now() + 3_600_000, minutes: 55, cause: 'you' }];
  const live = { startedAt: Date.now(), outputTokens: 10, now: null, reply: '', toolSeconds: null, waiting: null, activity: null };
  const view = (notices: { id: number; text: string; warm?: true }[]) => (
    <div style={{ display: 'flex', height: '600px', width: '900px' }}>
      <ChatView link={link} sessionId="s1" footer={<div data-testid="prompt-box" style={{ height: '80px' }} />} notices={notices} />
    </div>
  );
  const { rerender } = render(view([]));
  act(() => listener?.({ header, rows, order: rows.map((row) => row.id), live, focus: null, view: 'normal', width: 'text' }));
  await vi.waitFor(() => screen.getByTestId('turn'));
  rerender(view([{ id: 7_001, text: 'Keep warm is on until 12:00.', warm: true }]));
  const notice = await vi.waitFor(() => screen.getByTestId('local-notice'));
  expect(notice.closest('[data-testid="turn"]')).not.toBeNull();
});

test('a scroll right before the chat view closes, as at a quick switch to another Session, still saves the place', async () => {
  await page.viewport(1280, 800);
  const saved: Array<[string | null, number]> = [];
  const scroll = renderChat(rowsOf(12), null, [], saved);
  await new Promise((resolve) => setTimeout(resolve, 500));
  saved.length = 0;
  scroll.scrollTop = 600;
  fireEvent.scroll(scroll);
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 600));
  expect(saved.at(-1)?.[0]).toMatch(/^(p|turn-p)\d+$/);
});

test('a scroll up that comes in the same frame as a streamed update stays, so the reply does not pull the view back to the end', async () => {
  await page.viewport(1280, 800);
  let listener: ((update: ChatUpdate) => void) | undefined;
  const link = { output: async () => null, jump: () => {}, view: () => {}, scroll: () => {}, watch: (_sessionId: string, next: (update: ChatUpdate) => void) => ((listener = next), { stop: () => {}, load: () => {}, find: async () => [], jump: () => {} }) };
  render(
    <div style={{ display: 'flex', height: '600px', width: '900px' }}>
      <ChatView link={link} sessionId="s1" footer={<div data-testid="prompt-box" style={{ height: '80px' }} />} />
    </div>,
  );
  const rows = rowsOf(12);
  const send = (reply: string): void => act(() => listener?.({ header, rows, order: rows.map((row) => row.id), live: { startedAt: Date.now(), outputTokens: 10, now: null, reply, toolSeconds: null, waiting: null, activity: null }, focus: null, view: 'normal', width: 'text' }));
  send('The first words');
  const scroll = screen.getByTestId('chat-scroll');
  await vi.waitFor(() => expect(fromEnd(scroll)).toBeLessThan(2));
  await new Promise((resolve) => setTimeout(resolve, 100));

  scroll.dispatchEvent(new WheelEvent('wheel', { deltaY: -300, bubbles: true }));
  scroll.scrollTop -= 300;
  send('The first words and more words of the streamed reply.\n\nA new paragraph.');
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(fromEnd(scroll)).toBeGreaterThan(250);
  send('The first words and more words of the streamed reply.\n\nA new paragraph.\n\nOne more paragraph.');
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(fromEnd(scroll)).toBeGreaterThan(250);
});

test('rows above the view and in the view that get shorter in the same frame as new rows keep the chat view at the end, with no scroll input', async () => {
  await page.viewport(1280, 800);
  const scroll = renderChatWith(rowsOf(12));
  await vi.waitFor(() => expect(fromEnd(scroll.element)).toBeLessThan(2));
  await new Promise((resolve) => setTimeout(resolve, 100));
  const shorter = (rows: ChatRow[], ids: string[]): ChatRow[] => rows.map((row) => (row.kind === 'turn' && ids.includes(row.id) ? { ...row, reply: 'Short.' } : row));
  const next = [...shorter(rowsOf(12), ['turn-p8', 'turn-p9', 'turn-p11']), ...rowsOf(13).slice(-2)];
  scroll.send(next);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(fromEnd(scroll.element)).toBeLessThan(2);
  scroll.send([...next, ...rowsOf(14).slice(-2)]);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(fromEnd(scroll.element)).toBeLessThan(2);
});

function renderChatWith(rows: ChatRow[]): { element: HTMLElement; send(rows: ChatRow[]): void } {
  let listener: ((update: ChatUpdate) => void) | undefined;
  const link = { output: async () => null, jump: () => {}, view: () => {}, scroll: () => {}, watch: (_sessionId: string, next: (update: ChatUpdate) => void) => ((listener = next), { stop: () => {}, load: () => {}, find: async () => [], jump: () => {} }) };
  render(
    <div style={{ display: 'flex', height: '600px', width: '900px' }}>
      <ChatView link={link} sessionId="s1" footer={<div data-testid="prompt-box" style={{ height: '80px' }} />} />
    </div>,
  );
  const send = (shown: ChatRow[]): void => act(() => listener?.({ header, rows: shown, order: shown.map((row) => row.id), live: null, focus: null, view: 'normal', width: 'text' }));
  send(rows);
  return { element: screen.getByTestId('chat-scroll'), send };
}

test('Show on the open question line marks the question for a moment and then the mark goes away, and a second Show marks it again', async () => {
  await page.viewport(1280, 800);
  const rows = rowsOf(12).map((row) => (row.kind === 'turn' && row.id === 'turn-p5' ? { ...row, reply: 'The loader is ready. Should I delete the old one?' } : row));
  let listener: ((update: ChatUpdate) => void) | undefined;
  const send = (focus: ChatUpdate['focus']): void => act(() => listener?.({ header, rows, order: rows.map((row) => row.id), live: null, focus, view: 'normal', width: 'text', asked: { target: 'reply:turn-p5', lines: ['The loader is ready. Should I delete the old one?'] } }));
  const jump = (): void => send({ id: 0, row: 'turn-p5', offset: null, open: false, mark: 'reply-turn-p5' });
  const link = { output: async () => null, view: () => {}, scroll: () => {}, watch: (_sessionId: string, next: (update: ChatUpdate) => void) => ((listener = next), { stop: () => {}, load: () => {}, find: async () => [], jump }) };
  render(
    <div style={{ display: 'flex', height: '600px', width: '900px' }}>
      <ChatView link={link} sessionId="s1" footer={<div data-testid="prompt-box" style={{ height: '80px' }} />} />
    </div>,
  );
  send(null);
  const line = within(await vi.waitFor(() => screen.getByTestId('open-question')));
  expect(line.getByText('Should I delete the old one?')).toBeTruthy();

  for (const _ of [1, 2]) {
    fireEvent.click(line.getByRole('button', { name: 'Show' }));
    const mark = await vi.waitFor(() => screen.getByTestId('ask-mark'));
    const text = screen.getByText('The loader is ready. Should I delete the old one?').getBoundingClientRect();
    await vi.waitFor(() => expect(Math.abs((mark.querySelector('path')?.getBoundingClientRect().top ?? 0) - text.top)).toBeLessThan(8));
    await vi.waitFor(() => expect(screen.queryByTestId('ask-mark')).toBeNull(), { timeout: 5000 });
  }
});
