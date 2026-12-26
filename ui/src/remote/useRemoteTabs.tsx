import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import type { DeviceSummary } from '@harness/protocol/devices';
import type { KeyRow } from '@harness/protocol/keys';
import type { PathMoves } from '@harness/protocol/network-paths';
import { awayForm, newSessionStateOf } from '@harness/protocol/launch';
import { hostKeys, joinedPages, pageIdOf, targetOf, type FrameOpen, type FrameState, type PathAsk, type PathDone } from '@harness/protocol/remote-frame';
import { placeless, remotePage, remoteTabOf, type RemoteTabState, type Tab } from '@harness/protocol/tabs';
import { noName } from '../chat/sends.ts';
import { DeviceIcon } from '../devices/icons.tsx';
import { peerKey } from '../devices/sidebar.ts';
import { isLive, StateDot, stateWords } from '../StateDot.tsx';
import type { TabLabel, TabMarks } from '../TabStrip.tsx';
import { frameAheadEvent, FramePlace, KeptFrame } from './framePlace.tsx';
import { RemoteFrame, type FoundText, type FrameUrl } from './RemoteFrame.tsx';
import { seated, type Slot, type Want } from './slots.ts';
import { remoteTabState, type LinkState } from './tabFace.ts';
import { touchFirst } from '../compact/mode.ts';
import { historyMs, holdKeys } from '../typeAhead.ts';
import type { HostNumbers } from './hostNumbers.ts';
import type { HostView } from './useHostView.ts';

type Peer = DeviceSummary & { online: boolean };

const answerMs = 30_000;

const keptLimit = 5;

const spareMs = 1500;

const newFrame = (): string => crypto.randomUUID().replaceAll('-', '');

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
  label(tab: Tab, before?: TabLabel): TabLabel | null;
  marks(tab: Tab, linkState: (device: string, session: string | undefined) => LinkState): TabMarks | null;
  view(tab: Tab): ReactNode;
  frameOf(tab: Tab): string | null;
  ahead(device: string, session: string): void;
  frames(tabs: readonly Tab[], shown: readonly string[], active: string | null): ReactNode;
  statusInFrame(state: RemoteTabState): boolean;
  key: string;
};

export type RemoteHost = {
  sessionLabel(device: string, session: string): TabLabel | null;
  projectName(device: string, folder: string): string;
  folderOf(device: string, session: string): string | null;
  isOwn(session: string): boolean;
  hasPage(id: string): boolean;
  activate(tab: string): void;
  menu(device: string, session: string, at: { x: number; y: number }): void;
  here: string;
  move(state: RemoteTabState, text: string): Promise<PathMoves>;
  openPath: ((device: string, ask: PathAsk) => Promise<PathDone>) | undefined;
  found(device: string, session: string): FoundText | undefined;
  numbers(device: string): HostNumbers;
  sent(tab: string): ReactNode;
  shown(tab: string): void;
};

export function useRemoteTabs(post: (message: ClientMessage) => void, rows: readonly KeyRow[], pageTitle: (id: string) => string, hostView: HostView, host: RemoteHost): RemoteTabs {
  const [peers, setPeers] = useState<Record<string, Peer>>({});
  const [faces, setFaces] = useState<Record<string, { target: string; state: FrameState | null; title: string; project?: string | undefined }>>({});
  const [spare, setSpare] = useState<{ device: string; session?: string } | null>(null);
  const loadedSpare = useRef<object | null>(null);
  const [ownLines, setOwnLines] = useState<ReadonlySet<string>>(new Set());
  const { openPath } = host;
  const waits = useRef(new Map<number, (answer: FrameUrl) => void>());
  const count = useRef(0);
  const slots = useRef<Slot[]>([]);
  const activeNow = useRef<string | null>(null);
  const placing = useRef<ReadonlySet<string>>(new Set());
  const lastNames = useRef(new Map<string, TabLabel>());
  const ended = useRef<ReadonlySet<string>>(new Set());
  const send = useRef(post);
  send.current = post;
  const keys = useMemo(() => hostKeys(rows), [rows]);
  const sessionKeys = useMemo(() => hostKeys(rows, true), [rows]);
  const receive = useCallback((message: ServerMessage) => {
    if (message.type === 'devices') setPeers(Object.fromEntries(message.devices.map((peer) => [peer.deviceId, { deviceId: peer.deviceId, name: peer.name, icon: peer.icon, color: peer.color, kind: peer.kind, online: peer.online }])));
    if (message.type === 'device-ticket-result') {
      waits.current.get(message.id)?.(message.url !== null ? { url: message.url } : { error: message.error ?? 'The Device gave no address.' });
      waits.current.delete(message.id);
    }
  }, []);
  const fail = useCallback(() => {
    for (const done of waits.current.values()) done({ error: 'The Harness is reconnecting. Try again in a moment.' });
    waits.current.clear();
  }, []);
  const ask = useCallback(
    (state: RemoteTabState, frame: string) =>
      new Promise<FrameUrl>((resolve) => {
        const id = ++count.current;
        const timer = setTimeout(() => {
          waits.current.delete(id);
          resolve({ error: 'The Harness did not answer. Try again.' });
        }, answerMs);
        waits.current.set(id, (answer) => {
          clearTimeout(timer);
          resolve(answer);
        });
        send.current({ type: 'device-ticket', id, device: state.device, view: state.view, ...(state.sessionId === undefined ? {} : { session: state.sessionId }), ...(state.at === undefined ? {} : { at: state.at }), ...(state.page === undefined ? {} : { page: state.page }), ...(state.folder === undefined ? {} : { folder: state.folder }), ...(state.place === undefined ? {} : { place: state.place }), ...(state.fresh === undefined ? {} : { fresh: state.fresh }), ...(state.form === undefined ? {} : { form: state.form }), ...(state.terminal === undefined ? {} : { terminal: state.terminal }), ...(state.view === 'session' ? { frame } : {}) });
      }),
    [],
  );
  const slotOf = (tab: Tab): Slot | undefined => slots.current.find((slot) => slot.tab === tab.id);
  const faceOf = (tab: Tab): { state: FrameState | null; title: string; project?: string | undefined } | undefined => {
    const slot = slotOf(tab);
    const face = slot === undefined ? undefined : faces[slot.id];
    return face?.target === slot?.target ? face : undefined;
  };
  const nameOf = (device: string): string => peers[device]?.name ?? 'Another Device';
  const label = (tab: Tab, before?: TabLabel): TabLabel | null => {
    const state = remoteTabOf(tab.page);
    if (state === null) return null;
    if (state.view === 'session' && state.sessionId !== undefined) {
      const key = peerKey(state.device, state.sessionId);
      const known = host.sessionLabel(state.device, state.sessionId);
      if (known !== null) lastNames.current.set(key, known);
      const last = lastNames.current.get(key);
      if (last !== undefined) return last;
    }
    const title = state.title ?? (faceOf(tab)?.title || undefined);
    if (state.view === 'session' && before !== undefined && (title ?? noName) === noName) return before;
    const project = state.view === 'session' ? faceOf(tab)?.project : state.page !== 'new-session' ? undefined : (state.project ?? (state.folder === undefined ? undefined : host.projectName(state.device, state.folder)));
    return { project: project ?? nameOf(state.device), name: title ?? (state.view === 'page' && state.page !== undefined ? pageTitle(pageIdOf(state.page)) : state.view === 'session' ? noName : nameOf(state.device)) };
  };
  const marks = (tab: Tab, linkState: (device: string, session: string | undefined) => LinkState): TabMarks | null => {
    const state = remoteTabOf(tab.page);
    const away = tab.page?.id === 'new-session' ? newSessionStateOf(tab.page.state).away : undefined;
    if (away !== undefined) return { icons: <TabDevice peer={peers[away.device]} device={away.device} /> };
    if (state === null) return null;
    const live = remoteTabState(linkState(state.device, state.view === 'session' ? state.sessionId : undefined), faceOf(tab)?.state ?? null);
    const peer = peers[state.device];
    return { dot: isLive(live) ? <StateDot state={live} tasks={false} /> : null, icons: <TabDevice peer={peer} device={state.device} />, words: [...stateWords(live), ...(peer === undefined ? [] : [`On ${peer.name}`])] };
  };
  const wantOf = (tab: Pick<Tab, 'id' | 'page'>): Want[] => {
    const state = remoteTabOf(tab.page);
    if (state === null || targetOf(state.view, state.sessionId, state.page, state) === null) return [];
    const bare = placeless(state);
    const kind = state.view === 'session' ? 'session' : state.view === 'page' && state.page !== 'new-session' && state.terminal === undefined ? 'page' : 'form';
    const target = JSON.stringify([state.device, targetOf(bare.view, bare.sessionId, bare.page, bare), state.round ?? 0]);
    return [{ tab: tab.id, kind, base: kind === 'form' ? target : JSON.stringify([state.device, state.page ?? null]), target, state }];
  };
  const openFrom = (state: RemoteTabState, { view, session, at, page, folder, text, terminal, newTab = false }: FrameOpen): ClientMessage | null => {
    const { device } = state;
    if (view === 'session') return session === undefined ? null : host.isOwn(session) ? { type: 'open-session', sessionId: session, at, newTab } : { type: 'open-remote', device, view, session, at, newTab };
    if (page === undefined) return null;
    if (page === 'new-session') {
      const place = folder ?? (state.view === 'session' && state.sessionId !== undefined ? host.folderOf(device, state.sessionId) : null);
      if (terminal === true) return place === null ? null : { type: 'open-remote', device, view, page, folder: place, fresh: true, terminal: newFrame() };
      return { type: 'tab-page', page: { id: page, state: awayForm(device, place) }, newTab: newTab || text !== undefined, ...(text === undefined ? {} : { text }) };
    }
    if (joinedPages.has(page) && host.hasPage(pageIdOf(page))) return { type: 'tab-page', page: { id: pageIdOf(page) }, newTab };
    return { type: 'open-remote', device, view, page, session, at, folder, newTab };
  };
  const mark = (marked: { current: ReadonlySet<string> }, slot: string, on: boolean): void => {
    marked.current = new Set([...marked.current].filter((id) => id !== slot).concat(on ? slot : []));
  };
  const leave = (message: ClientMessage | null, ms?: number): void => {
    if (message !== null && document.activeElement instanceof HTMLIFrameElement) holdKeys(ms);
    if (message !== null) send.current(message);
  };
  const content = ({ id: slot, tab, kind, target, state }: Slot, active: boolean): ReactNode => {
    const peer = peers[state.device];
    const bare = placeless(state);
    const isSession = state.view === 'session';
    const tell = (message: ClientMessage | null): void => (tab === null || message === null ? undefined : send.current(message));
    const frame = (
      <RemoteFrame
        frame={slot}
        target={target}
        kind={kind}
        place={kind === 'form' ? {} : { session: state.sessionId, at: state.at, folder: state.folder }}
        find={isSession && state.sessionId !== undefined ? host.found(state.device, state.sessionId) : undefined}
        device={nameOf(state.device)}
        online={peer?.online === true}
        active={active}
        keys={state.view === 'session' ? sessionKeys : keys}
        paths={{ here: host.here, move: (text) => host.move(state, text) }}
        hostView={hostView}
        numbers={host.numbers(state.device)}
        ask={() => ask(state, slot)}
        onPlaces={(places) => mark(placing, slot, places)}
        onEnded={(failed) => mark(ended, slot, failed)}
        sent={isSession && tab !== null ? host.sent(tab) : undefined}
        onClear={() => {
          if (tab !== null) host.shown(tab);
          if (isSession && !touchFirst()) wantSpare(state.device);
        }}
        typesAhead={state.view === 'session' && !touchFirst()}
        onStatus={(inHost) => state.view === 'session' && setOwnLines((current) => (current.has(state.device) === !inHost ? current : new Set(inHost ? [...current].filter((device) => device !== state.device) : [...current, state.device])))}
        onTitle={(title, face, given, session) => {
          if (tab === null || (session !== undefined && session !== state.sessionId)) return;
          const project = state.page === 'new-session' ? given : undefined;
          setFaces((current) => (JSON.stringify(current[slot]) === JSON.stringify({ target, state: face, title, project: given }) ? current : { ...current, [slot]: { target, state: face, title, project: given } }));
          if (bare !== state || (title !== '' && title !== state.title) || project !== state.project) tell({ type: 'tab-page-state', tab, page: remotePage, state: { ...bare, ...(title === '' ? {} : { title }), project } });
        }}
        onOpen={(open) => leave(tab === null ? null : openFrom(state, open))}
        onPath={openPath === undefined ? undefined : (ask) => openPath(state.device, ask)}
        onClosed={() => tell(tab === null ? null : { type: 'tab-close', tab })}
        onPressed={() => tab === null || active || host.activate(tab)}
        onBack={() => leave(tab === null ? null : { type: 'history', to: 'back', tab }, historyMs)}
        onForward={() => leave(tab === null ? null : { type: 'history', to: 'forward', tab }, historyMs)}
        onMenu={(session, at) => tab === null || host.menu(state.device, session, at)}
        onShown={() => tell(tab === null || bare === state ? null : { type: 'tab-page-state', tab, page: remotePage, state: bare })}
        onFollow={(session) => {
          if (tab === null || session === state.sessionId) return;
          if (state.view === 'session') tell({ type: 'open-remote', device: state.device, view: 'session', session, here: tab });
          else if (state.page === 'new-session') tell({ type: 'tab-page-state', tab, page: remotePage, state: { device: state.device, view: 'session', sessionId: session } satisfies RemoteTabState });
        }}
      />
    );
    if (state.view !== 'page' || state.page === undefined) return frame;
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-none items-center gap-2 px-1 pb-1.5 text-sm text-muted">
          <p data-testid="remote-page-device" className="flex min-w-0 flex-1 items-center gap-2">
            <DeviceIcon icon={peer?.icon} color={peer?.color} kind={peer?.kind} seed={state.device} size={14} offline={peer?.online === false} />
            <span className="min-w-0 truncate">
              {state.terminal !== undefined ? 'Terminal' : pageTitle(pageIdOf(state.page))} of <span className="text-text">{nameOf(state.device)}</span>
            </span>
          </p>
        </div>
        {frame}
      </div>
    );
  };
  const dropFrame = useCallback((id: string) => {
    setFaces(({ [id]: _gone, ...rest }) => rest);
    mark(placing, id, false);
    mark(ended, id, false);
  }, []);
  const spareTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const wantSpare = (device: string): void => {
    clearTimeout(spareTimer.current);
    spareTimer.current = setTimeout(() => setSpare({ device }), spareMs);
  };
  useEffect(() => () => clearTimeout(spareTimer.current), []);
  const frameOf = (tab: Tab): string | null => slotOf(tab)?.id ?? null;
  const ahead = (device: string, session: string): void => {
    const takers = slots.current.filter((slot) => slot.kind === 'session' && slot.state.device === device && placing.current.has(slot.id));
    const slot = takers.find((item) => item.tab !== null && item.tab === activeNow.current) ?? takers.findLast((item) => item.tab === null);
    if (slot !== undefined) window.dispatchEvent(new CustomEvent(frameAheadEvent, { detail: { frame: slot.id, session } }));
    else if (!touchFirst() && peers[device]?.online === true && !slots.current.some((item) => item.kind === 'session' && item.state.device === device)) setSpare({ device, session });
  };
  const view = (tab: Tab): ReactNode => {
    const slot = slotOf(tab);
    return slot === undefined ? <p className="m-auto text-muted">This Tab has nothing to show. Close it.</p> : <FramePlace key={slot.id} frame={slot.id} chat={slot.kind === 'session' && host.sent(tab.id) === undefined} />;
  };
  const frames = (tabs: readonly Tab[], shown: readonly string[], active: string | null): ReactNode => {
    activeNow.current = active;
    slots.current = seated(slots.current, tabs.flatMap(wantOf), shown, { limit: keptLimit, spare: spare !== null && peers[spare.device]?.online === true ? spare.device : null, first: spare?.session === undefined ? undefined : wantOf({ id: '', page: { id: remotePage, state: { device: spare.device, view: 'session', sessionId: spare.session } satisfies RemoteTabState } })[0], loads: spare !== loadedSpare.current, takes: (slot) => placing.current.has(slot), ended: (slot) => ended.current.has(slot), nextId: newFrame });
    loadedSpare.current = spare;
    return slots.current
      .toSorted((a, b) => (a.id < b.id ? -1 : 1))
      .map((slot) => (
        <KeptFrame key={slot.id} frame={slot.id} onDrop={dropFrame}>
          {content(slot, slot.tab !== null && slot.tab === active)}
        </KeptFrame>
      ));
  };
  const statusInFrame = (state: RemoteTabState): boolean => state.view === 'session' && ownLines.has(state.device);
  return { receive, fail, label, marks, view, frameOf, ahead, frames, statusInFrame, key: JSON.stringify([peers, faces]) };
}
