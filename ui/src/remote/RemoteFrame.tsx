import { useEffect, useRef, useState } from 'react';
import { FrameMessage, hostKeyOf, type FrameState, type HostKeys, type HostMessage, type RemoteTarget } from '@harness/protocol/remote-frame';
import { Wait } from '../Wait.tsx';
import type { HostView } from './useHostView.ts';

export type FrameUrl = { url: string } | { error: string };

const slowMs = 20_000;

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
  active,
  keys,
  hostView,
  ask,
  onTitle,
  onOpen,
  onFollow,
}: {
  target: string;
  device: string;
  active: boolean;
  keys: HostKeys;
  hostView: HostView;
  ask(): Promise<FrameUrl>;
  onTitle(title: string, state: FrameState | null): void;
  onOpen(target: Exclude<RemoteTarget, { view: 'window' }>): void;
  onFollow(session: string): void;
}) {
  const [round, setRound] = useState(0);
  const [answer, setAnswer] = useState<FrameUrl | null>(null);
  const [ready, setReady] = useState(false);
  const [slow, setSlow] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const handlers = useRef({ ask, onTitle, onOpen, onFollow, keys, hostView, device });
  handlers.current = { ask, onTitle, onOpen, onFollow, keys, hostView, device };
  useEffect(() => {
    let live = true;
    setAnswer(null);
    setReady(false);
    setSlow(false);
    handlers.current.ask().then(
      (result) => live && setAnswer('url' in result && originOf(result.url) === null ? { error: 'The address of the Device is not valid.' } : result),
      (error: unknown) => live && setAnswer({ error: String(error) }),
    );
    return () => {
      live = false;
    };
  }, [round, target]);
  const origin = answer !== null && 'url' in answer ? originOf(answer.url) : null;
  useEffect(() => {
    if (origin === null || ready) return;
    const timer = setTimeout(() => setSlow(true), slowMs);
    return () => clearTimeout(timer);
  }, [origin, ready]);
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
        setReady(true);
        setSlow(false);
      } else if (message.type === 'harness-remote-ended') setAnswer({ error: `The remote window of ${handlers.current.device} ended. ${handlers.current.device} ends it when it removes this PC, when it stops to share its Sessions, or when its device link goes off.` });
      else if (message.type === 'harness-remote-title') handlers.current.onTitle(message.title, message.state);
      else if (message.type === 'harness-remote-view') handlers.current.hostView.take(message.values);
      else if (message.type === 'harness-remote-follow') handlers.current.onFollow(message.session);
      else if (message.type === 'harness-remote-key') {
        if (hostKeyOf(handlers.current.keys, message, false) !== null) frame.current?.dispatchEvent(new KeyboardEvent('keydown', { code: message.code, ctrlKey: message.ctrlKey, altKey: message.altKey, shiftKey: message.shiftKey, metaKey: message.metaKey, bubbles: true, cancelable: true }));
      } else if (message.view === 'session' && message.session !== undefined) handlers.current.onOpen({ view: 'session', session: message.session });
      else if (message.view === 'page' && message.page !== undefined) handlers.current.onOpen({ view: 'page', page: message.page });
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [origin]);
  useEffect(() => {
    if (!active || !ready || origin === null) return;
    frame.current?.focus();
    frame.current?.contentWindow?.postMessage({ type: 'harness-remote-focus' } satisfies HostMessage, origin);
  }, [active, ready, origin]);
  const shownView = JSON.stringify(hostView.view);
  useEffect(() => {
    if (ready && origin !== null) frame.current?.contentWindow?.postMessage({ type: 'harness-host-view', ...handlers.current.hostView.view } satisfies HostMessage, origin);
  }, [shownView, ready, origin]);
  const retry = (
    <button type="button" className="btn btn-secondary flex-none" onClick={() => setRound((count) => count + 1)}>
      Retry
    </button>
  );
  if (answer === null)
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <Wait text={`Connecting to ${device}…`} />
      </div>
    );
  if ('error' in answer)
    return (
      <div data-testid="remote-error" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
        <p role="alert" className="max-w-[60ch] text-red">
          {answer.error}
        </p>
        {retry}
      </div>
    );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {slow && (
        <div role="status" className="flex flex-none items-center gap-3 border-b border-line bg-tint px-4 py-2 text-acc2">
          <p className="min-w-0 flex-1">{device} does not answer.</p>
          {retry}
        </div>
      )}
      <iframe
        ref={frame}
        key={`${round}:${answer.url}`}
        data-testid="remote-frame"
        title={device}
        src={answer.url}
        allow="clipboard-read; clipboard-write"
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads"
        referrerPolicy="no-referrer"
        className="min-h-0 w-full flex-1 border-0 bg-transparent"
      />
    </div>
  );
}
