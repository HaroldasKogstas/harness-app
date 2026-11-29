import { z } from 'zod';

const Top = z.array(z.object({ name: z.string(), count: z.number(), value: z.number() }));

const Cpu = z.object({
  name: z.string().optional(),
  cores: z.number().optional(),
  logical: z.number(),
  use: z.number().optional(),
  each: z.array(z.number()).optional(),
  ghz: z.number().optional(),
  baseGhz: z.number().optional(),
  processes: z.number().optional(),
  threads: z.number().optional(),
  handles: z.number().optional(),
  uptime: z.number().optional(),
  temp: z.number().optional(),
  tempSource: z.string().optional(),
  top: Top.optional(),
});

const Memory = z.object({
  total: z.number(),
  available: z.number(),
  used: z.number(),
  committed: z.number().optional(),
  commitLimit: z.number().optional(),
  cached: z.number().optional(),
  standby: z.number().optional(),
  modified: z.number().optional(),
  free: z.number().optional(),
  paged: z.number().optional(),
  nonPaged: z.number().optional(),
  pageFileUse: z.number().optional(),
  pageFileTotal: z.number().optional(),
  top: Top.optional(),
});

const Gpu = z.object({
  id: z.string(),
  name: z.string(),
  use: z.number().optional(),
  engines: z.array(z.object({ name: z.string(), use: z.number() })).optional(),
  dedicated: z.number().optional(),
  dedicatedTotal: z.number().optional(),
  shared: z.number().optional(),
  sharedTotal: z.number().optional(),
  temp: z.number().optional(),
  fanRpm: z.number().optional(),
  fan: z.number().optional(),
  power: z.number().optional(),
  powerLimit: z.number().optional(),
  clock: z.number().optional(),
  memoryClock: z.number().optional(),
});

const Network = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  hardware: z.boolean(),
  received: z.number().optional(),
  sent: z.number().optional(),
  receivedTotal: z.number().optional(),
  sentTotal: z.number().optional(),
  speed: z.number().optional(),
  ipv4: z.string().optional(),
});

const Volume = z.object({ letter: z.string(), label: z.string().optional(), total: z.number().optional(), free: z.number().optional() });

const Disk = z.object({
  id: z.string(),
  name: z.string().optional(),
  kind: z.enum(['ssd', 'hdd']).optional(),
  bus: z.string().optional(),
  active: z.number().optional(),
  read: z.number().optional(),
  write: z.number().optional(),
  response: z.number().optional(),
  volumes: z.array(Volume),
});

export const SystemSample = z.object({
  t: z.number(),
  interval: z.number(),
  cpu: Cpu.optional(),
  memory: Memory.optional(),
  gpus: z.array(Gpu).optional(),
  networks: z.array(Network).optional(),
  disks: z.array(Disk).optional(),
});

export type SystemSample = z.infer<typeof SystemSample>;
export type SystemGpu = z.infer<typeof Gpu>;
export type SystemNetwork = z.infer<typeof Network>;
export type SystemDisk = z.infer<typeof Disk>;

export const SystemState = z.object({ sample: SystemSample.nullable(), error: z.string().nullable() });

export type SystemState = z.infer<typeof SystemState>;

export const SystemHistory = z.object({ start: z.number(), step: z.number(), values: z.record(z.string(), z.array(z.number().nullable())), counts: z.record(z.string(), z.array(z.number())) });

export type SystemHistory = z.infer<typeof SystemHistory>;

export function parseSample(line: string): SystemSample | null {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  const parsed = SystemSample.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export const shownNetworks = (sample: SystemSample): SystemNetwork[] => {
  const all = sample.networks ?? [];
  const hardware = all.filter((network) => network.hardware);
  return hardware.length > 0 ? hardware : all;
};

export function seriesOf(sample: SystemSample): Record<string, number> {
  const values: Record<string, number> = {};
  const put = (key: string, value: number | undefined): void => {
    if (value !== undefined && Number.isFinite(value)) values[key] = value;
  };
  put('cpu', sample.cpu?.use);
  sample.cpu?.each?.forEach((use, index) => put(`cpu.${index}`, use));
  put('memory', sample.memory?.used);
  for (const gpu of sample.gpus ?? []) {
    put(`gpu.${gpu.id}`, gpu.use);
    put(`gpu.${gpu.id}.memory`, gpu.dedicated);
  }
  for (const network of sample.networks ?? []) {
    put(`net.${network.id}.received`, network.received);
    put(`net.${network.id}.sent`, network.sent);
  }
  const summed = shownNetworks(sample);
  if (summed.some((network) => network.received !== undefined)) put('net.received', summed.reduce((sum, network) => sum + (network.received ?? 0), 0));
  if (summed.some((network) => network.sent !== undefined)) put('net.sent', summed.reduce((sum, network) => sum + (network.sent ?? 0), 0));
  const disks = sample.disks ?? [];
  for (const disk of disks) {
    put(`disk.${disk.id}`, disk.active);
    put(`disk.${disk.id}.read`, disk.read);
    put(`disk.${disk.id}.write`, disk.write);
  }
  if (disks.some((disk) => disk.active !== undefined)) put('disk', Math.max(...disks.map((disk) => disk.active ?? 0)));
  if (disks.some((disk) => disk.read !== undefined)) put('disk.read', disks.reduce((sum, disk) => sum + (disk.read ?? 0), 0));
  if (disks.some((disk) => disk.write !== undefined)) put('disk.write', disks.reduce((sum, disk) => sum + (disk.write ?? 0), 0));
  return values;
}
