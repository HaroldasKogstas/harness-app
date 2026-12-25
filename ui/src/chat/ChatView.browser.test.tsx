import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import type { CSSProperties, ReactNode } from 'react';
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

function renderChat(rows: ChatRow[], focus: ChatUpdate['focus'] = null, loads: number[] = [], saved: Array<[string | null, number]> = [], footer: ReactNode = <div data-testid="prompt-box" style={{ height: '80px' }} />, keyRows: readonly KeyRow[] = keyMap, cover: CSSProperties = {}): HTMLElement {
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
      <div style={{ display: 'flex', height: '600px', width: '900px', ...cover }}>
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

test('a switch to a Session whose rows are not here yet shows the old rows for a moment on the desktop, and never on the phone, where the new title stands over them', async () => {
  const rows = rowsOf(3);
  const link = {
    output: async () => null,
    jump: () => {},
    view: () => {},
    scroll: () => {},
    watch(sessionId: string, listener: (update: ChatUpdate) => void) {
      if (sessionId === 's1') queueMicrotask(() => act(() => listener({ header, rows, order: rows.map((row) => row.id), live: null, focus: null, view: 'normal', width: 'text' })));
      return { stop: () => {}, load: () => {}, find: async () => [], jump: () => {} };
    },
  };
  const chat = (sessionId: string) => (
    <div style={{ display: 'flex', height: '600px' }}>
      <ChatView key={sessionId} link={link} sessionId={sessionId} />
    </div>
  );
  const heldAt = async (width: number): Promise<boolean> => {
    await page.viewport(width, 800);
    const { rerender, unmount } = render(chat('s1'));
    await vi.waitFor(() => expect(screen.getByText('Question 2')).not.toBeNull());
    rerender(chat('s2'));
    const held = screen.queryByTestId('held-chat') !== null;
    unmount();
    return held;
  };
  expect(await heldAt(1280)).toBe(true);
  expect(await heldAt(412)).toBe(false);
});

test('a Prompt that goes into the Queue while you read above the end brings the end of the chat into view, and a chat that opens later keeps its place', async () => {
  await page.viewport(1280, 800);
  const rows = rowsOf(12);
  const chat = (queued: string | null) => (
    <div style={{ display: 'flex', height: '600px', width: '900px' }}>
      <ChatView
        link={{
          output: async () => null,
          view: () => {},
          scroll: () => {},
          watch(_sessionId: string, next: (update: ChatUpdate) => void) {
            next({ header, rows, order: rows.map((row) => row.id), live: null, focus: null, view: 'normal', width: 'text' });
            return { stop: () => {}, load: () => {}, find: async () => [], jump: () => {} };
          },
        }}
        sessionId="s1"
        footer={<div data-testid="prompt-box" style={{ height: '80px' }} />}
        queued={queued}
      />
    </div>
  );
  const { rerender } = render(chat('q1'));
  const scroll = screen.getByTestId('chat-scroll');
  await scrollTo(scroll, 700);
  rerender(chat('q1'));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(fromEnd(scroll)).toBeGreaterThan(600);
  rerender(chat('q2'));
  await vi.waitFor(() => expect(fromEnd(scroll)).toBeLessThan(2));
});

test('the answer to a command that you type while you read above the end brings the end of the chat into view, and another notice does not', async () => {
  await page.viewport(1280, 800);
  const rows = rowsOf(12);
  const chat = (notices: { id: number; text: string; answers?: true }[]) => (
    <div style={{ display: 'flex', height: '600px', width: '900px' }}>
      <ChatView
        link={{
          output: async () => null,
          view: () => {},
          scroll: () => {},
          watch(_sessionId: string, next: (update: ChatUpdate) => void) {
            next({ header, rows, order: rows.map((row) => row.id), live: null, focus: null, view: 'normal', width: 'text' });
            return { stop: () => {}, load: () => {}, find: async () => [], jump: () => {} };
          },
        }}
        sessionId="s1"
        footer={<div data-testid="prompt-box" style={{ height: '80px' }} />}
        notices={notices}
      />
    </div>
  );
  const early = { id: 1, text: 'Keep going is on.', answers: true as const };
  const { rerender } = render(chat([early]));
  const scroll = screen.getByTestId('chat-scroll');
  await scrollTo(scroll, 700);
  rerender(chat([early, { id: 2, text: 'travel-laptop went away.' }]));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(fromEnd(scroll)).toBeGreaterThan(600);
  rerender(chat([early, { id: 2, text: 'travel-laptop went away.' }, { id: 3, text: 'Keep going is off.', answers: true }]));
  await vi.waitFor(() => expect(fromEnd(scroll)).toBeLessThan(2));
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
  await vi.waitFor(() => expect(saved.at(-1)?.[0]).toBe('p0'), { timeout: 3000 });
});

test.each([{ contentVisibility: 'hidden' }, { display: 'none' }] as const)('a chat that loads while something else covers it (%o) opens at its kept place when it shows, and the kept place stays', async (cover) => {
  await page.viewport(1280, 800);
  const saved: Array<[string | null, number]> = [];
  const scroll = renderChat(rowsOf(12), { id: 0, row: 'p5', offset: 30, open: false }, [], saved, undefined, undefined, cover);
  await new Promise((resolve) => setTimeout(resolve, 700));

  Object.assign((screen.getByTestId('chat-view').parentElement as HTMLElement).style, { contentVisibility: 'visible', display: 'flex' });

  await vi.waitFor(() => expect(Math.round((scroll.querySelector('[data-row="p5"]')?.getBoundingClientRect().top ?? 0) - scroll.getBoundingClientRect().top)).toBe(-30));
  await new Promise((resolve) => setTimeout(resolve, 600));
  expect(saved.filter(([row]) => row !== 'p5')).toEqual([]);
});

test.each([0, 24])('older messages that come while you stand %i px below the top of the loaded part leave the text in its place, and the next part waits until you scroll up again', async (at) => {
  await page.viewport(1280, 800);
  let listener: ((update: ChatUpdate) => void) | undefined;
  const loads: number[] = [];
  const link = { output: async () => null, view: () => {}, scroll: () => {}, watch: (_sessionId: string, next: (update: ChatUpdate) => void) => ((listener = next), { stop: () => {}, load: (part: number) => loads.push(part), find: async () => [], jump: () => {} }) };
  render(
    <div style={{ display: 'flex', height: '600px', width: '900px' }}>
      <ChatView link={link} sessionId="s1" footer={<div data-testid="prompt-box" style={{ height: '80px' }} />} />
    </div>,
  );
  const all = rowsOf(36);
  const gap = (part: number): ChatRow => ({ kind: 'gap', id: 'gap-above', part, text: '12 Turns · not loaded yet · loads as you scroll' });
  const send = (rows: ChatRow[]): void => act(() => listener?.({ header, rows, order: rows.map((row) => row.id), live: null, focus: null, view: 'normal', width: 'text' }));
  send([gap(1), ...all.slice(48)]);
  const scroll = screen.getByTestId('chat-scroll');
  await vi.waitFor(() => expect(scroll.querySelectorAll('[data-row]')).toHaveLength(25));
  scroll.scrollTop = at;
  fireEvent.scroll(scroll);
  await vi.waitFor(() => expect(loads).toEqual([1]));
  const place = (): number => (scroll.querySelector('[data-row="p24"]')?.getBoundingClientRect().top ?? Number.NaN) - scroll.getBoundingClientRect().top;
  const before = place();

  send([gap(0), ...all.slice(24)]);

  expect(Math.abs(place() - before)).toBeLessThan(1);
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(Math.abs(place() - before)).toBeLessThan(1);
  expect(loads).toEqual([1]);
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

test.each([0, 150])('a jump to a tool call opens the Work of its Turn and shows that call below the Work line that stays at the top, not the top of the Turn, also when the first frame comes %i ms late', async (ms) => {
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
    const head = scroll.querySelector<HTMLElement>('[data-row="turn-p2"] .work-head');
    expect(Math.round((head?.getBoundingClientRect().top ?? 0) - scroll.getBoundingClientRect().top)).toBe(0);
    expect(Math.round((call?.getBoundingClientRect().top ?? 0) - (head?.getBoundingClientRect().bottom ?? 0))).toBe(16);
  });
});

test('a Work line that you fold while it stays at the top of the chat view keeps its place, and its reply comes below it', async () => {
  await page.viewport(1280, 800);
  const rows = rowsOf(12);
  const tools = Array.from({ length: 60 }, (_, index) => ({ kind: 'tool' as const, id: `toolu_${index}`, name: 'Read', label: 'Read', argument: `made-up-${index}.ts`, result: null, error: false, errorText: null, quiet: false, subagent: null, details: null, time: null, outputFile: null, tail: null }));
  const turn = rows.findIndex((row) => row.id === 'turn-p5');
  rows[turn] = { ...(rows[turn] as Extract<ChatRow, { kind: 'turn' }>), work: tools, counts: { tools: 60, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 } };
  const scroll = renderChat(rows, { id: 1, row: 'turn-p5', offset: null, open: true, folds: ['toolu_45'], mark: 'toolu_45' });
  const head = scroll.querySelector<HTMLElement>('[data-row="turn-p5"] .work-head') as HTMLElement;
  const top = (): number => Math.round(head.getBoundingClientRect().top - scroll.getBoundingClientRect().top);
  await vi.waitFor(() => expect(scroll.querySelectorAll('[data-testid="tool-call"]')).toHaveLength(60));
  await vi.waitFor(() => expect(top()).toBe(0));

  fireEvent.click(within(head).getByRole('button'));
  await vi.waitFor(() => expect(scroll.querySelectorAll('[data-testid="tool-call"]')).toHaveLength(0));
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(top()).toBe(0);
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
  const pasted = box.textContent;

  const select = (): void => {
    scroll.focus();
    document.getSelection()?.selectAllChildren(scroll.querySelector('[data-row]') as Element);
  };
  select();
  await userEvent.keyboard('!');
  expect([document.activeElement, box.textContent]).toEqual([box, `${pasted}!`]);
  select();
  await userEvent.keyboard('{Control>}v{/Control}');
  expect(document.activeElement).toBe(box);

  box.focus();
  await vi.waitFor(() => expect(scroll.querySelectorAll('[data-row]').length).toBeGreaterThanOrEqual(80));
  const end = scroll.scrollTop;
  await userEvent.keyboard('{PageUp}');
  await vi.waitFor(() => expect(scroll.scrollTop).toBeLessThan(end - 300));
  await userEvent.keyboard('{PageDown}');
  await vi.waitFor(() => expect(scroll.scrollTop).toBe(end));

  await userEvent.keyboard('{Control>}{Home}{/Control}');
  expect(scroll.scrollTop).toBe(end);
  await userEvent.clear(box);
  await userEvent.keyboard('{Control>}{Home}{/Control}');
  await vi.waitFor(() => expect(scroll.scrollTop).toBe(0));
  await userEvent.keyboard('{Control>}{End}{/Control}');
  await vi.waitFor(() => expect(fromEnd(scroll)).toBeLessThan(2));
});

test('the wheel over the Prompt box or a card below the chat scrolls the chat, but not over a part that scrolls its own text, and not with Ctrl', async () => {
  await page.viewport(1280, 800);
  const scroll = renderChat(rowsOf(12), null, [], [], (
    <div>
      <div data-testid="plain" style={{ height: '40px' }} />
      <div data-testid="long" style={{ height: '40px', overflowY: 'auto' }}>
        <div data-testid="text" style={{ height: '400px' }} />
      </div>
    </div>
  ));
  await vi.waitFor(() => expect(fromEnd(scroll)).toBeLessThan(2));

  fireEvent.wheel(screen.getByTestId('text'), { deltaY: -120 });
  fireEvent.wheel(screen.getByTestId('plain'), { deltaY: -120, ctrlKey: true });
  expect(fromEnd(scroll)).toBeLessThan(2);
  fireEvent.wheel(screen.getByTestId('plain'), { deltaY: -120 });
  await vi.waitFor(() => expect(Math.abs(fromEnd(scroll) - 120)).toBeLessThan(2));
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

test('a window that grows and shrinks again before the scroll event of the first step comes, as when a phone unfolds with its keyboard open, keeps the end of the chat, also when a row got shorter in the same moment', async () => {
  await page.viewport(1280, 1200);
  const scroll = renderChat(rowsOf(40));
  await vi.waitFor(() => expect(fromEnd(scroll)).toBeLessThan(2));
  await new Promise((resolve) => setTimeout(resolve, 100));
  const frame = document.querySelector<HTMLElement>('[style*="600px"]') as HTMLElement;
  const holdBack = (event: Event): void => void (event.isTrusted && event.stopImmediatePropagation());
  window.addEventListener('scroll', holdBack, true);
  onTestFinished(() => window.removeEventListener('scroll', holdBack, true));
  scroll.style.overflowAnchor = 'none';

  frame.style.height = '1000px';
  await new Promise((resolve) => setTimeout(resolve, 100));
  frame.style.height = '700px';
  scroll.dispatchEvent(new Event('scroll'));
  await new Promise((resolve) => setTimeout(resolve, 100));

  expect(fromEnd(scroll)).toBeLessThan(2);

  frame.style.height = '500px';
  scroll.scrollTop -= 11;
  scroll.dispatchEvent(new Event('scroll'));
  await new Promise((resolve) => setTimeout(resolve, 100));

  expect(fromEnd(scroll)).toBeLessThan(2);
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

test('the chat stands still while you hold the mouse button on it or select a text in it, also while a reply streams, and follows the reply again after a click', async () => {
  await page.viewport(1280, 800);
  let listener: ((update: ChatUpdate) => void) | undefined;
  const link = { output: async () => null, jump: () => {}, view: () => {}, scroll: () => {}, watch: (_sessionId: string, next: (update: ChatUpdate) => void) => ((listener = next), { stop: () => {}, load: () => {}, find: async () => [], jump: () => {} }) };
  render(
    <div style={{ display: 'flex', height: '600px', width: '900px' }}>
      <ChatView link={link} sessionId="s1" footer={<div data-testid="prompt-box" style={{ height: '80px' }} />} />
    </div>,
  );
  const rows: ChatRow[] = [...rowsOf(12), { kind: 'prompt', id: 'p12', text: 'One more', time: null, pastes: [] }];
  let reply = 'The first words.';
  const grow = async (): Promise<void> => {
    reply += '\n\nOne more paragraph.';
    act(() => listener?.({ header, rows, order: rows.map((row) => row.id), live: { startedAt: Date.now(), outputTokens: 10, now: null, reply, toolSeconds: null, waiting: null, activity: null }, focus: null, view: 'normal', width: 'text' }));
    await new Promise((resolve) => setTimeout(resolve, 60));
  };
  await grow();
  const scroll = screen.getByTestId('chat-scroll');
  expect(fromEnd(scroll)).toBeLessThan(2);
  const text = screen.getByText('The first words.');
  const press = (type: string): boolean => text.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'mouse' }));

  press('pointerdown');
  await grow();
  await grow();
  expect(fromEnd(scroll)).toBeGreaterThan(40);
  document.getSelection()?.selectAllChildren(text);
  await new Promise((resolve) => setTimeout(resolve, 20));
  press('pointerup');
  await grow();
  expect(fromEnd(scroll)).toBeGreaterThan(80);
  document.getSelection()?.removeAllRanges();
  await vi.waitFor(() => expect(fromEnd(scroll)).toBeLessThan(2));
  await grow();
  expect(fromEnd(scroll)).toBeLessThan(2);
});

test('a selection with the mouse that ends over the Prompt box or the header stops at the last text in view, and one that ends in the chat stays as it is', async () => {
  await page.viewport(1280, 800);
  const scroll = renderChat(rowsOf(30), null, [], [], <p data-testid="prompt-box" style={{ height: '80px' }}>Opus</p>);
  await vi.waitFor(() => expect(scroll.scrollHeight).toBeGreaterThan(3000));
  scroll.scrollTop = 2000;
  await new Promise((resolve) => setTimeout(resolve, 100));
  const box = scroll.getBoundingClientRect();
  const from = document.caretRangeFromPoint(box.left + 60, box.top + 200) as Range;
  const drag = (to: Node, clientY: number): string => {
    const selection = document.getSelection() as Selection;
    from.startContainer.parentElement?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
    selection.setBaseAndExtent(from.startContainer, from.startOffset, to, 0);
    dispatchEvent(new PointerEvent('pointerup', { pointerType: 'mouse', clientX: box.left + 60, clientY }));
    return selection.toString();
  };
  const answers = (text: string): number[] => [...new Set([...text.matchAll(/answer (\d+)/g)].map((match) => Number(match[1])))];

  const down = drag(screen.getByText('Opus'), box.bottom + 50);
  const up = drag(screen.getByTestId('chat-header'), box.top - 20);
  expect(down).not.toContain('Opus');
  expect([answers(down).length, answers(up).length]).toEqual([expect.toSatisfy((count: number) => count > 0 && count < 4), expect.toSatisfy((count: number) => count > 0 && count < 4)]);
  expect(Math.min(...answers(down))).toBeGreaterThanOrEqual(Math.max(...answers(up)));

  const last = [...scroll.querySelectorAll('[data-row]')].at(-1) as Element;
  expect(answers(drag(last, box.bottom + 50)).at(-1)).toBeGreaterThan(20);
});

test('a text that you select in the part of a reply that grows stays selected when more words come, and in a code block also when the reply ends and the code gets its colors', async () => {
  await page.viewport(1280, 800);
  let listener: ((update: ChatUpdate) => void) | undefined;
  const link = { output: async () => null, jump: () => {}, view: () => {}, scroll: () => {}, watch: (_sessionId: string, next: (update: ChatUpdate) => void) => ((listener = next), { stop: () => {}, load: () => {}, find: async () => [], jump: () => {} }) };
  render(
    <div style={{ display: 'flex', height: '600px', width: '900px' }}>
      <ChatView link={link} sessionId="s1" footer={<div data-testid="prompt-box" style={{ height: '80px' }} />} />
    </div>,
  );
  const prompt: ChatRow = { kind: 'prompt', id: 'p1', text: 'Fix the build', time: null, pastes: [] };
  const send = (rows: ChatRow[], reply: string | null): void =>
    act(() => listener?.({ header, rows, order: rows.map((row) => row.id), live: reply === null ? null : { startedAt: 0, outputTokens: 10, now: null, reply, toolSeconds: null, waiting: null, activity: null }, focus: null, view: 'normal', width: 'text' }));
  const select = (words: string): void => {
    const texts = document.createTreeWalker(screen.getByTestId('reply'), NodeFilter.SHOW_TEXT);
    while (texts.nextNode()?.nodeValue?.includes(words) !== true);
    const at = texts.currentNode.nodeValue?.indexOf(words) ?? 0;
    document.getSelection()?.setBaseAndExtent(texts.currentNode, at, texts.currentNode, at + words.length);
  };
  const selected = (): string => String(document.getSelection());

  send([prompt], 'The build stops at the clock');
  select('stops at');
  send([prompt], 'The build stops at the clock, because the file');
  expect(selected()).toBe('stops at');
  send([prompt], 'The build stops at the clock, because the file is gone.\n\n```ts\nconst first = 1;\nconst second');
  expect(selected()).toBe('stops at');
  document.getSelection()?.setBaseAndExtent(screen.getByTestId('reply'), 0, screen.getByText(/The build stops/).firstChild as Text, 9);
  send([prompt], 'The build stops at the clock, because the file is gone.\n\n```ts\nconst first = 1;\nconst second = 2;');
  expect(selected()).toBe('The build');

  select('const first = 1;');
  const reply = 'The build stops at the clock, because the file is gone.\n\n```ts\nconst first = 1;\nconst second = 2;\n```\n\nDone.';
  send([prompt], reply);
  expect(selected()).toBe('const first = 1;');
  send([prompt, { kind: 'turn', id: 'turn-p1', work: [], counts: { tools: 0, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 }, reply, end: 'reply', ms: 1000, model: 'claude-opus-5-6', finished: null, outputTokens: 10, started: null }], null);
  expect(screen.getByTestId('reply').querySelector('.hljs-keyword')).not.toBeNull();
  expect(selected()).toBe('const first = 1;');
  document.getSelection()?.removeAllRanges();
});

test('while a Turn runs, a short text in the place of a longer one does not move the rows above it, and the room goes away when the Turn ends', async () => {
  await page.viewport(1280, 800);
  let listener: ((update: ChatUpdate) => void) | undefined;
  const link = { output: async () => null, jump: () => {}, view: () => {}, scroll: () => {}, watch: (_sessionId: string, next: (update: ChatUpdate) => void) => ((listener = next), { stop: () => {}, load: () => {}, find: async () => [], jump: () => {} }) };
  render(
    <div style={{ display: 'flex', height: '600px', width: '900px' }}>
      <ChatView link={link} sessionId="s1" footer={<div data-testid="prompt-box" style={{ height: '80px' }} />} />
    </div>,
  );
  const past = rowsOf(6);
  const running = { kind: 'turn', id: 'turn-p9', work: [{ kind: 'note', id: 'n1', text: 'One.\n\nTwo.\n\nThree.\n\nFour.' }], counts: { tools: 0, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 }, reply: '', end: null, ms: null, model: null, finished: null, outputTokens: null, started: null } as const;
  const send = (turn: ChatRow, live: string | null): void =>
    act(() => listener?.({ header, rows: [...past, turn], order: [...past, turn].map((row) => row.id), live: live === null ? null : { startedAt: 0, outputTokens: 10, now: null, reply: live, toolSeconds: null, waiting: null, activity: null }, focus: null, view: 'normal', width: 'text' }));
  send({ ...running, work: [...running.work] }, '');
  const scroll = screen.getByTestId('chat-scroll');
  await vi.waitFor(() => expect(fromEnd(scroll)).toBeLessThan(2));
  await new Promise((resolve) => setTimeout(resolve, 100));
  const lines = screen.getAllByTestId('work-line');
  const top = (): number => lines.at(-1)?.getBoundingClientRect().top ?? 0;
  const before = top();
  const tall = screen.getAllByTestId('reply').at(-1)?.offsetHeight ?? 0;

  send({ ...running, work: [...running.work] }, 'Short.');
  await new Promise((resolve) => setTimeout(resolve, 100));
  const reply = screen.getAllByTestId('reply').at(-1) as HTMLElement;
  expect(reply.textContent).toBe('Short.');
  expect(tall - reply.offsetHeight).toBeGreaterThan(40);
  expect(Math.abs(top() - before)).toBeLessThan(1);

  send({ ...running, work: [...running.work], reply: 'Short.', end: 'reply' }, null);
  await vi.waitFor(() => expect(reply.parentElement?.offsetHeight).toBe(reply.offsetHeight));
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

test('Latest in a chat whose end is not loaded keeps the rows where they are, asks for the end one time, and shows it when it comes', async () => {
  await page.viewport(1280, 800);
  let listener: ((update: ChatUpdate) => void) | undefined;
  const loads: number[] = [];
  const jumps: string[] = [];
  const link = { output: async () => null, view: () => {}, scroll: () => {}, watch: (_sessionId: string, next: (update: ChatUpdate) => void) => ((listener = next), { stop: () => {}, load: (part: number) => loads.push(part), find: async () => [], jump: (target: string) => jumps.push(target) }) };
  render(
    <div style={{ display: 'flex', height: '600px', width: '900px' }}>
      <ChatView link={link} sessionId="s1" footer={<div data-testid="prompt-box" style={{ height: '80px' }} />} />
    </div>,
  );
  const all = rowsOf(24);
  const send = (rows: ChatRow[], focus: ChatUpdate['focus'] = null): void => act(() => listener?.({ header, rows, order: rows.map((row) => row.id), live: null, focus, view: 'normal', width: 'text' }));
  const early = [...all.slice(0, 24), { kind: 'gap', id: 'gap-below', part: 1, text: '12 Turns · not loaded yet · loads as you scroll' } satisfies ChatRow];
  send(early, { id: 1, row: 'p2', offset: 0, open: false });
  const scroll = screen.getByTestId('chat-scroll');
  await vi.waitFor(() => expect(scroll.querySelectorAll('[data-row]')).toHaveLength(25));
  const top = scroll.scrollTop;

  fireEvent.click(await vi.waitFor(() => screen.getByRole('button', { name: 'Latest' })));
  send(early.map((row) => (row.id === 'p0' ? { ...row, text: 'Question 0, again' } : row) as ChatRow));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(scroll.scrollTop).toBe(top);
  expect(loads).toEqual([]);
  expect(jumps).toEqual([':end']);

  send([{ kind: 'gap', id: 'gap-above', part: 0, text: '12 Turns · not loaded yet · loads as you scroll' }, ...all.slice(24)]);
  await vi.waitFor(() => expect(fromEnd(scroll)).toBeLessThan(2));
  await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Latest' })).toBeNull());
});

test('a jump to the end from another page moves a chat that stands higher, also when its end shows already', async () => {
  await page.viewport(1280, 800);
  let listener: ((update: ChatUpdate) => void) | undefined;
  let jumped: ((target: string) => void) | undefined;
  const link = { output: async () => null, jump: () => {}, view: () => {}, scroll: () => {}, watch: (_sessionId: string, next: (update: ChatUpdate) => void, onJump?: (target: string) => void) => ((listener = next), (jumped = onJump), { stop: () => {}, load: () => {}, find: async () => [], jump: () => {} }) };
  render(
    <div style={{ display: 'flex', height: '600px', width: '900px' }}>
      <ChatView link={link} sessionId="s1" footer={<div data-testid="prompt-box" style={{ height: '80px' }} />} />
    </div>,
  );
  const all = rowsOf(12);
  const send = (focus: ChatUpdate['focus'] = null): void => act(() => listener?.({ header, rows: all, order: all.map((row) => row.id), live: null, focus, view: 'normal', width: 'text' }));
  send({ id: 1, row: 'p2', offset: 0, open: false });
  const scroll = screen.getByTestId('chat-scroll');
  await vi.waitFor(() => expect(scroll.querySelectorAll('[data-row]')).toHaveLength(24));
  expect(fromEnd(scroll)).toBeGreaterThan(200);

  act(() => jumped?.(':end'));
  send();

  await vi.waitFor(() => expect(fromEnd(scroll)).toBeLessThan(2));
});

test('Home and End in a long Session ask for its first and its last part, and with these parts loaded they scroll there', async () => {
  await page.viewport(1280, 800);
  let listener: ((update: ChatUpdate) => void) | undefined;
  const jumps: string[] = [];
  const link = { output: async () => null, view: () => {}, scroll: () => {}, watch: (_sessionId: string, next: (update: ChatUpdate) => void) => ((listener = next), { stop: () => {}, load: () => {}, find: async () => [], jump: (target: string) => jumps.push(target) }) };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <div style={{ display: 'flex', height: '600px', width: '900px' }}>
        <ChatView link={link} sessionId="s1" footer={<div data-testid="prompt-box" style={{ height: '80px' }} />} />
      </div>
    </KeyMap>,
  );
  const send = (rows: ChatRow[], focus: ChatUpdate['focus'] = null): void => act(() => listener?.({ header, rows, order: rows.map((row) => row.id), live: null, focus, view: 'normal', width: 'text' }));
  const gap = (id: string, part: number): ChatRow => ({ kind: 'gap', id, part, text: '12 Turns · not loaded yet · loads as you scroll' });
  const all = rowsOf(12);
  send([gap('gap-above', 0), ...all, gap('gap-below', 2)], { id: 1, row: 'p4', offset: 0, open: false });
  const scroll = screen.getByTestId('chat-scroll');
  await vi.waitFor(() => expect(scroll.querySelectorAll('[data-row]')).toHaveLength(26));
  scroll.focus();
  await userEvent.keyboard('{Home}');
  await userEvent.keyboard('{End}');
  expect(jumps).toEqual([':start', ':end']);

  send(all);
  await vi.waitFor(() => expect(fromEnd(scroll)).toBeLessThan(2));
  await userEvent.keyboard('{Home}');
  await vi.waitFor(() => expect(scroll.scrollTop).toBe(0));
  await userEvent.keyboard('{Control>}{End}{/Control}');
  await vi.waitFor(() => expect(fromEnd(scroll)).toBeLessThan(2));
});

test('a click that opens a fold at the end of the chat leaves the clicked row in its place, and after it closes the chat follows its end again', async () => {
  await page.viewport(1280, 800);
  const rows = rowsOf(12);
  const last = rows.at(-1) as Extract<ChatRow, { kind: 'turn' }>;
  const tools = Array.from({ length: 30 }, (_, index) => ({ kind: 'tool' as const, id: `toolu_${index}`, name: 'Read', label: 'Read', argument: `made-up-${index}.ts`, result: null, error: false, errorText: null, quiet: false, subagent: null, details: null, time: null, outputFile: null, tail: null }));
  rows[rows.length - 1] = { ...last, work: tools, counts: { tools: 30, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 } };
  const { element, send } = renderChatWith(rows);
  await vi.waitFor(() => expect(fromEnd(element)).toBeLessThan(2));
  const turn = within(element.querySelector<HTMLElement>('[data-row="turn-p11"]') as HTMLElement);
  const head = turn.getByRole('button', { expanded: false });
  const top = head.getBoundingClientRect().top;

  fireEvent.click(head);
  send(rows.map((row) => (row.id === 'turn-p10' ? { ...row, reply: `${(row as typeof last).reply} ` } : row) as ChatRow));
  await vi.waitFor(() => expect(turn.getAllByTestId('tool-call')).toHaveLength(30));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(head.getBoundingClientRect().top).toBe(top);
  expect(fromEnd(element)).toBeGreaterThan(500);

  await new Promise((resolve) => setTimeout(resolve, 500));
  fireEvent.click(head);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(fromEnd(element)).toBeLessThan(2);
  send([...rows, ...rowsOf(13).slice(-2)]);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(fromEnd(element)).toBeLessThan(2);
});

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
