import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { noMoves, type PathMoves, type PathStay } from '@harness/protocol/network-paths';
import { FrameMessage, hostKeyOf, type FrameOpen, type FrameState, type HostKeys, type HostMessage, type PathAsk, type PathDone } from '@harness/protocol/remote-frame';
import { onNetwork, phoneApp } from '../bridge.ts';
import { HostStays } from '../PathStays.tsx';
import { closeAllPopups } from '../popups.ts';
import { editable, giveKeys } from '../typeAhead.ts';
import { Wait, waitDelayMs } from '../Wait.tsx';
import { frameAheadEvent, frameRailEvent, frameRailPartEvent, setFrameClear, setFrameNote, usePlaced } from './framePlace.tsx';
import { frameHeld, frameInput } from './newPage.ts';
import type { SlotKind } from './slots.ts';
import { frameBar, frameDepth, hostBar, onPopFrame, ownSound, pressBar, type FrameBar } from '../compact/frameBar.ts';
import { usePhone } from '../compact/mode.ts';
import { useUncovered } from '../shown.tsx';
import { createRelay, type HostNumbers, type Relay } from './hostNumbers.ts';
import type { HostView } from './useHostView.ts';
import { useTypeOver } from './useTypeOver.tsx';

export type FrameUrl = { url: string } | { error: string };

export type Placed = { session?: string | undefined; at?: string | undefined; folder?: string | undefined };

export type FoundText = { id: number; query: string; at?: string | undefined };

const sentFinds = new Set<number>();

const slowMs = 4000;

const againMs = [10_000, 20_000, 40_000, 60_000];

const failedAgainMs = 10_000;

const recentMs = 2000;

const offlineMs = 3000;

const deadPageMs = 1000;

const deadPageTries = 15;

const olderAppTries = 2;

export const unknownPcText = (device: string): string => `The Harness app on this phone does not know ${device} yet. Close the app and open it again: it asks to add ${device}. Or open the menu of the app and tap "Add a PC".`;

const clearMs = 1200;

const standInMs = 6000;

const phoneWordsMs = 1000;

const reloadKey = 'harness-frame-reload';

function originOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.origin : null;
  } catch {
    return null;
  }
}

document.addEventListener('securitypolicyviolation', (event) => {
  const origin = event.effectiveDirective === 'frame-src' ? originOf(event.blockedURI) : null;
  if (origin === null || sessionStorage.getItem(reloadKey) === origin) return;
  sessionStorage.setItem(reloadKey, origin);
  location.reload();
});

export function RemoteFrame({
  frame: name,
  target,
  kind,
  place,
  find,
  device,
  online,
  active,
  keys,
  paths,
  hostView,
  numbers,
  ask,
  onTitle,
  onStatus,
  onOpen,
  onPath,
  onFollow,
  onBack,
  onForward,
  onMenu,
  onShown,
  onClosed,
  onPressed,
  onPlaces,
  onClear,
  onEnded,
  typesAhead = false,
  sent,
}: {
  frame: string;
  target: string;
  kind: SlotKind;
  place: Placed;
  find?: FoundText | undefined;
  device: string;
  online: boolean;
  active: boolean;
  keys: HostKeys;
  paths?: { here: string; move(text: string): Promise<PathMoves> };
  hostView: HostView;
  numbers?: HostNumbers | undefined;
  ask(): Promise<FrameUrl>;
  onTitle(title: string, state: FrameState | null, project: string | undefined, session: string | undefined): void;
  onStatus(inHost: boolean): void;
  onOpen(open: FrameOpen): void;
  onPath?: ((ask: PathAsk) => Promise<PathDone>) | undefined;
  onFollow(session: string): void;
  onBack(): void;
  onForward(): void;
  onMenu(session: string, at: { x: number; y: number }): void;
  onShown(): void;
  onClosed(): void;
  onPressed(): void;
  onPlaces(places: boolean): void;
  onClear(): void;
  onEnded(ended: boolean): void;
  typesAhead?: boolean;
  sent?: ReactNode;
}) {
  const visible = usePlaced(name);
  const phone = usePhone();
  const standsIn = kind === 'session' && !phone;
  const [stays, setStays] = useState<readonly PathStay[]>([]);
  const mover = useRef({ out: false, active, move: paths?.move });
  Object.assign(mover.current, { active, move: paths?.move });
  useEffect(() => setStays([]), [target, active]);
  const [round, setRound] = useState(0);
  const [answer, setAnswer] = useState<FrameUrl | null>(null);
  const [ready, setReady] = useState(false);
  const [places, setPlaces] = useState(false);
  const [loads, setLoads] = useState(0);
  const [clear, setClear] = useState(false);
  const [late, setLate] = useState(false);
  const empty = kind === 'page' && place.session === undefined && place.folder === undefined;
  const placeKey = kind === 'page' ? JSON.stringify([target, place]) : target;
  const loadedFor = useRef(target);
  const loadedPlace = useRef<string | null>(null);
  const placedFor = useRef('');
  const jumpedTo = useRef<string | undefined>(undefined);
  const seen = useRef(false);
  const placeCount = useRef(0);
  const [takesRail, setTakesRail] = useState(false);
  const [takesTyped, setTakesTyped] = useState(false);
  const [ownLine, setOwnLine] = useState(false);
  const [slow, setSlow] = useState(false);
  const [offline, setOffline] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const deadPages = useRef(0);
  const rounds = useRef(0);
  const refused = useRef(false);
  const answeredAt = useRef(0);
  const endedAt = useRef(0);
  const [bar, setBar] = useState<FrameBar>(null);
  const [depth, setDepth] = useState(0);
  const takesBack = useUncovered() && active && visible && clear;
  const host = hostBar.use();
  const framed = frameBar.use() !== null;
  const frame = useRef<HTMLIFrameElement>(null);
  const origin = answer !== null && 'url' in answer ? originOf(answer.url) : null;
  const send = (message: HostMessage): void => {
    if (origin !== null) frame.current?.contentWindow?.postMessage(message, origin);
  };
  const relay = useRef<Relay | null>(null);
  const typeOver = useTypeOver({ on: typesAhead, active, ready: ready && origin !== null, session: place.session ?? '', device, frame, send });
  const handlers = useRef({ ask, onTitle, onStatus, onOpen, onPath, onFollow, onBack, onForward, onMenu, onShown, onClosed, onPressed, onPlaces, onClear, onEnded, keys, hostView, device, typeOver, place, find, placeKey, visible });
  handlers.current = { ask, onTitle, onStatus, onOpen, onPath, onFollow, onBack, onForward, onMenu, onShown, onClosed, onPressed, onPlaces, onClear, onEnded, keys, hostView, device, typeOver, place, find, placeKey, visible };
  useEffect(() => {
    if (target === loadedFor.current || (kind !== 'form' && (places || !ready) && answer !== null && 'url' in answer)) return;
    loadedFor.current = target;
    setRound((count) => count + 1);
  }, [target, ready, places, answer]);
  useEffect(() => {
    let live = true;
    loadedFor.current = target;
    loadedPlace.current = handlers.current.placeKey;
    placedFor.current = '';
    setAnswer(null);
    setReady(false);
    setPlaces(false);
    setClear(false);
    setLoaded(false);
    setBar(null);
    setDepth(0);
    handlers.current.typeOver.loaded(true, false);
    handlers.current.ask().then(
      (result) => {
        if (!live) return;
        const origin = 'url' in result ? originOf(result.url) : null;
        refused.current = 'error' in result;
        answeredAt.current = Date.now();
        if ('url' in result && origin === null) setAnswer({ error: 'The address of the Device is not valid.' });
        else if (origin !== null && phoneApp()?.knows?.(origin) === false) setAnswer({ error: unknownPcText(handlers.current.device) });
        else setAnswer(result);
      },
      (error: unknown) => live && setAnswer({ error: String(error) }),
    );
    return () => {
      live = false;
    };
  }, [round]);
  useEffect(() => {
    if (online) return setOffline(false);
    const timer = setTimeout(() => setOffline(true), offlineMs);
    return () => clearTimeout(timer);
  }, [online]);
  const failed = answer !== null && 'error' in answer;
  const failedOffline = useRef(false);
  useEffect(() => {
    if (!failed) failedOffline.current = false;
    else if (!online) failedOffline.current = true;
    else if (failedOffline.current) setRound((count) => count + 1);
  }, [failed, online]);
  useEffect(() => {
    if (ready || failed) return;
    const timer = setTimeout(() => setSlow(true), slowMs);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [ready, failed, target]);
  useEffect(() => {
    if (ready) rounds.current = 0;
    if (ready || failed) return;
    const timer = setTimeout(() => {
      rounds.current++;
      setRound((count) => count + 1);
    }, againMs[Math.min(rounds.current, againMs.length - 1)]);
    return () => clearTimeout(timer);
  }, [ready, failed, round]);
  useEffect(() => {
    if (!failed || !visible || !refused.current) return;
    const again = async (): Promise<void> => {
      const result = await handlers.current.ask();
      answeredAt.current = Date.now();
      setAnswer((now) => (now !== null && 'error' in now && JSON.stringify(now) !== JSON.stringify(result) ? result : now));
    };
    if (Date.now() - answeredAt.current > recentMs) void again();
    const timer = setInterval(() => void again(), failedAgainMs);
    return () => clearInterval(timer);
  }, [failed, visible]);
  useEffect(() => {
    if (ready) deadPages.current = 0;
    if (!loaded || ready || deadPages.current >= deadPageTries) return;
    const app = phoneApp();
    const timer = setTimeout(() => {
      if (app !== undefined && app.knows === undefined && deadPages.current >= olderAppTries) return setAnswer({ error: unknownPcText(handlers.current.device) });
      deadPages.current++;
      setRound((count) => count + 1);
    }, deadPageMs);
    return () => clearTimeout(timer);
  }, [loaded, ready]);
  useEffect(() => {
    if (origin === null) return;
    const listen = (event: MessageEvent<unknown>): void => {
      const own = frame.current?.contentWindow;
      if (own == null || event.source !== own || event.origin !== origin) return;
      const parsed = FrameMessage.safeParse(event.data);
      if (!parsed.success) return;
      const message = parsed.data;
      if (message.type === 'harness-remote-ready') {
        if (sessionStorage.getItem(reloadKey) === origin) sessionStorage.removeItem(reloadKey);
        own.postMessage({ type: 'harness-host-keys', ...handlers.current.keys, menus: true, back: true, opens: handlers.current.onPath !== undefined } satisfies HostMessage, origin);
        own.postMessage({ type: 'harness-host-view', ...handlers.current.hostView.view } satisfies HostMessage, origin);
        if (mover.current.move !== undefined) own.postMessage({ type: 'harness-host-moves', id: 0, moves: [] } satisfies HostMessage, origin);
        if (message.status === true) own.postMessage({ type: 'harness-host-status' } satisfies HostMessage, origin);
        handlers.current.onStatus(message.status === true);
        handlers.current.typeOver.loaded(message.typed === true, message.places === true);
        setTakesRail(message.rail === true);
        setTakesTyped(message.typed === true);
        setOwnLine(message.line === true);
        setPlaces(message.places === true);
        handlers.current.onPlaces(message.places === true);
        setClear(message.places !== true);
        placedFor.current = '';
        setLoads((count) => count + 1);
        setReady(true);
      } else if (message.type === 'harness-remote-ended') {
        const twice = Date.now() - endedAt.current < failedAgainMs;
        endedAt.current = Date.now();
        if (!twice) return setRound((count) => count + 1);
        refused.current = true;
        answeredAt.current = Date.now();
        setAnswer({ error: `The remote window of ${handlers.current.device} ended. ${handlers.current.device} removed this PC, shares no Sessions now, or has its Device link off.` });
      }
      else if (message.type === 'harness-remote-title') handlers.current.onTitle(message.title, message.state, message.project, message.session);
      else if (message.type === 'harness-remote-shown') {
        if (message.n !== placeCount.current) return;
        if (handlers.current.visible) setClear(true);
        handlers.current.typeOver.boxed(undefined);
        handlers.current.onShown();
      }
      else if (message.type === 'harness-remote-view') handlers.current.hostView.take(message.values);
      else if (message.type === 'harness-remote-numbers') relay.current?.take(message.ask);
      else if (message.type === 'harness-remote-back') handlers.current.onBack();
      else if (message.type === 'harness-remote-forward') handlers.current.onForward();
      else if (message.type === 'harness-remote-menu') {
        const rect = frame.current?.getBoundingClientRect();
        if (handlers.current.visible && rect !== undefined) handlers.current.onMenu(message.session, { x: rect.left + message.x, y: rect.top + message.y });
      } else if (message.type === 'harness-remote-box') handlers.current.typeOver.boxed(message.session);
      else if (message.type === 'harness-remote-typed') handlers.current.typeOver.applied(message.session);
      else if (message.type === 'harness-remote-letters') giveKeys(message.text);
      else if (message.type === 'harness-remote-pressed') {
        closeAllPopups();
        handlers.current.onPressed();
      } else if (message.type === 'harness-remote-active') {
        if (handlers.current.visible) window.dispatchEvent(new Event(message.held ? frameHeld : frameInput));
      } else if (message.type === 'harness-remote-paths') {
        const { current } = mover;
        const asked = current.out || !current.active || document.activeElement !== frame.current ? undefined : current.move?.(message.text);
        if (asked !== undefined) current.out = true;
        void (asked ?? Promise.resolve(noMoves)).catch(() => noMoves).then((found) => {
          if (asked !== undefined) {
            current.out = false;
            setStays(found.stays);
          }
          own.postMessage({ type: 'harness-host-moves', id: message.id, moves: found.moves } satisfies HostMessage, origin);
        });
      }
      else if (message.type === 'harness-remote-path') {
        const { id, type: _type, ...ask } = message;
        const { onPath, visible } = handlers.current;
        const done = visible && document.activeElement === frame.current ? onPath?.(ask) : undefined;
        void (done ?? Promise.resolve({ error: 'The file did not open. Click it again.' }))
          .catch((error: unknown): PathDone => ({ error: String(error) }))
          .then((answer) => own.postMessage({ type: 'harness-host-path', id, ...answer } satisfies HostMessage, origin));
      }
      else if (message.type === 'harness-remote-follow') handlers.current.onFollow(message.session);
      else if (message.type === 'harness-remote-key') {
        if (hostKeyOf(handlers.current.keys, message, false) !== null) frame.current?.dispatchEvent(new KeyboardEvent('keydown', { code: message.code, ctrlKey: message.ctrlKey, altKey: message.altKey, shiftKey: message.shiftKey, metaKey: message.metaKey, bubbles: true, cancelable: true }));
      } else if (message.type === 'harness-remote-phone') {
        if (message.do === 'ready') setBar('over');
        else if (message.do === 'shown') setBar('own');
        else pressBar(message.do);
      } else if (message.type === 'harness-remote-depth') setDepth(message.depth);
      else if (message.type === 'harness-remote-closed') handlers.current.onClosed();
      else if (message.type === 'harness-remote-open') handlers.current.onOpen(message);
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [origin]);
  useEffect(() => {
    if (!visible) setClear(false);
  }, [visible]);
  const jumpsTo = kind === 'session' ? place.at : undefined;
  useEffect(() => {
    if (!ready || !places || origin === null) return;
    const { place, find } = handlers.current;
    const jumps = jumpsTo !== undefined && jumpsTo !== jumpedTo.current;
    const fresh = placeKey !== placedFor.current || jumps;
    const came = visible && !seen.current;
    const first = placedFor.current === '';
    const found = find !== undefined && !sentFinds.has(find.id) && (fresh || find.at === undefined) ? find : undefined;
    seen.current = visible;
    placedFor.current = placeKey;
    jumpedTo.current = jumpsTo;
    if (found === undefined && !came && (!fresh || (empty && !first))) return;
    if (found !== undefined) sentFinds.add(found.id);
    if (phone && kind === 'session') setClear(false);
    const given = fresh && placeKey !== loadedPlace.current ? place : {};
    loadedPlace.current = null;
    if (place.session !== undefined) typeOver.placed(place.session);
    send({ type: 'harness-host-place', n: ++placeCount.current, ...(kind === 'session' ? { session: place.session } : {}), ...given, ...(found === undefined ? {} : { find: { query: found.query, at: found.at } }) });
  }, [ready, places, loads, origin, visible, placeKey, jumpsTo, find?.id]);
  useEffect(() => {
    if (!visible || !ready || clear) return;
    const timer = setTimeout(() => setClear(true), standsIn || kind === 'page' ? standInMs : clearMs);
    return () => clearTimeout(timer);
  }, [visible, ready, clear, standsIn, kind]);
  useLayoutEffect(() => setFrameClear(name, standsIn ? clear && !failed : clear || failed), [clear, failed, standsIn]);
  const waits = visible && !clear && !failed;
  useEffect(() => {
    if (!waits) return setLate(false);
    const timer = setTimeout(() => setLate(true), phone ? phoneWordsMs : waitDelayMs);
    return () => clearTimeout(timer);
  }, [waits, phone]);
  useEffect(() => {
    if (clear) handlers.current.onClear();
  }, [clear]);
  useEffect(() => {
    if (!places || origin === null) return;
    const ahead = (event: Event): void => {
      const { frame: wanted, session } = (event as CustomEvent<{ frame: string; session: string }>).detail;
      if (wanted === name) frame.current?.contentWindow?.postMessage({ type: 'harness-host-ahead', session } satisfies HostMessage, origin);
    };
    window.addEventListener(frameAheadEvent, ahead);
    return () => window.removeEventListener(frameAheadEvent, ahead);
  }, [places, origin]);
  useEffect(() => {
    handlers.current.onEnded(failed);
  }, [failed]);
  useLayoutEffect(() => {
    const at = document.activeElement;
    if (active && editable(at) && !typeOver.owns(at)) (at as HTMLElement).blur();
  }, [active, target]);
  const barNow = bar === 'own' && !clear ? 'over' : bar;
  useLayoutEffect(() => {
    if (!active) return;
    frameBar.set(barNow);
    return () => frameBar.set(null);
  }, [active, barNow]);
  useLayoutEffect(() => {
    if (!takesBack) return;
    frameDepth.set(depth);
    const off = onPopFrame(() => send({ type: 'harness-host-pop' }));
    return () => {
      off();
      frameDepth.set(0);
    };
  }, [takesBack, depth, origin]);
  useEffect(() => {
    if (active && bar !== null && host !== null && origin !== null) frame.current?.contentWindow?.postMessage({ type: 'harness-host-phone', ...host } satisfies HostMessage, origin);
  }, [active, bar !== null, host, origin]);
  useEffect(() => (origin === null ? undefined : onNetwork((there) => frame.current?.contentWindow?.postMessage({ type: 'harness-host-network', there } satisfies HostMessage, origin))), [origin]);
  useEffect(() => {
    if (!active || !ready || !takesRail || origin === null) return;
    const toggle = (event: Event): void => {
      event.preventDefault();
      frame.current?.contentWindow?.postMessage({ type: 'harness-host-rail' } satisfies HostMessage, origin);
    };
    window.addEventListener(frameRailEvent, toggle);
    return () => window.removeEventListener(frameRailEvent, toggle);
  }, [active, ready, takesRail, origin]);
  useEffect(() => {
    if (!active || !ready || !takesTyped || origin === null) return;
    const show = (event: Event): void => {
      event.preventDefault();
      frame.current?.contentWindow?.postMessage({ type: 'harness-host-rail-part', part: String((event as CustomEvent<string>).detail) } satisfies HostMessage, origin);
    };
    window.addEventListener(frameRailPartEvent, show);
    return () => window.removeEventListener(frameRailPartEvent, show);
  }, [active, ready, takesTyped, origin]);
  const sound = ownSound.use();
  useEffect(() => {
    if (ready) send({ type: 'harness-host-sound', ...sound });
  }, [sound, ready, loads, origin]);
  const shownView = JSON.stringify(hostView.view);
  useEffect(() => {
    if (ready && origin !== null) frame.current?.contentWindow?.postMessage({ type: 'harness-host-view', ...handlers.current.hostView.view } satisfies HostMessage, origin);
  }, [shownView, ready, origin]);
  const numbersLink = numbers?.link;
  const givenPc = JSON.stringify(numbers?.pc ?? null);
  useEffect(() => {
    if (!ready || origin === null || numbersLink === undefined) return;
    const pc = JSON.parse(givenPc) as HostNumbers['pc'];
    const own = pc === null ? null : createRelay(numbersLink, (answer) => send({ type: 'harness-host-numbers', answer }));
    relay.current = own;
    send({ type: 'harness-host-pc', pc });
    return () => {
      own?.stop();
      relay.current = null;
    };
  }, [givenPc, numbersLink, ready, loads, origin]);
  const withTyping = (body: ReactNode): ReactNode => (
    <>
      {typeOver.field}
      {body}
    </>
  );
  const text = ready
    ? kind === 'session'
      ? 'Opening the Session…'
      : kind === 'page'
        ? 'Opening the page…'
        : `Connecting to ${device}…`
    : !online
      ? `${device} is offline. This Tab goes on when it is back.`
      : slow
        ? `${device} does not answer yet. Trying again…`
        : `Connecting to ${device}…`;
  const words = late && !standsIn && <Wait text={text} delay={0} className="remote-over" />;
  const noteWords = late ? text : null;
  const error = answer !== null && 'error' in answer ? answer.error : null;
  const errorView = useMemo(
    () =>
      error !== null && (
        <div data-testid="remote-error" className="flex flex-col items-center gap-3 text-center">
          <p role="alert" className="max-w-[60ch] text-red">
            {error}
          </p>
          {refused.current && <p className="text-sm text-muted">This Tab tries again by itself.</p>}
          <button type="button" className="btn btn-secondary flex-none" onClick={() => setRound((count) => count + 1)}>
            Retry
          </button>
        </div>
      ),
    [error],
  );
  useLayoutEffect(() => setFrameNote(name, standsIn && (!clear || failed) ? { words: noteWords, typed: typeOver.typed, failed: errorView } : null), [name, standsIn, clear, failed, noteWords, typeOver.typed, errorView]);
  useEffect(() => () => setFrameNote(name, null), [name]);
  const sentRows = sent !== undefined && !standsIn && <div className={`pointer-events-none absolute inset-0 flex flex-col ${framed ? 'pt-[var(--phone-bar)]' : ''}`}>{sent}</div>;
  if (answer === null) return withTyping(sentRows ? <div className="relative flex min-h-0 flex-1 flex-col">{sentRows}</div> : <div className="flex min-h-0 flex-1 items-center justify-center">{words}</div>);
  if ('error' in answer) return withTyping(!standsIn && <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6">{errorView}</div>);
  return withTyping(
    <div className="relative flex min-h-0 flex-1 flex-col">
      {ready && offline && !ownLine && (
        <p role="status" className="flex-none border-b border-line bg-tint px-4 py-2 text-acc2">
          {device} is offline. This Tab goes on when it is back.
        </p>
      )}
      {!clear && sentRows}
      {!clear && sent === undefined && <div className="pointer-events-none absolute inset-0 flex items-center justify-center">{words}</div>}
      <iframe
        ref={frame}
        key={answer.url}
        data-testid="remote-frame"
        title={device}
        src={answer.url}
        onLoad={() => setLoaded(true)}
        allow="clipboard-read; clipboard-write"
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads"
        referrerPolicy="no-referrer"
        className={`unzoom min-h-0 w-full flex-1 border-0 bg-transparent ${clear ? '' : 'pointer-events-none opacity-0'}`}
      />
      {stays.length > 0 && paths !== undefined && <HostStays key={stays[0]?.file} stays={stays} name={device} here={paths.here} onCopied={typeOver.takeFocus} onClose={() => setStays([])} />}
    </div>,
  );
}
