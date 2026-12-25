import type { ClientMessage, ServerMessage } from '@harness/protocol';
import type { PeerSession } from '@harness/protocol/devices';
import { answersTo, canStillRun, travels } from '@harness/protocol/peer-channel';
import type { KeepWarmView } from '@harness/protocol/keep-warm';
import type { SessionState } from '@harness/protocol/sessions';
import { goingNow } from '../remote/undone.ts';
import { olderDevices, parsePeerKey, peerKey } from './sidebar.ts';
import type { DevicesState } from './state.ts';

type Fields = Record<string, unknown>;

export type PeerField = 'gone' | 'name' | 'pinned' | 'unimportant' | 'archived' | 'muted' | 'keepGoing' | 'keepWarm' | 'unread';

export type Wish = { device: string; sessionId: string; field: PeerField; value: string | boolean; id: number; warm?: KeepWarmView };

export const rawId = (id: string): string => parsePeerKey(id)?.sessionId ?? id;

const idFields = ['sessionId', 'source', 'project', 'folder'] as const;

const answerOf: Partial<Record<ClientMessage['type'], ServerMessage['type']>> = {
  'session-rename': 'session-rename-result',
  'fallback-move': 'session-action-result',
  'move-check': 'session-action-result',
  'draft-add': 'session-action-result',
  'move-run': 'session-action-result',
  'delete-plan': 'delete-plan',
  'delete-run': 'delete-result',
  'session-words': 'session-words',
  'start-command-run': 'start-command-result',
  'project-settings-load': 'project-settings',
  'project-settings-save': 'project-settings',
  'folder-facts': 'folder-facts',
  'recent-commands': 'recent-commands',
  'prompt-history': 'prompt-history',
  'prompt-search': 'prompt-search',
  mentions: 'mentions',
  fork: 'fork-result',
};

const slowKinds: ReadonlySet<ClientMessage['type']> = new Set(['move-run', 'delete-run', 'fork', 'start-command-run', 'fallback-move']);

const quiet: ReadonlySet<ClientMessage['type']> = new Set(['folder-facts', 'project-settings-load', 'recent-commands', 'recent-command-remove', 'prompt-history', 'prompt-search', 'mentions']);

export const answerMs = 30_000;

const slowMs = 180_000;

const againMs = 500;

const longestAgainMs = 8_000;

export function peerMessageOf(message: ClientMessage): { device: string; message: ClientMessage } | null {
  let device: string | null = null;
  const strip = (id: unknown): unknown => {
    const peer = typeof id === 'string' ? parsePeerKey(id) : null;
    if (peer === null) return id;
    device = peer.device;
    return peer.sessionId;
  };
  const next: Fields = { ...message };
  for (const field of idFields) if (field in next) next[field] = strip(next[field]);
  if (Array.isArray(next['sessionIds'])) next['sessionIds'] = next['sessionIds'].map(strip);
  if (message.type === 'set-mark' && 'session' in message.target) next['target'] = { session: strip(message.target.session) };
  return device === null ? null : { device, message: next as ClientMessage };
}

export function fromPeer(device: string, message: ServerMessage): ServerMessage {
  const own = (id: string): string => peerKey(device, id);
  if (message.type === 'delete-plan') return { ...message, plan: { ...message.plan, sessions: message.plan.sessions.map((item) => ({ ...item, sessionId: own(item.sessionId) })) } };
  if (message.type === 'delete-result') return { ...message, result: { ...message.result, moved: message.result.moved.map(own), kept: message.result.kept.map((item) => ({ ...item, sessionId: own(item.sessionId) })) } };
  const next: Fields = { ...message };
  for (const field of idFields) if (typeof next[field] === 'string') next[field] = own(next[field]);
  return next as ServerMessage;
}

export function wishOf(message: ClientMessage): Pick<Wish, 'sessionId' | 'field' | 'value'> | null {
  if (message.type === 'session-rename') return { sessionId: message.sessionId, field: 'name', value: message.name };
  if (message.type === 'set-mark' && 'session' in message.target) return { sessionId: message.target.session, field: message.mark, value: message.on };
  if (message.type === 'keep-going') return { sessionId: message.sessionId, field: 'keepGoing', value: message.on };
  if (message.type === 'keep-warm') return { sessionId: message.sessionId, field: 'keepWarm', value: message.on };
  if (message.type === 'session-seen' && message.action !== 'completed') return { sessionId: message.sessionId, field: 'unread', value: message.action === 'unread' };
  return null;
}

function valueOf(session: PeerSession, state: SessionState | undefined, field: PeerField): string | boolean | undefined {
  if (field === 'gone') return false;
  if (field === 'unread') return state === undefined ? undefined : state.unread === true;
  if (field === 'name') return session.name ?? '';
  if (session.marks === undefined) return undefined;
  if (field === 'keepGoing' || field === 'keepWarm') return session[field] !== undefined;
  return session.marks[field] === true;
}

function wished(session: PeerSession, wish: Wish): PeerSession {
  if (wish.field === 'gone' || wish.field === 'unread') return session;
  if (wish.field === 'name') return { ...session, name: String(wish.value) };
  if (wish.field === 'keepGoing' || wish.field === 'keepWarm') return (session[wish.field] !== undefined) === wish.value ? session : { ...session, [wish.field]: wish.value !== true ? undefined : wish.field === 'keepGoing' ? goingNow : wish.warm };
  const other = wish.value !== true ? null : wish.field === 'pinned' ? 'unimportant' : wish.field === 'unimportant' ? 'pinned' : null;
  return { ...session, marks: { ...session.marks, [wish.field]: wish.value === true, ...(other === null ? {} : { [other]: false }) } };
}

export function withWishes(state: DevicesState, wishes: readonly Wish[]): DevicesState {
  if (wishes.length === 0) return state;
  const peers = { ...state.peers };
  for (const device of new Set(wishes.map((wish) => wish.device))) {
    const peer = peers[device];
    if (peer === undefined) continue;
    const own = Map.groupBy(wishes.filter((wish) => wish.device === device), (wish) => wish.sessionId);
    peers[device] = { ...peer, sessions: peer.sessions.flatMap((session) => {
      const list = own.get(session.sessionId) ?? [];
      return list.some((wish) => wish.field === 'gone') ? [] : [list.reduce(wished, session)];
    }), states: wishes.reduce((states, wish) => {
      const state = wish.device === device && wish.field === 'unread' ? states[wish.sessionId] : undefined;
      return state === undefined ? states : { ...states, [wish.sessionId]: { ...state, unread: wish.value === true } };
    }, peer.states) };
  }
  return { ...state, peers };
}

export function openWishes(state: DevicesState, wishes: readonly Wish[]): readonly Wish[] {
  const open = wishes.filter((wish) => {
    const peer = state.peers[wish.device];
    const session = peer?.sessions.find((item) => item.sessionId === wish.sessionId);
    return session !== undefined && valueOf(session, peer?.states[wish.sessionId], wish.field) !== wish.value;
  });
  return open.length === wishes.length ? wishes : open;
}

export function failedAnswer(message: ClientMessage, error: string): ServerMessage | null {
  switch (message.type) {
    case 'session-rename':
      return { type: 'session-rename-result', sessionId: message.sessionId, error };
    case 'fallback-move':
    case 'move-check':
    case 'move-run':
      return { type: 'session-action-result', id: message.id, error };
    case 'delete-plan':
      return { type: 'delete-plan', id: message.id, plan: { sessions: message.sessionIds.map((sessionId) => ({ sessionId, name: null, refused: error, warnings: [], files: [], size: 0 })), count: 0, size: 0 } };
    case 'delete-run':
      return { type: 'delete-result', id: message.id, result: { moved: [], kept: message.sessionIds.map((sessionId) => ({ sessionId, reason: error })), size: 0 } };
    default:
      return null;
  }
}

type Open = { device: string; message: ClientMessage; wish: Wish | null; confirmed: boolean; timer: ReturnType<typeof setTimeout>; done?: ((error: string | null) => void) | undefined; again?: ReturnType<typeof setTimeout>; wait?: number; lost?: string };

export type PeerCommands = {
  take(message: ClientMessage): boolean;
  run(message: ClientMessage): Promise<string | null>;
  receive(message: ServerMessage): void;
  settle(state: DevicesState): void;
  fail(error: string): void;
  close(): void;
};

export function createPeerCommands(options: {
  post(message: ClientMessage): void;
  deliver(message: ServerMessage): void;
  tell(session: string | null, error: string): void;
  forked(device: string, sessionId: string, fork: ClientMessage & { type: 'fork' }): void;
  unity(message: ClientMessage & { type: 'fork' }, device: string): void;
  nextId(): number;
  nameOf(device: string): string;
  warm(): KeepWarmView;
  changed(wishes: readonly Wish[]): void;
}): PeerCommands {
  let wishes: readonly Wish[] = [];
  let open: Open[] = [];
  let count = 0;
  let older: ReadonlySet<string> = new Set();
  const setWishes = (next: readonly Wish[]): void => {
    if (next === wishes) return;
    wishes = next;
    options.changed(wishes);
  };
  const end = (item: Open): void => {
    clearTimeout(item.timer);
    clearTimeout(item.again);
    open = open.filter((other) => other !== item);
  };
  const sessionOf = (item: Open): string | null => {
    const { sessionId, source, target } = item.message as { sessionId?: unknown; source?: unknown; target?: { session?: unknown } };
    const id = sessionId ?? source ?? target?.session;
    return typeof id === 'string' ? peerKey(item.device, id) : null;
  };
  const fail = (item: Open, error: string): void => {
    end(item);
    if (item.wish !== null) setWishes(wishes.filter((wish) => wish.id !== item.wish?.id));
    if (item.done !== undefined) return item.done(error);
    if (quiet.has(item.message.type)) return;
    const answer = failedAnswer(item.message, error);
    if (answer === null) options.tell(sessionOf(item), error);
    else options.deliver(fromPeer(item.device, answer));
  };
  const sendAgain = (item: Open, error: string): void => {
    item.lost = error;
    item.wait = Math.min((item.wait ?? againMs / 2) * 2, longestAgainMs);
    clearTimeout(item.again);
    item.again = setTimeout(() => options.post({ type: 'peer-send', device: item.device, message: item.message }), item.wait);
  };
  const late = (item: Open): void => {
    if (item.lost !== undefined && !item.confirmed) return fail(item, item.lost);
    if (item.confirmed || ((item.wish === null || item.wish.field === 'unread') && answerOf[item.message.type] === undefined)) {
      end(item);
      if (item.wish !== null) setWishes(wishes.filter((wish) => wish.id !== item.wish?.id));
      return;
    }
    if (item.wish !== null && item.wish.field !== 'name' && older.has(item.device)) return end(item);
    fail(item, `${options.nameOf(item.device)} gave no answer. ${canStillRun}`);
  };
  const start = (message: ClientMessage, done?: (error: string | null) => void): boolean => {
    const aimed = peerMessageOf(message);
    if (aimed === null) return false;
    const { device } = aimed;
    if (travels[message.type] !== 'window') return true;
    const sent: ClientMessage = aimed.message.type === 'fork' ? { ...aimed.message, id: options.nextId() } : aimed.message;
    const field = wishOf(sent);
    const wish = field === null ? null : { ...field, device, id: ++count, ...(field.field === 'keepWarm' && field.value === true ? { warm: options.warm() } : {}) };
    const item: Open = { device, message: sent, wish, confirmed: false, timer: setTimeout(() => late(item), slowKinds.has(sent.type) ? slowMs : answerMs), ...(done === undefined ? {} : { done }) };
    if (wish !== null) {
      const same = (other: Pick<Wish, 'device' | 'sessionId' | 'field'>): boolean => other.device === device && other.sessionId === wish.sessionId && other.field === wish.field;
      for (const old of open.filter((other) => other.wish !== null && same(other.wish))) {
        end(old);
        old.done?.(null);
        if (old.wish?.field === 'name') options.deliver(fromPeer(device, { type: 'session-rename-result', sessionId: wish.sessionId, error: null }));
      }
      setWishes([...wishes.filter((other) => !same(other)), wish]);
    }
    open = [...open, item];
    options.post({ type: 'peer-send', device, message: sent });
    return true;
  };
  const hide = (device: string, sessionId: string): void => {
    const id = ++count;
    setWishes([...wishes, { device, sessionId, field: 'gone', value: true, id }]);
    setTimeout(() => setWishes(wishes.filter((wish) => wish.id !== id)), answerMs);
  };
  const answered = (item: Open, message: ServerMessage): void => {
    const error = 'error' in message && typeof message.error === 'string' ? message.error : null;
    if (error !== null && (item.wish !== null || item.done !== undefined)) {
      if (item.done !== undefined || message.type !== 'session-rename-result') return fail(item, error);
      end(item);
      setWishes(wishes.filter((wish) => wish.id !== item.wish?.id));
      return options.deliver(fromPeer(item.device, message));
    }
    if (item.wish !== null) item.confirmed = true;
    else end(item);
    if (message.type === 'fork-result') {
      if (item.message.type === 'fork' && message.ask === 'unity') options.unity({ ...item.message, unity: true, source: peerKey(item.device, item.message.source) }, item.device);
      else if (message.sessionId !== null && item.message.type === 'fork' && item.message.tab !== 'none') options.forked(item.device, message.sessionId, item.message);
      return item.done?.(null);
    }
    if (message.type === 'delete-result') for (const sessionId of message.result.moved) hide(item.device, sessionId);
    options.deliver(fromPeer(item.device, message));
    item.done?.(null);
  };
  return {
    take: (message) => start(message),
    run: (message) =>
      new Promise((resolve) => {
        if (!start(message, resolve)) resolve('This is a Session of this PC.');
      }),
    receive(message) {
      if (message.type === 'peer-channel' && message.state === 'failed') {
        for (const item of open.filter((other) => other.device === message.device)) {
          const error = message.error ?? `${options.nameOf(message.device)} did not answer.`;
          if (message.lost === true && item.wish !== null) sendAgain(item, error);
          else fail(item, error);
        }
        return;
      }
      if (message.type !== 'peer-message') return;
      const { device, message: inner } = message;
      const own = open.filter((item) => item.device === device);
      if (inner.type === 'remote-refused') {
        const item = own.find((other) => answersTo(other.message, inner));
        if (item !== undefined) fail(item, inner.text);
        return;
      }
      const item = own.find((other) => answerOf[other.message.type] === inner.type && answersTo(other.message, inner));
      if (item !== undefined) return answered(item, inner);
      if (inner.type === 'notice') options.deliver(fromPeer(device, inner));
    },
    settle(state) {
      older = olderDevices(state);
      const next = openWishes(state, wishes);
      if (next === wishes) return;
      const ids = new Set(next.map((wish) => wish.id));
      for (const item of open.filter((other) => other.wish !== null && !ids.has(other.wish.id) && (other.confirmed || answerOf[other.message.type] === undefined))) {
        end(item);
        item.done?.(null);
      }
      setWishes(next);
    },
    fail(error) {
      for (const item of open) fail(item, error);
    },
    close() {
      for (const item of open) for (const timer of [item.timer, item.again]) clearTimeout(timer);
      open = [];
    },
  };
}
