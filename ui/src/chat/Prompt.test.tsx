import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { commentsPrompt } from '@harness/protocol/diff-comments';
import { ChatContext, noChat } from './context.ts';
import { LargeViewHost } from './previews.tsx';
import { Prompt } from './Prompt.tsx';

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test('a Prompt is a bubble with its text as you wrote it, and its hover row has Copy and places for Fork and Rewind', () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  const text = 'Find the slow test.\n  Keep the <b>tags</b> as text.';
  render(<Prompt prompt={{ kind: 'prompt', id: 'p1', text, time: '2026-10-02T12:40:00.000Z', pastes: [] }} />);

  expect(screen.getByTestId('prompt-text').textContent).toBe(text);
  const actions = screen.getByTestId('prompt-actions');
  expect(within(actions).getByTestId('fork-place')).toBeDefined();
  expect(within(actions).getByTestId('rewind-place')).toBeDefined();

  fireEvent.click(within(actions).getByRole('button', { name: 'Copy' }));

  expect(writeText).toHaveBeenCalledWith(text);
});

test('a Prompt that a Fork copied from its source offers no Rewind, because only the Prompts of the Session itself have one', () => {
  const rewind = vi.fn();
  const openMenu = vi.fn();
  render(
    <ChatContext.Provider value={{ ...noChat, rewind, openMenu }}>
      <Prompt prompt={{ kind: 'prompt', id: 'p1', text: 'From the source', time: null, pastes: [], copied: true }} />
      <Prompt prompt={{ kind: 'prompt', id: 'p2', text: 'Of the Fork', time: null, pastes: [] }} />
    </ChatContext.Provider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Rewind' }));
  expect(rewind.mock.calls).toEqual([['p2']]);
  for (const text of ['From the source', 'Of the Fork']) fireEvent.contextMenu(screen.getByText(text));
  expect(openMenu.mock.calls.map(([, , groups]) => (groups as Array<Array<{ id: string }>>).flat().some((entry) => entry.id === 'rewind'))).toEqual([false, true]);
});

test('a Prompt always shows its time: the 24-hour time for today, the month and day before it for another day, and the full date with seconds on hover', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-07T18:00:00.000Z'));
  render(<Prompt prompt={{ kind: 'prompt', id: 'p1', text: 'Today', time: '2026-11-07T14:05:09.000Z', pastes: [] }} />);
  render(<Prompt prompt={{ kind: 'prompt', id: 'p2', text: 'Before', time: '2026-10-02T09:40:30.000Z', pastes: [] }} />);

  const [today, before] = screen.getAllByTestId('prompt-time');
  expect(today?.textContent).toBe('14:05');
  expect(today?.getAttribute('title')).toBe('Sat 7 Nov 2026 14:05:09');
  expect(today?.closest('[data-testid="prompt-actions"]')).toBeNull();
  expect(before?.textContent).toBe('2 Oct 09:40');
  expect(before?.getAttribute('title')).toBe('Fri 2 Oct 2026 09:40:30');
  vi.useRealTimers();
});

test('a Prompt shows each paste as a chip in its place, and a click on a chip opens its text', () => {
  const paste = 'one\ntwo\nthree\nfour';
  render(<Prompt prompt={{ kind: 'prompt', id: 'p1', text: `Look: ${paste} and fix it.`, time: null, pastes: [paste] }} />);
  const text = screen.getByTestId('prompt-text');

  expect(text.textContent).toBe('Look: Pasted text #1 · 4 lines and fix it.');

  fireEvent.click(screen.getByRole('button', { name: 'Pasted text #1 · 4 lines' }));

  expect(text.textContent).toBe(`Look: ${paste} and fix it.`);
});

test('a sent Prompt with files shows its thumbnails and chips above the text', () => {
  const image = { kind: 'file' as const, text: '' as const, name: 'shot.png', path: 'C:\data\attachments\s1\ab-shot.png', size: 2048, mime: 'image/png' };
  const pdf = { kind: 'file' as const, text: '' as const, name: 'spec.pdf', path: 'C:\data\attachments\s1\cd-spec.pdf', size: 1536, mime: 'application/pdf' };
  render(<Prompt prompt={{ kind: 'prompt', id: 'p1', text: 'Read these', time: null, pastes: [], files: [image, pdf] }} />);

  expect(screen.getByRole('img', { name: 'shot.png' }).getAttribute('data-src')).toBe(`/attachment?path=${encodeURIComponent(image.path)}`);
  expect(screen.getByTestId('file-chip').textContent).toBe('spec.pdf1.5 KB');
  expect(screen.queryByRole('button', { name: /Take out/ })).toBeNull();
});

test('a Prompt with images shows their thumbnails above the text, a click opens the large view, and a Prompt with only images has no empty bubble', () => {
  const actions = { output: async () => null, openSession: () => {}, load: () => {}, focus: null, view: 'normal' as const, page: () => {}, sessionId: 's 1' };
  render(
    <ChatContext value={actions}>
      <Prompt prompt={{ kind: 'prompt', id: 'p1', text: 'What is this?', time: null, pastes: [], images: 2 }} />
      <Prompt prompt={{ kind: 'prompt', id: 'p2', text: '', time: null, pastes: [], images: 1 }} />
      <LargeViewHost />
    </ChatContext>,
  );

  const [first, only] = screen.getAllByTestId('prompt');
  expect(within(first as HTMLElement).getAllByRole('img').map((image) => image.getAttribute('data-src'))).toEqual(['/prompt-media?session=s%201&line=p1&index=0', '/prompt-media?session=s%201&line=p1&index=1']);
  fireEvent.click(within(first as HTMLElement).getByRole('button', { name: 'Open Image 2' }));
  const view = screen.getByRole('dialog', { name: 'Large view' });
  expect(view.querySelector('img:not([aria-hidden])')?.getAttribute('src')).toBe('/prompt-media?session=s%201&line=p1&index=1');
  expect(within(view).getByTestId('picture-place').textContent).toBe('2 of 2');
  expect(within(view).getByTestId('picture-name').textContent).toBe('Image 2');
  fireEvent.click(within(view).getByRole('button', { name: 'Close' }));
  expect(within(first as HTMLElement).getByTestId('prompt-text').closest('.hidden')).toBeNull();
  expect(within(only as HTMLElement).getByTestId('prompt-text').closest('.hidden')).not.toBeNull();
});

test('the accent edge of a Prompt holds its images and its bubble, and not its hover row', () => {
  const actions = { output: async () => null, openSession: () => {}, load: () => {}, focus: null, view: 'normal' as const, page: () => {}, sessionId: 's1' };
  render(
    <ChatContext value={actions}>
      <Prompt prompt={{ kind: 'prompt', id: 'p1', text: 'What is this?', time: null, pastes: [], images: 1 }} />
    </ChatContext>,
  );
  const edge = screen.getByTestId('prompt').querySelector('.prompt-edge') as HTMLElement;
  expect(within(edge).getByTestId('prompt-text')).toBeTruthy();
  expect(within(edge).getByTestId('prompt-images')).toBeTruthy();
  expect(within(edge).queryByTestId('prompt-actions')).toBeNull();
});

test('a sent Prompt colors a skill name of the slash menu list later in its text, as the Prompt box does, also after a paste', () => {
  const commands = [
    { name: 'mattpocock-skills:grill-me', description: '', argumentHint: '', skill: true },
    { name: 'clear', description: '', argumentHint: '', skill: false },
  ];
  const actions = { output: async () => null, openSession: () => {}, load: () => {}, focus: null, view: 'normal' as const, page: () => {}, commands };
  const paste = 'one\ntwo';
  render(
    <ChatContext value={actions}>
      <Prompt prompt={{ kind: 'prompt', id: 'p1', text: `Look ${paste} then /mattpocock-skills:grill-me on it, not /clear or /nope or /mattpocock-skills:grill-me,`, time: null, pastes: [paste] }} />
    </ChatContext>,
  );
  expect([...screen.getByTestId('prompt-text').querySelectorAll('[data-command]')].map((mark) => mark.textContent)).toEqual(['/mattpocock-skills:grill-me']);
});

test('a Prompt of Diff comments shows one block for each comment: the path and the lines, the quoted lines, and the text', () => {
  const text = commentsPrompt([
    { id: 'a', path: 'a.ts', from: 2, to: 3, diff: 'T3', quote: ['const a = 1;', 'const b = 2;'], text: 'Join these.' },
    { id: 'b', path: 'b.ts', from: null, to: null, diff: 'Session diff', quote: [], text: 'Why this file?' },
  ]);
  render(<Prompt prompt={{ kind: 'prompt', id: 'p1', text, time: null, pastes: [] }} />);
  expect(screen.getAllByTestId('comment-block').map((block) => block.textContent)).toEqual(['a.ts:2-3 · T3const a = 1;\nconst b = 2;Join these.', 'b.ts · Session diffWhy this file?']);
});
