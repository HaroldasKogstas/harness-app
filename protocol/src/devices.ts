import { z } from 'zod';
import type { PhoneSharing } from './phone-files.ts';
import type { ClientMessage, ServerMessage } from './index.ts';
import type { KeepWarmView } from './keep-warm.ts';
import { RepoKey } from './project-join.ts';
import type { AdminView, KeepGoingView, ProjectMarks, SessionLink, SessionState } from './sessions.ts';
import { NewTabId, TabPlace } from './tab-groups.ts';

export const deviceProtocol = 1;

export const devicePortDefault = 47810;

export const devicePublicPort = 47811;

export const deviceKinds = ['pc', 'phone'] as const;

export const DeviceKind = z.enum(deviceKinds);

export type DeviceKind = z.infer<typeof DeviceKind>;

export const deviceStates = ['trusted', 'pending', 'removed'] as const;

export type DeviceState = (typeof deviceStates)[number];

export const shareClasses = ['sessions', 'control', 'terminal', 'git', 'files', 'search', 'stats', 'settings', 'prompts', 'plugins', 'devices', 'agents'] as const;

export const ShareClass = z.enum(shareClasses);

export type ShareClass = z.infer<typeof ShareClass>;

export const shareNames: Record<ShareClass, string> = { sessions: 'Sessions', control: 'Control', terminal: 'Terminal', git: 'Git', files: 'Files', search: 'Search', stats: 'Stats', settings: 'Settings', prompts: 'Prompts', plugins: 'Plugins', devices: 'Devices', agents: 'Agents' };

export type ShareSet = Record<ShareClass, boolean>;

export const Shares = z.partialRecord(ShareClass, z.boolean());

export type Shares = z.infer<typeof Shares>;

export const kindDefault = (share: ShareClass, kind: DeviceKind): boolean => !(kind === 'phone' && (share === 'devices' || share === 'agents'));

export function sharesFor(kind: DeviceKind, given: Shares, own: Shares | null): ShareSet {
  return Object.fromEntries(shareClasses.map((share) => [share, own?.[share] ?? ((given[share] ?? true) && kindDefault(share, kind))])) as ShareSet;
}

export const DeviceId = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

export const DeviceName = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine((text) => !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(text));

export const DeviceIcon = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/);

export const DeviceColor = z.string().regex(/^#[0-9a-f]{6}$/);

export const DeviceLook = z.object({ name: DeviceName, icon: DeviceIcon, color: DeviceColor.nullable() });

export type DeviceLook = z.infer<typeof DeviceLook>;

export const deviceColors = ['#5b8def', '#3fb68b', '#e0a43a', '#d9655b', '#a67de0', '#46b3c9', '#d97aa6', '#8fa35a'] as const;

export function deviceColor(deviceId: string): string {
  let sum = 0;
  for (const char of deviceId) sum = (sum * 31 + char.charCodeAt(0)) % 1_000_003;
  return deviceColors[sum % deviceColors.length] ?? deviceColors[0];
}

export const PublicKey = z
  .string()
  .max(200)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/);

export function deviceOrigin(text: string): string | null {
  if (text.length > 300) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) return null;
  if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '' || url.pathname !== '/') return null;
  return url.origin === text.replace(/\/$/, '') ? url.origin : null;
}

export const DeviceOrigin = z
  .string()
  .max(300)
  .refine((text) => deviceOrigin(text) === text);

export const DeviceCard = z.object({ deviceId: DeviceId, name: DeviceName, kind: DeviceKind, icon: DeviceIcon, publicKey: PublicKey, origin: DeviceOrigin.nullable() });

export type DeviceCard = z.infer<typeof DeviceCard>;

export const canonicalCard = (card: DeviceCard): string => JSON.stringify({ deviceId: card.deviceId, name: card.name, kind: card.kind, icon: card.icon, publicKey: card.publicKey, origin: card.origin });

export const codeAlphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function pairingCode(text: string): string | null {
  const plain = text
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0');
  return plain.length === 12 && [...plain].every((char) => codeAlphabet.includes(char)) ? plain : null;
}

export const showCode = (code: string): string => `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8, 12)}`;

const Base64 = (max: number) =>
  z
    .string()
    .max(max)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/);

export const DeviceHello = z.object({ app: z.literal('harness'), v: z.number().int(), deviceId: DeviceId, name: DeviceName, kind: DeviceKind, pairing: z.boolean() });

export type DeviceHello = z.infer<typeof DeviceHello>;

export const PairStart = z.object({ v: z.literal(deviceProtocol) });

export const PairStartAnswer = z.object({ nonce: Base64(64) });

export const PairFinish = z.object({ v: z.literal(deviceProtocol), nonce: Base64(64), device: DeviceCard, proof: Base64(64) });

export type PairFinish = z.infer<typeof PairFinish>;

export const PairFinishAnswer = z.object({ device: DeviceCard, proof: Base64(64) });

export type PairFinishAnswer = z.infer<typeof PairFinishAnswer>;

export const RemoteWindowName = z.string().regex(/^[A-Za-z0-9._-]{1,80}$/);

export const remoteWindowId = (deviceId: string, name: string): string => `remote:${deviceId}:${name}`;

export const isRemoteWindow = (window: string): boolean => window.startsWith('remote:');

export const TicketRequest = z.object({ window: RemoteWindowName, hostOrigin: DeviceOrigin.nullable(), onBehalfOf: DeviceId.optional() });

export type TicketRequest = z.infer<typeof TicketRequest>;

export const TicketAnswer = z.object({ ticket: z.string().regex(/^[A-Za-z0-9_-]{43}$/), expires: z.number().int(), window: z.string().max(200) });

export type TicketAnswer = z.infer<typeof TicketAnswer>;

export const remoteViews = ['window', 'session', 'page'] as const;

export const RemoteView = z.enum(remoteViews);

export type RemoteView = z.infer<typeof RemoteView>;

export const RemotePage = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);

export const RemoteFolder = z.string().min(1).max(1000);

export const RemoteAt = z.string().regex(/^(?::end|(?:(?:turn|item):)?[A-Za-z0-9_-]{1,100})$/);

export const RemoteForm = z.string().regex(/^[A-Za-z0-9]{8,32}$/);

const remoteForm = { folder: RemoteFolder.optional(), place: RemoteFolder.optional(), fresh: z.boolean().optional(), form: RemoteForm.optional(), terminal: RemoteForm.optional() };

export const terminalWindow = (terminal: string): string => `p-terminal-${terminal}`;

export const frameWindow = (frame: string): string => `f-${frame}`;

export const isFrameWindow = (window: string): boolean => /^remote:[^:]*:f-[A-Za-z0-9]+$/.test(window);

export function askersTerminalWindow(asker: string | undefined, terminal: string): string | null {
  const device = asker !== undefined && isRemoteWindow(asker) ? asker.split(':')[1] : undefined;
  return device === undefined ? null : remoteWindowId(device, terminalWindow(terminal));
}

export const PeerSessionId = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);

export const PeerMarks = z.object({ pinned: z.boolean().optional().catch(undefined), unimportant: z.boolean().optional().catch(undefined), archived: z.boolean().optional().catch(undefined), muted: z.boolean().optional().catch(undefined) });

export type PeerMarks = z.infer<typeof PeerMarks>;

const Time = z.number().nullable().catch(null);

const Reason = z.string().max(500).nullable().catch(null);

export const PeerKeepGoing = z.object({ next: Time, limit: Reason, blocked: Reason }) satisfies z.ZodType<KeepGoingView>;

export const PeerKeepWarm = z.object({ until: z.number(), minutes: z.number(), next: Time, cacheAt: Time, blocked: Reason }) satisfies z.ZodType<KeepWarmView>;

export const PeerAdmin = z.object({ state: z.enum(['asking', 'on', 'ended']), since: z.number(), by: z.string().max(64).optional().catch(undefined), last: z.object({ command: z.string().max(300), at: z.number(), ended: Time }).optional().catch(undefined) }) satisfies z.ZodType<AdminView>;

export const PeerLinkOf = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('fork'), source: PeerSessionId, forkPoint: z.string().max(200).nullable().catch(null) }),
  z.object({ kind: z.literal('child'), parent: PeerSessionId }),
]) satisfies z.ZodType<SessionLink>;

export const PeerStartedBy = z.object({ sessionId: PeerSessionId, device: DeviceId.optional().catch(undefined), name: z.string().max(500).optional().catch(undefined) });

export const PeerSession = z.object({
  sessionId: PeerSessionId,
  name: z.string().max(500).nullable(),
  project: z.object({ path: z.string().max(1000), name: z.string().max(300), repo: RepoKey.optional().catch(undefined), gone: z.boolean().optional().catch(undefined) }),
  folder: z.string().max(1000),
  created: z.number().nullable(),
  lastActivity: z.number().nullable(),
  origin: z.string().max(40),
  length: z.number().int().nonnegative(),
  marks: PeerMarks.optional().catch(undefined),
  keepGoing: PeerKeepGoing.optional().catch(undefined),
  keepWarm: PeerKeepWarm.optional().catch(undefined),
  admin: PeerAdmin.optional().catch(undefined),
  worktree: z.string().max(1000).optional().catch(undefined),
  file: z.string().max(1000).optional().catch(undefined),
  link: PeerLinkOf.optional().catch(undefined),
  startedBy: PeerStartedBy.optional().catch(undefined),
});

export type PeerSession = z.infer<typeof PeerSession>;

export type PeerProjectMarks = Record<string, ProjectMarks>;

export const agentsWindow = 'agents';

export const AgentCaller = z.object({ sessionId: PeerSessionId, name: z.string().max(500).nullable(), device: DeviceName, mode: z.string().max(60), admin: z.boolean().optional(), fromTool: z.boolean() });

export type AgentCaller = z.infer<typeof AgentCaller>;

export type DeviceSummary = { deviceId: string; name: string; icon: string; color: string; kind: DeviceKind };

export type SelfDevice = DeviceSummary & { origin: string | null };

export type DeviceView = DeviceSummary & {
  origin: string | null;
  state: DeviceState;
  online: boolean;
  lastSeen: number | null;
  version: string | null;
  addedAt: number;
  addedBy: string | null;
  shares: ShareSet;
  custom: Shares;
  sessions: number;
  trustsThis: boolean;
  clock?: number | null;
  controls?: boolean;
  terminals?: boolean;
  admin?: boolean;
  agents?: boolean;
  files?: PhoneSharing;
};

export const noSessionsText = (name: string, here: string): string => `${name} does not share its Sessions with ${here}. Turn on Sessions for ${here} on the Devices page of ${name}.`;

export const distrustText = (name: string): string => `${name} does not trust this PC now. Pair the two again.`;

export const filesText = (name: string): string => `${name} shares only the files of its Projects.`;

export const closedFileText = (name: string): string => `${name} keeps this file closed for other Devices, because keys can be in its folder.`;

const clockSlackMs = 5_000;

export function clockGap(theirs: number, own: number, trip: number, before: number): number {
  const least = theirs - own;
  const fits = (gap: number): boolean => gap >= least - clockSlackMs && gap <= least + trip + clockSlackMs;
  if (fits(0)) return 0;
  return fits(before) ? before : Math.round(least + trip / 2);
}

export function clockText(name: string, ahead: number | null): string {
  const minutes = Math.round(Math.abs(ahead ?? 0) / 60_000);
  const span = [minutes >= 60 ? `${Math.floor(minutes / 60)} h` : '', minutes % 60 === 0 ? '' : `${minutes % 60} min`].filter((part) => part !== '').join(' ');
  const off = ahead === null ? 'is more than two minutes off the clock of this PC' : `is ${span} ${ahead > 0 ? 'ahead of' : 'behind'} the clock of this PC`;
  return `The clock of ${name} ${off}. Turn on "Set time automatically" in the Windows settings of both.`;
}

export type LinkView = { enabled: boolean; state: 'off' | 'starting' | 'on' | 'error'; error: string | null; origin: string | null; note?: string };

export type OfferView = { code: string; kind: DeviceKind; expires: number; phoneUrl: string | null } | null;

export type TailnetPeer = { name: string; host: string | null; os: string; online: boolean; lastSeen: number | null; harness: boolean; deviceId: string | null; origin: string | null };

export type TailnetProblem = 'not-installed' | 'not-running' | 'logged-out' | 'no-https' | 'error';

export type TailnetView = { installed: boolean; running: boolean; https: boolean; self: { name: string; host: string | null } | null; peers: TailnetPeer[]; problem: TailnetProblem | null };

export type DevicesView = { self: SelfDevice; devices: DeviceView[]; link: LinkView; offer: OfferView; tailnet: TailnetView; small?: true };

export type RemoteWindowView = { device: DeviceSummary; viewer: string; via: string | null; phone?: true; shares: ShareSet; now?: number };

export type DeviceServerMessage =
  | ({ type: 'devices' } & DevicesView)
  | { type: 'peer-sessions'; device: string; online: boolean; sessions: PeerSession[]; states: Record<string, SessionState>; projectMarks?: PeerProjectMarks }
  | { type: 'peer-states'; device: string; online: boolean; states: Record<string, SessionState>; activity: Record<string, number>; rows?: PeerSession[] }
  | { type: 'peer-message'; device: string; message: ServerMessage }
  | { type: 'peer-channel'; device: string; state: 'on' | 'failed'; error: string | null; lost?: true }
  | { type: 'agent-call-result'; id: number; text: string; error: boolean }
  | { type: 'device-result'; id: number; error: string | null }
  | { type: 'device-ticket-result'; id: number; url: string | null; error: string | null }
  | { type: 'remote-refused'; kind: string; share: ShareClass | 'never'; text: string; id?: number };

const requestId = z.number().int();

export const deviceClientMessages = [
  z.object({ type: z.literal('devices-enable'), on: z.boolean() }),
  z.object({ type: z.literal('devices-refresh') }),
  z.object({ type: z.literal('device-pair-offer'), id: requestId, kind: DeviceKind }),
  z.object({ type: z.literal('device-pair-cancel') }),
  z.object({ type: z.literal('device-pair-join'), id: requestId, origin: z.string().min(1).max(300), code: z.string().min(1).max(40) }),
  z.object({ type: z.literal('device-approve'), id: requestId, deviceId: DeviceId }),
  z.object({ type: z.literal('device-remove'), id: requestId, deviceId: DeviceId }),
  z.object({ type: z.literal('device-update'), id: requestId, deviceId: z.union([DeviceId, z.literal('self')]), name: DeviceName.optional(), icon: DeviceIcon.optional(), color: DeviceColor.nullable().optional(), shares: Shares.nullable().optional() }),
  z.object({ type: z.literal('devices-shares'), shares: Shares }),
  z.object({ type: z.literal('device-ticket'), id: requestId, device: DeviceId, view: RemoteView, session: PeerSessionId.optional(), at: RemoteAt.optional(), page: RemotePage.optional(), ...remoteForm, frame: RemoteForm.optional() }),
  z.object({ type: z.literal('open-remote'), device: DeviceId, view: RemoteView, session: PeerSessionId.optional(), at: RemoteAt.optional(), newTab: z.boolean().optional(), newId: NewTabId.optional(), target: TabPlace.optional(), page: RemotePage.optional(), ...remoteForm, here: z.string().min(1).max(100).optional() }),
  z.object({ type: z.literal('terminal-end'), id: requestId, terminal: RemoteForm, force: z.boolean() }),
  z.object({ type: z.literal('peer-send'), device: DeviceId, message: z.unknown() }),
  z.object({ type: z.literal('agent-call'), id: requestId, tool: z.string().regex(/^[a-z][a-z0-9_]{0,59}$/), input: z.unknown(), caller: AgentCaller }),
] as const;

export type DeviceClientMessage = z.infer<(typeof deviceClientMessages)[number]>;

const deviceMessageTypes: ReadonlySet<string> = new Set(deviceClientMessages.map((schema) => schema.shape.type.value));

export const isDeviceMessage = (message: { type: string }): message is DeviceClientMessage => deviceMessageTypes.has(message.type);

export const DevicesSettings = z.object({
  enabled: z.boolean().default(false),
  name: DeviceName.nullable().default(null),
  icon: DeviceIcon.default('desktop'),
  color: DeviceColor.nullable().default(null),
  shares: Shares.default({}),
  promptsFromDevices: z.boolean().default(true),
  alertsFromDevices: z.boolean().default(true),
  agentsReach: z.boolean().default(true),
  sync: z.record(z.string(), z.boolean()).default({}),
  ownView: z.record(z.string(), z.boolean()).default({}),
});

export type DevicesSettings = z.infer<typeof DevicesSettings>;
