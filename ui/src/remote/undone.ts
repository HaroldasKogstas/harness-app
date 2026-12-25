import type { ClientMessage } from '@harness/protocol';
import type { KeepWarmView } from '@harness/protocol/keep-warm';
import type { KeepGoingView, MarksView, SessionState } from '@harness/protocol/sessions';

type Commands = readonly ClientMessage[];

type PerSession<T> = Readonly<Record<string, T>>;

export const goingNow: KeepGoingView = { next: null, limit: null, blocked: null };

const noMarks = { pinned: false, unimportant: false };

function put<T>(all: PerSession<T>, id: string, value: T | null): Record<string, T> {
  const { [id]: _, ...rest } = all;
  return value === null ? rest : { ...rest, [id]: value };
}

function mark(view: MarksView, message: ClientMessage): MarksView {
  if (message.type !== 'set-mark') return view;
  const change = { [message.mark]: message.on, ...(message.on && message.mark === 'pinned' ? { unimportant: false } : message.on && message.mark === 'unimportant' ? { pinned: false } : {}) };
  if ('project' in message.target) return { ...view, projects: put(view.projects, message.target.project, { ...noMarks, ...view.projects[message.target.project], ...change }) };
  const before = view.sessions[message.target.session];
  const last = Math.max(-1, ...Object.values(view.sessions).map((item) => (item.pinned ? (item.position ?? -1) : -1)));
  return { ...view, sessions: put(view.sessions, message.target.session, { ...noMarks, archived: false, ...before, ...(message.on && message.mark === 'pinned' && before?.position === undefined ? { position: last + 1 } : {}), ...change }) };
}

export const marksWith = (view: MarksView, commands: Commands): MarksView => commands.reduce(mark, view);

export const statesWith = (states: Record<string, SessionState>, commands: Commands): Record<string, SessionState> =>
  commands.reduce((all, message) => {
    const state = message.type === 'session-seen' && message.action !== 'completed' ? all[message.sessionId] : undefined;
    return state === undefined || message.type !== 'session-seen' ? all : { ...all, [message.sessionId]: { ...state, unread: message.action === 'unread' } };
  }, states);

export const goingWith = (sessions: Record<string, KeepGoingView>, commands: Commands): Record<string, KeepGoingView> =>
  commands.reduce((all, message) => (message.type === 'keep-going' ? put(all, message.sessionId, message.on ? (all[message.sessionId] ?? goingNow) : null) : all), sessions);

export const warmWith = (sessions: Record<string, KeepWarmView>, commands: Commands, warm: () => KeepWarmView): Record<string, KeepWarmView> =>
  commands.reduce((all, message) => (message.type === 'keep-warm' ? put(all, message.sessionId, message.on ? (all[message.sessionId] ?? warm()) : null) : all), sessions);
