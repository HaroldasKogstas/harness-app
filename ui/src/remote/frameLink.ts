import type { ClientMessage } from '@harness/protocol';
import type { FormToFrame, FormToHost } from './formDraft.ts';
import { frameOpenOf, HostMessage, hostKeyOf, type FrameMessage, type FrameState, type HostKeys, type RemoteTarget } from '@harness/protocol/remote-frame';
import type { OwnValues } from '@harness/protocol/own-view';
import { remote } from '../bridge.ts';

type TypedMessage = Extract<HostMessage, { type: 'harness-host-typed' }>;

export type FrameLink = {
  ended(): void;
  closed(): void;
  title(title: string, state: FrameState | null, project: string | null): void;
  follow(session: string): void;
  intercept(message: ClientMessage): boolean;
  onFocus(listener: () => void): () => void;
  onRail(listener: () => void): void;
  onRailPart(listener: (part: string) => void): void;
  statusInHost(): boolean;
  onStatus(listener: () => void): void;
  box(): void;
  onTyped(listener: (message: TypedMessage) => void): void;
  sendView(values: OwnValues): void;
  onView(listener: (groups: readonly string[], values: unknown) => void): void;
  sendForm(message: FormToHost): void;
  onForm(listener: FormListener): void;
};

export type FormListener = { take(message: FormToFrame): void; flush(): Promise<void>; active(): boolean };

let framed = false;
let held = false;
let asked = false;

export const focusHeld = (): boolean => held || (framed && !asked && !document.hasFocus());

function startFrameLink(target: RemoteTarget): FrameLink | null {
  if (window.parent === window) return null;
  framed = true;
  held = target.view === 'page' && target.form !== undefined;
  const ancestor = window.location.ancestorOrigins?.[0];
  let origin: string | null = ancestor === undefined || ancestor === 'null' ? null : ancestor;
  let keys: HostKeys | null = null;
  let titled: Extract<FrameMessage, { type: 'harness-remote-title' }> | null = null;
  let followed = false;
  const focusListeners = new Set<() => void>();
  let form: FormListener | null = null;
  const early: FormToFrame[] = [];
  let railListener: (() => void) | null = null;
  let railPartListener: ((part: string) => void) | null = null;
  let statusInHost = false;
  let statusListener: (() => void) | null = null;
  let typedListener: ((message: TypedMessage) => void) | null = null;
  const typed: TypedMessage[] = [];
  let viewListener: ((groups: readonly string[], values: unknown) => void) | null = null;
  const send = (message: FrameMessage): void => {
    if (origin !== null) window.parent.postMessage(message, origin);
  };
  const goBack = (): void => void form?.flush().then(() => send({ type: 'harness-remote-back' }));
  window.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.source !== window.parent || (origin !== null && event.origin !== origin)) return;
    const parsed = HostMessage.safeParse(event.data);
    if (!parsed.success) return;
    origin = event.origin;
    if (parsed.data.type === 'harness-host-keys') {
      keys = { combos: parsed.data.combos, inTerminal: parsed.data.inTerminal } as HostKeys;
      if (titled !== null) send(titled);
    } else if (parsed.data.type === 'harness-host-view') viewListener?.(parsed.data.groups, parsed.data.values);
    else if (parsed.data.type === 'harness-host-rail') railListener?.();
    else if (parsed.data.type === 'harness-host-rail-part') railPartListener?.(parsed.data.part);
    else if (parsed.data.type === 'harness-host-status') {
      statusInHost = true;
      statusListener?.();
    } else if (parsed.data.type === 'harness-host-typed' && target.view === 'session') {
      if (typedListener === null) typed.push(parsed.data);
      else typedListener(parsed.data);
    } else if (parsed.data.type === 'harness-host-draft' || parsed.data.type === 'harness-host-file' || parsed.data.type === 'harness-host-kept' || parsed.data.type === 'harness-host-typed') {
      if (form === null) early.push(parsed.data);
      else form.take(parsed.data);
    } else if (parsed.data.type === 'harness-host-back') {
      if (form === null) send({ type: 'harness-remote-back' });
      else goBack();
    } else {
      held = false;
      asked = true;
      for (const listener of focusListeners) listener();
      asked = false;
    }
  });
  window.addEventListener(
    'pointerdown',
    () => {
      held = false;
      send({ type: 'harness-remote-pressed' });
    },
    true,
  );
  window.addEventListener(
    'keydown',
    (event) => {
      if (keys === null || origin === null || event.isComposing) return;
      const inTerminal = event.target instanceof Element && event.target.closest('.xterm') !== null;
      if (hostKeyOf(keys, event, inTerminal) === null) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (form?.active() === true) void form.flush();
      send({ type: 'harness-remote-key', code: event.code, ctrlKey: event.ctrlKey, altKey: event.altKey, shiftKey: event.shiftKey, metaKey: event.metaKey });
    },
    true,
  );
  window.parent.postMessage({ type: 'harness-remote-ready', draft: true, rail: true, status: target.view === 'session', typed: target.view === 'session' } satisfies FrameMessage, origin ?? '*');
  return {
    ended() {
      window.parent.postMessage({ type: 'harness-remote-ended' } satisfies FrameMessage, origin ?? '*');
    },
    closed() {
      send({ type: 'harness-remote-closed' });
    },
    title(title, state, project) {
      if (followed || (titled !== null && JSON.stringify([titled.title, titled.state, titled.project ?? null]) === JSON.stringify([title, state, project]))) return;
      titled = { type: 'harness-remote-title', title, state, ...(project === null ? {} : { project: project.slice(0, 300) }) };
      send(titled);
    },
    follow(session) {
      followed = true;
      send({ type: 'harness-remote-follow', session });
    },
    intercept(message) {
      if (message.type === 'history' && message.to === 'back' && target.view !== 'window') {
        if (form?.active() === true) goBack();
        else send({ type: 'harness-remote-back' });
        return true;
      }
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
    onRail(listener) {
      railListener = listener;
    },
    onRailPart(listener) {
      railPartListener = listener;
    },
    statusInHost: () => statusInHost,
    onStatus(listener) {
      statusListener = listener;
    },
    box() {
      if (target.view === 'session') send({ type: 'harness-remote-box' });
    },
    onTyped(listener) {
      typedListener = listener;
      for (const message of typed.splice(0)) listener(message);
    },
    sendForm: send,
    onForm(listener) {
      form = listener;
      for (const message of early.splice(0)) listener.take(message);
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
