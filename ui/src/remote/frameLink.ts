import type { ClientMessage } from '@harness/protocol';
import { frameOpenOf, HostMessage, hostKeyOf, type FrameMessage, type FrameState, type HostKeys, type RemoteTarget } from '@harness/protocol/remote-frame';
import type { OwnValues } from '@harness/protocol/own-view';
import { remote } from '../bridge.ts';

export type FrameLink = {
  ended(): void;
  title(title: string, state: FrameState | null): void;
  follow(session: string): void;
  intercept(message: ClientMessage): boolean;
  onFocus(listener: () => void): () => void;
  sendView(values: OwnValues): void;
  onView(listener: (groups: readonly string[], values: unknown) => void): void;
};

function startFrameLink(target: RemoteTarget): FrameLink | null {
  if (window.parent === window) return null;
  const ancestor = window.location.ancestorOrigins?.[0];
  let origin: string | null = ancestor === undefined || ancestor === 'null' ? null : ancestor;
  let keys: HostKeys | null = null;
  let titled: Extract<FrameMessage, { type: 'harness-remote-title' }> | null = null;
  let followed = false;
  const focusListeners = new Set<() => void>();
  let viewListener: ((groups: readonly string[], values: unknown) => void) | null = null;
  const send = (message: FrameMessage): void => {
    if (origin !== null) window.parent.postMessage(message, origin);
  };
  window.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.source !== window.parent || (origin !== null && event.origin !== origin)) return;
    const parsed = HostMessage.safeParse(event.data);
    if (!parsed.success) return;
    origin = event.origin;
    if (parsed.data.type === 'harness-host-keys') {
      keys = { combos: parsed.data.combos, inTerminal: parsed.data.inTerminal } as HostKeys;
      if (titled !== null) send(titled);
    } else if (parsed.data.type === 'harness-host-view') viewListener?.(parsed.data.groups, parsed.data.values);
    else for (const listener of focusListeners) listener();
  });
  window.addEventListener(
    'keydown',
    (event) => {
      if (keys === null || origin === null || event.isComposing) return;
      const inTerminal = event.target instanceof Element && event.target.closest('.xterm') !== null;
      if (hostKeyOf(keys, event, inTerminal) === null) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      send({ type: 'harness-remote-key', code: event.code, ctrlKey: event.ctrlKey, altKey: event.altKey, shiftKey: event.shiftKey, metaKey: event.metaKey });
    },
    true,
  );
  window.parent.postMessage({ type: 'harness-remote-ready' } satisfies FrameMessage, origin ?? '*');
  return {
    ended() {
      window.parent.postMessage({ type: 'harness-remote-ended' } satisfies FrameMessage, origin ?? '*');
    },
    title(title, state) {
      if (followed || (titled !== null && JSON.stringify([titled.title, titled.state]) === JSON.stringify([title, state]))) return;
      titled = { type: 'harness-remote-title', title, state };
      send(titled);
    },
    follow(session) {
      followed = true;
      send({ type: 'harness-remote-follow', session });
    },
    intercept(message) {
      const open = origin === null ? null : frameOpenOf(target, message);
      if (open === null) return false;
      send(open);
      return true;
    },
    onFocus(listener) {
      focusListeners.add(listener);
      return () => {
        focusListeners.delete(listener);
      };
    },
    sendView(values) {
      send({ type: 'harness-remote-view', values });
    },
    onView(listener) {
      viewListener = listener;
    },
  };
}

export const frameLink = remote === null ? null : startFrameLink(remote);
