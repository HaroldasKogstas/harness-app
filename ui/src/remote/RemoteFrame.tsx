import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { FrameMessage, hostKeyOf, type FrameState, type HostKeys, type HostMessage, type RemoteTarget } from '@harness/protocol/remote-frame';
import { popupCount } from '../popups.ts';
import { typing } from '../typeAhead.ts';
import { Wait } from '../Wait.tsx';
import type { FormToHost } from './formDraft.ts';
import type { HostView } from './useHostView.ts';

export type FrameForm = { ready(takes: boolean, send: (message: HostMessage) => void): void; closed(): void; typed(text: string): void; typedOf(): string; hand(): string; take(message: FormToHost | Extract<FrameMessage, { type: 'harness-remote-back' }>): void };

export type FrameUrl = { url: string } | { error: string };

const slowMs = 20_000;

const deadPageMs = 1000;

const deadPageTries = 15;

const handMs = 200;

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
  onOpen,
  onFollow,
  onBack,
  form,
}: {
  target: string;
  device: string;
  online: boolean;
  active: boolean;
  keys: HostKeys;
  hostView: HostView;
  ask(): Promise<FrameUrl>;
  onTitle(title: string, state: FrameState | null): void;
  onOpen(target: Exclude<RemoteTarget, { view: 'window' }>): void;
  onFollow(session: string): void;
  onBack(): void;
  form?: FrameForm | undefined;
}) {
  const [round, setRound] = useState(0);
  const [answer, setAnswer] = useState<FrameUrl | null>(null);
  const [ready, setReady] = useState(false);
  const [slow, setSlow] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const deadPages = useRef(0);
  const [taken, setTaken] = useState(false);
  const [handed, setHanded] = useState(form === undefined);
  const early = useRef<HTMLTextAreaElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const handlers = useRef({ ask, onTitle, onOpen, onFollow, onBack, keys, hostView, device, form });
  handlers.current = { ask, onTitle, onOpen, onFollow, onBack, keys, hostView, device, form };
  useEffect(() => {
    let live = true;
    setAnswer(null);
    setReady(false);
    setSlow(false);
    setLoaded(false);
    setTaken(false);
    setHanded(handlers.current.form === undefined);
    handlers.current.ask().then(
      (result) => live && setAnswer('url' in result && originOf(result.url) === null ? { error: 'The address of the Device is not valid.' } : result),
      (error: unknown) => live && setAnswer({ error: String(error) }),
    );
    return () => {
      live = false;
    };
  }, [round, target]);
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
    const timer = setTimeout(() => {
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
        setTaken(false);
        setHanded(handlers.current.form === undefined || message.draft !== true);
        setReady(true);
        setSlow(false);
      } else if (message.type === 'harness-remote-ended') setAnswer({ error: `The remote window of ${handlers.current.device} ended. ${handlers.current.device} ends it when it removes this PC, when it stops to share its Sessions, or when its device link goes off.` });
      else if (message.type === 'harness-remote-title') handlers.current.onTitle(message.title, message.state);
      else if (message.type === 'harness-remote-view') handlers.current.hostView.take(message.values);
      else if (message.type === 'harness-remote-back' && handlers.current.form === undefined) handlers.current.onBack();
      else if (message.type === 'harness-remote-draft' || message.type === 'harness-remote-file' || message.type === 'harness-remote-back') {
        handlers.current.form?.take(message);
        if (message.type === 'harness-remote-draft') setTaken(true);
      } else if (message.type === 'harness-remote-follow') handlers.current.onFollow(message.session);
      else if (message.type === 'harness-remote-key') {
        if (hostKeyOf(handlers.current.keys, message, false) !== null) frame.current?.dispatchEvent(new KeyboardEvent('keydown', { code: message.code, ctrlKey: message.ctrlKey, altKey: message.altKey, shiftKey: message.shiftKey, metaKey: message.metaKey, bubbles: true, cancelable: true }));
      } else if (message.view === 'session' && message.session !== undefined) handlers.current.onOpen({ view: 'session', session: message.session });
      else if (message.view === 'page' && message.page !== undefined) handlers.current.onOpen({ view: 'page', page: message.page });
    };
    window.addEventListener('message', listen);
    return () => {
      window.removeEventListener('message', listen);
      handlers.current.form?.closed();
    };
  }, [origin]);
  const typesHere = active && !handed;
  const handOver = (): void => {
    const typed = handlers.current.form?.hand() ?? '';
    if (early.current !== null) early.current.value = '';
    if (typed !== '' && origin !== null) frame.current?.contentWindow?.postMessage({ type: 'harness-host-typed', text: typed } satisfies HostMessage, origin);
  };
  useLayoutEffect(() => {
    early.current?.setSelectionRange(early.current.value.length, early.current.value.length);
    const at = document.activeElement;
    if (typesHere && (at === null || at === document.body || at instanceof HTMLIFrameElement)) early.current?.focus();
  }, [typesHere]);
  useEffect(() => {
    if (!typesHere) return;
    const typedNowhere = (event: KeyboardEvent): void => {
      if (event.target === document.body && typing(event) && popupCount() === 0) early.current?.focus();
    };
    window.addEventListener('keydown', typedNowhere, true);
    return () => window.removeEventListener('keydown', typedNowhere, true);
  }, [typesHere]);
  useEffect(() => {
    if (!typesHere || !taken || origin === null) return;
    handOver();
    frame.current?.contentWindow?.postMessage({ type: 'harness-remote-focus' } satisfies HostMessage, origin);
    const timer = setTimeout(() => {
      handOver();
      setHanded(true);
    }, handMs);
    return () => clearTimeout(timer);
  }, [typesHere, taken, origin]);
  useLayoutEffect(() => {
    if (!active || !ready || !handed || origin === null) return;
    frame.current?.focus();
    frame.current?.contentWindow?.postMessage({ type: 'harness-remote-focus' } satisfies HostMessage, origin);
  }, [active, ready, handed, origin]);
  const shownView = JSON.stringify(hostView.view);
  useEffect(() => {
    if (ready && origin !== null) frame.current?.contentWindow?.postMessage({ type: 'harness-host-view', ...handlers.current.hostView.view } satisfies HostMessage, origin);
  }, [shownView, ready, origin]);
  const withTyping = (body: ReactNode): ReactNode => (
    <>
      {typesHere && <textarea ref={early} aria-label={`Prompt for ${device}`} tabIndex={-1} className="sr-only" defaultValue={form?.typedOf()} onChange={(event) => form?.typed(event.target.value)} onBlur={() => taken && handOver()} onKeyDown={(event) => event.key === 'Enter' && !event.shiftKey && event.preventDefault()} />}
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
