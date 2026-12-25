import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientMessage, PaneState } from '@harness/protocol';
import type { TerminalsState } from '@harness/protocol/terminals';

export type PaneChange = Extract<ClientMessage, { type: 'pane' }>;

const noPane: PaneState = { pane: null, width: null, fill: true, states: {} };

export const paneAfter = (before: PaneState = noPane, { pane, state }: PaneChange): PaneState => ({ ...before, ...(pane === undefined ? {} : { pane }), ...(state === undefined ? {} : { states: { ...before.states, [state.pane]: state.value } }) });

export type PhonePanes = { panes: Record<string, PaneState>; change(message: PaneChange): void; terminal: string | null; showTerminal(owner: string | null): void };

export function usePhonePanes(terminals: TerminalsState['terminals']): PhonePanes {
  const [panes, setPanes] = useState<Record<string, PaneState>>({});
  const [terminal, showTerminal] = useState<string | null>(null);
  const change = useCallback((message: PaneChange): void => setPanes((current) => ({ ...current, [message.sessionId]: paneAfter(current[message.sessionId], message) })), []);
  const live = terminal === null ? 0 : terminals.filter((item) => item.sessionId === terminal).length;
  const before = useRef({ terminal, live });
  useEffect(() => {
    const last = before.current;
    before.current = { terminal, live };
    if (last.terminal === terminal && last.live > 0 && live === 0) showTerminal(null);
  }, [terminal, live]);
  return { panes, change, terminal, showTerminal };
}
