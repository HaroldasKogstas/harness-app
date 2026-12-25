import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { noModels } from '@harness/protocol/launch';
import type { SideChatView } from '@harness/protocol/side-chat';
import { afterEach, expect, test, vi } from 'vitest';
import { panelPlace } from './SideChat.tsx';

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

const view = (last: number): SideChatView => ({
  entries: last === 0 ? [] : [{ id: last, question: 'Which lamp?', answer: 'The blue lamp.', error: null, model: 'opus', effort: 'max', at: 1 }],
  running: null,
  pick: { model: null, effort: null },
});

async function page() {
  cleanup();
  vi.resetModules();
  const { keepSideChats, showSideChat, sideChatUpdate, SideChatButton, SideChatPanel } = await import('./SideChat.tsx');
  const show = (sessionId: string, incognito = false): void => {
    const nothing = (): void => {};
    render(
      <>
        <SideChatButton tab={`tab-${sessionId}`} sessionId={sessionId} />
        <SideChatPanel tab={`tab-${sessionId}`} sessionId={sessionId} incognito={incognito} view={view(0)} blocked={null} cacheAt={null} size={0} models={noModels} session={{ model: 'opus', effort: 'max' }} onPick={nothing} onLoad={nothing} onAsk={nothing} onStop={nothing} onClear={nothing} onToPrompt={nothing} />
      </>,
    );
  };
  return { keep: keepSideChats, open: showSideChat, update: sideChatUpdate, show };
}

const field = (): HTMLTextAreaElement | null => screen.queryByRole<HTMLTextAreaElement>('textbox', { name: 'Side question' });

test('the Side chat stands above the Prompt box, and in a low Tab group it goes down over the box and stays inside the chat view', () => {
  expect(panelPlace(700, 900, 540)).toEqual({ height: 540, drop: 0 });
  expect(panelPlace(300, 450, 300)).toEqual({ height: 300, drop: 0 });
  expect(panelPlace(110, 300, 400)).toEqual({ height: 240, drop: 130 });
  expect(panelPlace(60, 190, 300)).toEqual({ height: 174, drop: 114 });
});

test('a Side chat with no question yet goes down over the Prompt box only as far as its own height needs', () => {
  expect(panelPlace(120, 640, 86)).toEqual({ height: 240, drop: 0 });
  expect(panelPlace(60, 190, 86)).toEqual({ height: 174, drop: 26 });
});

test('a page load leaves the Side chat open with its half-written question, but writes no text of an incognito Session', async () => {
  const before = await page();
  before.open('tab-lamp');
  before.open('tab-secret');
  before.show('lamp');
  fireEvent.change(field()!, { target: { value: 'Why does the lamp' } });
  cleanup();
  before.show('secret', true);
  fireEvent.change(field()!, { target: { value: 'Where is the lantern' } });
  before.keep();
  expect(JSON.stringify({ ...sessionStorage })).not.toContain('lantern');

  const after = await page();
  after.show('lamp');
  expect(field()?.value).toBe('Why does the lamp');
  cleanup();
  after.show('closed');
  expect(field()).toBeNull();
});

test('an answer that comes after a page load still puts the dot on the button of a closed Side chat', async () => {
  const before = await page();
  before.update('lamp', view(4));
  before.keep();

  const after = await page();
  after.show('lamp');
  expect(screen.queryByTestId('side-chat-dot')).toBeNull();
  cleanup();
  after.update('lamp', view(5));
  after.keep();

  const last = await page();
  last.show('lamp');
  expect(screen.queryByTestId('side-chat-dot')).not.toBeNull();
});
