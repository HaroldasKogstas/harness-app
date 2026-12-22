import type { Blip, FlowSession } from './shared.ts';

type Of<T> = ReadonlyArray<{ device: string; rows: readonly T[] }>;

export type Joined<T> = { rows: T[]; devices: ReadonlyMap<string, string> };

export function joinSessions(own: readonly FlowSession[], peers: Of<FlowSession>): Joined<FlowSession> {
  const rows = [...own];
  const known = new Set(own.map((session) => session.sessionId));
  const devices = new Map<string, string>();
  for (const { device, rows: theirs } of peers)
    for (const session of theirs) {
      if (known.has(session.sessionId)) continue;
      known.add(session.sessionId);
      devices.set(session.sessionId, device);
      rows.push(session);
    }
  return { rows, devices };
}

const works = (blip: Blip): number => (blip.state === 'running' || blip.state === 'needs-you' ? 1 : 0);

export function joinBlips(own: readonly Blip[], peers: Of<Blip>): Joined<Blip> {
  const found = new Map<string, { blip: Blip; device: string | null }>(own.map((blip) => [blip.sessionId, { blip, device: null }]));
  for (const { device, rows } of peers)
    for (const blip of rows) {
      const known = found.get(blip.sessionId)?.blip;
      if (known === undefined || works(blip) > works(known) || (works(blip) === works(known) && blip.since > known.since)) found.set(blip.sessionId, { blip, device });
    }
  return { rows: [...found.values()].map((item) => item.blip), devices: new Map([...found].flatMap(([id, item]) => (item.device === null ? [] : [[id, item.device] as const]))) };
}
