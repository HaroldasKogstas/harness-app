import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { DeviceCard } from '@harness/protocol/devices';
import { defaultSettings, type Settings } from '@harness/protocol/settings';
import { migrations } from '../migrations.ts';
import { openSideStore, type SideStore } from '../side-store.ts';
import { openDevices, type Devices } from './devices.ts';
import { loadIdentity, type Identity } from './identity.ts';
import { pcsPath } from './pcs.ts';
import { createSigner } from './signed.ts';
import { fakeTailscale } from './tailscale.ts';

const noProtect = () => {};

let tmp: string;
let store: SideStore;
let devices: Devices;
let settings: Settings;

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-pcs-'));
  store = openSideStore(path.join(tmp, 'store'), migrations);
  settings = { ...defaultSettings, devicePort: 0, devices: { ...defaultSettings.devices, enabled: true, name: 'desk-pc' } };
  devices = openDevices({ dataDir: path.join(tmp, 'pc'), db: store.db, settings: { current: () => settings, subscribe: () => () => {} }, tailscale: fakeTailscale(), hostName: 'desk-pc', log: () => {}, protect: noProtect });
  await expect.poll(() => devices.link().state).toBe('on');
});

afterEach(async () => {
  await devices.close();
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

function card(name: string, kind: DeviceCard['kind'], origin: string | null): { identity: Identity; card: DeviceCard } {
  const identity = loadIdentity(path.join(tmp, name), noProtect);
  return { identity, card: { deviceId: identity.deviceId, name, kind, icon: kind === 'pc' ? 'laptop' : 'phone', publicKey: identity.publicKey, origin } };
}

const ask = (identity: Identity) => createSigner({ identity, trust: { trusted: () => null } }).signedFetch({ deviceId: devices.identity().deviceId, origin: `http://127.0.0.1:${devices.port() ?? 0}` }, 'GET', pcsPath);

test('a paired phone gets the cards of the trusted PCs, with no pending PC, no removed PC, and no other phone', async () => {
  const phone = card('pocket-phone', 'phone', null);
  const laptop = card('travel-laptop', 'pc', 'https://travel-laptop.demo-net.ts.net:47811');
  const pending = card('new-pc', 'pc', 'https://new-pc.demo-net.ts.net:47811');
  const removed = card('old-pc', 'pc', 'https://old-pc.demo-net.ts.net:47811');
  for (const { card: known } of [phone, laptop, removed, card('other-phone', 'phone', null)]) devices.trust.pair(known, 1);
  devices.trust.learn(pending.card, laptop.card.deviceId, 1);
  devices.trust.setState(removed.card.deviceId, 'removed');
  const answer = await ask(phone.identity);
  expect(answer.status).toBe(200);
  const { icon: _icon, ...given } = laptop.card;
  expect(await answer.json()).toEqual({ pcs: [given] });
});

test('a PC, a phone that is not trusted now, a phone with no share of the Sessions, and a request with no signature get no card', async () => {
  const phone = card('pocket-phone', 'phone', null);
  const laptop = card('travel-laptop', 'pc', 'https://travel-laptop.demo-net.ts.net:47811');
  expect((await ask(phone.identity)).status).toBe(403);
  devices.trust.learn(phone.card, laptop.card.deviceId, 1);
  expect((await ask(phone.identity)).status).toBe(403);
  devices.trust.pair(phone.card, 1);
  devices.trust.pair(laptop.card, 1);
  expect((await ask(laptop.identity)).status).toBe(403);
  expect((await fetch(`http://127.0.0.1:${devices.port() ?? 0}${pcsPath}`)).status).toBe(401);
  settings = { ...settings, devices: { ...settings.devices, shares: { sessions: false } } };
  expect((await ask(phone.identity)).status).toBe(403);
  settings = { ...settings, devices: { ...settings.devices, shares: {} } };
  devices.trust.setState(phone.card.deviceId, 'removed');
  expect((await ask(phone.identity)).status).toBe(403);
});
