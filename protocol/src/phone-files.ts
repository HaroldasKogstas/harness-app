import { z } from 'zod';
import { DeviceId } from './devices.ts';

export const phoneFilesPage = 'phone-files';

export const phoneListLimit = 20_000;

const controlText = /[\u0000-\u001f\u007f]/;

export const PhonePath = z
  .string()
  .min(2)
  .max(4096)
  .refine((path) => path.startsWith('/') && !controlText.test(path) && !path.split('/').slice(1).some((part) => part === '' || part === '.' || part === '..'));

export const PhoneName = z
  .string()
  .min(1)
  .max(255)
  .refine((name) => name !== '.' && name !== '..' && !name.includes('/') && !controlText.test(name));

export const PhoneFilesPageState = z.object({ device: DeviceId, path: PhonePath.nullable().catch(null) });

export type PhoneFilesPageState = z.infer<typeof PhoneFilesPageState>;

export const phonePageOf = (page: { id: string; state?: unknown } | null | undefined): PhoneFilesPageState | null => {
  if (page?.id !== phoneFilesPage) return null;
  const parsed = PhoneFilesPageState.safeParse(page.state ?? {});
  return parsed.success ? parsed.data : null;
};

const size = z.number().int().nonnegative();

const JobId = z.string().regex(/^[0-9a-f]{32}$/);

export const isJobId = (text: string): boolean => JobId.safeParse(text).success;

export type PhoneJobRequest =
  | { op: 'roots' }
  | { op: 'list'; path: string }
  | { op: 'mkdir'; folder: string; name: string; free: boolean }
  | { op: 'rename'; path: string; name: string }
  | { op: 'delete'; paths: string[] }
  | { op: 'read'; path: string }
  | { op: 'write'; folder: string; name: string; size: number; modified: number | null };

export type PhoneOp = PhoneJobRequest['op'];

export type PhoneJob = PhoneJobRequest & { id: string };

const text = z.string().max(500);

const time = z.number().int().nullable();

export const PhoneJobFault = z.object({ ok: z.literal(false), code: z.enum(['off', 'permission', 'refused', 'missing', 'exists', 'space', 'failed']), error: text });

const listedName = z.string().max(1000);

export const phoneJobAnswers = {
  roots: z.object({ ok: z.literal(true), storages: z.array(z.object({ path: PhonePath, name: z.string().max(200), total: size, free: size })).max(20) }),
  list: z.object({ ok: z.literal(true), entries: z.array(z.object({ n: listedName, d: z.boolean(), s: size, m: time })).max(phoneListLimit), more: z.boolean(), free: size }),
  mkdir: z.object({ ok: z.literal(true), name: PhoneName }),
  rename: z.object({ ok: z.literal(true), name: PhoneName }),
  delete: z.object({ ok: z.literal(true), deleted: size, failed: z.array(z.object({ path: z.string().max(4096), error: text })).max(1000) }),
  read: z.object({ ok: z.literal(true) }),
  write: z.object({ ok: z.literal(true), name: PhoneName }),
} as const satisfies Record<PhoneOp, z.ZodType>;

export type PhoneJobAnswer<Op extends PhoneOp> = z.infer<(typeof phoneJobAnswers)[Op]>;

export type PhoneEntry = { name: string; folder: boolean; size: number; modified: number | null };

export type PhoneStorage = { path: string; name: string; total: number; free: number };

export type PhoneSharing = 'on' | 'off' | 'no-permission' | 'old-app';

export type PhoneFault = 'silent' | 'off' | 'no-permission' | 'old-app' | 'failed';

export const phoneFaultText: Record<Exclude<PhoneFault, 'failed'>, string> = {
  silent: 'The phone does not answer. Open the Harness app on the phone one time.',
  off: 'The phone does not share its files with this PC. Turn on Files in the Harness app: menu > Files for my PCs.',
  'no-permission': 'Android does not let the Harness app open the files yet. In the Harness app: menu > Files for my PCs > Open the Android setting.',
  'old-app': 'The Harness app on the phone is too old to share files. Open the app, then menu > Check for an update.',
};

export type PhoneFilesAnswer =
  | { ok: true; storages: PhoneStorage[] }
  | { ok: true; path: string; entries: PhoneEntry[]; more: boolean; unusable: number; free: number }
  | { ok: true; text: string | null }
  | { ok: false; fault: PhoneFault; error: string };

export type PhoneTransfer = {
  id: string;
  device: string;
  way: 'to-pc' | 'to-phone';
  label: string;
  place: string;
  state: 'counting' | 'running' | 'done' | 'failed' | 'stopped';
  files: number;
  filesDone: number;
  size: number;
  sizeDone: number;
  speed: number;
  error: string | null;
  failed: string[];
  startedAt: number;
};

export const isRunning = (transfer: Pick<PhoneTransfer, 'state'>): boolean => transfer.state === 'counting' || transfer.state === 'running';

const PickedEntry = z.object({ path: PhonePath, folder: z.boolean(), size, modified: time });

export type PickedEntry = z.infer<typeof PickedEntry>;

const pcPath = z.string().min(3).max(32_000);

export const PhoneFilesAction = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('storages') }),
  z.object({ kind: z.literal('list'), path: PhonePath }),
  z.object({ kind: z.literal('make-folder'), folder: PhonePath, name: PhoneName }),
  z.object({ kind: z.literal('rename'), path: PhonePath, name: PhoneName }),
  z.object({ kind: z.literal('delete'), paths: z.array(PhonePath).min(1).max(phoneListLimit) }),
  z.object({ kind: z.literal('copy'), entries: z.array(PickedEntry).min(1).max(phoneListLimit), folder: pcPath }),
  z.object({ kind: z.literal('send'), folder: PhonePath, files: z.array(pcPath).min(1).max(phoneListLimit) }),
]);

export type PhoneFilesAction = z.infer<typeof PhoneFilesAction>;

export const phoneFilesClientMessages = [
  z.object({ type: z.literal('phone-files'), id: z.number().int(), device: DeviceId, action: PhoneFilesAction }),
  z.object({ type: z.literal('phone-transfer-end'), transfer: z.string().min(1).max(64) }),
] as const;

export type PhoneFilesClientMessage = z.infer<(typeof phoneFilesClientMessages)[number]>;

export const isPhoneFilesMessage = (message: { type: string }): message is PhoneFilesClientMessage => message.type === 'phone-files' || message.type === 'phone-transfer-end';

export type PhoneFilesServerMessage = { type: 'phone-files'; id: number; answer: PhoneFilesAnswer } | { type: 'phone-transfers'; transfers: PhoneTransfer[] };

export const parentOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));

export const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

export function numbered(name: string, count: number, folder = false): string {
  if (count <= 1) return name;
  const dot = folder ? -1 : name.lastIndexOf('.');
  return dot <= 0 ? `${name} (${count})` : `${name.slice(0, dot)} (${count})${name.slice(dot)}`;
}
