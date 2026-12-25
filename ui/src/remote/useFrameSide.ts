import { useEffect, useRef } from 'react';
import type { ClientMessage } from '@harness/protocol';
import { firstOpenOf, followOf, type FrameState, type RemoteTarget } from '@harness/protocol/remote-frame';
import type { SessionState } from '@harness/protocol/sessions';
import type { TabsState } from '@harness/protocol/tabs';
import { remote } from '../bridge.ts';
import { frameLink } from './frameLink.ts';

const faceOf = (state: SessionState | undefined): FrameState | null => (state === undefined ? null : { state: state.state, needs: state.needs?.kind ?? null, unread: state.unread === true, busy: state.busy });

const mostOpens = 5;

export function takeSession(target: Extract<RemoteTarget, { view: 'session' }>, session: string): void {
  target.session = session;
  const next = new URL(window.location.href);
  next.searchParams.set('session', session);
  next.searchParams.delete('at');
  window.history.replaceState(null, '', next);
}

export function useFrameSide(tabs: TabsState | null, named: boolean, title: string, project: string | null, state: SessionState | undefined, post: (message: ClientMessage) => void, focus: () => boolean): void {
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
    if (remote?.view !== 'session' || tabs === null || opens.current < mostOpens) return;
    const { session } = remote;
    const active = tabs.tabs.find((tab) => tab.id === tabs.active);
    if (active === undefined || active.page !== null || active.sessionId === null || active.sessionId === session) return;
    if (tabs.tabs.some((tab) => tab.id !== active.id && tab.sessionId === session)) {
      latest.current.post({ type: 'open-session', sessionId: active.sessionId, newTab: true });
      latest.current.post({ type: 'tab-close', tab: active.id });
    } else {
      frameLink?.moved(active.sessionId);
      takeSession(remote, active.sessionId);
    }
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
  const session = remote?.view === 'session' ? remote.session : null;
  const arrived = useRef(false);
  const active = tabs?.tabs.find((tab) => tab.id === tabs.active);
  arrived.current ||= named && remote !== null && active !== undefined && firstOpenOf(remote, active) === null;
  useEffect(() => (arrived.current ? frameLink?.title(title, JSON.parse(face) as FrameState | null, project) : undefined), [arrived.current, title, face, project, session]);
  useEffect(
    () =>
      frameLink?.onFocus(() => {
        if (!latest.current.focus() && (document.activeElement === null || document.activeElement === document.body)) document.querySelector<HTMLElement>('[data-testid="page"]')?.focus();
      }),
    [],
  );
}
