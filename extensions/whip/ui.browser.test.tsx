import type { ComponentType } from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import '../../ui/src/index.css';
import { onFrame, type ChatHeaderItemProps, type UiApi } from '@harness/extension-api';
import { closeTopPopup, usePopup } from '../../ui/src/popups.ts';
import { whipMessages, type shared } from './shared.ts';
import definition from './ui.tsx';

declare module 'vitest/browser' {
  interface BrowserCommands {
    mouse: (steps: Array<{ kind: 'move' | 'down' | 'up'; x: number; y: number; steps?: number }>) => Promise<void>;
  }
}

let otherDrawing = (): void => {};

beforeEach(async () => {
  await page.viewport(1200, 800);
  otherDrawing = onFrame(() => {});
});

afterEach(() => {
  otherDrawing();
  cleanup();
});

const pause = (ms: number): Promise<void> => act(() => new Promise<void>((done) => setTimeout(done, ms)));

function show(messages: readonly string[] = whipMessages, answer: string | null = null) {
  const send = vi.fn(async (_session: string, _text: string) => answer);
  const notice = vi.fn();
  const api = { useSetting: () => messages, useHandheld: () => false, usePhone: () => false, useGuard: () => () => ({ on: true }), usePopup, soundVolume: () => 0, send, notice, Icon: () => null, KeyHint: () => null } as unknown as UiApi<typeof shared>;
  const Item = definition.setup(api).chatHeaderItems?.[0]?.component as ComponentType<ChatHeaderItemProps>;
  render(<Item sessionId="s1" />);
  return { send, notice };
}

const crackHere = async (): Promise<void> => {
  await commands.mouse([
    { kind: 'down', x: 600, y: 400 },
    { kind: 'up', x: 600, y: 400 },
  ]);
  await pause(700);
};

test('the button turns the mouse into a whip: each click sends one of the messages, never the same one two times in a row, and Esc puts the whip away', async () => {
  const { send } = show();
  await userEvent.click(screen.getByRole('button', { name: 'Whip' }));
  expect(screen.getByTestId('whip')).toBeTruthy();
  await commands.mouse([{ kind: 'move', x: 600, y: 400 }]);
  await pause(700);
  send.mockClear();
  for (let crack = 1; crack <= 6; crack++) {
    await crackHere();
    expect(send).toHaveBeenCalledTimes(crack);
  }
  const sent = send.mock.calls.map(([session, text]) => {
    expect(session).toBe('s1');
    return text;
  });
  expect(sent.every((text) => whipMessages.includes(text))).toBe(true);
  expect(sent.some((text, at) => text === sent[at - 1])).toBe(false);
  act(() => void closeTopPopup());
  expect(screen.queryByTestId('whip')).toBeNull();
});

test('with no messages a crack sends nothing, and a message that Claude does not take puts the whip away with one notice', async () => {
  const { send } = show([]);
  await userEvent.click(screen.getByRole('button', { name: 'Whip' }));
  await crackHere();
  expect(send).not.toHaveBeenCalled();
  expect(screen.getByTestId('whip')).toBeTruthy();
  cleanup();

  const { notice } = show(['FASTER'], 'Claude Code did not take the Prompt.');
  await userEvent.click(screen.getByRole('button', { name: 'Whip' }));
  await crackHere();
  await waitFor(() => expect(screen.queryByTestId('whip')).toBeNull());
  expect(notice).toHaveBeenCalledExactlyOnceWith('Claude Code did not take the Prompt.');
});
