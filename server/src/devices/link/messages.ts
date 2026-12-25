import { verify } from 'node:crypto';
import { z } from 'zod';
import { peerTextLimit } from '@harness/protocol/alert-text';
import { DeviceCard, DeviceColor, DeviceIcon, DeviceId, DeviceKind, DeviceName, PeerSession, PeerSessionId, type PeerProjectMarks, type ShareClass } from '@harness/protocol/devices';
import type { KeepWarmView } from '@harness/protocol/keep-warm';
import { ComputerName, SharedFolder, sharedFolderLimit, type PcNetwork } from '@harness/protocol/network-paths';
import type { AdminView, KeepGoingView, ListedSession, SessionMarks, SessionState } from '@harness/protocol/sessions';
import { SyncEntry } from '@harness/protocol/settings-sync';
import { publicKeyOf } from '../identity.ts';
import { phoneAlertKinds, type PhoneAlert } from './alerts.ts';

export const linkVersion = 1;

export const linkPath = '/device/link';

export const textLimit = 20_000;

export const sessionLimit = 5_000;

export const promptLimit = 1_000;

export const promptChunk = 200;

export const sessionChunk = 1_000;

export const syncChunk = 500;

export const streams = ['sessions', 'prompts', 'devices', 'alerts', 'settings'] as const;

export type Stream = (typeof streams)[number];

export const streamShares: Record<Stream, ShareClass> = { sessions: 'sessions', prompts: 'prompts', devices: 'devices', alerts: 'sessions', settings: 'settings' };

const isStream = (text: string): text is Stream => (streams as readonly string[]).includes(text);

const Base64 = z
  .string()
  .max(200)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/);

const Needs = z.object({ kind: z.enum(['permission', 'question', 'plan', 'error', 'cut-off']), detail: z.string().max(2000).nullable() });

export const PeerState = z.object({
  state: z.enum(['needs-you', 'running', 'idle']).catch('idle'),
  needs: Needs.nullable().catch(null),
  tasks: z.boolean().catch(false),
  busy: z.boolean().catch(false),
  turnEnd: z.number().nullable().catch(null),
  limitWait: z.number().optional().catch(undefined),
  limitName: z.string().max(200).optional().catch(undefined),
  unread: z.boolean().optional().catch(undefined),
  completed: z.boolean().optional().catch(undefined),
  lastViewed: z.number().nullable().optional().catch(undefined),
  seenAt: z.number().nullable().optional().catch(undefined),
  viewing: z.boolean().optional().catch(undefined),
  waits: z.boolean().optional().catch(undefined),
  waitRead: z.boolean().optional().catch(undefined),
});

const ProjectMark = z.object({ pinned: z.boolean().catch(false), unimportant: z.boolean().catch(false) });

const projectMarkLimit = 2_000;

export const PromptEntry = z.object({
  id: z.string().min(1).max(300),
  kind: z.enum(['sent', 'unsent']),
  text: z.string().min(1).max(textLimit),
  at: z.number().int().nonnegative(),
  remoteSession: PeerSessionId.nullable().catch(null),
  project: z.string().max(1000).nullable().catch(null),
});

export type PromptEntry = z.infer<typeof PromptEntry>;

export const HelloDevice = z.object({ name: DeviceName, icon: DeviceIcon, color: DeviceColor.nullable(), kind: DeviceKind });

export type HelloDevice = z.infer<typeof HelloDevice>;

const Envelope = z.object({ type: z.string().max(60) });

const Hello = z.object({
  v: z.number().int(),
  version: z.string().max(60).nullable().catch(null),
  build: z.number().int().nullable().catch(null),
  device: HelloDevice.nullable().catch(null),
  proof: Base64.optional().catch(undefined),
  now: z.number().int().positive().optional().catch(undefined),
});

const Subscribe = z.object({ what: z.array(z.string().max(40)).max(20), prompts: z.number().int().nullable().optional().catch(null) });

const Sessions = z.object({ full: z.boolean(), sessions: z.array(z.unknown()).max(sessionChunk), removed: z.array(z.unknown()).max(sessionLimit).catch([]), states: z.record(z.string().max(100), z.unknown()).catch({}), projectMarks: z.record(z.string().max(1000), z.unknown()).optional().catch(undefined) });

const Prompts = z.object({ full: z.boolean(), entries: z.array(z.unknown()).max(promptChunk), removed: z.array(z.unknown()).max(promptLimit).catch([]), cursor: z.number().int(), more: z.boolean().catch(false) });

const Viewers = z.object({ devices: z.array(DeviceId).max(100) });

const Gives = z.object({ control: z.boolean(), agents: z.boolean().optional().catch(undefined), terminal: z.boolean().optional().catch(undefined), admin: z.boolean().optional().catch(undefined), computer: ComputerName.optional().catch(undefined), folders: z.array(z.unknown()).max(sharedFolderLimit).catch([]) });

const Added = z.object({ device: DeviceCard, at: z.number().int().nonnegative().optional().catch(undefined) });

const Removed = z.object({ deviceId: DeviceId, at: z.number().int().nonnegative() });

const Stop = z.object({ what: z.string().max(40) });

const SettingsMessage = z.object({ entries: z.array(z.unknown()).max(syncChunk) });

const AlertMessage = z.object({
  id: z.number().int().nonnegative(),
  sessionId: PeerSessionId.nullable(),
  name: z.string().max(500),
  project: z.string().max(300).nullable().catch(null),
  kind: z.enum(phoneAlertKinds),
  at: z.number().int().nonnegative(),
  seen: z.boolean().catch(false),
  text: z.string().min(1).max(peerTextLimit).optional().catch(undefined),
});

export type LinkMessage =
  | { type: 'hello'; v: number; version: string | null; build: number | null; device: HelloDevice | null; proof?: string; now?: number }
  | { type: 'subscribe'; what: Stream[]; prompts: number | null }
  | { type: 'sessions'; full: boolean; sessions: PeerSession[]; removed: string[]; states: Record<string, SessionState>; projectMarks?: PeerProjectMarks }
  | { type: 'prompts'; full: boolean; entries: PromptEntry[]; removed: string[]; cursor: number; more: boolean }
  | { type: 'viewers'; devices: string[] }
  | { type: 'gives'; control: boolean; agents?: boolean; terminal?: boolean; admin?: boolean; network?: PcNetwork }
  | { type: 'device-added'; device: DeviceCard; at?: number }
  | { type: 'device-removed'; deviceId: string; at: number }
  | { type: 'stop'; what: Stream }
  | { type: 'settings'; entries: SyncEntry[] }
  | ({ type: 'alert'; project: string | null; seen: boolean; text?: string | undefined } & PhoneAlert);

const each = <T>(items: readonly unknown[], schema: z.ZodType<T>): T[] =>
  items.flatMap((item) => {
    const parsed = schema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });

const states = (given: Record<string, unknown>): Record<string, SessionState> => {
  const kept: Record<string, SessionState> = {};
  for (const [sessionId, value] of Object.entries(given).slice(0, sessionLimit)) {
    const parsed = PeerState.safeParse(value);
    if (parsed.success && PeerSessionId.safeParse(sessionId).success) kept[sessionId] = parsed.data;
  }
  return kept;
};

const projectMarksOf = (given: Record<string, unknown>): PeerProjectMarks => {
  const kept: PeerProjectMarks = {};
  for (const [folder, value] of Object.entries(given).slice(0, projectMarkLimit)) {
    const parsed = ProjectMark.safeParse(value);
    if (parsed.success) kept[folder] = parsed.data;
  }
  return kept;
};

export function readLink(text: string): LinkMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const envelope = Envelope.safeParse(data);
  if (!envelope.success) return null;
  const type = envelope.data.type;
  if (type === 'hello') {
    const parsed = Hello.safeParse(data);
    return parsed.success ? { type, ...parsed.data } : null;
  }
  if (type === 'subscribe') {
    const parsed = Subscribe.safeParse(data);
    return parsed.success ? { type, what: [...new Set(parsed.data.what.filter(isStream))], prompts: parsed.data.prompts ?? null } : null;
  }
  if (type === 'sessions') {
    const parsed = Sessions.safeParse(data);
    return parsed.success ? { type, full: parsed.data.full, sessions: each(parsed.data.sessions, PeerSession), removed: each(parsed.data.removed, PeerSessionId), states: states(parsed.data.states), ...(parsed.data.projectMarks === undefined ? {} : { projectMarks: projectMarksOf(parsed.data.projectMarks) }) } : null;
  }
  if (type === 'prompts') {
    const parsed = Prompts.safeParse(data);
    return parsed.success ? { type, full: parsed.data.full, entries: each(parsed.data.entries, PromptEntry), removed: each(parsed.data.removed, z.string().min(1).max(300)), cursor: parsed.data.cursor, more: parsed.data.more } : null;
  }
  if (type === 'viewers') {
    const parsed = Viewers.safeParse(data);
    return parsed.success ? { type, devices: parsed.data.devices } : null;
  }
  if (type === 'gives') {
    const parsed = Gives.safeParse(data);
    return parsed.success ? { type, control: parsed.data.control, ...(parsed.data.agents === undefined ? {} : { agents: parsed.data.agents }), ...(parsed.data.terminal === undefined ? {} : { terminal: parsed.data.terminal }), ...(parsed.data.admin === undefined ? {} : { admin: parsed.data.admin }), ...(parsed.data.computer === undefined ? {} : { network: { computer: parsed.data.computer, folders: each(parsed.data.folders, SharedFolder) } }) } : null;
  }
  if (type === 'device-added') {
    const parsed = Added.safeParse(data);
    return parsed.success ? { type, device: parsed.data.device, ...(parsed.data.at === undefined ? {} : { at: parsed.data.at }) } : null;
  }
  if (type === 'device-removed') {
    const parsed = Removed.safeParse(data);
    return parsed.success ? { type, deviceId: parsed.data.deviceId, at: parsed.data.at } : null;
  }
  if (type === 'stop') {
    const parsed = Stop.safeParse(data);
    return parsed.success && isStream(parsed.data.what) ? { type, what: parsed.data.what } : null;
  }
  if (type === 'settings') {
    const parsed = SettingsMessage.safeParse(data);
    return parsed.success ? { type, entries: each(parsed.data.entries, SyncEntry) } : null;
  }
  if (type === 'alert') {
    const parsed = AlertMessage.safeParse(data);
    return parsed.success ? { type, ...parsed.data } : null;
  }
  return null;
}

export function onOwnClock(message: LinkMessage, gap: number): LinkMessage {
  if (gap === 0) return message;
  const own = <T extends number | null | undefined>(time: T): T => (typeof time === 'number' ? time - gap : time) as T;
  if (message.type === 'alert' || message.type === 'device-removed' || (message.type === 'device-added' && message.at !== undefined)) return { ...message, at: Math.max(0, own(message.at ?? 0)) };
  if (message.type !== 'sessions') return message;
  return {
    ...message,
    sessions: message.sessions.map((session) => ({
      ...session,
      created: own(session.created),
      lastActivity: own(session.lastActivity),
      ...(session.keepGoing === undefined ? {} : { keepGoing: { ...session.keepGoing, next: own(session.keepGoing.next) } }),
      ...(session.keepWarm === undefined ? {} : { keepWarm: { ...session.keepWarm, until: own(session.keepWarm.until), next: own(session.keepWarm.next), cacheAt: own(session.keepWarm.cacheAt) } }),
      ...(session.admin === undefined ? {} : { admin: { ...session.admin, since: own(session.admin.since), ...(session.admin.last === undefined ? {} : { last: { ...session.admin.last, at: own(session.admin.last.at), ended: own(session.admin.last.ended) } }) } }),
    })),
    states: Object.fromEntries(Object.entries(message.states).map(([sessionId, state]) => [sessionId, { ...state, turnEnd: own(state.turnEnd), ...(state.lastViewed === undefined ? {} : { lastViewed: own(state.lastViewed) }), ...(state.seenAt === undefined ? {} : { seenAt: own(state.seenAt) }) }])),
  };
}

export const linkProofText = (nonce: string, dialer: string, listener: string): string => ['harness-link-v1', nonce, dialer, listener].join('\n');

export function linkProofOk(publicKey: string, text: string, proof: string): boolean {
  const key = publicKeyOf(publicKey);
  try {
    return key !== null && verify('sha256', Buffer.from(text, 'utf8'), key, Buffer.from(proof, 'base64'));
  } catch {
    return false;
  }
}

export type SessionExtras = { marks?: SessionMarks | undefined; keepGoing?: KeepGoingView | undefined; keepWarm?: KeepWarmView | undefined; admin?: AdminView | undefined };

const switchOf = <T extends { limit?: string | null; blocked: string | null }>(view: T): T => ({ ...view, ...(view.limit == null ? {} : { limit: view.limit.slice(0, 500) }), blocked: view.blocked?.slice(0, 500) ?? null });

export function peerSessionOf(session: ListedSession, extras: SessionExtras = {}): PeerSession | null {
  const folder = session.folder ?? session.project?.path ?? '';
  const parsed = PeerSession.safeParse({
    sessionId: session.sessionId,
    name: session.name === null ? null : session.name.slice(0, 500),
    project: { path: session.project?.path ?? folder, name: (session.project?.name ?? '').slice(0, 300), ...(session.project?.repo === undefined ? {} : { repo: session.project.repo }), ...(session.project?.folderGone === true ? { gone: true } : {}) },
    folder,
    created: session.created,
    lastActivity: session.lastActivity,
    origin: session.origin,
    length: session.length,
    marks: { ...(extras.marks?.pinned === true ? { pinned: true } : {}), ...(extras.marks?.unimportant === true ? { unimportant: true } : {}), ...(extras.marks?.archived === true ? { archived: true } : {}), ...(extras.marks?.muted === true ? { muted: true } : {}) },
    ...(extras.keepGoing === undefined ? {} : { keepGoing: switchOf(extras.keepGoing) }),
    ...(extras.keepWarm === undefined ? {} : { keepWarm: switchOf(extras.keepWarm) }),
    ...(extras.admin === undefined ? {} : { admin: extras.admin }),
    ...(session.worktree === null ? {} : { worktree: session.worktree }),
    file: session.file,
    ...(session.link === null ? {} : { link: session.link }),
    ...(session.startedBy === undefined ? {} : { startedBy: session.startedBy }),
  });
  return parsed.success ? parsed.data : null;
}

export const newestFirst = (a: PeerSession, b: PeerSession): number => (b.lastActivity ?? b.created ?? 0) - (a.lastActivity ?? a.created ?? 0);

export const messageLimit = 1024 * 1024;

export const sendBytes = 768 * 1024;

export function chunked<T>(items: readonly T[], most: number, sizeOf: (item: T) => number, bytes = sendBytes): T[][] {
  const chunks: T[][] = [[]];
  let size = 0;
  for (const item of items) {
    const last = chunks.at(-1) ?? [];
    const next = sizeOf(item);
    if (last.length > 0 && (last.length >= most || size + next > bytes)) {
      chunks.push([item]);
      size = next;
    } else {
      last.push(item);
      size += next;
    }
  }
  return chunks;
}

export function floodGuard(most: number, bytes: number, windowMs = 10_000): (size: number, at: number) => boolean {
  const seen: Array<{ at: number; size: number }> = [];
  let total = 0;
  return (size, at) => {
    seen.push({ at, size });
    total += size;
    while ((seen[0]?.at ?? at) <= at - windowMs) total -= seen.shift()?.size ?? 0;
    return seen.length > most || total > bytes;
  };
}
