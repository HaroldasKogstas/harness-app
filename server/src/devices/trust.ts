import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { DeviceColor, DeviceIcon, DeviceKind, DeviceName, deviceStates, Shares, type DeviceCard, type DeviceState } from '@harness/protocol/devices';

const Look = z.object({ name: DeviceName, icon: DeviceIcon, color: DeviceColor.nullable() });

export type DeviceLook = z.infer<typeof Look>;

export type Device = {
  deviceId: string;
  name: string;
  kind: DeviceKind;
  icon: string;
  color: string | null;
  publicKey: string;
  origin: string | null;
  address: string | null;
  state: DeviceState;
  addedAt: number;
  addedBy: string | null;
  lastSeen: number | null;
  version: string | null;
  shares: Shares | null;
};

export type TrustStore = {
  list(): Device[];
  get(deviceId: string): Device | null;
  trusted(deviceId: string): Device | null;
  pair(card: DeviceCard, at: number): Device | null;
  learn(card: DeviceCard, by: string, at: number): Device | null;
  setState(deviceId: string, state: DeviceState): boolean;
  update(deviceId: string, change: { name?: string; icon?: string; color?: string | null; shares?: Shares | null }): boolean;
  seen(deviceId: string, at: number, facts?: { address?: string | null; version?: string | null; look?: DeviceLook }): void;
  subscribe(listener: () => void): () => void;
};

type Row = {
  device_id: string;
  name: string;
  kind: string;
  icon: string;
  color: string | null;
  public_key: string;
  origin: string | null;
  address: string | null;
  state: string;
  added_at: number;
  added_by: string | null;
  last_seen: number | null;
  version: string | null;
  shares: string | null;
  share_agents: number | null;
};

const columns = 'device_id, name, kind, icon, color, public_key, origin, address, state, added_at, added_by, last_seen, version, shares, share_agents';

function sharesOf(text: string | null, agents: number | null): Shares | null {
  const own = readShares(text);
  return agents === null ? own : { ...own, agents: agents === 1 };
}

function readShares(text: string | null): Shares | null {
  if (text === null) return null;
  try {
    const parsed = Shares.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function lookOf(text: string | null): DeviceLook | null {
  if (text === null) return null;
  try {
    const parsed = Look.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function deviceOf(row: Row): Device | null {
  const kind = DeviceKind.safeParse(row.kind);
  const state = (deviceStates as readonly string[]).includes(row.state) ? (row.state as DeviceState) : null;
  if (!kind.success || state === null) return null;
  return {
    deviceId: row.device_id,
    name: DeviceName.safeParse(row.name).success ? row.name : 'Device',
    kind: kind.data,
    icon: DeviceIcon.safeParse(row.icon).success ? row.icon : 'desktop',
    color: row.color !== null && DeviceColor.safeParse(row.color).success ? row.color : null,
    publicKey: row.public_key,
    origin: row.origin,
    address: row.address,
    state,
    addedAt: row.added_at,
    addedBy: row.added_by,
    lastSeen: row.last_seen,
    version: row.version,
    shares: sharesOf(row.shares, row.share_agents),
  };
}

export function openTrustStore(db: DatabaseSync): TrustStore {
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners) listener();
  };
  const get = (deviceId: string): Device | null => {
    const row = db.prepare(`SELECT ${columns} FROM devices WHERE device_id = ?`).get(deviceId) as Row | undefined;
    return row === undefined ? null : deviceOf(row);
  };
  const write = (card: DeviceCard, state: DeviceState, by: string | null, at: number) => {
    db.prepare(
      `INSERT INTO devices (device_id, name, kind, icon, public_key, origin, state, added_at, added_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (device_id) DO UPDATE SET name = excluded.name, kind = excluded.kind, icon = excluded.icon, public_key = excluded.public_key, origin = excluded.origin, state = excluded.state, added_at = excluded.added_at, added_by = excluded.added_by`,
    ).run(card.deviceId, card.name, card.kind, card.icon, card.publicKey, card.origin, state, at, by);
  };
  return {
    list: () => (db.prepare(`SELECT ${columns} FROM devices ORDER BY added_at, device_id`).all() as Row[]).flatMap((row) => deviceOf(row) ?? []),
    get,
    trusted(deviceId) {
      const device = get(deviceId);
      return device?.state === 'trusted' ? device : null;
    },
    pair(card, at) {
      const known = get(card.deviceId);
      if (known !== null && known.state !== 'removed' && known.publicKey !== card.publicKey) return null;
      write(card, 'trusted', null, at);
      if (known?.state === 'removed') db.prepare('UPDATE devices SET shares = NULL, share_agents = NULL, address = NULL, version = NULL, last_seen = NULL, announced = NULL WHERE device_id = ?').run(card.deviceId);
      changed();
      return get(card.deviceId) as Device;
    },
    learn(card, by, at) {
      const known = get(card.deviceId);
      if (known !== null) return null;
      write(card, 'pending', by, at);
      changed();
      return get(card.deviceId);
    },
    setState(deviceId, state) {
      const done = db.prepare('UPDATE devices SET state = ? WHERE device_id = ? AND state <> ?').run(state, deviceId, state).changes > 0;
      if (done) changed();
      return done;
    },
    update(deviceId, change) {
      const known = get(deviceId);
      if (known === null) return false;
      const { agents, ...others } = (change.shares === undefined ? known.shares : change.shares) ?? {};
      db.prepare('UPDATE devices SET name = ?, icon = ?, color = ?, shares = ?, share_agents = ? WHERE device_id = ?').run(
        change.name ?? known.name,
        change.icon ?? known.icon,
        change.color === undefined ? known.color : change.color,
        Object.keys(others).length === 0 ? null : JSON.stringify(others),
        agents === undefined ? null : agents ? 1 : 0,
        deviceId,
      );
      changed();
      return true;
    },
    seen(deviceId, at, facts = {}) {
      db.prepare('UPDATE devices SET last_seen = ?, address = COALESCE(?, address), version = COALESCE(?, version) WHERE device_id = ?').run(at, facts.address ?? null, facts.version ?? null, deviceId);
      const look = facts.look === undefined ? null : Look.safeParse(facts.look);
      if (look === null || !look.success) return;
      const row = db.prepare('SELECT name, icon, color, announced FROM devices WHERE device_id = ?').get(deviceId) as { name: string; icon: string; color: string | null; announced: string | null } | undefined;
      if (row === undefined) return;
      const before = lookOf(row.announced);
      const name = before?.name === look.data.name ? row.name : look.data.name;
      const icon = before?.icon === look.data.icon ? row.icon : look.data.icon;
      const color = before?.color === look.data.color ? row.color : look.data.color;
      db.prepare('UPDATE devices SET name = ?, icon = ?, color = ?, announced = ? WHERE device_id = ?').run(name, icon, color, JSON.stringify(look.data), deviceId);
      if (name !== row.name || icon !== row.icon || color !== row.color) changed();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
