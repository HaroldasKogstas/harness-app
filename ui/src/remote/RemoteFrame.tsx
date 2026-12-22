import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { FrameMessage, hostKeyOf, type FrameState, type HostKeys, type HostMessage, type RemoteTarget } from '@harness/protocol/remote-frame';
import { phoneApp } from '../bridge.ts';
import { popupCount } from '../popups.ts';
import { editable, takeHeld, typing } from '../typeAhead.ts';
import { Wait } from '../Wait.tsx';
import type { FormToHost } from './formDraft.ts';
import { frameFocusEvent, frameRailEvent, frameRailPartEvent } from './framePlace.tsx';
import type { HostView } from './useHostView.ts';

type Typed = { typed(text: string): void; typedOf(): string; hand(): string };

export type FrameForm = Typed & { ready(takes: boolean, send: (message: HostMessage) => void): void; closed(): void; take(message: FormToHost | Extract<FrameMessage, { type: 'harness-remote-back' }>): void };

export type FrameUrl = { url: string } | { error: string };

const slowMs = 20_000;

const offlineMs = 3000;

const deadPageMs = 1000;

const deadPageTries = 15;

const olderAppTries = 2;

export const unknownPcText = (device: string): string => `The Harness app on this phone does not know ${device} yet. Close the app and open it again: it asks to add ${device}. Or open the menu of the app and tap "Add a PC".`;

const handMs = 1000;

const boxMs = 5000;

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
  target,
  device,
  online,
  active,
  keys,
  hostView,
  ask,
  onTitle,
  onStatus,
  onOpen,
  onFollow,
  onBack,
  onClosed,
  onPressed,
  form,
  typesAhead = false,
}: {
  target: string;
  device: string;
  online: boolean;
  active: boolean;
  keys: HostKeys;
  hostView: HostView;
  ask(): Promise<FrameUrl>;
  onTitle(title: string, state: FrameState | null, project: string | undefined): void;
  onStatus(inHost: boolean): void;
  onOpen(target: Exclude<RemoteTarget, { view: 'window' }>): void;
  onFollow(session: string): void;
  onBack(): void;
  onClosed(): void;
  onPressed(): void;
  form?: FrameForm | undefined;
  typesAhead?: boolean;
}) {
  const [round, setRound] = useState(0);
  const [answer, setAnswer] = useState<FrameUrl | null>(null);
  const [ready, setReady] = useState(false);
  const [takesRail, setTakesRail] = useState(false);
  const [takesTyped, setTakesTyped] = useState(false);
  const [slow, setSlow] = useState(false);
  const [offline, setOffline] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const deadPages = useRef(0);
  const [taken, setTaken] = useState(false);
  const ahead = useRef('');
  const own = useMemo<Typed>(
    () => ({
      typed(text) {
        ahead.current = text;
      },
      typedOf: () => ahead.current,
      hand() {
        const text = ahead.current;
        ahead.current = '';
        return text;
      },
    }),
    [],
  );
  const typed: Typed | undefined = form ?? (typesAhead ? own : undefined);
  const [handed, setHanded] = useState(typed === undefined);
  const early = useRef<HTMLTextAreaElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const handlers = useRef({ ask, onTitle, onStatus, onOpen, onFollow, onBack, onClosed, onPressed, keys, hostView, device, form, typed });
  handlers.current = { ask, onTitle, onStatus, onOpen, onFollow, onBack, onClosed, onPressed, keys, hostView, device, form, typed };
  useEffect(() => {
    let live = true;
    setAnswer(null);
    setReady(false);
    setSlow(false);
    setLoaded(false);
    setTaken(false);
    setHanded(handlers.current.typed === undefined);
    handlers.current.ask().then(
      (result) => {
        if (!live) return;
        const origin = 'url' in result ? originOf(result.url) : null;
        if ('url' in result && origin === null) setAnswer({ error: 'The address of the Device is not valid.' });
        else if (origin !== null && phoneApp()?.knows?.(origin) === false) setAnswer({ error: unknownPcText(handlers.current.device) });
        else setAnswer(result);
      },
      (error: unknown) => live && setAnswer({ error: String(error) }),
    );
    return () => {
      live = false;
    };
  }, [round, target]);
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
  const origin = answer !== null && 'url' in answer ? originOf(answer.url) : null;
  useEffect(() => {
    if (origin === null || ready) return;
    const timer = setTimeout(() => setSlow(true), slowMs);
    return () => clearTimeout(timer);
  }, [origin, ready]);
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
        own.postMessage({ type: 'harness-host-keys', ...handlers.current.keys } satisfies HostMessage, origin);
        own.postMessage({ type: 'harness-host-view', ...handlers.current.hostView.view } satisfies HostMessage, origin);
        handlers.current.form?.ready(message.draft === true, (answer) => {
          if (frame.current?.contentWindow === own) own.postMessage(answer, origin, answer.type === 'harness-host-file' && answer.data !== null ? [answer.data] : []);
        });
        if (message.status === true) own.postMessage({ type: 'harness-host-status' } satisfies HostMessage, origin);
        handlers.current.onStatus(message.status === true);
        setTaken(false);
        setHanded(handlers.current.typed === undefined || (handlers.current.form === undefined ? message.typed : message.draft) !== true);
        setTakesRail(message.rail === true);
        setTakesTyped(message.typed === true);
        setReady(true);
        setSlow(false);
      } else if (message.type === 'harness-remote-ended') setAnswer({ error: `The remote window of ${handlers.current.device} ended. ${handlers.current.device} ends it when it removes this PC, when it stops to share its Sessions, or when its device link goes off.` });
      else if (message.type === 'harness-remote-title') handlers.current.onTitle(message.title, message.state, message.project);
      else if (message.type === 'harness-remote-view') handlers.current.hostView.take(message.values);
      else if (message.type === 'harness-remote-back' && handlers.current.form === undefined) handlers.current.onBack();
      else if (message.type === 'harness-remote-draft' || message.type === 'harness-remote-file' || message.type === 'harness-remote-back') {
        handlers.current.form?.take(message);
        if (message.type === 'harness-remote-draft') setTaken(true);
      } else if (message.type === 'harness-remote-box') setTaken(true);
      else if (message.type === 'harness-remote-pressed') handlers.current.onPressed();
      else if (message.type === 'harness-remote-follow') handlers.current.onFollow(message.session);
      else if (message.type === 'harness-remote-key') {
        if (hostKeyOf(handlers.current.keys, message, false) !== null) frame.current?.dispatchEvent(new KeyboardEvent('keydown', { code: message.code, ctrlKey: message.ctrlKey, altKey: message.altKey, shiftKey: message.shiftKey, metaKey: message.metaKey, bubbles: true, cancelable: true }));
      } else if (message.type === 'harness-remote-closed') handlers.current.onClosed();
      else if (message.view === 'session' && message.session !== undefined) handlers.current.onOpen({ view: 'session', session: message.session, ...(message.at === undefined ? {} : { at: message.at }) });
      else if (message.view === 'page' && message.page !== undefined) handlers.current.onOpen({ view: 'page', page: message.page });
    };
    window.addEventListener('message', listen);
    return () => {
      window.removeEventListener('message', listen);
      handlers.current.form?.closed();
    };
  }, [origin]);
  useLayoutEffect(() => {
    const at = document.activeElement;
    if (active && handlers.current.form === undefined && editable(at)) (at as HTMLElement).blur();
  }, [active, target]);
  const typesHere = active && !handed;
  const handOver = (rest: boolean): void => {
    const text = handlers.current.typed?.hand() ?? '';
    if (early.current !== null) early.current.value = '';
    if ((text !== '' || !rest) && origin !== null) frame.current?.contentWindow?.postMessage({ type: 'harness-host-typed', text, rest } satisfies HostMessage, origin);
  };
  const leaveEarly = (): void => {
    if (!taken) return;
    handOver(true);
    setHanded(true);
  };
  useEffect(() => {
    early.current?.setSelectionRange(early.current.value.length, early.current.value.length);
    if (typesHere && !editable(document.activeElement) && popupCount() === 0) early.current?.focus();
  }, [typesHere]);
  useEffect(() => {
    if (!typesHere) return;
    const typedNowhere = (event: KeyboardEvent): void => {
      if (event.target === document.body && typing(event) && popupCount() === 0) early.current?.focus();
    };
    const focusEarly = (): void => early.current?.focus();
    window.addEventListener('keydown', typedNowhere, true);
    window.addEventListener(frameFocusEvent, focusEarly);
    return () => {
      window.removeEventListener('keydown', typedNowhere, true);
      window.removeEventListener(frameFocusEvent, focusEarly);
    };
  }, [typesHere]);
  useEffect(() => {
    if (!ready || handed || taken || form !== undefined) return;
    const timer = setTimeout(() => setTaken(true), boxMs);
    return () => clearTimeout(timer);
  }, [ready, handed, taken, form === undefined]);
  useEffect(() => {
    if (!typesHere || !taken || origin === null) return;
    handOver(false);
    if (document.activeElement !== early.current) return setHanded(true);
    frame.current?.contentWindow?.postMessage({ type: 'harness-remote-focus' } satisfies HostMessage, origin);
    const timer = setTimeout(() => {
      takeFocus();
      setHanded(true);
    }, handMs);
    return () => clearTimeout(timer);
  }, [typesHere, taken, origin]);
  const takesKeys = active && ready && handed && origin !== null;
  const loadedBefore = useRef(false);
  const takeFocus = (): void => {
    if (origin === null) return;
    const text = takesTyped ? takeHeld() : '';
    if (text !== '') frame.current?.contentWindow?.postMessage({ type: 'harness-host-typed', text } satisfies HostMessage, origin);
    frame.current?.focus();
    frame.current?.contentWindow?.postMessage({ type: 'harness-remote-focus' } satisfies HostMessage, origin);
  };
  useEffect(() => {
    const late = !loadedBefore.current;
    loadedBefore.current = ready && handed;
    const at = document.activeElement;
    if (takesKeys && at !== frame.current && !(late && at !== early.current && (editable(at) || popupCount() > 0))) takeFocus();
  }, [takesKeys, ready, handed, origin]);
  useEffect(() => {
    if (!takesKeys) return;
    window.addEventListener(frameFocusEvent, takeFocus);
    return () => window.removeEventListener(frameFocusEvent, takeFocus);
  }, [takesKeys, origin]);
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
  const shownView = JSON.stringify(hostView.view);
  useEffect(() => {
    if (ready && origin !== null) frame.current?.contentWindow?.postMessage({ type: 'harness-host-view', ...handlers.current.hostView.view } satisfies HostMessage, origin);
  }, [shownView, ready, origin]);
  const withTyping = (body: ReactNode): ReactNode => (
    <>
      {typesHere && <textarea ref={early} aria-label={`Prompt for ${device}`} tabIndex={-1} className="sr-only" defaultValue={typed?.typedOf()} onChange={(event) => typed?.typed(event.target.value)} onBlur={leaveEarly} onKeyDown={(event) => event.key === 'Enter' && !event.shiftKey && event.preventDefault()} />}
      {body}
    </>
  );
  const retry = (
    <button type="button" className="btn btn-secondary flex-none" onClick={() => setRound((count) => count + 1)}>
      Retry
    </button>
  );
  if (answer === null)
    return withTyping(
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <Wait text={`Connecting to ${device}…`} />
      </div>,
    );
  if ('error' in answer)
    return withTyping(
      <div data-testid="remote-error" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
        <p role="alert" className="max-w-[60ch] text-red">
          {answer.error}
        </p>
        {retry}
      </div>,
    );
  return withTyping(
    <div className="relative flex min-h-0 flex-1 flex-col">
      {slow && (
        <div role="status" className="flex flex-none items-center gap-3 border-b border-line bg-tint px-4 py-2 text-acc2">
          <p className="min-w-0 flex-1">{device} does not answer.</p>
          {retry}
        </div>
      )}
      {ready && offline && (
        <p role="status" className="flex-none border-b border-line bg-tint px-4 py-2 text-acc2">
          {device} is offline. This Tab goes on when it is back.
        </p>
      )}
      {!ready && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <Wait text={`Connecting to ${device}…`} />
        </div>
      )}
      <iframe
        ref={frame}
        key={`${round}:${answer.url}`}
        data-testid="remote-frame"
        title={device}
        src={answer.url}
        onLoad={() => setLoaded(true)}
        allow="clipboard-read; clipboard-write"
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads"
        referrerPolicy="no-referrer"
        className={`unzoom min-h-0 w-full flex-1 border-0 bg-transparent ${ready ? '' : 'opacity-0'}`}
      />
    </div>,
  );
}
