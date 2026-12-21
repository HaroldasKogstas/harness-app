import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import { endTarget, type ChatBackgroundTask, type ChatFocus, type ChatHeader, type ChatLive, type ChatRow, type ChatTask, type ChatUpdate, type FindHit, type ToolDetail } from '@harness/protocol/chat';
import type { ProseWidth, TranscriptView } from '@harness/protocol/settings';

export type ChatWatch = { stop(): void; load(part: number): void; find(query: string): Promise<FindHit[]>; jump(target: string): void };

export type ChatLink = {
  watch(sessionId: string, listener: (update: ChatUpdate) => void, onJump?: (target: string) => void): ChatWatch;
  output(sessionId: string, toolUseId: string): Promise<string | null>;
  detail(sessionId: string, toolUseId: string): Promise<ToolDetail | null>;
  jump(sessionId: string, target: string): void;
  scroll(sessionId: string, row: string | null, offset: number): void;
  view(sessionId: string, view: TranscriptView): void;
  receive(message: ServerMessage): void;
  resync(): void;
  fail(): void;
};

export type ChatState = {
  header: ChatHeader | null;
  tasks: readonly ChatTask[];
  background: readonly ChatBackgroundTask[];
  rows: ReadonlyMap<string, ChatRow>;
  order: readonly string[];
  live: ChatLive | null;
  focus: ChatFocus | null;
  view: TranscriptView;
  width: ProseWidth;
  asked?: string;
};

export function createChatLink(post: (message: ClientMessage) => void): ChatLink {
  let next = 0;
  const chats = new Map<number, { sessionId: string; listener: (update: ChatUpdate) => void; onJump?: ((target: string) => void) | undefined }>();
  const outputs = new Map<number, (text: string | null) => void>();
  const finds = new Map<number, (hits: FindHit[]) => void>();
  const details = new Map<number, (detail: ToolDetail | null) => void>();
  return {
    watch(sessionId, listener, onJump) {
      const chat = ++next;
      chats.set(chat, { sessionId, listener, onJump });
      post({ type: 'chat-open', chat, sessionId });
      return {
        stop() {
          chats.delete(chat);
          post({ type: 'chat-close', chat });
        },
        load(part) {
          post({ type: 'chat-load', chat, part });
        },
        find(query) {
          const id = ++next;
          post({ type: 'find-hits', id, chat, query });
          return new Promise((resolve) => finds.set(id, resolve));
        },
        jump(target) {
          onJump?.(target);
          post({ type: 'chat-jump', chat, target });
        },
      };
    },
    output(sessionId, toolUseId) {
      const id = ++next;
      post({ type: 'tool-output', id, sessionId, toolUseId });
      return new Promise((resolve) => outputs.set(id, resolve));
    },
    detail(sessionId, toolUseId) {
      const id = ++next;
      post({ type: 'tool-detail', id, sessionId, toolUseId });
      return new Promise((resolve) => details.set(id, resolve));
    },
    jump(sessionId, target) {
      for (const [chat, open] of chats) {
        if (open.sessionId !== sessionId) continue;
        open.onJump?.(target);
        post({ type: 'chat-jump', chat, target });
      }
    },
    scroll(sessionId, row, offset) {
      post({ type: 'chat-scroll', sessionId, row, offset });
    },
    view(sessionId, view) {
      post({ type: 'chat-view', sessionId, view });
    },
    resync() {
      for (const [chat, { sessionId }] of chats) post({ type: 'chat-open', chat, sessionId });
    },
    fail() {
      for (const done of outputs.values()) done(null);
      for (const done of details.values()) done(null);
      for (const done of finds.values()) done([]);
      outputs.clear();
      details.clear();
      finds.clear();
    },
    receive(message) {
      if (message.type === 'tool-detail') {
        details.get(message.id)?.(message.detail);
        details.delete(message.id);
      }
      if (message.type === 'hits') {
        finds.get(message.id)?.(message.hits);
        finds.delete(message.id);
      }
      if (message.type === 'tool-output') {
        outputs.get(message.id)?.(message.text);
        outputs.delete(message.id);
      }
      if (message.type !== 'chat') return;
      const { type: _type, chat, ...update } = message;
      chats.get(chat)?.listener(update);
    },
  };
}

function applyUpdate(state: ChatState | undefined, update: ChatUpdate): ChatState {
  const known = new Map(state?.rows);
  for (const row of update.rows) known.set(row.id, row);
  const rows = new Map(update.order.flatMap((id): Array<[string, ChatRow]> => {
    const row = known.get(id);
    return row === undefined ? [] : [[id, row]];
  }));
  return { header: update.header, tasks: update.tasks ?? [], background: update.background ?? [], rows, order: update.order, live: update.live, focus: update.focus ?? state?.focus ?? null, view: update.view, width: update.width, ...(update.asked === undefined ? {} : { asked: update.asked }) };
}

export const jumpLimitMs = 10_000;

export function useChat(link: Pick<ChatLink, 'watch'>, sessionId: string): { chat: ChatState | undefined; jumping: boolean; jumpLate: boolean; load(part: number): void; find(query: string): Promise<FindHit[]>; jump(target: string): void } {
  const [state, setState] = useState<{ sessionId: string; chat: ChatState } | null>(null);
  const [jumping, setJumping] = useState(false);
  const [jumpLate, setJumpLate] = useState(false);
  useEffect(() => {
    if (!jumping) return;
    const timer = setTimeout(() => {
      setJumping(false);
      setJumpLate(true);
    }, jumpLimitMs);
    return () => clearTimeout(timer);
  }, [jumping]);
  const watch = useRef<ChatWatch | null>(null);
  const toEnd = useRef(false);
  useEffect(() => {
    const current = link.watch(
      sessionId,
      (update) => {
        if (update.focus !== null || toEnd.current) {
          toEnd.current = false;
          setJumping(false);
          setJumpLate(false);
        }
        setState((before) => ({ sessionId, chat: applyUpdate(before?.sessionId === sessionId ? before.chat : undefined, update) }));
      },
      (target) => {
        toEnd.current = target === endTarget;
        setJumping(true);
        setJumpLate(false);
      },
    );
    watch.current = current;
    return () => current.stop();
  }, [link, sessionId]);
  const load = useCallback((part: number) => watch.current?.load(part), []);
  const find = useCallback((query: string) => watch.current?.find(query) ?? Promise.resolve([]), []);
  const jump = useCallback((target: string) => watch.current?.jump(target), []);
  return { chat: state?.sessionId === sessionId ? state.chat : undefined, jumping, jumpLate, load, find, jump };
}
