import { z } from 'zod';
import type { ClientMessage } from './index.ts';
import { keyOf, type Key, type KeyRow } from './keys.ts';
import { DeviceColor, DeviceIcon, DeviceId, DeviceKind, DeviceName, isRemoteWindow, PeerSessionId, RemoteAt, RemoteFolder, RemoteForm, RemotePage, terminalWindow, type RemoteView } from './devices.ts';
import { newSessionStateOf, StartChoices } from './launch.ts';
import { PathAction } from './network-paths.ts';
import { mainWindow, tabKind, terminalPageOf, type RemoteTabState, type Tab } from './tabs.ts';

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

export const frameFileLimit = 20 * 1024 * 1024;

export const frameFilesLimit = 100 * 1024 * 1024;

const FileKey = z.string().regex(/^[A-Za-z0-9]{8,40}$/);

const FileData = z.custom<ArrayBuffer>((data) => Object.prototype.toString.call(data) === '[object ArrayBuffer]' && (data as ArrayBuffer).byteLength <= frameFileLimit);

const FrameFile = z.object({ kind: z.literal('file'), key: FileKey, name: z.string().min(1).max(300), mime: z.string().max(200), size: z.number().int().min(0) });

export type FrameFile = z.infer<typeof FrameFile>;

export const FrameDraft = z.object({
  parts: z
    .array(z.discriminatedUnion('kind', [z.object({ kind: z.literal('text'), text: z.string().max(5_000_000) }), z.object({ kind: z.literal('paste'), id: z.number().int().min(1), text: z.string().max(5_000_000) }), FrameFile]))
    .max(1000),
  cursor: z.number().int().min(0),
});

export type FrameDraft = z.infer<typeof FrameDraft>;

const FramePath = z.string().min(1).max(4000);

const PathAsk = z.object({ action: PathAction, path: FramePath, line: z.number().int().min(1).nullable(), session: PeerSessionId.optional() });

export type PathAsk = z.infer<typeof PathAsk>;

const PathDone = z.object({ error: z.string().max(5000).nullable(), note: z.string().max(5000).optional() });

export type PathDone = z.infer<typeof PathDone>;

const FormOptions = z.object({ name: z.string().max(500), model: z.string().max(200).nullable(), effort: z.string().max(40).nullable(), permissionMode: z.string().max(40).nullable(), ...StartChoices.shape });

export type FormOptions = z.infer<typeof FormOptions>;

const LeftFile = z.object({ key: FileKey, name: z.string().max(300), why: z.string().max(300) });

export type LeftFile = z.infer<typeof LeftFile>;

const hostNumbers: Readonly<Record<string, { data: Readonly<Record<string, string | null>>; actions: readonly string[] }>> = {
  'system-monitor': { data: { state: 'live' }, actions: ['history'] },
  'pulse-line': { data: { all: null }, actions: [] },
  'status-line': { data: { memory: null }, actions: [] },
};

const Count = z.number().int().min(1);

const PartName = z.string().min(1).max(100);

export const HostAsk = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ext-watch'), watch: Count, extension: PartName, data: PartName, sessionId: PartName.optional() }),
  z.object({ type: z.literal('ext-unwatch'), watch: Count }),
  z.object({ type: z.literal('ext-call'), call: Count, extension: PartName, action: PartName, input: z.unknown() }),
]);

export type HostAsk = z.infer<typeof HostAsk>;

export function hostGives(ask: Exclude<HostAsk, { type: 'ext-unwatch' }>): boolean {
  const numbers = Object.hasOwn(hostNumbers, ask.extension) ? hostNumbers[ask.extension] : undefined;
  if (numbers === undefined) return false;
  return ask.type === 'ext-call' ? numbers.actions.includes(ask.action) : Object.hasOwn(numbers.data, ask.data) && numbers.data[ask.data] === (ask.sessionId ?? null);
}

const HostAnswer = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ext-data'), watch: Count, value: z.unknown(), error: z.string().max(5000).optional() }),
  z.object({ type: z.literal('ext-result'), call: Count, output: z.unknown(), error: z.string().max(5000).optional() }),
]);

export type HostAnswer = z.infer<typeof HostAnswer>;

export const FrameMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('harness-remote-ready'), draft: z.boolean().optional().catch(undefined), rail: z.boolean().optional().catch(undefined), status: z.boolean().optional().catch(undefined), typed: z.boolean().optional().catch(undefined), line: z.boolean().optional().catch(undefined), places: z.boolean().optional().catch(undefined) }),
  z.object({ type: z.literal('harness-remote-shown'), n: z.number().int() }),
  z.object({ type: z.literal('harness-remote-box'), session: PeerSessionId.optional().catch(undefined) }),
  z.object({ type: z.literal('harness-remote-typed'), session: PeerSessionId }),
  z.object({ type: z.literal('harness-remote-letters'), text: z.string().min(1).max(1000) }),
  z.object({ type: z.literal('harness-remote-pressed') }),
  z.object({ type: z.literal('harness-remote-active'), held: z.boolean() }),
  z.object({ type: z.literal('harness-remote-draft'), at: z.number().int(), draft: FrameDraft, left: z.array(LeftFile).max(1000) }),
  z.object({ type: z.literal('harness-remote-file'), key: FileKey, name: z.string().min(1).max(300), mime: z.string().max(200), data: FileData }),
  z.object({ type: z.literal('harness-remote-back') }),
  z.object({ type: z.literal('harness-remote-forward') }),
  z.object({ type: z.literal('harness-remote-menu'), session: PeerSessionId, x: z.number(), y: z.number() }),
  z.object({ type: z.literal('harness-remote-ended') }),
  z.object({ type: z.literal('harness-remote-closed') }),
  z.object({ type: z.literal('harness-remote-title'), title: z.string().max(300), state: FrameState.nullable(), project: z.string().max(300).optional().catch(undefined), session: PeerSessionId.optional().catch(undefined) }),
  z.object({ type: z.literal('harness-remote-key'), code: KeyName, ctrlKey: z.boolean(), altKey: z.boolean(), shiftKey: z.boolean(), metaKey: z.boolean() }),
  z.object({ type: z.literal('harness-remote-open'), view: z.enum(['session', 'page']), session: PeerSessionId.optional(), at: RemoteAt.optional().catch(undefined), page: RemotePage.optional(), newTab: z.boolean().optional().catch(undefined), folder: RemoteFolder.optional().catch(undefined), text: z.string().max(5_000_000).optional().catch(undefined), terminal: z.boolean().optional().catch(undefined) }),
  z.object({ type: z.literal('harness-remote-follow'), session: PeerSessionId }),
  z.object({ type: z.literal('harness-remote-view'), values: ViewValues }),
  z.object({ type: z.literal('harness-remote-phone'), do: z.enum(['ready', 'shown', 'lead', 'tabs']) }),
  z.object({ type: z.literal('harness-remote-paths'), id: z.number().int().min(1), text: z.string().min(1).max(200_000) }),
  z.object({ type: z.literal('harness-remote-path'), id: z.number().int().min(1), ...PathAsk.shape }),
  z.object({ type: z.literal('harness-remote-depth'), depth: z.number().int().min(0).max(1000) }),
  z.object({ type: z.literal('harness-remote-numbers'), ask: HostAsk }),
]);

export type FrameMessage = z.infer<typeof FrameMessage>;

const FoundText = z.object({ query: z.string().max(1000), at: RemoteAt.optional().catch(undefined) });

export const HostMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('harness-host-keys'), combos: z.array(KeyName).max(200), inTerminal: z.array(KeyName).max(200), menus: z.boolean().optional().catch(undefined), back: z.boolean().optional().catch(undefined), opens: z.boolean().optional().catch(undefined) }),
  z.object({ type: z.literal('harness-host-place'), n: z.number().int(), session: PeerSessionId.optional(), at: RemoteAt.optional().catch(undefined), folder: RemoteFolder.optional().catch(undefined), find: FoundText.optional().catch(undefined) }),
  z.object({ type: z.literal('harness-host-ahead'), session: PeerSessionId }),
  z.object({ type: z.literal('harness-remote-focus') }),
  z.object({ type: z.literal('harness-host-draft'), draft: FrameDraft, options: FormOptions.optional().catch(undefined) }),
  z.object({ type: z.literal('harness-host-file'), key: FileKey, data: FileData.nullable() }),
  z.object({ type: z.literal('harness-host-kept'), at: z.number().int() }),
  z.object({ type: z.literal('harness-host-typed'), text: z.string().max(5_000_000), rest: z.boolean().optional().catch(undefined), session: PeerSessionId.optional().catch(undefined) }),
  z.object({ type: z.literal('harness-host-back') }),
  z.object({ type: z.literal('harness-host-pop') }),
  z.object({ type: z.literal('harness-host-rail') }),
  z.object({ type: z.literal('harness-host-rail-part'), part: z.string().min(1).max(200) }),
  z.object({ type: z.literal('harness-host-status') }),
  z.object({ type: z.literal('harness-host-view'), groups: z.array(z.string().max(40)).max(100), values: ViewValues }),
  z.object({ type: z.literal('harness-host-network'), there: z.boolean() }),
  z.object({ type: z.literal('harness-host-sound'), muted: z.number().nullable(), volume: z.number().min(0).max(1) }),
  z.object({ type: z.literal('harness-host-phone'), tabs: z.number().int().min(0), lead: z.enum(['back', 'list', 'none']), list: z.boolean().optional().catch(undefined) }),
  z.object({ type: z.literal('harness-host-path'), id: z.number().int().min(1), ...PathDone.shape }),
  z.object({ type: z.literal('harness-host-moves'), id: z.number().int().min(0), moves: z.array(z.object({ index: z.number().int().min(0), path: FramePath, to: FramePath })).max(100) }),
  z.object({ type: z.literal('harness-host-pc'), pc: z.object({ deviceId: DeviceId, name: DeviceName, icon: DeviceIcon, color: DeviceColor, kind: DeviceKind }).nullable() }),
  z.object({ type: z.literal('harness-host-numbers'), answer: HostAnswer }),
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
  'tab.lock',
  'tab.newTerminal',
  'window.new',
  'window.save',
  'settings.open',
  'devices.open',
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

const sessionActions: ReadonlySet<string> = new Set(['session.rename', 'session.menu']);

const pressed = (key: Key): boolean => !/(?:Wheel|Mouse)/.test(key);

export function hostKeys(rows: readonly KeyRow[], session = false): HostKeys {
  const own = rows.filter((row) => row.context === 'Whole window' && row.extension === undefined && (hostActions.has(row.action) || (session && sessionActions.has(row.action))));
  const combos = (list: readonly KeyRow[]): Key[] => [...new Set(list.flatMap((row) => row.keys.filter(pressed)))];
  return { combos: combos(own), inTerminal: combos(own.filter((row) => row.context === 'Whole window' && row.terminal === 'kept')) };
}

export type KeyPress = { code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean };

export function hostKeyOf(keys: HostKeys, press: KeyPress, inTerminal: boolean): Key | null {
  const key = keyOf(press);
  return key !== null && (inTerminal ? keys.inTerminal : keys.combos).includes(key) ? key : null;
}

type FormPlace = { folder?: string; place?: string; fresh?: boolean; form?: string; terminal?: string };

type PagePlace = FormPlace & { session?: string; at?: string };

export type RemoteTarget = { view: 'window'; session?: string; page?: string } | { view: 'session'; session: string; at?: string } | ({ view: 'page'; page: string } & PagePlace);

const ownPages: ReadonlySet<string> = new Set(['settings', 'new-session', 'devices']);

export const joinedPages: ReadonlySet<string> = new Set(['agents', 'devices', 'inbox', 'prompts', 'search', 'stats']);

export const pageIdOf = (name: string): string => (ownPages.has(name) ? name : `${name}.main`);

export function pageNameOf(id: string): string | null {
  const name = ownPages.has(id) ? id : id.endsWith('.main') ? id.slice(0, -'.main'.length) : null;
  return name !== null && RemotePage.safeParse(name).success ? name : null;
}

type GivenPlace = { [K in keyof PagePlace]?: PagePlace[K] | null | undefined };

const changesView = 'changes';

const viewIn = (state: unknown): string | null => (typeof state === 'object' && state !== null && 'view' in state && typeof state.view === 'string' ? state.view : null);

const pageCommands: Readonly<Record<string, { session: string; folder?: string }>> = { git: { session: 'git.open-session', folder: 'git.open-folder' }, 'fork-tree': { session: 'fork-tree.show-in-fork-tree' } };

export function pageCommandOf(target: RemoteTarget): { name: string; sessionId?: string; args?: string } | null {
  const commands = target.view === 'page' && Object.hasOwn(pageCommands, target.page) ? pageCommands[target.page] : undefined;
  if (commands === undefined || target.view !== 'page') return null;
  if (target.session !== undefined) return { name: target.at === changesView ? 'git.local-changes' : commands.session, sessionId: target.session };
  return target.folder === undefined || commands.folder === undefined ? null : { name: commands.folder, args: target.folder };
}

const atOf = (at: string | null | undefined): { at?: string } => (RemoteAt.safeParse(at).success ? { at: at as string } : {});

function placeOf(page: string, given: GivenPlace): PagePlace {
  const folder = RemoteFolder.safeParse(given.folder).success ? { folder: given.folder as string } : null;
  if (page !== 'new-session' && Object.hasOwn(pageCommands, page)) return PeerSessionId.safeParse(given.session).success ? { session: given.session as string, ...(page === 'git' && given.at === changesView ? { at: changesView } : {}) } : page === 'git' ? (folder ?? {}) : {};
  if (page !== 'new-session' || folder === null) return {};
  return {
    folder: given.folder as string,
    ...(given.fresh === true ? { fresh: true } : RemoteFolder.safeParse(given.place).success ? { place: given.place as string } : {}),
    ...(RemoteForm.safeParse(given.form).success ? { form: given.form as string } : {}),
    ...(RemoteForm.safeParse(given.terminal).success ? { terminal: given.terminal as string } : {}),
  };
}

export function remoteParams(search: string): RemoteTarget | null {
  const params = new URLSearchParams(search);
  if (params.get('remote') !== '1' && !isRemoteWindow(params.get('window') ?? mainWindow)) return null;
  const session = params.get('session') ?? '';
  const page = params.get('page') ?? '';
  if (params.get('view') === 'session' && PeerSessionId.safeParse(session).success) return { view: 'session', session, ...atOf(params.get('at')) };
  if (params.get('view') === 'page' && RemotePage.safeParse(page).success) return { view: 'page', page, ...placeOf(page, { session: params.get('session'), at: params.get('at'), folder: params.get('folder'), place: params.get('place'), fresh: params.get('fresh') === '1', form: params.get('form'), terminal: params.get('terminal') }) };
  return { view: 'window', ...(PeerSessionId.safeParse(session).success ? { session } : params.get('view') === 'window' && RemotePage.safeParse(page).success ? { page } : {}) };
}

export function remoteWindowName(target: RemoteTarget): string {
  return target.view === 'session' ? `s-${target.session}` : target.view === 'page' ? target.terminal !== undefined ? terminalWindow(target.terminal) : `p-${target.page}${target.form === undefined ? '' : `-${target.form}`}` : 'main';
}

export function remotePath(window: string, target: RemoteTarget): string {
  const params = new URLSearchParams({ remote: '1', window, view: target.view, ...(target.view === 'session' ? { session: target.session, ...(target.at === undefined ? {} : { at: target.at }) } : target.view === 'page' ? { page: target.page, ...(({ fresh, ...rest }) => ({ ...rest, ...(fresh === true ? { fresh: '1' } : {}) }))(placeOf(target.page, target)) } : {}) });
  return `/?${params.toString()}`;
}

export const targetOf = (view: RemoteView, session: string | undefined, page: string | undefined, place: GivenPlace & { at?: string | undefined } = {}): RemoteTarget | null =>
  view === 'window' ? { view } : view === 'session' ? (session === undefined ? null : { view, session, ...atOf(place.at) }) : page === undefined ? null : { view, page, ...placeOf(page, { ...place, session }) };

export function remoteTabStateOf(open: { device: string; view: RemoteView; session?: string | undefined; at?: string | undefined; page?: string | undefined } & GivenPlace): RemoteTabState | null {
  const target = targetOf(open.view, open.session, open.page, open);
  if (target === null) return null;
  if (target.view === 'window') return { device: open.device, view: 'window' };
  if (target.view === 'session') return { device: open.device, view: 'session', sessionId: target.session, ...atOf(target.at) };
  const { session, ...place } = placeOf(target.page, target);
  return { device: open.device, view: 'page', page: target.page, ...(session === undefined ? {} : { sessionId: session }), ...place };
}

export type FrameOpen = Extract<FrameMessage, { type: 'harness-remote-open' }>;

export function frameOpenOf(target: RemoteTarget, message: ClientMessage): FrameOpen | null {
  if (target.view === 'window') return null;
  const own = (open: Omit<FrameOpen, 'type'>): FrameOpen | null =>
    (open.view === 'session' && target.view === 'session' && open.session === target.session) || (open.view === 'page' && target.view === 'page' && open.page === target.page) ? null : { type: 'harness-remote-open', ...open };
  const place = message.type === 'tab-new' ? { newTab: true } : 'newTab' in message && message.newTab !== undefined ? { newTab: message.newTab } : {};
  if (message.type === 'open-session') return own({ view: 'session', session: message.sessionId, ...atOf(message.at), ...place });
  if (message.type === 'tab-page') {
    const page = pageNameOf(message.page.id);
    if (page === null) return null;
    const { session, at }: PagePlace = target.view === 'session' ? placeOf(page, { session: target.session, at: viewIn(message.page.state) }) : {};
    return own({ view: 'page', page, ...(session === undefined ? {} : { session }), ...atOf(at), ...place });
  }
  if (message.type === 'terminal-open' && !(target.view === 'page' && target.terminal !== undefined)) return { type: 'harness-remote-open', view: 'page', page: 'new-session', folder: message.folder, terminal: true };
  if (message.type === 'tab-new') return own({ view: 'page', page: 'new-session', ...place });
  if (message.type === 'tab-new-session' && message.mode !== 'terminal') return own({ view: 'page', page: 'new-session', ...(message.folder === undefined ? {} : { folder: message.folder }), ...(message.text === undefined ? {} : { text: message.text }), ...place });
  return null;
}

function heldFolder(active: Pick<Tab, 'page'>, target: FormPlace): string | null {
  const { folder } = newSessionStateOf(active.page?.state);
  return target.form !== undefined || folder === target.folder ? folder : null;
}

export function firstOpenOf(target: RemoteTarget, active: Pick<Tab, 'sessionId' | 'page'> | undefined): ClientMessage | null {
  if (target.view === 'window' && target.page !== undefined) return active?.page?.id === pageIdOf(target.page) ? null : { type: 'tab-page', page: { id: pageIdOf(target.page) } };
  if (target.view !== 'page') return target.session === undefined || (active?.sessionId === target.session && active.page === null) ? null : { type: 'open-session', sessionId: target.session };
  if (target.view === 'page' && target.terminal !== undefined && target.fresh === true && target.folder !== undefined) return terminalPageOf(active?.page) !== null ? null : { type: 'terminal-open', folder: target.folder };
  if (target.view === 'page' && target.terminal !== undefined) return terminalPageOf(active?.page) !== null || (active !== undefined && tabKind(active) === 'new-session' && newSessionStateOf(active.page?.state).mode === 'terminal') ? null : { type: 'tab-new-session', mode: 'terminal', ...(target.folder === undefined ? {} : { folder: target.folder }) };
  if (target.view === 'page' && target.page === 'new-session')
    return active !== undefined && tabKind(active) === 'new-session' && (target.folder === undefined || heldFolder(active, target) !== null) ? null : { type: 'tab-new-session', ...(target.folder === undefined ? {} : { folder: target.folder }), ...(target.fresh === true ? { worktree: true } : target.place === undefined ? {} : { worktreeFolder: target.place }) };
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

export function remoteSocketClose(code: number): 'ended' | 'now' | 'later' {
  if (code === remoteEndedCode) return 'ended';
  return code === remoteSharesCode ? 'now' : 'later';
}

export const checkEnds = (status: number | null): boolean => status === 401 || status === 403;

export const socketUrl = (place: { protocol: string; host: string }, window: string, session?: string): string =>
  `${place.protocol === 'https:' ? 'wss' : 'ws'}://${place.host}/ws${isRemoteWindow(window) ? `/${encodeURIComponent(window.split(':')[2] ?? '')}${session === undefined ? '' : `?session=${session}`}` : window === mainWindow ? '' : `?window=${encodeURIComponent(window)}`}`;
