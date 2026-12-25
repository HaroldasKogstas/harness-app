import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import { endTarget, type ChatBackgroundTask, type ChatFocus, type ChatHeader, type ChatLive, type ChatRow, type ChatTask, type ChatUpdate, type FindHit, type OpenQuestion, type ToolDetail } from '@harness/protocol/chat';
import type { ProseWidth, TranscriptView } from '@harness/protocol/settings';
import { remote } from '../bridge.ts';

export type ChatWatch = { stop(): void; load(part: number): void; find(query: string): Promise<FindHit[]>; jump(target: string): void };

export type ChatPlace = { row: string; offset: number };

export type ChatLink = {
  watch(sessionId: string, listener: (update: ChatUpdate) => void, onJump?: (target: string) => void, onAgain?: () => void): ChatWatch;
  output(sessionId: string, toolUseId: string): Promise<string | null>;
  detail(sessionId: string, toolUseId: string): Promise<ToolDetail | null>;
  knownOutput(sessionId: string, toolUseId: string): string | undefined;
  knownDetail(sessionId: string, toolUseId: string): ToolDetail | undefined;
  last(sessionId: string): ChatState | undefined;
  keep(sessionId: string, chat: ChatState): void;
  leave(sessionId: string, place: ChatPlace | null): void;
  forget(sessionId: string): void;
  prefetch(sessionId: string): void;
  jump(sessionId: string, target: string): void;
  scroll(sessionId: string, row: string | null, offset: number): void;
  view(sessionId: string, view: TranscriptView): void;
  closeAsk(sessionId: string, target: string): void;
  receive(message: ServerMessage): void;
  resync(): void;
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
  asked?: OpenQuestion;
  atRest?: true;
};

export const keptChats = 12;
const aheadChats = 3;
const keptChars = 8_000_000;

function boundedStore<T>(sizeOf: (value: T) => number): { get(key: string): T | undefined; set(key: string, value: T): void } {
  const values = new Map<string, { value: T; size: number }>();
  let total = 0;
  const drop = (key: string): void => {
    total -= values.get(key)?.size ?? 0;
    values.delete(key);
  };
  return {
    get: (key) => values.get(key)?.value,
    set(key, value) {
      drop(key);
      const size = sizeOf(value);
      values.set(key, { value, size });
      total += size;
      for (const old of values.keys()) {
        if (total <= keptChars || old === key) break;
        drop(old);
      }
    },
  };
}

let focusIds = 0;

const steps = remote === null ? {} : { newSteps: true as const };

export function createChatLink(post: (message: ClientMessage) => void): ChatLink {
  let next = 0;
  const kept = new Map<string, ChatState>();
  const ahead = new Map<string, ChatState>();
  const places = new Map<string, ChatPlace | null>();
  const knownOutputs = boundedStore<string>((text) => text.length);
  const knownDetails = boundedStore<ToolDetail>((detail) => JSON.stringify(detail).length);
  const callKey = (sessionId: string, toolUseId: string): string => `${sessionId}\n${toolUseId}`;
  const chats = new Map<number, { sessionId: string; listener: (update: ChatUpdate) => void; onJump?: ((target: string) => void) | undefined; onAgain?: (() => void) | undefined; again?: boolean }>();
  const outputs = new Map<number, { sessionId: string; toolUseId: string; done(text: string | null): void }>();
  const finds = new Map<number, { chat: number; query: string; done(hits: FindHit[]): void }>();
  const details = new Map<number, { sessionId: string; toolUseId: string; done(detail: ToolDetail | null): void }>();
  const keepIn = (store: Map<string, ChatState>, limit: number, sessionId: string, chat: ChatState): void => {
    kept.delete(sessionId);
    ahead.delete(sessionId);
    if (chat.header === null) return;
    store.set(sessionId, chat);
    for (const old of store.keys()) {
      if (store.size <= limit) break;
      store.delete(old);
    }
  };
  return {
    watch(sessionId, listener, onJump, onAgain) {
      const chat = ++next;
      chats.set(chat, { sessionId, listener, onJump, onAgain });
      post({ type: 'chat-open', chat, sessionId, ...steps });
      return {
        stop() {
          chats.delete(chat);
          for (const [id, find] of finds) {
            if (find.chat !== chat) continue;
            finds.delete(id);
            find.done([]);
          }
          post({ type: 'chat-close', chat });
        },
        load(part) {
          post({ type: 'chat-load', chat, part });
        },
        find(query) {
          const id = ++next;
          post({ type: 'find-hits', id, chat, query });
          return new Promise((done) => finds.set(id, { chat, query, done }));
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
      return new Promise((done) => outputs.set(id, { sessionId, toolUseId, done }));
    },
    detail(sessionId, toolUseId) {
      const id = ++next;
      post({ type: 'tool-detail', id, sessionId, toolUseId });
      return new Promise((done) => details.set(id, { sessionId, toolUseId, done }));
    },
    jump(sessionId, target) {
      for (const [chat, open] of chats) {
        if (open.sessionId !== sessionId) continue;
        open.onJump?.(target);
        post({ type: 'chat-jump', chat, target });
      }
    },
    knownOutput: (sessionId, toolUseId) => knownOutputs.get(callKey(sessionId, toolUseId)),
    knownDetail: (sessionId, toolUseId) => knownDetails.get(callKey(sessionId, toolUseId)),
    last(sessionId) {
      const chat = kept.get(sessionId) ?? ahead.get(sessionId);
      const place = places.get(sessionId);
      return chat === undefined ? undefined : { ...chat, focus: place == null || !chat.rows.has(place.row) ? null : { id: ++focusIds, ...place, open: false } };
    },
    keep: (sessionId, chat) => keepIn(kept, keptChats, sessionId, chat),
    leave: (sessionId, place) => void places.set(sessionId, place),
    forget(sessionId) {
      kept.delete(sessionId);
      ahead.delete(sessionId);
      places.delete(sessionId);
    },
    prefetch(sessionId) {
      if (kept.has(sessionId) || ahead.has(sessionId) || [...chats.values()].some((chat) => chat.sessionId === sessionId)) return;
      const chat = ++next;
      chats.set(chat, {
        sessionId,
        listener(update) {
          chats.delete(chat);
          post({ type: 'chat-close', chat });
          if (kept.has(sessionId)) return;
          if (update.focus !== null) places.set(sessionId, { row: update.focus.row, offset: update.focus.offset ?? 0 });
          keepIn(ahead, aheadChats, sessionId, applyUpdate(undefined, update));
        },
      });
      post({ type: 'chat-open', chat, sessionId, ahead: true, ...steps });
    },
    scroll(sessionId, row, offset) {
      places.set(sessionId, row === null ? null : { row, offset });
      post({ type: 'chat-scroll', sessionId, row, offset });
    },
    view(sessionId, view) {
      post({ type: 'chat-view', sessionId, view });
    },
    closeAsk(sessionId, target) {
      post({ type: 'chat-ask-close', sessionId, target });
    },
    resync() {
      for (const [chat, open] of chats) {
        open.again = true;
        post({ type: 'chat-open', chat, sessionId: open.sessionId, ...steps });
      }
      for (const [id, { sessionId, toolUseId }] of outputs) post({ type: 'tool-output', id, sessionId, toolUseId });
      for (const [id, { sessionId, toolUseId }] of details) post({ type: 'tool-detail', id, sessionId, toolUseId });
      for (const [id, { chat, query }] of finds) post({ type: 'find-hits', id, chat, query });
    },
    receive(message) {
      if (message.type === 'tool-detail') {
        const asked = details.get(message.id);
        details.delete(message.id);
        if (asked !== undefined && message.detail?.result != null) knownDetails.set(callKey(asked.sessionId, asked.toolUseId), message.detail);
        asked?.done(message.detail);
      }
      if (message.type === 'hits') {
        finds.get(message.id)?.done(message.hits);
        finds.delete(message.id);
      }
      if (message.type === 'tool-output') {
        const asked = outputs.get(message.id);
        outputs.delete(message.id);
        if (asked !== undefined && message.text !== null) knownOutputs.set(callKey(asked.sessionId, asked.toolUseId), message.text);
        asked?.done(message.text);
      }
      if (message.type !== 'chat') return;
      const { type: _type, chat, ...update } = message;
      const open = chats.get(chat);
      open?.listener(update);
      if (open?.again !== true) return;
      open.again = false;
      open.onAgain?.();
    },
  };
}

function applyUpdate(state: ChatState | undefined, update: ChatUpdate): ChatState {
  const known = new Map(state?.rows);
  for (const given of update.rows) {
    const old = known.get(given.id);
    const stays = update.stays?.[given.id] ?? 0;
    const row = stays > 0 && given.kind === 'turn' && old?.kind === 'turn' ? { ...given, work: [...old.work.slice(0, stays), ...given.work] } : given;
    if (old === undefined || JSON.stringify(old) !== JSON.stringify(row)) known.set(row.id, row);
  }
  const rows = new Map(update.order.flatMap((id): Array<[string, ChatRow]> => {
    const row = known.get(id);
    return row === undefined ? [] : [[id, row]];
  }));
  return { header: update.header, tasks: update.tasks ?? [], background: update.background ?? [], rows, order: update.order, live: update.live, focus: update.focus === null ? (state?.focus ?? null) : { ...update.focus, id: ++focusIds }, view: update.view, width: update.width, ...(update.asked === undefined ? {} : { asked: update.asked }), ...(update.atRest === undefined ? {} : { atRest: update.atRest }) };
}

export const jumpLimitMs = 10_000;

type Shown = { sessionId: string; chat: ChatState; kept: boolean };

export function useChat(link: Pick<ChatLink, 'watch'> & Partial<Pick<ChatLink, 'last' | 'keep'>>, sessionId: string): { chat: ChatState | undefined; jumping: boolean; jumpLate: boolean; endJumps: number; load(part: number): void; find(query: string): Promise<FindHit[]>; jump(target: string): void } {
  const [state, setState] = useState<Shown | null>(() => {
    const chat = link.last?.(sessionId);
    return chat === undefined ? null : { sessionId, chat, kept: true };
  });
  const [jumping, setJumping] = useState(false);
  const [jumpLate, setJumpLate] = useState(false);
  const [round, setRound] = useState(0);
  const target = useRef<string | null>(null);
  const [endJumps, setEndJumps] = useState(0);
  useEffect(() => {
    if (!jumping) return;
    const timer = setTimeout(() => {
      target.current = null;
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
        const ends = toEnd.current && update.focus === null;
        if (update.focus !== null || ends) {
          target.current = null;
          setJumping(false);
          setJumpLate(false);
        }
        if (ends) {
          toEnd.current = false;
          setEndJumps((count) => count + 1);
        }
        setState((before) => {
          const old = before?.sessionId === sessionId ? before : undefined;
          const restored = old?.kept === true && update.focus?.offset != null;
          return { sessionId, kept: false, chat: applyUpdate(old?.chat, restored ? { ...update, focus: null } : update) };
        });
      },
      (to) => {
        toEnd.current = to === endTarget;
        target.current = to;
        setJumping(true);
        setJumpLate(false);
      },
      () => {
        setRound((count) => count + 1);
        if (target.current !== null) current.jump(target.current);
      },
    );
    watch.current = current;
    return () => current.stop();
  }, [link, sessionId]);
  const chat = state?.sessionId === sessionId ? state.chat : undefined;
  const fresh = state?.kept === false;
  useEffect(() => {
    if (chat !== undefined && fresh) link.keep?.(sessionId, chat);
  }, [link, sessionId, chat, fresh]);
  const load = useCallback((part: number) => watch.current?.load(part), [round]);
  const find = useCallback((query: string) => watch.current?.find(query) ?? Promise.resolve([]), []);
  const jump = useCallback((to: string) => watch.current?.jump(to), []);
  return { chat, jumping, jumpLate, endJumps, load, find, jump };
}
