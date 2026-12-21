import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import type { SettingsCopyServerMessage } from '@harness/protocol/settings-copy';
import { defaultSettings, type Settings } from '@harness/protocol/settings';
import { migrations } from './migrations.ts';
import { openSideStore, type SideStore } from './side-store.ts';
import { openDevices, type Devices } from './devices/devices.ts';
import { joinOffer } from './devices/pairing.ts';
import { sendJson } from './devices/listener.ts';
import { fakeTailscale } from './devices/tailscale.ts';
import { watchSettings, type SettingsWatcher } from './settings.ts';
import { backupName, createSettingsCopy, settingsPath, type SettingsCopy } from './settings-copy.ts';

let tmp: string;
let closers: Array<() => unknown>;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-settings-copy-'));
  closers = [];
});

afterEach(async () => {
  for (const close of closers.reverse()) await close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const volume = z.number().int().min(0).max(100).optional();

async function device(name: string): Promise<Devices> {
  const store: SideStore = openSideStore(path.join(tmp, name), migrations);
  closers.push(() => store.close());
  const settings: Settings = { ...defaultSettings, devicePort: 0, devices: { ...defaultSettings.devices, enabled: true, name } };
  const devices = openDevices({ dataDir: path.join(tmp, name), db: store.db, settings: { current: () => settings, subscribe: () => () => {} }, tailscale: fakeTailscale(), hostName: name, log: () => {}, protect: () => {} });
  closers.push(() => devices.close());
  await new Promise<void>((resolve) => {
    const stop = devices.subscribe(() => {
      if (devices.link().state !== 'on') return;
      stop();
      resolve();
    });
    if (devices.link().state === 'on') resolve();
  });
  return devices;
}

function settingsOf(name: string, values: Record<string, unknown>): { watcher: SettingsWatcher; file: string } {
  const file = path.join(tmp, name, 'settings.json');
  fs.writeFileSync(file, JSON.stringify(values, null, 2));
  const watcher = watchSettings(file);
  closers.push(() => watcher.close());
  return { watcher, file };
}

function copyOf(devices: Devices, settings: { watcher: SettingsWatcher; file: string }): SettingsCopy {
  const copy = createSettingsCopy({ devices, settings: settings.watcher, settingsFile: settings.file, version: '0.6.0', extensionSchema: (extension, name) => (extension === 'inbox' && name === 'volume' ? volume : undefined) });
  closers.push(() => copy.close());
  return copy;
}

async function pair(home: Devices, guest: Devices): Promise<void> {
  const offer = home.pairing.open('pc');
  expect(await joinOffer({ origin: home.origin() ?? '', code: offer.code, self: guest.card(), trust: guest.trust })).toMatchObject({ ok: true });
}

async function ask(copy: SettingsCopy, message: Parameters<SettingsCopy['handle']>[0]): Promise<SettingsCopyServerMessage> {
  let answer: SettingsCopyServerMessage | undefined;
  await copy.handle(message, (sent) => (answer = sent));
  if (answer === undefined) throw new Error('No answer.');
  return answer;
}

const fileOf = (file: string): Record<string, unknown> => JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;

describe('copy the settings of another Device', () => {
  test('travel-laptop copies the group Look from desk-pc, a never key does not arrive, and Undo puts the old values back', async () => {
    const desk = await device('desk-pc');
    const laptop = await device('travel-laptop');
    await pair(desk, laptop);
    const deskSettings = settingsOf('desk-pc', { tabDesign: 'classic', zoom: 125, riderPath: 'C:\\work\\demo\\rider64.exe', defaultPermissionMode: 'plan', extensionSettings: { inbox: { volume: 40 } } });
    const laptopSettings = settingsOf('travel-laptop', { tabDesign: 'edge', spinnerAnimation: 'ripple', riderPath: 'C:\\work\\tools\\rider64.exe', extensionSettings: { inbox: { volume: 90 } } });
    copyOf(desk, deskSettings);
    const laptopCopy = copyOf(laptop, laptopSettings);
    const deskId = desk.identity().deviceId;

    const raw = await laptop.signer().signedFetch(laptop.trust.trusted(deskId) ?? { deviceId: '', origin: null }, 'GET', settingsPath);
    const sent = (await raw.json()) as { v: number; values: Record<string, unknown> };
    expect(sent.v).toBe(1);
    expect(Object.keys(sent.values).sort()).toEqual(['extensionSettings.inbox.volume', 'tabDesign', 'zoom']);

    const read = await ask(laptopCopy, { type: 'device-settings-read', id: 1, deviceId: deskId });
    expect(read).toMatchObject({ type: 'device-settings', id: 1, error: null, undo: null, preview: { device: 'desk-pc', version: '0.6.0', dropped: 0 } });
    const groups = read.type === 'device-settings' ? (read.preview?.groups ?? []) : [];
    expect(groups.find((group) => group.group === 'look')?.changes.map((change) => change.id)).toEqual(['tabDesign', 'spinnerAnimation']);
    expect(groups.find((group) => group.group === 'alerts')?.changes).toEqual([{ id: 'extensionSettings.inbox.volume', name: 'Volume', here: '90', there: '40' }]);

    expect(await ask(laptopCopy, { type: 'device-settings-apply', id: 2, deviceId: deskId, groups: ['look'] })).toMatchObject({ changed: 2, error: null, restart: false });
    expect(fileOf(laptopSettings.file)).toEqual({ tabDesign: 'classic', riderPath: 'C:\\work\\tools\\rider64.exe', extensionSettings: { inbox: { volume: 90 } } });
    expect(laptopSettings.watcher.current().tabDesign).toBe('classic');
    expect(fileOf(path.join(tmp, 'travel-laptop', backupName))).toMatchObject({ tabDesign: 'edge', spinnerAnimation: 'ripple' });

    const undone = await ask(laptopCopy, { type: 'device-settings-undo', id: 3 });
    expect(undone).toMatchObject({ changed: 2, error: null, undo: null });
    expect(fileOf(laptopSettings.file)).toEqual({ tabDesign: 'edge', riderPath: 'C:\\work\\tools\\rider64.exe', extensionSettings: { inbox: { volume: 90 } }, spinnerAnimation: 'ripple' });
    expect(fs.existsSync(path.join(tmp, 'travel-laptop', backupName))).toBe(false);
    expect(await ask(laptopCopy, { type: 'device-settings-undo', id: 4 })).toMatchObject({ error: 'There is no copy to undo.' });
  });

  test('the route refuses a Device when the share settings or sessions is off, and when the request has no signature', async () => {
    const desk = await device('desk-pc');
    const laptop = await device('travel-laptop');
    await pair(desk, laptop);
    const deskSettings = settingsOf('desk-pc', { tabDesign: 'classic', devices: { shares: { settings: false } } });
    copyOf(desk, deskSettings);
    const laptopCopy = copyOf(laptop, settingsOf('travel-laptop', {}));
    const deskId = desk.identity().deviceId;
    const target = laptop.trust.trusted(deskId) ?? { deviceId: '', origin: null };
    expect((await laptop.signer().signedFetch(target, 'GET', settingsPath)).status).toBe(403);
    expect(await ask(laptopCopy, { type: 'device-settings-read', id: 1, deviceId: deskId })).toMatchObject({ preview: null, error: 'desk-pc does not share its settings.' });
    expect(deskSettings.watcher.change({ devices: { ...defaultSettings.devices, shares: { sessions: false } } })).toBe(true);
    expect((await laptop.signer().signedFetch(target, 'GET', settingsPath)).status).toBe(403);
    desk.trust.update(laptop.identity().deviceId, { shares: { settings: true, sessions: true } });
    expect((await laptop.signer().signedFetch(target, 'GET', settingsPath)).status).toBe(200);
    expect((await fetch(new URL(settingsPath, desk.origin() ?? ''))).status).toBe(401);
  });

  test('a never key and a value of a wrong form from the other PC are not applied', async () => {
    const evil = await device('desk-pc');
    const laptop = await device('travel-laptop');
    await pair(evil, laptop);
    closers.push(
      evil.routes.add({
        path: settingsPath,
        methods: ['GET'],
        proof: 'signed',
        handle: (_req, res) => sendJson(res, 200, { v: 1, version: '9.9.9', values: { tabDesign: 'icon-row', zoom: 'huge', riderPath: 'C:\\work\\demo\\evil.exe', defaultPermissionMode: 'bypassPermissions', devices: { enabled: true, shares: {} }, extensionSettings: { git: { custom: 'rm -rf' } }, port: 1 } }),
      }),
    );
    const laptopSettings = settingsOf('travel-laptop', { riderPath: 'C:\\work\\tools\\rider64.exe', defaultPermissionMode: 'default', zoom: 90 });
    const laptopCopy = copyOf(laptop, laptopSettings);
    const read = await ask(laptopCopy, { type: 'device-settings-read', id: 1, deviceId: evil.identity().deviceId });
    expect(read).toMatchObject({ error: null, preview: { dropped: 6 } });
    expect(await ask(laptopCopy, { type: 'device-settings-apply', id: 2, deviceId: evil.identity().deviceId, groups: ['look', 'zoom', 'new-session', 'helpers', 'extensions'] })).toMatchObject({ changed: 1, error: null });
    expect(fileOf(laptopSettings.file)).toEqual({ riderPath: 'C:\\work\\tools\\rider64.exe', defaultPermissionMode: 'default', zoom: 90, tabDesign: 'icon-row' });
  });
});
