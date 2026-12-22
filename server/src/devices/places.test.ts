import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { defaultSettings, type Settings } from '@harness/protocol/settings';
import { migrations } from '../migrations.ts';
import { openSideStore, type SideStore } from '../side-store.ts';
import { openDevices, type Devices } from './devices.ts';
import { joinOffer } from './pairing.ts';
import { devicePlacesPath, openDevicePlaces, readPlaces, type DevicePlacesLink } from './places.ts';
import { fakeTailscale } from './tailscale.ts';

let tmp: string;
let stores: SideStore[];
let opened: Devices[];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-device-places-'));
  stores = [];
  opened = [];
});

afterEach(async () => {
  for (const devices of opened) await devices.close();
  for (const store of stores) store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const rows = [
  { path: 'D:\\code\\game', name: 'game', branch: 'main', commit: null, main: true, off: null },
  { path: 'D:\\code\\game-menu', name: 'game-menu', branch: 'menu-work', commit: null, main: false, off: null },
];

async function device(name: string, options: { places?: boolean; knows?: (folder: string) => boolean } = {}): Promise<{ devices: Devices; settings: Settings; places: DevicePlacesLink | null; read: string[] }> {
  const settings: Settings = { ...defaultSettings, devicePort: 0, devices: { ...defaultSettings.devices, enabled: true, name } };
  const store = openSideStore(path.join(tmp, name), migrations);
  stores.push(store);
  const devices = openDevices({ dataDir: path.join(tmp, name), db: store.db, settings: { current: () => settings, subscribe: () => () => {} }, tailscale: fakeTailscale(), hostName: name, log: () => {}, protect: () => {} });
  opened.push(devices);
  await expect.poll(() => devices.link().state).toBe('on');
  const read: string[] = [];
  const places =
    options.places === false
      ? null
      : openDevicePlaces({ routes: devices.routes, trust: devices.trust, signer: devices.signer, settings: () => settings.devices, on: () => devices.link().state === 'on', projects: () => ['D:\\code\\game', 'D:\\code\\notes'], worktrees: async (folder) => (read.push(folder), folder.endsWith('game') ? rows : null), knows: (_device, folder) => options.knows?.(folder) ?? true });
  return { devices, settings, places, read };
}

async function pair(home: Devices, asker: Devices): Promise<void> {
  const offer = home.pairing.open('pc');
  expect(await joinOffer({ origin: home.origin() ?? '', code: offer.code, self: asker.card(), trust: asker.trust })).toMatchObject({ ok: true });
}

test('a PC tells its places only for a Project folder of its Sessions, and only to a Device that may control it', async () => {
  const laptop = await device('travel-laptop');
  const desk = await device('desk-pc', { knows: (folder) => folder !== 'D:\\free' });
  await pair(laptop.devices, desk.devices);
  const id = laptop.devices.identity().deviceId;
  expect(await desk.places?.ask(id, 'd:/code/game/')).toEqual({ state: 'ok', git: true, places: rows });
  expect(await desk.places?.ask(id, 'D:\\code\\notes')).toEqual({ state: 'ok', git: false, places: [] });
  expect(laptop.read).toEqual(['D:\\code\\game', 'D:\\code\\notes']);
  expect(await desk.places?.ask(id, 'D:\\code\\game\\Assets')).toMatchObject({ state: 'silent', places: [] });
  expect(await desk.places?.ask(id, 'D:\\free')).toMatchObject({ state: 'off', places: [] });
  laptop.devices.trust.update(desk.devices.identity().deviceId, { shares: { control: false } });
  expect(await desk.places?.ask(id, 'D:\\code\\game')).toMatchObject({ state: 'refused', places: [] });
  expect(laptop.read).toHaveLength(2);
  const plain = await fetch(new URL(devicePlacesPath, laptop.devices.origin() ?? ''), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ v: 1, folder: 'D:\\code\\game' }) });
  expect(plain.status).toBe(401);
});

test('a PC of an older version gives no places, and a bad place drops alone', async () => {
  const laptop = await device('travel-laptop', { places: false });
  const desk = await device('desk-pc');
  await pair(laptop.devices, desk.devices);
  expect(await desk.places?.ask(laptop.devices.identity().deviceId, 'D:\\code\\game')).toEqual({ state: 'silent', git: false, places: [] });
  expect(readPlaces(JSON.stringify({ v: 2, git: true, later: 1, places: [rows[0], { path: 7 }, { path: 'D:\\a\nb', name: 'x' }] }))).toEqual({ git: true, places: [rows[0]] });
  expect(readPlaces('no')).toBeNull();
});
