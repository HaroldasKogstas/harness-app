import { z } from 'zod';
import type { ClientMessage } from './index.ts';
import { keyOf, type Key, type KeyRow } from './keys.ts';
import { isRemoteWindow, PeerSessionId, RemoteFolder, RemotePage, type RemoteView } from './devices.ts';
import { newSessionStateOf } from './launch.ts';
import { mainWindow, tabKind, type RemoteTabState, type Tab } from './tabs.ts';

const KeyName = z.string().min(1).max(40);

export const FrameState = z.object({
  state: z.enum(['needs-you', 'running', 'idle']),
  needs: z.enum(['permission', 'question', 'plan', 'error', 'cut-off']).nullable(),
  unread: z.boolean(),
  busy: z.boolean(),
});

export type FrameState = z.infer<typeof FrameState>;

const viewLimit = 500_000;

const ViewValues = z.record(z.string().max(200), z.unknown()).refine((values) => {
  try {
    return JSON.stringify(values).length <= viewLimit;
  } catch {
    return false;
  }
});

export const FrameMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('harness-remote-ready') }),
  z.object({ type: z.literal('harness-remote-ended') }),
  z.object({ type: z.literal('harness-remote-title'), title: z.string().max(300), state: FrameState.nullable() }),
  z.object({ type: z.literal('harness-remote-key'), code: KeyName, ctrlKey: z.boolean(), altKey: z.boolean(), shiftKey: z.boolean(), metaKey: z.boolean() }),
  z.object({ type: z.literal('harness-remote-open'), view: z.enum(['session', 'page']), session: PeerSessionId.optional(), page: RemotePage.optional() }),
  z.object({ type: z.literal('harness-remote-follow'), session: PeerSessionId }),
  z.object({ type: z.literal('harness-remote-view'), values: ViewValues }),
]);

export type FrameMessage = z.infer<typeof FrameMessage>;

export const HostMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('harness-host-keys'), combos: z.array(KeyName).max(200), inTerminal: z.array(KeyName).max(200) }),
  z.object({ type: z.literal('harness-remote-focus') }),
  z.object({ type: z.literal('harness-host-view'), groups: z.array(z.string().max(40)).max(100), values: ViewValues }),
]);

export type HostMessage = z.infer<typeof HostMessage>;

export type HostKeys = { combos: Key[]; inTerminal: Key[] };

const hostActions: ReadonlySet<string> = new Set([
  'tab.new',
  'tab.reopen',
  'tab.close',
  'tab.next',
  'tab.previous',
  'tab.1',
  'tab.2',
  'tab.3',
  'tab.4',
  'tab.5',
  'tab.6',
  'tab.7',
  'tab.8',
  'tab.last',
  'window.new',
  'window.save',
  'settings.open',
  'session.nextNeedsYou',
  'sidebar.focus',
  'sidebar.toggle',
  'status.toggle',
  'zoom.in',
  'zoom.out',
  'zoom.reset',
  'sounds.mute',
  'palette',
]);

const pressed = (key: Key): boolean => !/(?:Wheel|Mouse)/.test(key);

export function hostKeys(rows: readonly KeyRow[]): HostKeys {
  const own = rows.filter((row) => row.context === 'Whole window' && row.extension === undefined && hostActions.has(row.action));
  const combos = (list: readonly KeyRow[]): Key[] => [...new Set(list.flatMap((row) => row.keys.filter(pressed)))];
  return { combos: combos(own), inTerminal: combos(own.filter((row) => row.context === 'Whole window' && row.terminal === 'kept')) };
}

export type KeyPress = { code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean };

export function hostKeyOf(keys: HostKeys, press: KeyPress, inTerminal: boolean): Key | null {
  const key = keyOf(press);
  return key !== null && (inTerminal ? keys.inTerminal : keys.combos).includes(key) ? key : null;
}

export type RemoteTarget = { view: 'window' } | { view: 'session'; session: string } | { view: 'page'; page: string; folder?: string };

const ownPages: ReadonlySet<string> = new Set(['settings', 'new-session']);

export const pageIdOf = (name: string): string => (ownPages.has(name) ? name : `${name}.main`);

export function pageNameOf(id: string): string | null {
  const name = ownPages.has(id) ? id : id.endsWith('.main') ? id.slice(0, -'.main'.length) : null;
  return name !== null && RemotePage.safeParse(name).success ? name : null;
}

const folderOf = (page: string, folder: string | null | undefined): { folder?: string } => (page === 'new-session' && folder != null && RemoteFolder.safeParse(folder).success ? { folder } : {});

export function remoteParams(search: string): RemoteTarget | null {
  const params = new URLSearchParams(search);
  if (params.get('remote') !== '1' && !isRemoteWindow(params.get('window') ?? mainWindow)) return null;
  const session = params.get('session') ?? '';
  const page = params.get('page') ?? '';
  if (params.get('view') === 'session' && PeerSessionId.safeParse(session).success) return { view: 'session', session };
  if (params.get('view') === 'page' && RemotePage.safeParse(page).success) return { view: 'page', page, ...folderOf(page, params.get('folder')) };
  return { view: 'window' };
}

export function remoteWindowName(target: RemoteTarget): string {
  return target.view === 'session' ? `s-${target.session}` : target.view === 'page' ? `p-${target.page}` : 'main';
}

export function remotePath(window: string, target: RemoteTarget): string {
  const params = new URLSearchParams({ remote: '1', window, view: target.view, ...(target.view === 'session' ? { session: target.session } : target.view === 'page' ? { page: target.page, ...folderOf(target.page, target.folder) } : {}) });
  return `/?${params.toString()}`;
}

export const targetOf = (view: RemoteView, session: string | undefined, page: string | undefined, folder?: string): RemoteTarget | null =>
  view === 'window' ? { view } : view === 'session' ? (session === undefined ? null : { view, session }) : page === undefined ? null : { view, page, ...folderOf(page, folder) };

export function remoteTabStateOf(open: { device: string; view: RemoteView; session?: string | undefined; page?: string | undefined; folder?: string | undefined }): RemoteTabState | null {
  const target = targetOf(open.view, open.session, open.page, open.folder);
  if (target === null) return null;
  return target.view === 'session' ? { device: open.device, view: 'session', sessionId: target.session } : target.view === 'page' ? { device: open.device, view: 'page', page: target.page, ...folderOf(target.page, target.folder) } : { device: open.device, view: 'window' };
}

export type FrameOpen = Extract<FrameMessage, { type: 'harness-remote-open' }>;

export function frameOpenOf(target: RemoteTarget, message: ClientMessage): FrameOpen | null {
  if (target.view === 'window') return null;
  const own = (open: Omit<FrameOpen, 'type'>): FrameOpen | null =>
    (open.view === 'session' && target.view === 'session' && open.session === target.session) || (open.view === 'page' && target.view === 'page' && open.page === target.page) ? null : { type: 'harness-remote-open', ...open };
  if (message.type === 'open-session') return own({ view: 'session', session: message.sessionId });
  if (message.type === 'tab-page') {
    const page = pageNameOf(message.page.id);
    return page === null ? null : own({ view: 'page', page });
  }
  if (message.type === 'tab-new' || (message.type === 'tab-new-session' && message.mode !== 'terminal')) return own({ view: 'page', page: 'new-session' });
  return null;
}

export function firstOpenOf(target: RemoteTarget, active: Pick<Tab, 'sessionId' | 'page'> | undefined): ClientMessage | null {
  if (target.view === 'session') return active?.sessionId === target.session && active.page === null ? null : { type: 'open-session', sessionId: target.session };
  if (target.view === 'page' && target.page === 'new-session')
    return active !== undefined && tabKind(active) === 'new-session' && (target.folder === undefined || newSessionStateOf(active.page?.state).folder === target.folder) ? null : { type: 'tab-new-session', ...folderOf(target.page, target.folder) };
  if (target.view === 'page') return active?.page?.id === pageIdOf(target.page) ? null : { type: 'tab-page', page: { id: pageIdOf(target.page) } };
  return null;
}

export function followOf(target: RemoteTarget, active: Pick<Tab, 'sessionId' | 'page'> | undefined, armed: boolean): { armed: boolean; session: string | null } {
  if (target.view !== 'page' || target.page !== 'new-session' || active === undefined) return { armed, session: null };
  if (tabKind(active) === 'new-session') return { armed: true, session: null };
  return armed && tabKind(active) === 'session' && active.sessionId !== null ? { armed: false, session: active.sessionId } : { armed, session: null };
}

export const remoteEndedCode = 4403;

export const remoteSharesCode = 4409;

const noCloseCode = 1006;

export function remoteSocketClose(code: number, failures: number): { failures: number; next: 'ended' | 'now' | 'later' | 'check' } {
  if (code === remoteEndedCode) return { failures: 0, next: 'ended' };
  if (code === remoteSharesCode) return { failures: 0, next: 'now' };
  const count = code === noCloseCode ? failures + 1 : 0;
  return { failures: count, next: count >= 2 ? 'check' : 'later' };
}

export const checkEnds = (status: number | null): boolean => status === 401 || status === 403;

export const socketUrl = (place: { protocol: string; host: string }, window: string): string =>
  `${place.protocol === 'https:' ? 'wss' : 'ws'}://${place.host}/ws${isRemoteWindow(window) ? `/${encodeURIComponent(window.split(':')[2] ?? '')}` : window === mainWindow ? '' : `?window=${encodeURIComponent(window)}`}`;
