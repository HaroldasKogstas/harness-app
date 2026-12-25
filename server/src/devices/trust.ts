import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { DeviceColor, DeviceIcon, DeviceKind, DeviceLook, DeviceName, deviceStates, Shares, type DeviceCard, type DeviceState } from '@harness/protocol/devices';

export type DeviceLooks = Readonly<Record<string, DeviceLook>>;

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
  learn(card: DeviceCard, by: string, at: number, again?: boolean): Device | null;
  setState(deviceId: string, state: DeviceState): boolean;
  setShares(deviceId: string, shares: Shares | null): boolean;
  ownPicks(): DeviceLooks;
  looksChanged(): void;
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
    const parsed = DeviceLook.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function deviceOf(row: Row, look?: DeviceLook): Device | null {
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
    ...look,
  };
}

export function shareLooks(trust: Pick<TrustStore, 'ownPicks'>, settings: { current(): { deviceLooks: DeviceLooks }; change(values: { deviceLooks: DeviceLooks }): boolean }): void {
  const { deviceLooks } = settings.current();
  const next = { ...trust.ownPicks(), ...deviceLooks };
  if (Object.keys(next).length > Object.keys(deviceLooks).length) settings.change({ deviceLooks: next });
}

export function openTrustStore(db: DatabaseSync, looks: () => DeviceLooks = () => ({})): TrustStore {
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners) listener();
  };
  const get = (deviceId: string): Device | null => {
    const row = db.prepare(`SELECT ${columns} FROM devices WHERE device_id = ?`).get(deviceId) as Row | undefined;
    return row === undefined ? null : deviceOf(row, looks()[deviceId]);
  };
  const write = (card: DeviceCard, state: DeviceState, by: string | null, at: number) => {
    db.prepare(
      `INSERT INTO devices (device_id, name, kind, icon, public_key, origin, state, added_at, added_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (device_id) DO UPDATE SET name = excluded.name, kind = excluded.kind, icon = excluded.icon, public_key = excluded.public_key, origin = excluded.origin, state = excluded.state, added_at = excluded.added_at, added_by = excluded.added_by`,
    ).run(card.deviceId, card.name, card.kind, card.icon, card.publicKey, card.origin, state, at, by);
  };
  const startAnew = (deviceId: string) => db.prepare('UPDATE devices SET shares = NULL, share_agents = NULL, address = NULL, version = NULL, last_seen = NULL, announced = NULL WHERE device_id = ?').run(deviceId);
  return {
    list: () => (db.prepare(`SELECT ${columns} FROM devices ORDER BY added_at, device_id`).all() as Row[]).flatMap((row) => deviceOf(row, looks()[row.device_id]) ?? []),
    get,
    trusted(deviceId) {
      const device = get(deviceId);
      return device?.state === 'trusted' ? device : null;
    },
    pair(card, at) {
      const known = get(card.deviceId);
      if (known !== null && known.state !== 'removed' && known.publicKey !== card.publicKey) return null;
      write(card, 'trusted', null, at);
      if (known?.state === 'removed') startAnew(card.deviceId);
      changed();
      return get(card.deviceId) as Device;
    },
    learn(card, by, at, again = false) {
      const known = get(card.deviceId);
      if (known !== null && !(again && known.state === 'removed' && known.publicKey === card.publicKey)) return null;
      write(card, 'pending', by, at);
      if (known !== null) startAnew(card.deviceId);
      changed();
      return get(card.deviceId);
    },
    setState(deviceId, state) {
      const done = db.prepare('UPDATE devices SET state = ? WHERE device_id = ? AND state <> ?').run(state, deviceId, state).changes > 0;
      if (done) changed();
      return done;
    },
    setShares(deviceId, shares) {
      const { agents, ...others } = shares ?? {};
      const done = db.prepare('UPDATE devices SET shares = ?, share_agents = ? WHERE device_id = ?').run(Object.keys(others).length === 0 ? null : JSON.stringify(others), agents === undefined ? null : agents ? 1 : 0, deviceId).changes > 0;
      if (done) changed();
      return done;
    },
    ownPicks: () =>
      Object.fromEntries(
        (db.prepare("SELECT device_id, name, kind, icon, color, announced FROM devices WHERE state = 'trusted'").all() as Array<Pick<Row, 'device_id' | 'name' | 'kind' | 'icon' | 'color'> & { announced: string | null }>).flatMap((row) => {
          const look = DeviceLook.safeParse({ name: row.name, icon: row.icon, color: row.color });
          const told = lookOf(row.announced);
          const picked = told === null ? row.kind === 'phone' && (row.icon !== 'phone' || row.color !== null) : row.name !== told.name || row.icon !== told.icon || row.color !== told.color;
          return look.success && picked ? [[row.device_id, look.data] as const] : [];
        }),
      ),
    looksChanged: changed,
    seen(deviceId, at, facts = {}) {
      db.prepare('UPDATE devices SET last_seen = ?, address = COALESCE(?, address), version = COALESCE(?, version) WHERE device_id = ?').run(at, facts.address ?? null, facts.version ?? null, deviceId);
      const look = facts.look === undefined ? null : DeviceLook.safeParse(facts.look);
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
