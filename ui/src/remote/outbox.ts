import { z } from 'zod';
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import { Draft } from '@harness/protocol/draft';
import { holdMs, isAnswer, isAsk, opensView, sameHold } from '@harness/protocol/held';
import { tabOwnsDraft, type Tab } from '@harness/protocol/tabs';
import { noShelf, type Shelf } from './shelf.ts';

type Open = { message: ClientMessage; at: number; sessionId: string | null };

const PromptMessage = z.discriminatedUnion('type', [z.object({ type: z.literal('send-prompt'), tab: z.string(), id: z.string().optional(), admin: z.literal(true).optional(), draft: Draft }), z.object({ type: z.literal('send-now'), tab: z.string(), draft: Draft })]);

export const KeptPrompt = z.object({ held: z.string(), message: PromptMessage, at: z.number(), sessionId: z.string().nullable() });

export type KeptPrompt = z.infer<typeof KeptPrompt>;

export type Outbox = {
  pack(message: ClientMessage, sessionId?: string | null): string;
  got(mark: string): void;
  receive(message: ServerMessage): void;
  kept(): KeptPrompt[];
  repack(viewWaits?: boolean): string[];
  late(): ClientMessage[];
  changes(): readonly ClientMessage[];
  waits(...types: ClientMessage['type'][]): boolean;
  hasPrompt(id: string): boolean;
  prompts(): number;
  busy(): boolean;
};

const busyMs = 60_000;

const shownAtOnce: ReadonlySet<ClientMessage['type']> = new Set(['set-mark', 'session-seen', 'keep-going', 'keep-warm', 'answer']);

const isPrompt = (message: ClientMessage): message is KeptPrompt['message'] => message.type === 'send-prompt' || message.type === 'send-now';

export const draftSession = (tab: Tab | undefined): string | null => (tab === undefined || tabOwnsDraft(tab) ? null : tab.sessionId);

export const goesAgain = (tabs: readonly Tab[], { message, sessionId }: KeptPrompt): boolean => {
  if (message.type !== 'send-prompt' || message.id === undefined) return false;
  const tab = tabs.find((item) => item.id === message.tab);
  return tab !== undefined && tabOwnsDraft(tab) === (sessionId === null) && draftSession(tab) === sessionId;
};

export function createOutbox(page: string, now: () => number = Date.now, shelf: Shelf<KeptPrompt> = noShelf): Outbox {
  const open = new Map<string, Open>(shelf.read().map(({ held, ...row }) => [held, row]));
  let count = 0;
  let changes: readonly ClientMessage[] = [];
  const kept = (): KeptPrompt[] => [...open].flatMap(([held, { message, at, sessionId }]) => (isPrompt(message) ? [{ held, message, at, sessionId }] : []));
  const old = ({ message, at }: Open): boolean => now() - at > (holdMs(message) ?? 0);
  return {
    pack(message, sessionId = null) {
      if (holdMs(message) === null) return JSON.stringify(message);
      const same = sameHold(message);
      if (same !== null)
        for (const [held, item] of [...open].reverse()) {
          const key = sameHold(item.message);
          if (key === null) break;
          if (key === same) open.delete(held);
        }
      const held = `${page}:${++count}`;
      open.set(held, { message, at: now(), sessionId });
      if (isPrompt(message)) shelf.write(kept());
      return JSON.stringify({ ...message, held });
    },
    got(mark) {
      const item = open.get(mark);
      if (item === undefined || isAsk(item.message)) return;
      open.delete(mark);
      if (isPrompt(item.message)) shelf.write(kept());
    },
    receive(message) {
      for (const [held, item] of open) if (isAnswer(item.message, message)) open.delete(held);
    },
    kept,
    repack(viewWaits = false) {
      const cut = new Set<string>();
      const awaited = viewWaits ? [...open].findLast(([, { message }]) => opensView(message.type))?.[0] : undefined;
      for (const [held, item] of open) {
        if (held === awaited) continue;
        const terminal = item.message.type === 'terminal-input' ? item.message.id : '';
        if (!old(item) && !cut.has(terminal)) continue;
        open.delete(held);
        if (terminal !== '') cut.add(terminal);
      }
      return [...open].map(([held, { message }]) => JSON.stringify({ ...message, held, again: true }));
    },
    late() {
      const list = [...open].filter(([, item]) => isAsk(item.message) && old(item));
      for (const [held] of list) open.delete(held);
      return list.map(([, { message }]) => message);
    },
    changes() {
      const next = [...open.values()].flatMap(({ message }) => (shownAtOnce.has(message.type) ? [message] : []));
      if (next.length !== changes.length || next.some((message, at) => message !== changes[at])) changes = next;
      return changes;
    },
    waits: (...types) => [...open.values()].some(({ message }) => types.includes(message.type)),
    hasPrompt: (id) => [...open.values()].some(({ message }) => message.type === 'send-prompt' && message.id === id),
    prompts: () => [...open.values()].filter(({ message }) => isPrompt(message)).length,
    busy: () => [...open.values()].some((item) => isPrompt(item.message) || now() - item.at < busyMs),
  };
}
