import { useEffect, useState } from 'react';
import { z } from 'zod';
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import { Draft, emptyDraft, type DraftBy, type DraftPart, type FilePart } from '@harness/protocol/draft';
import { noShelf, type Shelf } from './remote/shelf.ts';

export const KeptDraft = z.object({ owner: z.string(), draft: Draft, at: z.number() });

export type KeptDraft = z.infer<typeof KeptDraft>;

export type DraftLink = {
  watch(owner: string, listener: (draft: Draft) => void): () => void;
  receive(message: ServerMessage): void;
  watchStash(owner: string, listener: (parts: DraftPart[] | null) => void): () => void;
  save(owner: string, draft: Draft): void;
  known(owner: string): Draft | null;
  leave(owner: string, left: Draft): void;
  append(owner: string, files: readonly FilePart[]): void;
  put(owner: string, draft: Draft): void;
  load(owner: string): Promise<Draft>;
  giveBack(owner: string, draft: Draft): void;
  fresh(owner: string): void;
  sent(owner: string): void;
  moved(form: string, session: string): void;
  resync(): void;
};

const sameParts = (one: Draft, other: Draft | undefined): boolean => JSON.stringify(one.parts) === JSON.stringify(other?.parts);

const hasText = (draft: Draft): boolean => draft.parts.some((part) => part.kind !== 'text' || part.text.trim() !== '');

export function createDraftLink(post: (message: ClientMessage) => void, changed: (owner: string) => void = () => {}, shelf: Shelf<KeptDraft> = noShelf, page?: string): DraftLink {
  const listeners = new Map<string, Set<(draft: Draft) => void>>();
  const stashListeners = new Map<string, Set<(parts: DraftPart[] | null) => void>>();
  const unconfirmed = new Map<string, { draft: Draft; at: number; mark: string }>(shelf.read().map(({ owner, draft, at }) => [owner, { draft, at, mark: '' }]));
  let marks = 0;
  const known = new Map<string, Draft>();
  const saves = new Map<string, number>();
  const asked = new Map<number, number>();
  let loads = 0;
  const stashed = new Set<string>();
  const started = new Set<string>();
  const sessionOf = new Map<string, string>();
  const load = (owner: string): void => {
    asked.set(++loads, saves.get(owner) ?? 0);
    post({ type: 'draft-load', owner, n: loads });
  };
  const keep = (): void => shelf.write([...unconfirmed].map(([owner, { draft, at }]) => ({ owner, draft, at })));
  const wait = (owner: string, draft: Draft, at = Date.now()): { mark: string; by?: DraftBy } => {
    const mark = `draft:${++marks}`;
    unconfirmed.set(owner, { draft, at, mark });
    keep();
    return { mark, ...(page === undefined ? {} : { by: { page, n: marks } }) };
  };
  const confirmed = (owner: string): void => {
    if (unconfirmed.delete(owner)) keep();
  };
  const save = (owner: string, draft: Draft): void => {
    const session = sessionOf.get(owner);
    if (session !== undefined) return hasText(draft) || known.has(session) ? put(session, draft) : undefined;
    known.set(owner, draft);
    saves.set(owner, (saves.get(owner) ?? 0) + 1);
    post({ type: 'save-draft', owner, draft, ...wait(owner, draft) });
    changed(owner);
  };
  const put = (owner: string, draft: Draft): void => {
    save(owner, draft);
    for (const listener of listeners.get(owner) ?? []) listener(draft);
  };
  const watch = (owner: string, listener: (draft: Draft) => void): (() => void) => {
    const set = listeners.get(owner) ?? new Set();
    set.add(listener);
    listeners.set(owner, set);
    sessionOf.delete(owner);
    load(owner);
    return () => set.delete(listener);
  };
  return {
    save,
    put,
    load(owner) {
      const now = known.get(owner);
      if (now !== undefined) return Promise.resolve(now);
      return new Promise((resolve) => {
        const stop = watch(owner, (draft) => {
          stop();
          resolve(draft);
        });
      });
    },
    append(owner, files) {
      const old = known.get(owner) ?? emptyDraft;
      put(owner, { ...old, parts: [...old.parts, ...files] });
    },
    known: (owner) => known.get(owner) ?? null,
    leave(owner, left) {
      const now = known.get(owner);
      if (now !== undefined && sameParts(now, left)) known.set(owner, { ...now, cursor: left.cursor });
    },
    giveBack(owner, draft) {
      known.set(owner, draft);
      saves.set(owner, (saves.get(owner) ?? 0) + 1);
      wait(owner, draft);
      for (const listener of listeners.get(owner) ?? []) listener(draft);
      changed(owner);
    },
    fresh: (owner) => void known.set(owner, emptyDraft),
    sent(owner) {
      started.add(owner);
      known.set(owner, emptyDraft);
    },
    moved(form, session) {
      if (!started.delete(form) || stashed.has(form)) return;
      const typed = known.get(form) ?? emptyDraft;
      sessionOf.set(form, session);
      known.delete(form);
      confirmed(form);
      if (hasText(typed)) put(session, typed);
    },
    watch,
    watchStash(owner, listener) {
      const set = stashListeners.get(owner) ?? new Set();
      set.add(listener);
      stashListeners.set(owner, set);
      post({ type: 'stash-load', owner });
      return () => set.delete(listener);
    },
    resync() {
      for (const [owner, { draft, at }] of [...unconfirmed]) post({ type: 'save-draft', owner, draft, ...wait(owner, draft, at), age: Math.max(0, Date.now() - at) });
      asked.clear();
      for (const [owner, set] of listeners) if (set.size > 0) load(owner);
      for (const [owner, set] of stashListeners) if (set.size > 0) post({ type: 'stash-load', owner });
    },
    receive(message) {
      if (message.type === 'got') for (const [owner, { mark }] of [...unconfirmed]) if (mark === message.held) confirmed(owner);
      if (message.type === 'stash') {
        if (message.parts === null) stashed.delete(message.owner);
        else stashed.add(message.owner);
        for (const listener of stashListeners.get(message.owner) ?? []) listener(message.parts);
      }
      if (message.type !== 'draft') return;
      if (message.typed === true && (unconfirmed.has(message.owner) || sameParts(message.draft, known.get(message.owner)))) return;
      if (message.load !== true) started.delete(message.owner);
      if (message.n !== undefined) {
        const savesThen = asked.get(message.n);
        asked.delete(message.n);
        if (savesThen !== (saves.get(message.owner) ?? 0)) return;
      }
      confirmed(message.owner);
      if (message.load === true && sameParts(message.draft, known.get(message.owner))) return;
      known.set(message.owner, message.draft);
      for (const listener of listeners.get(message.owner) ?? []) listener(message.draft);
      changed(message.owner);
    },
  };
}

export function useStash(link: DraftLink, owner: string): DraftPart[] | null {
  const [state, setState] = useState<{ owner: string; parts: DraftPart[] | null } | null>(null);
  useEffect(() => link.watchStash(owner, (parts) => setState({ owner, parts })), [link, owner]);
  return state?.owner === owner ? state.parts : null;
}

export function useDraft(link: DraftLink, owner: string): Draft | null {
  const [state, setState] = useState(() => ({ owner, draft: link.known(owner) }));
  useEffect(() => {
    const now = link.known(owner);
    setState((current) => (current.owner === owner && current.draft === now ? current : { owner, draft: now }));
    return link.watch(owner, (draft) => setState({ owner, draft }));
  }, [link, owner]);
  return state.owner === owner ? state.draft : null;
}
