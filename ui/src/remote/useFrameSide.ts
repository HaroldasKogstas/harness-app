import { useEffect, useRef } from 'react';
import type { ClientMessage } from '@harness/protocol';
import { firstOpenOf, followOf, type FrameState } from '@harness/protocol/remote-frame';
import type { SessionState } from '@harness/protocol/sessions';
import type { TabsState } from '@harness/protocol/tabs';
import { remote } from '../bridge.ts';
import { frameLink } from './frameLink.ts';

const faceOf = (state: SessionState | undefined): FrameState | null => (state === undefined ? null : { state: state.state, needs: state.needs?.kind ?? null, unread: state.unread === true, busy: state.busy });

const mostOpens = 5;

export function useFrameSide(tabs: TabsState | null, title: string, project: string | null, state: SessionState | undefined, post: (message: ClientMessage) => void, focus: () => void): void {
  const opens = useRef(0);
  const armed = useRef(false);
  const latest = useRef({ post, focus });
  latest.current = { post, focus };
  useEffect(() => {
    if (remote === null || tabs === null || opens.current >= mostOpens) return;
    const at = opens.current === 0 && remote.view === 'session' ? remote.at : undefined;
    const message: ClientMessage | null = at !== undefined && remote.view === 'session' ? { type: 'open-session', sessionId: remote.session, at } : firstOpenOf(remote, tabs.tabs.find((tab) => tab.id === tabs.active));
    opens.current = message === null || remote.view !== 'session' ? mostOpens : opens.current + 1;
    if (message !== null) latest.current.post(message);
  }, [tabs]);
  useEffect(() => {
    if (remote === null || tabs === null) return;
    const next = followOf(remote, tabs.tabs.find((tab) => tab.id === tabs.active), armed.current);
    armed.current = next.armed;
    if (next.session !== null) frameLink?.follow(next.session);
  }, [tabs]);
  const filled = useRef(false);
  useEffect(() => {
    if (remote?.view !== 'page' || remote.terminal === undefined || tabs === null) return;
    if (tabs.tabs.length > 0) filled.current = true;
    else if (filled.current) frameLink?.closed();
  }, [tabs]);
  const face = JSON.stringify(faceOf(state));
  useEffect(() => frameLink?.title(title, JSON.parse(face) as FrameState | null, project), [title, face, project]);
  useEffect(
    () =>
      frameLink?.onFocus(() => {
        latest.current.focus();
        if (document.activeElement === null || document.activeElement === document.body) document.querySelector<HTMLElement>('[data-testid="page"]')?.focus();
      }),
    [],
  );
}
