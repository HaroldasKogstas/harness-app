import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { keyMap } from '@harness/protocol/keys';
import type { ChatFocus, ChatRow, ChatUpdate, FindHit } from '@harness/protocol/chat';
import '../index.css';
import '../compact/chat.css';
import { createPhoneScreen, PhoneScreenPart } from '../compact/screen.tsx';
import { KeyMap } from '../keys.tsx';
import { ChatView } from './ChatView.tsx';
import { nearestHit } from './Find.tsx';

beforeEach(() => page.viewport(1280, 900));
afterEach(cleanup);

const header = { project: { path: 'C:\\work\\demo', name: 'demo', folderGone: false }, branch: 'main', origin: 'cli' as const, start: null, version: null };

const rows: ChatRow[] = [
  { kind: 'prompt', id: 'p0', text: 'Find the zebra', time: null, pastes: [] },
  {
    kind: 'turn',
    id: 'turn-p0',
    work: [{ kind: 'thinking', id: 't1', text: 'The zebra thinks.', ms: 1000 }],
    counts: { tools: 0, subagents: 0, thinking: 1, thinkingMs: 1000, errors: 0 },
    reply: 'A short reply.',
    end: 'reply',
    ms: 1000,
    model: null,
    finished: null,
    outputTokens: null,
    started: null,
  },
  { kind: 'command', id: 'c1', command: '/doctor', output: 'All checks pass.\nThe zebra is fine.', time: null },
];

const hits: FindHit[] = [
  { target: 'p0', row: 'p0', mark: 'p0', you: true },
  { target: 't1#0', row: 'turn-p0', mark: 't1' },
  { target: 'item:c1', row: 'c1', mark: 'c1' },
];

const focusOf: Record<string, Omit<ChatFocus, 'id'>> = {
  p0: { row: 'p0', offset: null, open: false, folds: [] },
  't1#0': { row: 'turn-p0', offset: null, open: true, folds: ['t1'] },
  'item:c1': { row: 'c1', offset: null, open: false, folds: ['c1'] },
};

function renderChat(found: FindHit[] | Promise<FindHit[]>, find?: { query: string; at?: string; id: number }, shown: ChatRow[] = rows, focuses: Record<string, Omit<ChatFocus, 'id'>> = focusOf, screen = createPhoneScreen()): { jumps: string[]; queries: string[]; open(find: { query: string; at?: string; id: number }): void; update(focus: ChatFocus | null): void } {
  const jumps: string[] = [];
  const queries: string[] = [];
  let listener: ((update: ChatUpdate) => void) | undefined;
  const update = (focus: ChatFocus | null): void => listener?.({ header, rows: shown, order: shown.map((row) => row.id), live: null, focus, view: 'normal', width: 'text' });
  const link = {
    output: async () => null,
    view: () => {},
    scroll: () => {},
    watch(_sessionId: string, next: (update: ChatUpdate) => void) {
      listener = next;
      return {
        stop: () => {},
        load: () => {},
        jump(target: string) {
          jumps.push(target);
          const focus = focuses[target];
          if (focus !== undefined) setTimeout(() => act(() => update({ id: jumps.length, ...focus })));
        },
        find: async (query: string) => {
          queries.push(query);
          return found;
        },
      };
    },
  };
  const view = (given: typeof find) => (
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PhoneScreenPart screen={screen}>
        <div style={{ display: 'flex', height: '600px', width: 'min(900px, 100vw)' }}>
          <ChatView link={link} sessionId="s1" find={given} />
        </div>
      </PhoneScreenPart>
    </KeyMap>
  );
  const { rerender } = render(view(find));
  act(() => update(null));
  return { jumps, queries, open: (next) => rerender(view(next)), update };
}

const current = (): string => [...(CSS.highlights.get('find-current') ?? [])].map((range) => range.toString()).join();

const currentIn = (selector: string): boolean => [...(CSS.highlights.get('find-current') ?? [])].some((range) => document.querySelector(selector)?.contains(range.startContainer) === true);

test('Ctrl+F opens the Find bar; the hits come from the search call, Enter and F3 step through them and open the folds that hold them, and Esc closes the bar', async () => {
  const { jumps, queries } = renderChat(hits);
  screen.getByTestId('chat-scroll').focus();

  await userEvent.keyboard('{Control>}f{/Control}');
  const field = await vi.waitFor(() => screen.getByRole('textbox', { name: 'Find in this Session' }));
  await vi.waitFor(() => expect(document.activeElement).toBe(field));
  await userEvent.fill(field, 'ZEBRA');

  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('1 of 3'));
  expect(queries.at(-1)).toBe('ZEBRA');
  expect(jumps).toEqual([]);
  await vi.waitFor(() => expect(currentIn('[data-row="p0"]')).toBe(true));
  expect(current()).toBe('zebra');
  expect(CSS.highlights.get('find-hit')?.size).toBe(1);

  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('2 of 3'));
  await vi.waitFor(() => expect(currentIn('[data-find="t1"]')).toBe(true));
  await vi.waitFor(() => expect(current()).toBe('zebra'));
  expect(screen.getByText('The zebra thinks.')).toBeTruthy();

  screen.getByTestId('chat-scroll').focus();
  await userEvent.keyboard('{F3}');
  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('3 of 3'));
  await vi.waitFor(() => expect(currentIn('[data-row="c1"]')).toBe(true));
  await vi.waitFor(() => expect(CSS.highlights.get('find-hit')?.size).toBe(3));

  field.focus();
  await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('2 of 3'));
  expect(jumps).toEqual(['t1#0', 'item:c1']);

  await userEvent.keyboard('{Escape}');
  await vi.waitFor(() => expect(screen.queryByTestId('find-bar')).toBeNull());
  expect(CSS.highlights.has('find-hit')).toBe(false);

  screen.getByTestId('chat-scroll').focus();
  await userEvent.keyboard('{Control>}f{/Control}');
  await vi.waitFor(() => expect(screen.getByTestId('find-bar')).toBeTruthy());
  screen.getByTestId('chat-scroll').focus();
  await userEvent.keyboard('{Escape}');
  await vi.waitFor(() => expect(screen.queryByTestId('find-bar')).toBeNull());
});

test('a step shows each hit: a hit in a note of the Work marks the word, and a hit in a tool input that no view shows marks the line of that tool call', async () => {
  const tool = { kind: 'tool' as const, id: 'toolu_z', name: 'Bash', label: 'Bash', argument: 'python bench.py', result: 'exit 0', error: false, errorText: null, quiet: false, subagent: null, details: null, time: null, outputFile: null, tail: null };
  const shown: ChatRow[] = [
    { kind: 'prompt', id: 'p0', text: 'Run it', time: null, pastes: [] },
    {
      kind: 'turn',
      id: 'turn-p0',
      work: [{ kind: 'note', id: 'n1', text: 'Now the zebra test.' }, tool],
      counts: { tools: 1, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 },
      reply: 'Done.',
      end: 'reply',
      ms: 1000,
      model: null,
      finished: null,
      outputTokens: null,
      started: null,
    },
  ];
  const found: FindHit[] = [
    { target: 'n1#0', row: 'turn-p0', mark: 'n1' },
    { target: 'item:toolu_z', row: 'turn-p0', mark: 'toolu_z' },
  ];
  const focuses = { 'n1#0': { row: 'turn-p0', offset: null, open: true, folds: ['n1'] }, 'item:toolu_z': { row: 'turn-p0', offset: null, open: true, folds: ['toolu_z'] } };
  renderChat(found, undefined, shown, focuses);
  screen.getByTestId('chat-scroll').focus();
  await userEvent.keyboard('{Control>}f{/Control}');
  await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Find in this Session' })));
  await userEvent.keyboard('zebra');

  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('1 of 2'));
  await vi.waitFor(() => expect(current()).toBe('zebra'));
  expect(currentIn('[data-find="n1"]')).toBe(true);

  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('2 of 2'));
  await vi.waitFor(() => expect(currentIn('[data-find="toolu_z"]')).toBe(true));
  expect(current()).toContain('python bench.py');
});

test('a hit that is only in the address of a link marks the link, not the whole text', async () => {
  const shown: ChatRow[] = [
    {
      kind: 'turn',
      id: 'turn-p0',
      work: [{ kind: 'note', id: 'n1', text: 'Read [the page](https://example.com/zebra) before the next step.' }],
      counts: { tools: 0, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 },
      reply: 'Done.',
      end: 'reply',
      ms: 1000,
      model: null,
      finished: null,
      outputTokens: null,
      started: null,
    },
  ];
  renderChat([{ target: 'n1#0', row: 'turn-p0', mark: 'n1' }], undefined, shown, { 'n1#0': { row: 'turn-p0', offset: null, open: true, folds: ['n1'] } });
  screen.getByTestId('chat-scroll').focus();
  await userEvent.keyboard('{Control>}f{/Control}');
  await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Find in this Session' })));
  await userEvent.keyboard('zebra');

  await vi.waitFor(() => expect(current()).toBe('the page'));
});

test('two places of the term in one block are two steps: the count names each marked place, and the steps go through them in order and wrap', async () => {
  const shown: ChatRow[] = [
    { kind: 'prompt', id: 'p0', text: 'Plan the game', time: null, pastes: [] },
    {
      kind: 'turn',
      id: 'turn-p0',
      work: [],
      counts: { tools: 0, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 },
      reply: 'The zebra runs.\n\n- The zebra sleeps.',
      end: 'reply',
      ms: 1000,
      model: null,
      finished: null,
      outputTokens: null,
      started: null,
    },
  ];
  const found: FindHit[] = [{ target: 'turn-p0', row: 'turn-p0', mark: 'reply-turn-p0' }];
  renderChat(found, undefined, shown, { 'turn-p0': { row: 'turn-p0', offset: null, open: false, folds: [] } });
  screen.getByTestId('chat-scroll').focus();
  await userEvent.keyboard('{Control>}f{/Control}');
  await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Find in this Session' })));
  await userEvent.keyboard('zebra');
  const inList = (): boolean => [...(CSS.highlights.get('find-current') ?? [])].some((range) => range.startContainer.parentElement?.closest('li') != null);

  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('1 of 2'));
  await vi.waitFor(() => expect(current()).toBe('zebra'));
  expect(inList()).toBe(false);
  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('2 of 2'));
  await vi.waitFor(() => expect(inList()).toBe(true));
  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('1 of 2'));
  await vi.waitFor(() => expect(inList()).toBe(false));
});

test('a word in a button that shows only under the pointer is no place: the hidden Line numbers button of a code block adds no step', async () => {
  const shown: ChatRow[] = [
    { kind: 'prompt', id: 'p0', text: 'Plan the game', time: null, pastes: [] },
    {
      kind: 'turn',
      id: 'turn-p0',
      work: [],
      counts: { tools: 0, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 },
      reply: 'One line here.\n\n```ts\nconst a = 1;\n```',
      end: 'reply',
      ms: 1000,
      model: null,
      finished: null,
      outputTokens: null,
      started: null,
    },
  ];
  renderChat([{ target: 'turn-p0', row: 'turn-p0', mark: 'reply-turn-p0' }], undefined, shown, { 'turn-p0': { row: 'turn-p0', offset: null, open: false, folds: [] } });
  screen.getByTestId('chat-scroll').focus();
  await userEvent.keyboard('{Control>}f{/Control}');
  await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Find in this Session' })));
  await userEvent.keyboard('line');

  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('1 of 1'));
  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('1 of 1'));
  expect(CSS.highlights.get('find-hit')?.size).toBe(1);
});

test('a term that goes over the folders of a path in a code span is one place', async () => {
  const shown: ChatRow[] = [
    { kind: 'prompt', id: 'p0', text: 'Plan the game', time: null, pastes: [] },
    {
      kind: 'turn',
      id: 'turn-p0',
      work: [],
      counts: { tools: 0, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 },
      reply: 'The clock is in `src/demo/clock.ts` now.',
      end: 'reply',
      ms: 1000,
      model: null,
      finished: null,
      outputTokens: null,
      started: null,
    },
  ];
  renderChat([{ target: 'turn-p0', row: 'turn-p0', mark: 'reply-turn-p0' }], undefined, shown, { 'turn-p0': { row: 'turn-p0', offset: null, open: false, folds: [] } });
  screen.getByTestId('chat-scroll').focus();
  await userEvent.keyboard('{Control>}f{/Control}');
  await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Find in this Session' })));
  await userEvent.keyboard('src/demo/clock');

  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('1 of 1'));
  await vi.waitFor(() => expect(current()).toBe('src/demo/clock'));
});

test('a step brings a place inside a box that scrolls on its own into view: the box scrolls to the place, and the chat scrolls to the box', async () => {
  const output = Array.from({ length: 80 }, (_, at) => (at === 70 ? 'The zebra line.' : `Line ${at}`)).join('\n');
  const shown: ChatRow[] = [
    { kind: 'prompt', id: 'p0', text: 'Run the check', time: null, pastes: [] },
    { kind: 'shell', id: 'sh1', command: 'npm run check', output, error: false, time: null, folder: null },
    ...Array.from({ length: 30 }, (_, at): ChatRow => ({ kind: 'prompt', id: `q${at}`, text: `Line ${at}`, time: null, pastes: [] })),
  ];
  const found: FindHit[] = [{ target: 'sh1', row: 'sh1', mark: 'sh1' }];
  renderChat(found, undefined, shown, { sh1: { row: 'sh1', offset: null, open: false, folds: [] } });
  const scroller = screen.getByTestId('chat-scroll');
  scroller.focus();
  await userEvent.keyboard('{Control>}f{/Control}');
  await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Find in this Session' })));
  await userEvent.keyboard('zebra');

  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('1 of 1'));
  const inside = (outer: DOMRect, inner: DOMRect): boolean => inner.top >= outer.top && inner.bottom <= outer.bottom;
  await vi.waitFor(() => {
    const range = [...(CSS.highlights.get('find-current') ?? [])][0];
    expect(range?.toString()).toBe('zebra');
    const place = (range as Range).getBoundingClientRect();
    const box = screen.getByTestId('shell-output');
    expect(box.scrollTop).toBeGreaterThan(0);
    expect(inside(box.getBoundingClientRect(), place)).toBe(true);
    expect(inside(scroller.getBoundingClientRect(), place)).toBe(true);
  });
});

test('the Find button of the chat header opens the bar, and a query with no hits shows "No hits"', async () => {
  const { jumps } = renderChat([]);

  await userEvent.click(screen.getByRole('button', { name: 'Find' }));
  await userEvent.keyboard('nothing');

  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('No hits'));
  expect(jumps).toEqual([]);
  expect(screen.getByRole('button', { name: 'Next hit' })).toHaveProperty('disabled', true);
});

test('a search hit opens the chat view with the Find bar open, filled with the query, at the first hit', async () => {
  const { jumps, queries } = renderChat(hits, { query: 'zebra', id: 1 });

  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('1 of 3'));
  expect(screen.getByRole('textbox', { name: 'Find in this Session' })).toHaveProperty('value', 'zebra');
  expect(queries).toEqual(['zebra']);
  expect(jumps).toEqual([]);
  await vi.waitFor(() => expect(currentIn('[data-row="p0"]')).toBe(true));
});

test('a search hit of one message opens the Find bar at the hit in that message, and more letters keep that place', async () => {
  const { queries } = renderChat(hits, { query: 'zebra', at: 't1', id: 11 });

  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('2 of 3'));
  await vi.waitFor(() => expect(currentIn('[data-find="t1"]')).toBe(true));
  await userEvent.fill(screen.getByRole('textbox', { name: 'Find in this Session' }), 'zebra t');
  await vi.waitFor(() => expect(queries.at(-1)).toBe('zebra t'));
  await vi.waitFor(() => expect(currentIn('[data-row="turn-p0"]')).toBe(true));
});

test.each([
  ['a new chat', 12],
  ['a chat that is open already', 13],
])('on the phone, the opening frame of %s stays until the hit is at its place, so the chat does not move after it shows', async (_name, id) => {
  await page.viewport(360, 800);
  const frame = createPhoneScreen();
  const steps: string[] = [];
  const mark = (): string => `${frame.get().waits > 0 ? 'frame' : 'chat'}, mark ${current() === '' ? 'not there' : 'there'}`;
  onTestFinished(frame.subscribe(() => void steps.push(mark())));
  const long: ChatRow[] = Array.from({ length: 40 }, (_, at) => ({ kind: 'prompt', id: `p${at}`, text: at === 20 ? 'Find the zebra' : `Line ${at}`, time: null, pastes: [] }));
  const find = { query: 'zebra', at: 'p20', id };
  const { open } = renderChat([{ target: 'p20', row: 'p20', mark: 'p20', you: true }], id === 12 ? find : undefined, long, { p20: { row: 'p20', offset: null, open: false, folds: [] } }, frame);
  if (id === 13) {
    await vi.waitFor(() => expect(frame.get().waits).toBe(0));
    steps.length = 0;
    open(find);
    expect(steps).toEqual(['frame, mark not there']);
  }
  await vi.waitFor(() => expect(frame.get().waits).toBe(0));
  expect(steps.at(-1)).toBe('chat, mark there');
  expect(steps.slice(0, -1).every((step) => step.startsWith('frame'))).toBe(true);
});

test('on the phone, the chat starts under the Find bar, so the bar never covers the first Prompt of a short chat, and the chat gets its room back when the bar closes', async () => {
  await page.viewport(412, 800);
  document.documentElement.toggleAttribute('data-phone', true);
  onTestFinished(() => void document.documentElement.toggleAttribute('data-phone', false));
  renderChat(hits);
  const scroller = screen.getByTestId('chat-scroll');
  const top = scroller.getBoundingClientRect().top;
  scroller.focus();
  await userEvent.keyboard('{Control>}f{/Control}');
  const bar = await vi.waitFor(() => screen.getByTestId('find-bar'));
  expect(scroller.getBoundingClientRect().top).toBeGreaterThanOrEqual(bar.getBoundingClientRect().bottom);
  expect(screen.getByText('Find the zebra').getBoundingClientRect().top).toBeGreaterThan(bar.getBoundingClientRect().bottom);
  await userEvent.click(screen.getByRole('button', { name: 'Close the Find bar' }));
  expect(scroller.getBoundingClientRect().top).toBe(top);
});

test('a place under a tall Find bar moves below the bar', async () => {
  const style = document.createElement('style');
  style.textContent = "[data-testid='find-bar'] { top: 0; height: 97px }";
  document.head.append(style);
  onTestFinished(() => style.remove());
  const long: ChatRow[] = Array.from({ length: 40 }, (_, at) => ({ kind: 'prompt', id: `p${at}`, text: at === 20 ? 'Find the zebra' : `Line ${at}`, time: null, pastes: [] }));
  renderChat([{ target: 'p20', row: 'p20', mark: 'p20', you: true }], undefined, long);
  const scroller = screen.getByTestId('chat-scroll');
  await vi.waitFor(() => expect(document.querySelector('[data-row="p20"]')).not.toBeNull());
  scroller.scrollTop += document.querySelector('[data-row="p20"]')!.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 60;
  scroller.focus();
  await userEvent.keyboard('{Control>}f{/Control}');
  await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Find in this Session' })));
  await userEvent.keyboard('zebra');
  await vi.waitFor(() => expect(current()).toBe('zebra'));
  const place = (): number => ([...(CSS.highlights.get('find-current') ?? [])][0] as Range).getBoundingClientRect().top;
  await vi.waitFor(() => expect(place()).toBeGreaterThan(screen.getByTestId('find-bar').getBoundingClientRect().bottom));
});

test('the find text of a search hit applies one time: a later visit of the Tab mounts the chat view again with no Find bar and no jump', async () => {
  const find = { query: 'zebra', id: 2 };
  renderChat(hits, find);
  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('1 of 3'));
  await userEvent.click(screen.getByRole('button', { name: 'Close the Find bar' }));
  cleanup();

  const { jumps, queries } = renderChat(hits, find);
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(screen.queryByTestId('find-bar')).toBeNull();
  expect(queries).toEqual([]);
  expect(jumps).toEqual([]);
});

test('a new query starts at the first hit at or below the top of the view, not at the first hit of the Session, and the count shows its true number', async () => {
  const long: ChatRow[] = Array.from({ length: 40 }, (_, at) => ({ kind: 'prompt', id: `p${at}`, text: at % 20 === 0 || at === 39 ? `Find the zebra ${at}` : `Line ${at}`, time: null, pastes: [] }));
  const found: FindHit[] = ['p0', 'p20', 'p39'].map((row) => ({ target: row, row, mark: row, you: true }));
  const focuses = Object.fromEntries(found.map((hit) => [hit.target, { row: hit.row, offset: null, open: false, folds: [] }]));
  const { jumps } = renderChat(found, undefined, long, focuses);
  const scroller = screen.getByTestId('chat-scroll');
  await vi.waitFor(() => expect(document.querySelector('[data-row="p15"]')).not.toBeNull());
  scroller.scrollTop += document.querySelector('[data-row="p15"]')!.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  scroller.focus();

  await userEvent.keyboard('{Control>}f{/Control}');
  await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Find in this Session' })));
  await userEvent.keyboard('zebra');

  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('2 of 3'));
  expect(jumps).toEqual([]);
  await vi.waitFor(() => expect(currentIn('[data-row="p20"]')).toBe(true));
  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('3 of 3'));
  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('1 of 3'));
});

test('the nearest hit after a change of the scope is the first hit at or below the top of the view; a hit that is not loaded counts as above or below by its place in the list', () => {
  expect(nearestHit([0, 2, 5], 3)).toBe(2);
  expect(nearestHit([0, 2, 5], 2)).toBe(1);
  expect(nearestHit([0, 2], 4)).toBe(1);
  expect(nearestHit([null, 1, null], 3)).toBe(2);
  expect(nearestHit([null, null, 4], 1)).toBe(2);
  expect(nearestHit([null, null], 1)).toBeNull();
});

test('the scope of the Find bar: You keeps only the hits in your Prompts, Claude the others, the count and the marks follow it, and a click gives the focus back to the field', async () => {
  renderChat(hits);
  screen.getByTestId('chat-scroll').focus();
  await userEvent.keyboard('{Control>}f{/Control}');
  const field = await vi.waitFor(() => screen.getByRole('textbox', { name: 'Find in this Session' }));
  await vi.waitFor(() => expect(document.activeElement).toBe(field));
  await userEvent.keyboard('zebra');
  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('1 of 3'));

  await userEvent.click(screen.getByRole('button', { name: 'Claude' }));
  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toMatch(/^\d of 2$/));
  expect(document.activeElement).toBe(field);
  await vi.waitFor(() => expect([...(CSS.highlights.get('find-hit') ?? [])].some((range) => document.querySelector('[data-testid="prompt-body"]')?.contains(range.startContainer) === true)).toBe(false));

  await userEvent.click(screen.getByRole('button', { name: 'You' }));
  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toBe('1 of 1'));
  await vi.waitFor(() => expect(CSS.highlights.get('find-hit')?.size).toBe(1));
  expect(currentIn('[data-row="p0"]')).toBe(true);
  expect(screen.getByRole('button', { name: 'You' }).getAttribute('aria-pressed')).toBe('true');
  await userEvent.click(screen.getByRole('button', { name: 'All' }));
  await vi.waitFor(() => expect(screen.getByTestId('find-count').textContent).toMatch(/ of 3$/));
});

test('the Find marks of one chat view stay while another chat view of a split view gets an update or closes', async () => {
  const listeners = new Map<string, (update: ChatUpdate) => void>();
  const linkOf = (found: FindHit[]) => ({
    output: async () => null,
    view: () => {},
    scroll: () => {},
    jump: () => {},
    watch(sessionId: string, next: (update: ChatUpdate) => void) {
      listeners.set(sessionId, next);
      return { stop: () => {}, load: () => {}, find: async () => found, jump: () => {} };
    },
  });
  const other: ChatRow[] = [{ kind: 'prompt', id: 'q0', text: 'Another Session', time: null, pastes: [] }];
  const views = (both: boolean) => (
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <div style={{ display: 'flex', height: '600px', width: '1200px' }}>
        <div data-testid="left" style={{ display: 'flex', flex: 1 }}>
          <ChatView link={linkOf(hits)} sessionId="s1" />
        </div>
        {both && (
          <div style={{ display: 'flex', flex: 1 }}>
            <ChatView link={linkOf([])} sessionId="s2" />
          </div>
        )}
      </div>
    </KeyMap>
  );
  const { rerender } = render(views(true));
  const update = (sessionId: string, shown: ChatRow[]): void => act(() => listeners.get(sessionId)?.({ header, rows: shown, order: shown.map((row) => row.id), live: null, focus: null, view: 'normal', width: 'text' }));
  update('s1', rows);
  update('s2', other);
  const left = screen.getByTestId('left');
  left.querySelector<HTMLElement>('[data-testid="chat-scroll"]')?.focus();
  await userEvent.keyboard('{Control>}f{/Control}');
  await userEvent.keyboard('zebra');
  await vi.waitFor(() => expect(left.querySelector('[data-testid="find-count"]')?.textContent).toBe('1 of 3'));
  await vi.waitFor(() => expect(CSS.highlights.get('find-hit')?.size).toBe(1));

  update('s2', [...other, { kind: 'prompt', id: 'q1', text: 'One more Prompt', time: null, pastes: [] }]);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(CSS.highlights.get('find-hit')?.size).toBe(1);
  expect(currentIn('[data-row="p0"]')).toBe(true);

  rerender(views(false));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(CSS.highlights.get('find-hit')?.size).toBe(1);
  expect(currentIn('[data-row="p0"]')).toBe(true);
});

test('a search result keeps its hit in view when the chat changes right after the jump, before the browser tells of the scroll', async () => {
  const long: ChatRow[] = Array.from({ length: 30 }, (_, index) => ({ kind: 'prompt', id: `p${index}`, text: index === 1 ? 'Find the zebra' : `Line of Prompt ${index}\n`.repeat(6), time: null, pastes: [] }));
  let found: (hits: FindHit[]) => void = () => {};
  const { queries, update } = renderChat(new Promise((resolve) => (found = resolve)), { query: 'zebra', id: 31 }, long);
  const scroll = screen.getByTestId('chat-scroll');
  await vi.waitFor(() => expect(queries).toEqual(['zebra']));
  await vi.waitFor(() => expect(scroll.scrollTop).toBeGreaterThan(1000));
  await new Promise((resolve) => setTimeout(resolve, 200));

  const { get, set } = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop') as { get(): number; set(value: number): void };
  let changed = false;
  Object.defineProperty(scroll, 'scrollTop', {
    configurable: true,
    get: () => get.call(scroll),
    set(value: number) {
      set.call(scroll, value);
      if (changed || value > 300) return;
      changed = true;
      queueMicrotask(() => act(() => update(null)));
    },
  });
  await act(async () => found([{ target: 'p1', row: 'p1', mark: 'p1', you: true }]));
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(changed).toBe(true);
  expect(scroll.scrollTop).toBeLessThan(300);
  expect(screen.getByTestId('find-count').textContent).toBe('1 of 1');
});
