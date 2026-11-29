import { useEffect, useState } from 'react';
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import type { Draft, DraftPart } from '@harness/protocol/draft';

export type DraftLink = {
  watch(owner: string, listener: (draft: Draft) => void): () => void;
  receive(message: ServerMessage): void;
  watchStash(owner: string, listener: (parts: DraftPart[] | null) => void): () => void;
  save(owner: string, draft: Draft): void;
  known(owner: string): Draft | null;
  resync(): void;
};

export function createDraftLink(post: (message: ClientMessage) => void): DraftLink {
  const listeners = new Map<string, Set<(draft: Draft) => void>>();
  const stashListeners = new Map<string, Set<(parts: DraftPart[] | null) => void>>();
  const unconfirmed = new Map<string, Draft>();
  const known = new Map<string, Draft>();
  const saves = new Map<string, number>();
  const asked = new Map<string, number[]>();
  const load = (owner: string): void => {
    asked.set(owner, [...(asked.get(owner) ?? []), saves.get(owner) ?? 0]);
    post({ type: 'draft-load', owner });
  };
  return {
    save(owner, draft) {
      known.set(owner, draft);
      saves.set(owner, (saves.get(owner) ?? 0) + 1);
      unconfirmed.set(owner, draft);
      post({ type: 'save-draft', owner, draft });
    },
    known: (owner) => known.get(owner) ?? null,
    watch(owner, listener) {
      const set = listeners.get(owner) ?? new Set();
      set.add(listener);
      listeners.set(owner, set);
      load(owner);
      return () => set.delete(listener);
    },
    watchStash(owner, listener) {
      const set = stashListeners.get(owner) ?? new Set();
      set.add(listener);
      stashListeners.set(owner, set);
      post({ type: 'stash-load', owner });
      return () => set.delete(listener);
    },
    resync() {
      for (const [owner, draft] of unconfirmed) post({ type: 'save-draft', owner, draft });
      asked.clear();
      for (const [owner, set] of listeners) if (set.size > 0) load(owner);
      for (const [owner, set] of stashListeners) if (set.size > 0) post({ type: 'stash-load', owner });
    },
    receive(message) {
      if (message.type === 'stash') for (const listener of stashListeners.get(message.owner) ?? []) listener(message.parts);
      if (message.type !== 'draft') return;
      if (message.load === true && (asked.get(message.owner)?.shift() ?? saves.get(message.owner) ?? 0) !== (saves.get(message.owner) ?? 0)) return;
      unconfirmed.delete(message.owner);
      if (message.load === true && JSON.stringify(message.draft) === JSON.stringify(known.get(message.owner))) return;
      known.set(message.owner, message.draft);
      for (const listener of listeners.get(message.owner) ?? []) listener(message.draft);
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
  useEffect(() => link.watch(owner, (draft) => setState({ owner, draft })), [link, owner]);
  return state.owner === owner ? state.draft : null;
}
