import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import type { DeviceSummary } from '@harness/protocol/devices';
import type { KeyRow } from '@harness/protocol/keys';
import { hostKeys, pageIdOf, targetOf, type FrameState, type RemoteTarget } from '@harness/protocol/remote-frame';
import { remotePage, remoteTabOf, type RemoteTabState, type Tab } from '@harness/protocol/tabs';
import { DeviceIcon } from '../devices/icons.tsx';
import { isLive, StateDot } from '../StateDot.tsx';
import type { TabLabel, TabMarks } from '../TabStrip.tsx';
import { Icon } from '../icons.tsx';
import { Spinner } from '../Spinner.tsx';
import { FramePlace, KeptFrame, keptFrames } from './framePlace.tsx';
import { RemoteFrame, type FrameUrl } from './RemoteFrame.tsx';
import { remoteTabState, type LinkState } from './tabFace.ts';
import { useFormHosts, type FormSource } from './useFormHosts.ts';
import type { HostView } from './useHostView.ts';

type Peer = DeviceSummary & { online: boolean };

const answerMs = 30_000;

const keptLimit = 5;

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
  marks(tab: Tab, linkState: (device: string, session: string | undefined) => LinkState): TabMarks | null;
  view(tab: Tab): ReactNode;
  frames(tabs: readonly Tab[], shown: readonly string[], active: string | null): ReactNode;
  back(tab: Tab): boolean;
  key: string;
};

export function useRemoteTabs(post: (message: ClientMessage) => void, rows: readonly KeyRow[], pageTitle: (id: string) => string, hostView: HostView, sessionName: (device: string, session: string) => string | null, forms: Omit<FormSource, 'post' | 'nameOf'>): RemoteTabs {
  const [peers, setPeers] = useState<Record<string, Peer>>({});
  const [faces, setFaces] = useState<Record<string, FrameState | null>>({});
  const waits = useRef(new Map<number, (answer: FrameUrl) => void>());
  const count = useRef(0);
  const kept = useRef<string[]>([]);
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
        send.current({ type: 'device-ticket', id, device: state.device, view: state.view, ...(state.sessionId === undefined ? {} : { session: state.sessionId }), ...(state.page === undefined ? {} : { page: state.page }), ...(state.folder === undefined ? {} : { folder: state.folder }), ...(state.place === undefined ? {} : { place: state.place }), ...(state.fresh === undefined ? {} : { fresh: state.fresh }), ...(state.form === undefined ? {} : { form: state.form }) });
      }),
    [],
  );
  const nameOf = (device: string): string => peers[device]?.name ?? 'Another Device';
  const formHosts = useFormHosts({ ...forms, post, nameOf });
  const label = (tab: Tab): TabLabel | null => {
    const state = remoteTabOf(tab.page);
    return state === null ? null : { project: nameOf(state.device), name: state.title ?? (state.view === 'page' && state.page !== undefined ? pageTitle(pageIdOf(state.page)) : state.view === 'session' ? ((state.sessionId === undefined ? null : sessionName(state.device, state.sessionId)) ?? 'Session') : nameOf(state.device)) };
  };
  const marks = (tab: Tab, linkState: (device: string, session: string | undefined) => LinkState): TabMarks | null => {
    const state = remoteTabOf(tab.page);
    if (state === null) return null;
    const live = remoteTabState(linkState(state.device, state.view === 'session' ? state.sessionId : undefined), faces[tab.id] ?? null);
    return { dot: isLive(live) ? <StateDot state={live} tasks={false} /> : null, icons: <TabDevice peer={peers[state.device]} device={state.device} /> };
  };
  const content = (tab: Tab, active: boolean): ReactNode => {
    const state = remoteTabOf(tab.page);
    const target = state === null ? null : targetOf(state.view, state.sessionId, state.page, state);
    if (state === null || target === null) return <p className="m-auto text-muted">This remote Tab names no Session and no page.</p>;
    const peer = peers[state.device];
    const isForm = state.view === 'page' && state.form !== undefined;
    const frame = (
      <RemoteFrame
        key={tab.id}
        target={JSON.stringify([state.device, target])}
        device={nameOf(state.device)}
        online={peer?.online === true}
        active={active}
        keys={keys}
        hostView={hostView}
        ask={() => ask(state)}
        onTitle={(title, face) => {
          setFaces((current) => (JSON.stringify(current[tab.id] ?? null) === JSON.stringify(face) ? current : { ...current, [tab.id]: face }));
          if (title !== '' && title !== state.title) send.current({ type: 'tab-page-state', tab: tab.id, page: remotePage, state: { ...state, title } });
        }}
        onOpen={(next: Exclude<RemoteTarget, { view: 'window' }>) => send.current({ type: 'open-remote', device: state.device, ...(next.view === 'session' ? { view: 'session', session: next.session } : { view: 'page', page: next.page }) })}
        onBack={() => send.current({ type: 'history', to: 'back', tab: tab.id })}
        onFollow={(session) => {
          if (isForm) formHosts.followed(tab.id);
          if (state.view === 'page' && state.page === 'new-session') send.current({ type: 'tab-page-state', tab: tab.id, page: remotePage, state: { device: state.device, view: 'session', sessionId: session } satisfies RemoteTabState });
        }}
        form={isForm ? { ready: (takes, answer) => formHosts.ready(tab.id, state, takes, answer), closed: () => formHosts.closed(tab.id), typed: (text) => formHosts.typed(tab.id, text), typedOf: () => formHosts.typedOf(tab.id), hand: () => formHosts.hand(tab.id), take: (message) => formHosts.take(tab.id, message) } : undefined}
      />
    );
    if (state.view !== 'page' || state.page === undefined) return frame;
    const lines = [
      ...(isForm && peer?.online === false ? [`${nameOf(state.device)} is offline. Your text and your files are safe: Back to this PC shows them.`] : []),
      ...(isForm ? formHosts.left(tab.id).map((file) => `${file.name} stays on this PC: ${file.why}.`) : []),
      ...(state.page === 'new-session' && !isForm && formHosts.older(state.device) ? [`${nameOf(state.device)} runs an older Harness, so your text and your files stay in the New Session Tab of this PC.`] : []),
    ];
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-none items-center gap-2 px-4 pt-2.5 pb-1 text-[12px] text-muted">
          <p data-testid="remote-page-device" className="flex min-w-0 flex-1 items-center gap-2">
            <DeviceIcon icon={peer?.icon} color={peer?.color} kind={peer?.kind} seed={state.device} size={14} offline={peer?.online === false} />
            <span className="min-w-0 truncate">
              {pageTitle(pageIdOf(state.page))} of <span className="text-text">{nameOf(state.device)}</span>
            </span>
          </p>
          {isForm && (
            <button type="button" aria-busy={formHosts.leaving(tab.id) || undefined} onClick={() => formHosts.back(tab.id)} className="flex flex-none items-center gap-1.5 rounded-[3px] px-2 py-0.5 hover:bg-hover hover:text-text">
              {formHosts.leaving(tab.id) ? <Spinner /> : <Icon name="right" className="size-3 rotate-180" />}
              Back to this PC
            </button>
          )}
        </div>
        {lines.map((line) => (
          <p key={line} role="status" data-testid="remote-page-note" className="flex-none px-4 pb-1 text-[12px] text-acc2">
            {line}
          </p>
        ))}
        {frame}
      </div>
    );
  };
  const dropFace = useCallback((id: string) => setFaces(({ [id]: _gone, ...rest }) => rest), []);
  const view = (tab: Tab): ReactNode => <FramePlace key={tab.id} tab={tab.id} />;
  const frames = (tabs: readonly Tab[], shown: readonly string[], active: string | null): ReactNode => {
    const remotes = new Map(tabs.flatMap((tab) => (remoteTabOf(tab.page) === null ? [] : [[tab.id, tab] as const])));
    kept.current = keptFrames(kept.current, shown, new Set(remotes.keys()), keptLimit);
    return kept.current.toSorted().map((id) => (
      <KeptFrame key={id} tab={id} onDrop={dropFace}>
        {content(remotes.get(id) as Tab, id === active)}
      </KeptFrame>
    ));
  };
  const back = (tab: Tab): boolean => {
    const state = remoteTabOf(tab.page);
    const isForm = state?.view === 'page' && state.form !== undefined;
    if (isForm) formHosts.back(tab.id);
    return isForm;
  };
  return { receive, fail, label, marks, view, frames, back, key: JSON.stringify([peers, faces]) };
}
