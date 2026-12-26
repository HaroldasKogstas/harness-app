import type { ClientMessage } from '@harness/protocol';
import type { DeviceSummary } from '@harness/protocol/devices';
import type { FormToFrame, FormToHost } from './formDraft.ts';
import { frameOpenOf, HostMessage, hostKeyOf, type FrameMessage, type FrameState, type HostAnswer, type HostKeys, type PathAsk, type PathDone, type RemoteTarget } from '@harness/protocol/remote-frame';
import { noMoves, type PathMove, type PathMoves } from '@harness/protocol/network-paths';
import type { OwnValues } from '@harness/protocol/own-view';
import { copied, remote, tellNetwork } from '../bridge.ts';
import { hostBar, hostOpensFiles, hostSound, hostTakesBack, outerBar, type BarPart } from '../compact/frameBar.ts';
import { touchFirst } from '../compact/mode.ts';
import { holdKeys, takeHeld } from '../typeAhead.ts';
import type { HostSide } from './hostNumbers.ts';
import { inputKinds, loadHeld } from './newPage.ts';

type TypedMessage = Extract<HostMessage, { type: 'harness-host-typed' }>;

export type PlaceMessage = Extract<HostMessage, { type: 'harness-host-place' }>;

export type FrameLink = {
  ended(): void;
  closed(): void;
  title(title: string, state: FrameState | null, project: string | null): void;
  follow(session: string): void;
  moved(session: string): void;
  menu(session: string, at: { x: number; y: number }): boolean;
  intercept(message: ClientMessage): boolean;
  onFocus(listener: () => void): () => void;
  onRail(listener: () => void): void;
  onRailPart(listener: (part: string) => void): void;
  statusInHost(): boolean;
  onStatus(listener: () => void): void;
  box(session: string): void;
  onTyped(listener: (message: TypedMessage) => void): void;
  applied(session: string): void;
  sendView(values: OwnValues): void;
  onView(listener: (groups: readonly string[], values: unknown) => void): void;
  movePaths(text: string): Promise<PathMoves>;
  openPath(ask: PathAsk): Promise<PathDone>;
  sendForm(message: FormToHost): void;
  onForm(listener: FormListener): void;
  onPlace(listener: (message: PlaceMessage) => void): void;
  tellShown(n: number): void;
  chatShown(session: string): void;
  onAhead(listener: (session: string) => void): void;
  phone(part: 'shown' | BarPart): void;
  depth(depth: number): void;
  onPop(listener: () => void): () => void;
} & HostSide;

export type FormListener = { take(message: FormToFrame): void; flush(): Promise<void>; active(): boolean };

let framed = false;
let held = false;
let asked = false;

const movesMs = 9000;

const pathMs = 150_000;

const pressMs = 500;

const answerMs = 250;

const activeMs = 1000;

export const focusHeld = (): boolean => held || (framed && !asked && !document.hasFocus());

function keepOutOfHost(send: (letters: string) => void): void {
  const { focus } = HTMLElement.prototype;
  let last: HTMLElement | null = null;
  let pressedAt = -pressMs;
  HTMLElement.prototype.focus = function (this: HTMLElement, options?: FocusOptions) {
    if (!held && (document.hasFocus() || performance.now() - pressedAt < pressMs)) focus.call(this, options);
    else last = this;
  };
  window.addEventListener('pointerdown', () => void (pressedAt = performance.now()), true);
  document.addEventListener('focusin', (event) => void (last = event.target instanceof HTMLElement ? event.target : last), true);
  window.addEventListener('focus', () => {
    if (last?.isConnected === true && document.activeElement === document.body && !touchFirst()) focus.call(last, { preventScroll: true });
  });
  window.addEventListener('blur', () => {
    const letters = takeHeld();
    if (letters !== '') send(letters);
  });
}

function tellActive(send: (held: boolean) => void): void {
  let told = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  const look = (): void => {
    if (loadHeld()) return send(true);
    clearInterval(timer);
    timer = undefined;
  };
  const note = (): void => {
    timer ??= setInterval(look, activeMs);
    if (Date.now() - told < activeMs) return;
    told = Date.now();
    send(false);
  };
  for (const kind of inputKinds) window.addEventListener(kind, note, { capture: true, passive: true });
}

function startFrameLink(target: RemoteTarget): FrameLink | null {
  if (window.parent === window) return null;
  framed = true;
  held = target.view === 'page' && target.form !== undefined;
  const ancestor = window.location.ancestorOrigins?.[0];
  let origin: string | null = ancestor === undefined || ancestor === 'null' ? null : ancestor;
  let keys: HostKeys | null = null;
  let menus = false;
  let titled: Extract<FrameMessage, { type: 'harness-remote-title' }> | null = null;
  let followed = false;
  const focusListeners = new Set<() => void>();
  const popListeners = new Set<() => void>();
  let form: FormListener | null = null;
  const early: FormToFrame[] = [];
  let railListener: (() => void) | null = null;
  let railPartListener: ((part: string) => void) | null = null;
  let statusInHost = false;
  let statusListener: (() => void) | null = null;
  let typedListener: ((message: TypedMessage) => void) | null = null;
  const typed: TypedMessage[] = [];
  let aheadListener: ((session: string) => void) | null = null;
  let placeListener: ((message: PlaceMessage) => void) | null = null;
  let place: PlaceMessage | null = null;
  let shownFor: number | null = null;
  let chat: string | null = null;
  let viewListener: ((groups: readonly string[], values: unknown) => void) | null = null;
  let hostPc: DeviceSummary | null = null;
  let pcListener: ((pc: DeviceSummary | null) => void) | null = null;
  let numbersListener: ((answer: HostAnswer) => void) | null = null;
  let hostMoves = false;
  let moveCount = 0;
  const moveWaits = new Map<number, (moves: PathMove[]) => void>();
  let pathCount = 0;
  const pathWaits = new Map<number, (done: PathDone) => void>();
  const send = (message: FrameMessage): void => {
    if (origin !== null) window.parent.postMessage(message, origin);
  };
  const tell = (): void => {
    if (shownFor === null || (target.view === 'session' && chat !== target.session) || (target.view === 'page' && titled === null)) return;
    const n = shownFor;
    shownFor = null;
    requestAnimationFrame(() => requestAnimationFrame(() => send({ type: 'harness-remote-shown', n })));
  };
  const askHost = (message: FrameMessage): void => {
    send(message);
    if (document.hasFocus() && document.activeElement?.closest('.xterm') == null) holdKeys(answerMs);
  };
  const takeKeys = (): void => {
    held = false;
    asked = true;
    for (const listener of focusListeners) listener();
    asked = false;
  };
  const goBack = (): void => void form?.flush().then(() => send({ type: 'harness-remote-back' }));
  keepOutOfHost((text) => send({ type: 'harness-remote-letters', text }));
  tellActive((held) => send({ type: 'harness-remote-active', held }));
  window.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.source !== window.parent || (origin !== null && event.origin !== origin)) return;
    const parsed = HostMessage.safeParse(event.data);
    if (!parsed.success) return;
    origin = event.origin;
    if (parsed.data.type === 'harness-host-keys') {
      keys = { combos: parsed.data.combos, inTerminal: parsed.data.inTerminal } as HostKeys;
      menus = parsed.data.menus === true;
      hostTakesBack.set(parsed.data.back === true);
      hostOpensFiles.set(parsed.data.opens === true);
      if (titled !== null) send(titled);
    } else if (parsed.data.type === 'harness-host-view') viewListener?.(parsed.data.groups, parsed.data.values);
    else if (parsed.data.type === 'harness-host-place') {
      if (placeListener === null) place = parsed.data;
      else placeListener(parsed.data);
    } else if (parsed.data.type === 'harness-host-ahead') aheadListener?.(parsed.data.session);
    else if (parsed.data.type === 'harness-host-phone') (target.view === 'window' ? outerBar : hostBar).set({ tabs: parsed.data.tabs, lead: parsed.data.lead, list: parsed.data.list });
    else if (parsed.data.type === 'harness-host-network') tellNetwork(parsed.data.there);
    else if (parsed.data.type === 'harness-host-sound') hostSound.set({ muted: parsed.data.muted, volume: parsed.data.volume });
    else if (parsed.data.type === 'harness-host-rail') railListener?.();
    else if (parsed.data.type === 'harness-host-rail-part') railPartListener?.(parsed.data.part);
    else if (parsed.data.type === 'harness-host-moves') {
      hostMoves = true;
      moveWaits.get(parsed.data.id)?.(parsed.data.moves);
    } else if (parsed.data.type === 'harness-host-path') pathWaits.get(parsed.data.id)?.({ error: parsed.data.error, note: parsed.data.note });
    else if (parsed.data.type === 'harness-host-pc') {
      hostPc = parsed.data.pc;
      pcListener?.(hostPc);
    } else if (parsed.data.type === 'harness-host-numbers') numbersListener?.(parsed.data.answer);
    else if (parsed.data.type === 'harness-host-status') {
      statusInHost = true;
      statusListener?.();
    } else if (parsed.data.type === 'harness-host-typed' && target.view === 'session') {
      if (typedListener === null) typed.push(parsed.data);
      else typedListener(parsed.data);
    } else if (parsed.data.type === 'harness-host-draft' || parsed.data.type === 'harness-host-file' || parsed.data.type === 'harness-host-kept' || parsed.data.type === 'harness-host-typed') {
      if (form === null) early.push(parsed.data);
      else form.take(parsed.data);
    } else if (parsed.data.type === 'harness-host-pop') {
      for (const listener of [...popListeners]) listener();
    } else if (parsed.data.type === 'harness-host-back') {
      if (form === null) send({ type: 'harness-remote-back' });
      else goBack();
    } else takeKeys();
  });
  const noteCopied = (event: ClipboardEvent | DragEvent): void => {
    const data = 'clipboardData' in event ? event.clipboardData : event.dataTransfer;
    copied.text = data?.getData('text/plain') || String(window.getSelection());
  };
  window.addEventListener('copy', noteCopied);
  window.addEventListener('cut', noteCopied);
  window.addEventListener('dragstart', noteCopied);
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
      askHost({ type: 'harness-remote-key', code: event.code, ctrlKey: event.ctrlKey, altKey: event.altKey, shiftKey: event.shiftKey, metaKey: event.metaKey });
    },
    true,
  );
  window.parent.postMessage({ type: 'harness-remote-ready', draft: true, rail: true, status: target.view === 'session', typed: target.view === 'session', line: true, places: true } satisfies FrameMessage, origin ?? '*');
  window.parent.postMessage({ type: 'harness-remote-phone', do: 'ready' } satisfies FrameMessage, origin ?? '*');
  return {
    ended() {
      window.parent.postMessage({ type: 'harness-remote-ended' } satisfies FrameMessage, origin ?? '*');
    },
    closed() {
      send({ type: 'harness-remote-closed' });
    },
    title(title, state, project) {
      const session = target.view === 'session' ? target.session : undefined;
      if (followed || (titled !== null && JSON.stringify([titled.title, titled.state, titled.project ?? null, titled.session]) === JSON.stringify([title, state, project, session]))) return;
      titled = { type: 'harness-remote-title', title, state, ...(project === null ? {} : { project: project.slice(0, 300) }), ...(session === undefined ? {} : { session }) };
      send(titled);
      tell();
    },
    follow(session) {
      followed = true;
      send({ type: 'harness-remote-follow', session });
    },
    moved(session) {
      send({ type: 'harness-remote-follow', session });
    },
    menu(session, at) {
      if (!menus || target.view === 'window') return false;
      send({ type: 'harness-remote-menu', session, ...at });
      return true;
    },
    intercept(message) {
      if (message.type === 'history' && message.to === 'back' && target.view !== 'window') {
        if (form?.active() === true) goBack();
        else askHost({ type: 'harness-remote-back' });
        return true;
      }
      if (message.type === 'history' && message.to === 'forward' && target.view !== 'window') {
        askHost({ type: 'harness-remote-forward' });
        return true;
      }
      const open = origin === null ? null : frameOpenOf(target, message);
      if (open === null) return false;
      askHost(open);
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
    box(session) {
      if (target.view === 'session' && target.session === session) send({ type: 'harness-remote-box', session });
    },
    applied(session) {
      if (target.view === 'session' && target.session === session) takeKeys();
      send({ type: 'harness-remote-typed', session });
    },
    onTyped(listener) {
      typedListener = listener;
      for (const message of typed.splice(0)) listener(message);
    },
    onPlace(listener) {
      placeListener = listener;
      if (place !== null) listener(place);
      place = null;
    },
    onAhead(listener) {
      aheadListener = listener;
    },
    tellShown(n) {
      shownFor = n;
      tell();
    },
    chatShown(session) {
      chat = session;
      tell();
    },
    movePaths(text) {
      if (!hostMoves || copied.text.includes(text.trim())) return Promise.resolve(noMoves);
      return new Promise((resolve) => {
        const id = ++moveCount;
        const done = (moves: PathMove[]): void => {
          clearTimeout(timer);
          moveWaits.delete(id);
          resolve({ moves, stays: [] });
        };
        const timer = setTimeout(() => done([]), movesMs);
        moveWaits.set(id, done);
        send({ type: 'harness-remote-paths', id, text: text.slice(0, 200_000) });
      });
    },
    openPath(ask) {
      return new Promise((resolve) => {
        const id = ++pathCount;
        const done = (answer: PathDone): void => {
          clearTimeout(timer);
          pathWaits.delete(id);
          resolve(answer);
        };
        const timer = setTimeout(() => done({ error: 'The Harness did not answer. Try again.' }), pathMs);
        pathWaits.set(id, done);
        send({ type: 'harness-remote-path', id, ...ask });
      });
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
    phone(part) {
      window.parent.postMessage({ type: 'harness-remote-phone', do: part } satisfies FrameMessage, origin ?? '*');
    },
    depth(depth) {
      send({ type: 'harness-remote-depth', depth });
    },
    onPc(listener) {
      pcListener = listener;
      if (hostPc !== null) listener(hostPc);
    },
    onNumbers(listener) {
      numbersListener = listener;
    },
    askNumbers(ask) {
      send({ type: 'harness-remote-numbers', ask });
    },
    onPop(listener) {
      popListeners.add(listener);
      return () => {
        popListeners.delete(listener);
      };
    },
  };
}

export const frameLink = remote === null ? null : startFrameLink(remote);
