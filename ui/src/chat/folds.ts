import { useContext, useEffect, useState } from 'react';
import type { TranscriptView } from '@harness/protocol/settings';
import { ChatContext, type Folds } from './context.ts';

export type FoldPart = 'work' | 'tool-output' | 'thinking' | 'subagent-tools' | 'report' | 'compaction-summary' | 'skill-text' | 'hooks' | 'side-path' | 'long-prompt' | 'agent-list' | 'question-options' | 'side-question';

const parts: readonly FoldPart[] = ['work', 'tool-output', 'thinking', 'subagent-tools', 'report', 'compaction-summary', 'skill-text', 'hooks', 'side-path', 'long-prompt', 'agent-list', 'question-options', 'side-question'];

const all = (open: boolean): Record<FoldPart, boolean> => Object.fromEntries(parts.map((part) => [part, open])) as Record<FoldPart, boolean>;

export const foldTable: Record<TranscriptView, Record<FoldPart, boolean>> = {
  normal: all(false),
  thinking: { ...all(false), work: true, thinking: true },
  verbose: all(true),
};

export function useFocusFold(id: string, setOpen: (open: boolean) => void): void {
  const { focus } = useContext(ChatContext);
  useEffect(() => {
    if (focus !== null && ((focus.open && focus.row === id) || focus.folds?.includes(id) === true)) setOpen(true);
  }, [focus, id]);
}

const stores = new WeakMap<object, Folds>();

export function foldsOf(owner: object): Folds {
  const store = stores.get(owner) ?? new Map();
  stores.set(owner, store);
  return store;
}

export function useFold(part: FoldPart, id: string, open = false): [boolean, (open: boolean) => void] {
  const { view, sessionId = '', folds } = useContext(ChatContext);
  const key = `${sessionId}\n${part}\n${id}`;
  const [toggled, setToggled] = useState(() => folds?.get(key) ?? null);
  const current = toggled !== null && toggled.view === view ? toggled.open : open || foldTable[view][part];
  return [
    current,
    (next) => {
      folds?.set(key, { view, open: next });
      setToggled({ view, open: next });
    },
  ];
}
