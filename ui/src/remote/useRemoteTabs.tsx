import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import type { DeviceSummary } from '@harness/protocol/devices';
import type { KeyRow } from '@harness/protocol/keys';
import { hostKeys, pageIdOf, targetOf, type FrameState, type RemoteTarget } from '@harness/protocol/remote-frame';
import type { SessionState } from '@harness/protocol/sessions';
import { remoteTabOf, type RemoteTabState, type Tab } from '@harness/protocol/tabs';
import { DeviceIcon } from '../devices/icons.tsx';
import { isLive, StateDot } from '../StateDot.tsx';
import type { TabLabel, TabMarks } from '../TabStrip.tsx';
import { RemoteFrame, type FrameUrl } from './RemoteFrame.tsx';
import type { HostView } from './useHostView.ts';

type Peer = DeviceSummary & { online: boolean };

const answerMs = 30_000;

const stateOf = (face: FrameState): SessionState => ({ state: face.state, needs: face.needs === null ? null : { kind: face.needs, detail: null }, tasks: false, busy: face.busy, turnEnd: null, unread: face.unread });

function TabDevice({ peer, device }: { peer: Peer | undefined; device: string }) {
  return (
    <span data-testid="tab-device" title={peer === undefined ? 'Another Device' : `${peer.name}${peer.online ? '' : ' (offline)'}`} className="flex items-center">
      <DeviceIcon icon={peer?.icon} color={peer?.color} kind={peer?.kind} seed={device} size={13} offline={peer?.online === false} />
    </span>
  );
}

export type RemoteTabs = {
  receive(message: ServerMessage): void;
  fail(): void;
  label(tab: Tab): TabLabel | null;
  marks(tab: Tab): TabMarks | null;
  view(tab: Tab, active: boolean): ReactNode;
  key: string;
};

export function useRemoteTabs(post: (message: ClientMessage) => void, rows: readonly KeyRow[], pageTitle: (id: string) => string, hostView: HostView): RemoteTabs {
  const [peers, setPeers] = useState<Record<string, Peer>>({});
  const [faces, setFaces] = useState<Record<string, FrameState | null>>({});
  const waits = useRef(new Map<number, (answer: FrameUrl) => void>());
  const count = useRef(0);
  const send = useRef(post);
  send.current = post;
  const keys = useMemo(() => hostKeys(rows), [rows]);
  const receive = useCallback((message: ServerMessage) => {
    if (message.type === 'devices') setPeers(Object.fromEntries(message.devices.map((peer) => [peer.deviceId, { deviceId: peer.deviceId, name: peer.name, icon: peer.icon, color: peer.color, kind: peer.kind, online: peer.online }])));
    if (message.type === 'device-ticket-result') {
      waits.current.get(message.id)?.(message.url !== null ? { url: message.url } : { error: message.error ?? 'The Device gave no address.' });
      waits.current.delete(message.id);
    }
  }, []);
  const fail = useCallback(() => {
    for (const done of waits.current.values()) done({ error: 'The engine server is not connected. Try again.' });
    waits.current.clear();
  }, []);
  const ask = useCallback(
    (state: RemoteTabState) =>
      new Promise<FrameUrl>((resolve) => {
        const id = ++count.current;
        const timer = setTimeout(() => {
          waits.current.delete(id);
          resolve({ error: 'The engine server gave no answer. Try again.' });
        }, answerMs);
        waits.current.set(id, (answer) => {
          clearTimeout(timer);
          resolve(answer);
        });
        send.current({ type: 'device-ticket', id, device: state.device, view: state.view, ...(state.sessionId === undefined ? {} : { session: state.sessionId }), ...(state.page === undefined ? {} : { page: state.page }), ...(state.folder === undefined ? {} : { folder: state.folder }) });
      }),
    [],
  );
  const nameOf = (device: string): string => peers[device]?.name ?? 'Another Device';
  const label = (tab: Tab): TabLabel | null => {
    const state = remoteTabOf(tab.page);
    return state === null ? null : { project: nameOf(state.device), name: state.title ?? (state.view === 'page' && state.page !== undefined ? pageTitle(pageIdOf(state.page)) : state.view === 'session' ? 'Session' : nameOf(state.device)) };
  };
  const marks = (tab: Tab): TabMarks | null => {
    const state = remoteTabOf(tab.page);
    if (state === null) return null;
    const face = faces[tab.id];
    return { dot: face != null && isLive(stateOf(face)) ? <StateDot state={stateOf(face)} tasks={false} /> : null, icons: <TabDevice peer={peers[state.device]} device={state.device} /> };
  };
  const view = (tab: Tab, active: boolean): ReactNode => {
    const state = remoteTabOf(tab.page);
    const target = state === null ? null : targetOf(state.view, state.sessionId, state.page, state.folder);
    if (state === null || target === null) return <p className="m-auto text-muted">This remote Tab names no Session and no page.</p>;
    const peer = peers[state.device];
    const frame = (
      <RemoteFrame
        key={tab.id}
        target={JSON.stringify([state.device, target])}
        device={nameOf(state.device)}
        active={active}
        keys={keys}
        hostView={hostView}
        ask={() => ask(state)}
        onTitle={(title, face) => {
          setFaces((current) => (JSON.stringify(current[tab.id] ?? null) === JSON.stringify(face) ? current : { ...current, [tab.id]: face }));
          if (title !== '' && title !== state.title) send.current({ type: 'tab-page-state', tab: tab.id, state: { ...state, title } });
        }}
        onOpen={(next: Exclude<RemoteTarget, { view: 'window' }>) => send.current({ type: 'open-remote', device: state.device, ...(next.view === 'session' ? { view: 'session', session: next.session } : { view: 'page', page: next.page }) })}
        onFollow={(session) => {
          if (state.view === 'page' && state.page === 'new-session') send.current({ type: 'tab-page-state', tab: tab.id, state: { device: state.device, view: 'session', sessionId: session } satisfies RemoteTabState });
        }}
      />
    );
    if (state.view !== 'page' || state.page === undefined) return frame;
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <p data-testid="remote-page-device" className="flex flex-none items-center gap-2 px-4 pt-2.5 pb-1 text-[12px] text-muted">
          <DeviceIcon icon={peer?.icon} color={peer?.color} kind={peer?.kind} seed={state.device} size={14} offline={peer?.online === false} />
          <span className="min-w-0 truncate">
            {pageTitle(pageIdOf(state.page))} of <span className="text-text">{nameOf(state.device)}</span>
          </span>
        </p>
        {frame}
      </div>
    );
  };
  return { receive, fail, label, marks, view, key: JSON.stringify([peers, faces]) };
}
