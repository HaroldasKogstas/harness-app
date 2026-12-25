import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { defaultSettings, type Settings } from '@harness/protocol/settings';
import { migrations } from '../migrations.ts';
import { openSideStore, type SideStore } from '../side-store.ts';
import { openDevices, type Devices } from './devices.ts';
import { joinOffer } from './pairing.ts';
import { devicePlacesPath, openDevicePlaces } from './places.ts';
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

async function device(name: string): Promise<{ devices: Devices; read: string[] }> {
  const settings: Settings = { ...defaultSettings, devicePort: 0, devices: { ...defaultSettings.devices, enabled: true, name } };
  const store = openSideStore(path.join(tmp, name), migrations);
  stores.push(store);
  const devices = openDevices({ dataDir: path.join(tmp, name), db: store.db, settings: { current: () => settings, subscribe: () => () => {} }, tailscale: fakeTailscale(), hostName: name, log: () => {}, protect: () => {} });
  opened.push(devices);
  await expect.poll(() => devices.link().state).toBe('on');
  const read: string[] = [];
  openDevicePlaces({ routes: devices.routes, settings: () => settings.devices, projects: () => ['D:\\code\\game', 'D:\\code\\notes'], worktrees: async (folder) => (read.push(folder), folder.endsWith('game') ? rows : null) });
  return { devices, read };
}

async function pair(home: Devices, asker: Devices): Promise<void> {
  const offer = home.pairing.open('pc');
  expect(await joinOffer({ origin: home.origin() ?? '', code: offer.code, self: asker.card(), trust: asker.trust })).toMatchObject({ ok: true });
}

test('a PC tells its places only for a Project folder of its Sessions, and only to a Device that may control it', async () => {
  const laptop = await device('travel-laptop');
  const desk = await device('desk-pc');
  await pair(laptop.devices, desk.devices);
  const home = { deviceId: laptop.devices.identity().deviceId, origin: laptop.devices.origin() };
  const ask = async (folder: string): Promise<{ status: number; body: unknown }> => {
    const answer = await desk.devices.signer().signedFetch(home, 'POST', devicePlacesPath, { v: 1, folder });
    return { status: answer.status, body: await answer.json() };
  };
  expect(await ask('d:/code/game/')).toEqual({ status: 200, body: { v: 1, git: true, places: rows } });
  expect(await ask('D:\\code\\notes')).toEqual({ status: 200, body: { v: 1, git: false, places: [] } });
  expect(laptop.read).toEqual(['D:\\code\\game', 'D:\\code\\notes']);
  expect((await ask('D:\\code\\game\\Assets')).status).toBe(404);
  laptop.devices.trust.setShares(desk.devices.identity().deviceId, { control: false });
  expect((await ask('D:\\code\\game')).status).toBe(403);
  expect(laptop.read).toHaveLength(2);
  const plain = await fetch(new URL(devicePlacesPath, laptop.devices.origin() ?? ''), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ v: 1, folder: 'D:\\code\\game' }) });
  expect(plain.status).toBe(401);
});
