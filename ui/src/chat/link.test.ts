import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import type { ClientMessage } from '@harness/protocol';
import type { ChatHeader, ChatRow, ChatUpdate } from '@harness/protocol/chat';
import { createChatLink, keptChats, useChat, type ChatLink } from './link.ts';

afterEach(cleanup);

const header: ChatHeader = { project: null, branch: null, origin: 'harness', start: null, version: null };

const prompt = (id: string, text = id): ChatRow => ({ kind: 'prompt', id, text, time: null, pastes: [] });

const update = (rows: ChatRow[], extra: Partial<ChatUpdate> = {}): ChatUpdate => ({ header, rows, order: rows.map((row) => row.id), live: null, focus: null, view: 'normal', width: 'text', ...extra });

function linked(): { link: ChatLink; posted: ClientMessage[]; answer(given: ChatUpdate): void } {
  const posted: ClientMessage[] = [];
  const link = createChatLink((message) => posted.push(message));
  return {
    link,
    posted,
    answer(given) {
      const open = posted.findLast((message) => message.type === 'chat-open');
      if (open?.type === 'chat-open') act(() => link.receive({ type: 'chat', chat: open.chat, ...given }));
    },
  };
}

function visit(given: ReturnType<typeof linked>, sessionId: string, seen?: ChatUpdate) {
  const view = renderHook(() => useChat(given.link, sessionId));
  if (seen !== undefined) given.answer(seen);
  return view;
}

test('a request that waits when the connection goes is asked again after it is back, and gets its answer', async () => {
  const { link, posted } = linked();
  const output = link.output('s1', 't1');
  const detail = link.detail('s1', 't1');
  const hits = link.watch('s1', () => {}).find('zebra');
  posted.length = 0;

  link.resync();

  expect(posted.map((message) => message.type)).toEqual(['chat-open', 'tool-output', 'tool-detail', 'find-hits']);
  for (const message of posted) {
    if (message.type === 'tool-output') link.receive({ type: 'tool-output', id: message.id, text: 'late' });
    if (message.type === 'tool-detail') link.receive({ type: 'tool-detail', id: message.id, detail: null });
    if (message.type === 'find-hits') link.receive({ type: 'hits', id: message.id, hits: [] });
  }
  expect(await Promise.all([output, detail, hits])).toEqual(['late', null, []]);
});

test('a chat that shows again has its rows and its place in the first frame', () => {
  const given = linked();
  visit(given, 's1', update([prompt('p1'), prompt('p2')])).unmount();
  given.link.scroll('s1', 'p2', 12);

  const { result } = visit(given, 's1');

  expect(result.current.chat?.order).toEqual(['p1', 'p2']);
  expect(result.current.chat?.focus).toMatchObject({ row: 'p2', offset: 12, open: false });
});

test('the fresh update takes the place of the kept rows, keeps each row that is the same, and does not move the view', () => {
  const given = linked();
  visit(given, 's1', update([prompt('p1'), prompt('p2')])).unmount();
  given.link.scroll('s1', 'p1', 0);
  const { result } = visit(given, 's1');
  const kept = result.current.chat;

  given.answer(update([prompt('p1'), prompt('p2', 'changed'), prompt('p3')], { focus: { id: 0, row: 'p1', offset: 0, open: false } }));

  expect(result.current.chat?.order).toEqual(['p1', 'p2', 'p3']);
  expect(result.current.chat?.rows.get('p1')).toBe(kept?.rows.get('p1'));
  expect(result.current.chat?.rows.get('p2')).toMatchObject({ text: 'changed' });
  expect(result.current.chat?.focus?.id).toBe(kept?.focus?.id);
});

test('the window keeps the newest chats only, and never a chat of a Session that is gone', () => {
  const given = linked();
  for (let index = 0; index <= keptChats; index++) visit(given, `s${index}`, update([prompt('p1')])).unmount();
  expect(given.link.last('s0')).toBeUndefined();
  expect(given.link.last('s1')).toBeDefined();

  visit(given, 's1', update([], { header: null })).unmount();
  given.link.forget('s2');

  expect(given.link.last('s1')).toBeUndefined();
  expect(given.link.last('s2')).toBeUndefined();
});

test('a prefetched chat opens with the place that the engine server gave', () => {
  const given = linked();
  given.link.prefetch('s1');
  given.answer(update([prompt('p1'), prompt('p2')], { focus: { id: 0, row: 'p1', offset: 5, open: false } }));
  expect(given.posted.map((message) => message.type)).toEqual(['chat-open', 'chat-close']);

  const { result } = visit(given, 's1');

  expect(result.current.chat?.focus).toMatchObject({ row: 'p1', offset: 5 });
});
