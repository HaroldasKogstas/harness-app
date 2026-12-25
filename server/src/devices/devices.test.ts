import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { ServerMessage } from '@harness/protocol';
import { canonicalCard, pairingCode, sharesFor, type DeviceCard } from '@harness/protocol/devices';
import { extensionAccess, remoteRoutes, routeAccess } from '@harness/protocol/remote-access';
import { defaultSettings, type Settings } from '@harness/protocol/settings';
import { migrations } from '../migrations.ts';
import { openSideStore, type SideStore } from '../side-store.ts';
import { openDevices, type Devices } from './devices.ts';
import type { RemoteSocket } from './gate.ts';
import { keyUnreadable, loadIdentity } from './identity.ts';
import { createDeviceMessages, oneHopText, type DeviceSettings } from './messages.ts';
import { openRemoteSessions } from './remote.ts';
import { createPairing, joinOffer, limitedText, makeCode, offerMs, pairKey, pairProof, wrongTryLimit } from './pairing.ts';
import { createSigner, maxSkewMs, signedHeaders } from './signed.ts';
import { createTailscale, fakeTailscale, type TailscaleRun } from './tailscale.ts';
import { openTrustStore, shareLooks } from './trust.ts';

const noProtect = () => {};

let tmp: string;
let stores: SideStore[];
let opened: Devices[];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-devices-'));
  stores = [];
  opened = [];
});

afterEach(async () => {
  for (const devices of opened) await devices.close();
  for (const store of stores) store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

function store(name: string): SideStore {
  const opened = openSideStore(path.join(tmp, name), migrations);
  stores.push(opened);
  return opened;
}

function cardOf(name: string, kind: DeviceCard['kind'] = 'pc'): DeviceCard {
  const identity = loadIdentity(path.join(tmp, `${name}-key`), noProtect);
  return { deviceId: identity.deviceId, name, kind, icon: 'desktop', publicKey: identity.publicKey, origin: kind === 'pc' ? 'http://127.0.0.1:1' : null };
}

async function device(name: string, clock?: () => number): Promise<Devices> {
  const settings: Settings = { ...defaultSettings, devicePort: 0, devices: { ...defaultSettings.devices, enabled: true, name } };
  const devices = openDevices({ dataDir: path.join(tmp, name), db: store(name).db, settings: { current: () => settings, subscribe: () => () => {} }, tailscale: fakeTailscale(), hostName: name, log: () => {}, protect: noProtect, now: clock });
  opened.push(devices);
  await new Promise<void>((resolve) => {
    const stop = devices.subscribe(() => {
      if (devices.link().state === 'on' || devices.link().state === 'error') {
        stop();
        resolve();
      }
    });
    if (devices.link().state === 'on') resolve();
  });
  return devices;
}

function request(port: number, method: string, url: string, options: { host?: string; origin?: string; headers?: Record<string, string>; body?: string } = {}): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { host: options.host ?? `127.0.0.1:${port}`, ...(options.origin === undefined ? {} : { origin: options.origin }), ...(options.body === undefined ? {} : { 'content-type': 'application/json' }), ...options.headers } }, (res) => {
      let body = '';
      res.on('data', (chunk) => (body += String(chunk)));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', reject);
    req.end(options.body);
  });
}

function upgrade(port: number, url: string, headers: Record<string, string>): Promise<string> {
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path: url, headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', ...headers } });
    req.on('upgrade', (res, socket) => {
      socket.destroy();
      resolve(String(res.statusCode));
    });
    req.on('response', (res) => resolve(String(res.statusCode)));
    req.on('error', (error) => resolve(`error ${error.message}`));
    req.end();
  });
}

describe('pairing', () => {
  function offerOn(clock: { now: number }) {
    const db = store('offer').db;
    const trust = openTrustStore(db);
    const self = cardOf('desk-pc');
    let code = '';
    const pairing = createPairing({ self: () => self, trust, now: () => clock.now, code: () => (code = makeCode()) });
    return { trust, self, pairing, code: () => code };
  }

  function finishBody(code: string, nonce: string, card: DeviceCard, wrong = false) {
    const key = pairKey(wrong ? '0000000000AA' : code, nonce);
    return { v: 1, nonce, device: card, proof: pairProof(key, canonicalCard(card)) };
  }

  test('the right code pairs one time, and the answer proves the code', async () => {
    const clock = { now: 1_000_000 };
    const setup = offerOn(clock);
    const pairing = setup.pairing;
    pairing.open('pc');
    const guest = cardOf('travel-laptop');
    const { nonce } = pairing.start({ v: 1 }).body as { nonce: string };
    const answer = pairing.finish(finishBody(setup.code(), nonce, guest));
    expect(answer.status).toBe(200);
    const body = answer.body as { device: DeviceCard; proof: string };
    expect(body.proof).toBe(pairProof(pairKey(setup.code(), nonce), `${canonicalCard(setup.self)}|${guest.publicKey}`));
    expect(setup.trust.trusted(guest.deviceId)?.name).toBe('travel-laptop');
    expect(pairing.offer()).toBeNull();
    expect(pairing.start({ v: 1 }).status).toBe(403);
    expect(pairing.finish(finishBody(setup.code(), nonce, guest)).status).toBe(403);
  });

  test('a wrong code fails, and five wrong tries end the offer', async () => {
    const clock = { now: 1_000_000 };
    const setup = offerOn(clock);
    const pairing = setup.pairing;
    pairing.open('pc');
    const guest = cardOf('travel-laptop');
    for (let index = 0; index < wrongTryLimit; index++) {
      expect(pairing.offer()).not.toBeNull();
      const { nonce } = pairing.start({ v: 1 }).body as { nonce: string };
      expect(pairing.finish(finishBody(setup.code(), nonce, guest, true)).status).toBe(403);
    }
    expect(pairing.offer()).toBeNull();
    expect(pairing.start({ v: 1 }).status).toBe(403);
    expect(setup.trust.get(guest.deviceId)).toBeNull();
  });

  test('an old offer and a used start fail', async () => {
    const clock = { now: 1_000_000 };
    const setup = offerOn(clock);
    const pairing = setup.pairing;
    pairing.open('pc');
    const guest = cardOf('travel-laptop');
    const { nonce } = pairing.start({ v: 1 }).body as { nonce: string };
    expect(pairing.finish({ ...finishBody(setup.code(), nonce, guest), nonce: Buffer.alloc(32, 7).toString('base64') }).status).toBe(403);
    expect(pairing.finish(finishBody(setup.code(), nonce, guest, true)).status).toBe(403);
    expect(pairing.finish(finishBody(setup.code(), nonce, guest)).status).toBe(403);
    const second = (pairing.start({ v: 1 }).body as { nonce: string }).nonce;
    clock.now += offerMs + 1;
    expect(pairing.finish(finishBody(setup.code(), second, guest)).status).toBe(403);
    expect(pairing.offer()).toBeNull();
    expect(setup.trust.get(guest.deviceId)).toBeNull();
  });

  test('an offer for a phone refuses a PC', async () => {
    const setup = offerOn({ now: 1_000_000 });
    const pairing = setup.pairing;
    pairing.open('phone');
    const { nonce } = pairing.start({ v: 1 }).body as { nonce: string };
    expect(pairing.finish(finishBody(setup.code(), nonce, cardOf('travel-laptop'))).status).toBe(409);
  });

  test('a pairing with the Device ID of a known Device does not replace its key, its address, or its shares', () => {
    const setup = offerOn({ now: 1_000_000 });
    const known = { ...cardOf('desk-two'), origin: 'https://desk-two.demo-net.ts.net:47811' };
    setup.trust.pair(known, 1);
    setup.trust.setShares(known.deviceId, { terminal: true });
    setup.pairing.open('pc');
    const stranger = { ...cardOf('travel-laptop'), deviceId: known.deviceId, name: known.name, origin: 'https://travel-laptop.demo-net.ts.net:47811' };
    const { nonce } = setup.pairing.start({ v: 1 }).body as { nonce: string };
    expect.soft(setup.pairing.finish(finishBody(setup.code(), nonce, stranger)).status).toBe(409);
    expect(setup.trust.get(known.deviceId)?.publicKey).toBe(known.publicKey);
    expect(setup.trust.get(known.deviceId)?.origin).toBe(known.origin);
  });

  test('a removed Device pairs again with a new key as a new Device with the default shares, but a trusted or pending one keeps its key', () => {
    const trust = openTrustStore(store('trust-removed').db);
    const phone = cardOf('pocket-phone', 'phone');
    trust.pair(phone, 1);
    trust.setShares(phone.deviceId, { devices: true, terminal: true });
    trust.seen(phone.deviceId, 2, { address: '100.64.0.2', version: '1.0.0' });
    trust.setState(phone.deviceId, 'removed');
    const renewed = { ...cardOf('pocket-phone-new', 'phone'), deviceId: phone.deviceId, name: 'pocket-phone' };
    const paired = trust.pair(renewed, 3);
    expect(paired).toMatchObject({ publicKey: renewed.publicKey, state: 'trusted', shares: null, address: null, version: null, lastSeen: null, addedAt: 3 });
    expect(sharesFor('phone', {}, paired?.shares ?? null).devices).toBe(false);
    const desk = cardOf('desk-two');
    trust.pair(desk, 4);
    expect(trust.pair({ ...cardOf('spare-pc'), deviceId: desk.deviceId }, 5)).toBeNull();
    expect(trust.get(desk.deviceId)).toMatchObject({ publicKey: desk.publicKey, name: 'desk-two', state: 'trusted' });
    const learned = cardOf('travel-laptop');
    trust.learn(learned, desk.deviceId, 6);
    expect(trust.pair({ ...cardOf('spare-pc-two'), deviceId: learned.deviceId }, 7)).toBeNull();
    expect(trust.get(learned.deviceId)).toMatchObject({ publicKey: learned.publicKey, state: 'pending' });
  });

  test('the first start shares the looks that the user picked on this PC, and not a look that a Device told by itself', () => {
    const { db } = store('old-looks');
    const trust = openTrustStore(db);
    const laptop = cardOf('travel-laptop');
    const office = cardOf('office-pc');
    const phone = { ...cardOf('pocket-phone', 'phone'), icon: 'phone' };
    const spare = { ...cardOf('spare-phone', 'phone'), icon: 'phone' };
    for (const card of [laptop, office, phone, spare]) trust.pair(card, 1);
    for (const card of [laptop, office]) trust.seen(card.deviceId, 2, { look: { name: card.name, icon: 'laptop', color: '#5b8def' } });
    for (const card of [laptop, phone]) db.prepare("UPDATE devices SET icon = 'rocket' WHERE device_id = ?").run(card.deviceId);
    let settings: Settings = defaultSettings;
    const source = { current: () => settings, change: (values: Partial<Settings>) => ((settings = { ...settings, ...values }), true) };
    shareLooks(trust, source);
    const shared = { [laptop.deviceId]: { name: 'travel-laptop', icon: 'rocket', color: '#5b8def' }, [phone.deviceId]: { name: 'pocket-phone', icon: 'rocket', color: null } };
    expect(settings.deviceLooks).toEqual(shared);
    settings = { ...settings, deviceLooks: { ...shared, [phone.deviceId]: { name: 'pocket-phone', icon: 'moon', color: null } } };
    shareLooks(trust, source);
    expect(settings.deviceLooks[phone.deviceId]?.icon).toBe('moon');
  });

  test('the code reads Crockford letters and refuses other text', () => {
    expect(pairingCode('abcd-efgh-jkmn')).toBe('ABCDEFGHJKMN');
    expect(pairingCode('O1lI-0000-0000')).toBe('0111' + '00000000');
    expect(pairingCode('ABCD-EFGH-JKM')).toBeNull();
    expect(pairingCode('ABCD-EFGH-JKMU')).toBeNull();
    expect(makeCode()).toMatch(/^[0-9A-HJKMNP-TV-Z]{12}$/);
  });
});

describe('signed requests', () => {
  function pair() {
    const trust = openTrustStore(store('signed').db);
    const receiver = loadIdentity(path.join(tmp, 'receiver'), noProtect);
    const sender = loadIdentity(path.join(tmp, 'sender'), noProtect);
    const card: DeviceCard = { deviceId: sender.deviceId, name: 'travel-laptop', kind: 'pc', icon: 'laptop', publicKey: sender.publicKey, origin: 'https://travel-laptop.demo-net.ts.net:47811' };
    trust.pair(card, 1);
    const clock = { now: 5_000_000 };
    const signing = createSigner({ identity: sender, trust, now: () => clock.now });
    const checking = createSigner({ identity: receiver, trust, now: () => clock.now });
    const signed = (method: string, url: string, body = '', to = receiver.deviceId) => ({ method, url, headers: signing.headersFor(to, method, url, body) });
    return { trust, receiver, sender, card, clock, checking, signed };
  }

  test('a valid request passes one time', () => {
    const { checking, signed } = pair();
    const request = signed('POST', '/device/ticket', '{"a":1}');
    expect(checking.verifySigned(request, '{"a":1}').ok).toBe(true);
    expect(checking.verifySigned(request, '{"a":1}')).toMatchObject({ ok: false, status: 403 });
  });

  test('a wrong key, an old time, another receiver, a changed body, a changed path, and no headers fail', () => {
    const { checking, signed, trust, card, clock, receiver } = pair();
    const stranger = loadIdentity(path.join(tmp, 'stranger'), noProtect);
    const forged = createSigner({ identity: { ...stranger, deviceId: card.deviceId }, trust, now: () => clock.now });
    expect(checking.verifySigned({ method: 'GET', url: '/device/alerts', headers: forged.headersFor(receiver.deviceId, 'GET', '/device/alerts') }).ok).toBe(false);
    const old = signed('GET', '/device/alerts');
    clock.now += maxSkewMs + 1;
    expect(checking.verifySigned(old)).toMatchObject({ ok: false, status: 401 });
    expect(checking.verifySigned(signed('GET', '/device/alerts', '', '00000000-0000-4000-8000-000000000000'))).toMatchObject({ ok: false, status: 403 });
    expect(checking.verifySigned(signed('POST', '/device/ticket', '{"a":1}'), '{"a":2}')).toMatchObject({ ok: false, status: 403 });
    expect(checking.verifySigned({ ...signed('GET', '/device/alerts'), url: '/device/alerts?cursor=1' })).toMatchObject({ ok: false, status: 403 });
    expect(checking.verifySigned({ method: 'GET', url: '/device/alerts', headers: {} })).toMatchObject({ ok: false, status: 401 });
  });

  test('a request to a Device with another clock goes out a second time with the time of that Device, and only a time that this Device signed counts', async () => {
    const { trust, receiver, sender } = pair();
    trust.pair({ deviceId: receiver.deviceId, name: 'desk-pc', kind: 'pc', icon: 'desktop', publicKey: receiver.publicKey, origin: 'http://127.0.0.1:1' }, 1);
    const clock = { sender: 1_000_007_200_000, receiver: 1_000_000_000_000 };
    const checking = createSigner({ identity: receiver, trust, now: () => clock.receiver });
    let sent = 0;
    let forged = false;
    const signing = createSigner({
      identity: sender,
      trust,
      now: () => clock.sender,
      fetch: async (url, init) => {
        sent++;
        const verified = checking.verifySigned({ method: init?.method ?? '', url: new URL(String(url)).pathname, headers: init?.headers as Record<string, string> }, String(init?.body));
        return verified.ok ? new Response('{}') : new Response('{}', { status: verified.status, headers: { ...verified.headers, ...(forged ? { [signedHeaders.time]: '1' } : {}) } });
      },
    });
    const ask = async () => {
      sent = 0;
      const answer = await signing.signedFetch({ deviceId: receiver.deviceId, origin: 'http://127.0.0.1:1' }, 'POST', '/device/ticket', { a: 1 });
      return [answer.status, sent, signing.clockOf(receiver.deviceId)];
    };
    expect(await ask()).toEqual([200, 2, -7_200_000]);
    expect(await ask()).toEqual([200, 1, -7_200_000]);
    clock.sender = clock.receiver;
    expect(await ask()).toEqual([200, 2, undefined]);
    clock.sender += 300_000;
    forged = true;
    expect(await ask()).toEqual([401, 1, null]);
  });

  test('a pending or removed device fails', () => {
    const { checking, signed, trust, card } = pair();
    trust.setState(card.deviceId, 'pending');
    expect(checking.verifySigned(signed('GET', '/device/alerts'))).toMatchObject({ ok: false, status: 403 });
    trust.setState(card.deviceId, 'removed');
    expect(checking.verifySigned(signed('GET', '/device/alerts'))).toMatchObject({ ok: false, status: 403 });
    trust.setState(card.deviceId, 'trusted');
    expect(checking.verifySigned(signed('GET', '/device/alerts')).ok).toBe(true);
  });
});

describe('device listener', () => {
  test('two PCs pair over 127.0.0.1, and then a signed request passes', async () => {
    const desk = await device('desk-pc');
    const laptop = await device('travel-laptop');
    expect(desk.link().state).toBe('on');
    desk.routes.add({ path: '/device/echo', methods: ['POST'], proof: 'signed', handle: (_req, res, context) => void res.writeHead(200).end(`${context.device?.name}:${context.body.toString()}`) });
    const offer = desk.pairing.open('pc');
    const joined = await joinOffer({ origin: desk.origin() ?? '', code: offer.code.toLowerCase(), self: laptop.card(), trust: laptop.trust });
    expect(joined).toMatchObject({ ok: true });
    expect(desk.trust.trusted(laptop.identity().deviceId)?.name).toBe('travel-laptop');
    expect(laptop.trust.trusted(desk.identity().deviceId)?.origin).toBe(desk.origin());
    const answer = await laptop.signer().signedFetch(laptop.trust.trusted(desk.identity().deviceId) ?? { deviceId: '', origin: null }, 'POST', '/device/echo', { text: 'Fix the build' });
    expect([answer.status, await answer.text()]).toEqual([200, 'travel-laptop:{"text":"Fix the build"}']);
    const again = await joinOffer({ origin: desk.origin() ?? '', code: offer.code, self: laptop.card(), trust: laptop.trust });
    expect(again).toMatchObject({ ok: false });
  });

  test('with the device link off, a new UI client starts no Tailscale call, and the Devices page still reads the state', async () => {
    let calls = 0;
    const tailscale = { ...fakeTailscale(), status: () => (calls++, fakeTailscale().status()) };
    const settings: Settings = { ...defaultSettings, devicePort: 0, devices: { ...defaultSettings.devices, enabled: false, name: 'desk-pc' } };
    const desk = openDevices({ dataDir: path.join(tmp, 'desk-pc'), db: store('desk-pc').db, settings: { current: () => settings, subscribe: () => () => {} }, tailscale, hostName: 'desk-pc', log: () => {}, protect: noProtect });
    opened.push(desk);
    const messages = createDeviceMessages({ devices: desk, settings: { current: () => settings, change: () => true } });
    await messages.refresh();
    expect(calls).toBe(0);
    await messages.handle({ type: 'devices-refresh' }, () => {}, { enginePort: 1 });
    expect(calls).toBe(1);
  });

  test('a ticket ask to a PC that removed this PC gets one plain text, not the text of the other PC', async () => {
    const desk = await device('desk-pc');
    const laptop = await device('travel-laptop');
    const offer = desk.pairing.open('pc');
    expect(await joinOffer({ origin: desk.origin() ?? '', code: offer.code, self: laptop.card(), trust: laptop.trust })).toMatchObject({ ok: true });
    desk.trust.setState(laptop.identity().deviceId, 'removed');
    const settings: DeviceSettings = { current: () => ({ ...defaultSettings, devices: { ...defaultSettings.devices, enabled: true } }), change: () => true };
    const answers: ServerMessage[] = [];
    await createDeviceMessages({ devices: laptop, settings }).handle({ type: 'device-ticket', id: 1, device: desk.identity().deviceId, view: 'window' }, (message) => answers.push(message), { enginePort: 1 });
    expect(answers).toEqual([{ type: 'device-ticket-result', id: 1, url: null, error: 'desk-pc does not trust this PC now. Pair the two again.' }]);
  });

  test('a new name of this Device reaches the open Devices pages at once', async () => {
    let settings: Settings = { ...defaultSettings, devicePort: 0, devices: { ...defaultSettings.devices, enabled: false, name: 'desk-pc' } };
    const desk = openDevices({ dataDir: path.join(tmp, 'desk-pc'), db: store('desk-pc').db, settings: { current: () => settings, subscribe: () => () => {} }, tailscale: fakeTailscale(), hostName: 'desk-pc', log: () => {}, protect: noProtect });
    opened.push(desk);
    const messages = createDeviceMessages({ devices: desk, settings: { current: () => settings, change: (values) => ((settings = { ...settings, ...values }), true) } });
    const names: string[] = [];
    messages.subscribe(() => names.push(messages.view().self.name));
    await messages.handle({ type: 'device-update', id: 1, deviceId: 'self', name: 'desk-pc-two' }, () => {}, { enginePort: 1 });
    expect(names).toEqual(['desk-pc-two']);
  });

  test('a look that you give to a Device goes into the looks of all PCs, and a look from another PC shows for that Device and for this PC', async () => {
    let settings: Settings = { ...defaultSettings, devicePort: 0, devices: { ...defaultSettings.devices, enabled: true, name: 'desk-pc' } };
    const listeners = new Set<() => void>();
    const source = {
      current: () => settings,
      subscribe: (listener: () => void) => (listeners.add(listener), () => listeners.delete(listener)),
      change: (values: Partial<Settings>) => {
        settings = { ...settings, ...values };
        for (const listener of listeners) listener();
        return true;
      },
    };
    const desk = openDevices({ dataDir: path.join(tmp, 'desk-pc'), db: store('desk-pc').db, settings: source, tailscale: fakeTailscale(), hostName: 'desk-pc', log: () => {}, protect: noProtect });
    opened.push(desk);
    const phone = cardOf('pocket-phone', 'phone');
    desk.trust.pair(phone, 1);
    const own = desk.identity().deviceId;
    const messages = createDeviceMessages({ devices: desk, settings: source });
    await messages.handle({ type: 'device-update', id: 1, deviceId: phone.deviceId, icon: 'rocket' }, () => {}, { enginePort: 1 });
    await messages.handle({ type: 'device-update', id: 2, deviceId: 'self', icon: 'tower' }, () => {}, { enginePort: 1 });
    expect(settings.deviceLooks).toEqual({ [phone.deviceId]: { name: 'pocket-phone', icon: 'rocket', color: null }, [own]: { name: 'desk-pc', icon: 'tower', color: null } });
    const seen: string[] = [];
    messages.subscribe(() => seen.push(`${messages.view().self.icon} ${messages.view().devices[0]?.icon ?? ''}`));
    source.change({ deviceLooks: { [phone.deviceId]: { name: 'pocket-phone', icon: 'moon', color: '#3fb68b' }, [own]: { name: 'desk-pc-two', icon: 'server', color: '#d9655b' } } });
    expect(seen.at(-1)).toBe('server moon');
    expect(messages.view().self).toMatchObject({ name: 'desk-pc-two', color: '#d9655b' });
    expect(messages.view().devices[0]).toMatchObject({ color: '#3fb68b' });
    expect(desk.card()).toMatchObject({ name: 'desk-pc-two', icon: 'server' });
  });

  test('before the device link is on, the Devices page shows the name of the PC', () => {
    const settings: Settings = { ...defaultSettings, devicePort: 0 };
    const desk = openDevices({ dataDir: path.join(tmp, 'desk-pc'), db: store('desk-pc').db, settings: { current: () => settings, subscribe: () => () => {} }, tailscale: fakeTailscale(), hostName: 'desk-pc', log: () => {}, protect: noProtect });
    opened.push(desk);
    expect(createDeviceMessages({ devices: desk, settings: { current: () => settings, change: () => true } }).view().self).toMatchObject({ deviceId: '', name: 'desk-pc' });
  });

  test('a phone that asks for a remote window shows as online and seen on the Devices page', async () => {
    const desk = await device('desk-pc');
    const phone = cardOf('pocket-phone', 'phone');
    desk.trust.pair(phone, 1);
    const settings: DeviceSettings = { current: () => ({ ...defaultSettings, devices: { ...defaultSettings.devices, enabled: true } }), change: () => true };
    const messages = createDeviceMessages({ devices: desk, settings });
    const row = () => messages.view().devices.find((item) => item.deviceId === phone.deviceId);
    expect([row()?.online, row()?.lastSeen]).toEqual([false, null]);
    const signer = createSigner({ identity: loadIdentity(path.join(tmp, 'pocket-phone-key'), noProtect), trust: { trusted: () => null } });
    const answer = await signer.signedFetch({ deviceId: desk.identity().deviceId, origin: desk.origin() }, 'POST', '/device/ticket', { window: 'main', hostOrigin: null });
    expect(answer.status).toBe(200);
    expect([row()?.online, typeof row()?.lastSeen]).toEqual([true, 'number']);
  });

  test('a join to a PC with no open offer names the button that makes a code', async () => {
    const desk = await device('desk-pc');
    const laptop = await device('travel-laptop');
    expect(await joinOffer({ origin: desk.origin() ?? '', code: 'AAAAAAAAAAAA', self: laptop.card(), trust: laptop.trust })).toEqual({ ok: false, error: 'That PC has no pairing code now. Click "Code for a PC" there first.' });
  });

  test('a client that resets its connection after a refused upgrade does not stop the engine server', async () => {
    const desk = await device('desk-pc');
    const port = desk.port() ?? 0;
    const uncaught: unknown[] = [];
    const keep = (error: unknown): void => void uncaught.push(error);
    process.on('uncaughtException', keep);
    try {
      const client = net.connect(port, '127.0.0.1');
      client.on('error', () => {});
      await new Promise<void>((resolve) => client.once('connect', resolve));
      client.write(`GET /no-such-path HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`);
      const status = await new Promise<string>((resolve) => client.once('data', (data) => resolve(String(data).split('\r\n')[0] ?? '')));
      client.resetAndDestroy();
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(status).toMatch(/^HTTP\/1\.1 4\d\d /);
    } finally {
      process.off('uncaughtException', keep);
    }
    expect(uncaught).toEqual([]);
  });

  test('a wrong code joins nothing', async () => {
    const desk = await device('desk-pc');
    const laptop = await device('travel-laptop');
    const offer = desk.pairing.open('pc');
    const wrong = offer.code.startsWith('A') ? 'BBBBBBBBBBBB' : 'AAAAAAAAAAAA';
    expect(await joinOffer({ origin: desk.origin() ?? '', code: wrong, self: laptop.card(), trust: laptop.trust })).toMatchObject({ ok: false, error: 'The pairing code is wrong.' });
    expect(laptop.trust.list()).toEqual([]);
    expect(desk.trust.list()).toEqual([]);
  });

  test('the listener refuses a wrong host, a foreign origin, a path with no proof, a large body, and too many pairing calls', async () => {
    const desk = await device('desk-pc');
    const port = desk.port() ?? 0;
    desk.routes.add({ path: '/device/secret', methods: ['GET'], proof: 'signed', handle: (_req, res) => void res.writeHead(200).end('secret') });
    desk.routes.addUpgrade({ path: '/device/link', proof: 'signed', upgrade: (_req, socket) => socket.destroy() });
    expect((await request(port, 'GET', '/device/hello')).status).toBe(200);
    expect((await request(port, 'GET', '/device/hello', { host: 'evil.example:80' })).status).toBe(403);
    expect((await request(port, 'GET', '/device/hello', { host: `desk-pc.demo-net.ts.net:${port}` })).status).toBe(403);
    expect((await request(port, 'GET', '/device/hello', { headers: { 'tailscale-user-login': 'someone@example.com' } })).status).toBe(403);
    expect((await request(port, 'GET', '/device/secret')).status).toBe(401);
    expect((await request(port, 'GET', '/device/unknown')).status).toBe(404);
    expect((await request(port, 'POST', '/device/pair/start', { origin: 'https://evil.example', body: '{"v":1}' })).status).toBe(403);
    expect((await request(port, 'POST', '/device/pair/start', { body: 'x'.repeat(70 * 1024) })).status).toBe(413);
    expect(await upgrade(port, '/device/link', { host: `127.0.0.1:${port}` })).toBe('401');
    expect(await upgrade(port, '/device/link', { host: 'evil.example' })).toBe('403');
    expect(await upgrade(port, '/device/link', { host: `127.0.0.1:${port}`, origin: 'https://evil.example' })).toBe('403');
    const statuses: number[] = [];
    for (let index = 0; index < 31; index++) statuses.push((await request(port, 'POST', '/device/pair/start', { body: '{"v":1}' })).status);
    expect(statuses.at(-1)).toBe(429);
  });
});

describe('access rules', () => {
  const repo = path.join(import.meta.dirname, '..', '..', '..');

  test('each route of the engine server has a row in the route table of a remote window', () => {
    const source = fs.readFileSync(path.join(repo, 'server', 'src', 'app.ts'), 'utf8');
    const routes = [...source.matchAll(/req\.url(?:\?\.startsWith\(|\s*===\s*)'(\/[a-z-]+)/g)].map((match) => match[1] ?? '');
    expect(routes.length).toBeGreaterThan(8);
    for (const route of routes) expect(Object.hasOwn(remoteRoutes, route), route).toBe(true);
    expect(routeAccess('/assets/index.js')).toBe('window');
    expect(routeAccess('/token')).toBe('never');
    expect(routeAccess('/git-helper')).toBe('never');
  });

  test('each built-in Extension has a row in the Extension table', () => {
    const folders = fs.readdirSync(path.join(repo, 'extensions'), { withFileTypes: true }).filter((entry) => entry.isDirectory());
    expect(folders.length).toBeGreaterThan(10);
    for (const folder of folders) expect(Object.hasOwn(extensionAccess, folder.name), folder.name).toBe(true);
  });

  test('a session on behalf of a Device gets only the shares that both Devices have, and the named Device must be trusted', () => {
    const db = store('behalf').db;
    const trust = openTrustStore(db);
    const laptop = cardOf('travel-laptop');
    const phone = cardOf('pocket-phone', 'phone');
    trust.pair(laptop, 1);
    trust.pair(phone, 1);
    trust.setShares(laptop.deviceId, { terminal: false });
    const sessions = openRemoteSessions({ db, trust, settings: () => defaultSettings.devices, on: () => true, publicHost: () => null });
    const answer = sessions.ticket(trust.trusted(laptop.deviceId) ?? (null as never), { window: 'window', hostOrigin: null, onBehalfOf: phone.deviceId });
    expect(answer.status).toBe(200);
    const { ticket } = answer.body as { ticket: string };
    let cookie = '';
    sessions.enter({ url: `/device/enter?ticket=${ticket}&next=/`, headers: { host: '127.0.0.1:1' } } as http.IncomingMessage, { writeHead: (_status: number, headers: Record<string, string>) => ((cookie = headers['Set-Cookie']?.split(';')[0] ?? ''), { end: () => {} }) } as unknown as http.ServerResponse);
    const session = sessions.find({ headers: { cookie } } as http.IncomingMessage);
    expect(session?.deviceId).toBe(phone.deviceId);
    expect(session?.shares().terminal).toBe(false);
    expect(session?.shares().devices).toBe(false);
    trust.setShares(laptop.deviceId, { sessions: false });
    expect(sessions.find({ headers: { cookie } } as http.IncomingMessage)).toBeNull();
    trust.setShares(laptop.deviceId, null);
    trust.setState(phone.deviceId, 'pending');
    expect(sessions.ticket(trust.trusted(laptop.deviceId) ?? (null as never), { window: 'window', hostOrigin: null, onBehalfOf: phone.deviceId }).status).toBe(403);
    expect(sessions.ticket(trust.trusted(laptop.deviceId) ?? (null as never), { window: 'window', hostOrigin: 'https://evil.example', onBehalfOf: undefined }).status).toBe(403);
  });

  const remoteWith = (desk: Devices, shares: Partial<Record<string, boolean>>, via: string | null = null): RemoteSocket => ({ windowId: 'remote:x:window', via, view: () => ({ device: desk.summary(), viewer: 'x', via, shares: sharesFor('pc', {}, shares) }), shares: () => sharesFor('pc', {}, shares), homeName: () => 'desk-pc', track: () => () => {} });

  test('a remote window approves a Device only when it has every share', async () => {
    const desk = await device('desk-pc');
    const settings: DeviceSettings = { current: () => ({ ...defaultSettings, devices: { ...defaultSettings.devices, enabled: true } }), change: () => true };
    const messages = createDeviceMessages({ devices: desk, settings });
    const newcomer = cardOf('pocket-phone', 'phone');
    desk.trust.learn(newcomer, '00000000-0000-4000-8000-000000000000', 1);
    const answers: ServerMessage[] = [];
    await messages.handle({ type: 'device-approve', id: 1, deviceId: newcomer.deviceId }, (message) => answers.push(message), { remote: remoteWith(desk, { terminal: false }), enginePort: 1 });
    expect(answers.at(-1)).toEqual({ type: 'device-result', id: 1, error: 'Approve it on desk-pc itself.' });
    expect(desk.trust.get(newcomer.deviceId)?.state).toBe('pending');
    await messages.handle({ type: 'device-approve', id: 2, deviceId: newcomer.deviceId }, (message) => answers.push(message), { remote: remoteWith(desk, {}), enginePort: 1 });
    expect(answers.at(-1)).toEqual({ type: 'device-result', id: 2, error: null });
    expect(desk.trust.get(newcomer.deviceId)?.state).toBe('trusted');
  });

  test('a remote window that a PC opened on behalf of a Device cannot open a remote window of one more PC', async () => {
    const desk = await device('desk-pc');
    const settings: DeviceSettings = { current: () => ({ ...defaultSettings, devices: { ...defaultSettings.devices, enabled: true } }), change: () => true };
    const messages = createDeviceMessages({ devices: desk, settings });
    const laptop = cardOf('travel-laptop');
    desk.trust.pair(laptop, 1);
    const answers: ServerMessage[] = [];
    const behalf = remoteWith(desk, {}, cardOf('spare-pc').deviceId);
    await messages.handle({ type: 'device-ticket', id: 1, device: laptop.deviceId, view: 'window' }, (message) => answers.push(message), { remote: behalf, enginePort: 1 });
    expect(answers.at(-1)).toEqual({ type: 'device-ticket-result', id: 1, url: null, error: oneHopText });
    await messages.handle({ type: 'open-remote', device: laptop.deviceId, view: 'window' }, (message) => answers.push(message), { remote: behalf, enginePort: 1 });
    expect(answers.at(-1)).toEqual({ type: 'remote-refused', kind: 'open-remote', share: 'never', text: oneHopText });
    await messages.handle({ type: 'device-ticket', id: 2, device: laptop.deviceId, view: 'window' }, (message) => answers.push(message), { remote: remoteWith(desk, {}), enginePort: 1 });
    expect(answers.at(-1)).toMatchObject({ type: 'device-ticket-result', id: 2, url: null });
    expect(answers.at(-1)).not.toMatchObject({ error: oneHopText });
  });

  test('enter keeps the session of a cookie with the same Device, via, and frame address, and a share change closes its sockets', () => {
    const db = store('enter').db;
    const trust = openTrustStore(db);
    const laptop = cardOf('travel-laptop');
    trust.pair(laptop, 1);
    const sessions = openRemoteSessions({ db, trust, settings: () => defaultSettings.devices, on: () => true, publicHost: () => null });
    const asker = trust.trusted(laptop.deviceId) ?? (null as never);
    const enter = (hostOrigin: string | null, cookie = ''): string | null => {
      const { ticket } = sessions.ticket(asker, { window: 'window', hostOrigin }).body as { ticket: string };
      let set: string | null = null;
      sessions.enter({ url: `/device/enter?ticket=${ticket}&next=/`, headers: { host: '127.0.0.1:1', cookie } } as http.IncomingMessage, { writeHead: (_status: number, headers: Record<string, string>) => ((set = headers['Set-Cookie']?.split(';')[0] ?? null), { end: () => {} }) } as unknown as http.ServerResponse);
      return set;
    };
    const first = enter(null) ?? '';
    expect(first).toMatch(/^harness_remote=/);
    expect(enter(null, first)).toBeNull();
    const framed = enter('http://127.0.0.1:47999', first) ?? '';
    expect(framed).toMatch(/^harness_remote=/);
    expect(framed).not.toBe(first);
    const session = sessions.find({ headers: { cookie: first } } as http.IncomingMessage);
    expect(session?.deviceId).toBe(laptop.deviceId);
    const closed: number[] = [];
    sessions.track(session ?? (null as never), { close: (code) => closed.push(code ?? 0) });
    sessions.check();
    expect(closed).toEqual([]);
    trust.setShares(laptop.deviceId, { git: false });
    sessions.check();
    expect(closed).toEqual([4409]);
    sessions.track(sessions.find({ headers: { cookie: framed } } as http.IncomingMessage) ?? (null as never), { close: (code) => closed.push(code ?? 0) });
    trust.setShares(laptop.deviceId, { git: false, sessions: false });
    sessions.check();
    expect(closed).toEqual([4409, 4403]);
    expect(sessions.find({ headers: { cookie: first } } as http.IncomingMessage)).toBeNull();
    trust.setShares(laptop.deviceId, { sessions: true });
    sessions.track(session ?? (null as never), { close: (code) => closed.push(code ?? 0) });
    sessions.refresh();
    sessions.refresh();
    expect(closed).toEqual([4409, 4403, 4409]);
  });

  test('a key file that exists but cannot be read stays, and gives an error', () => {
    const folder = path.join(tmp, 'broken-key');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'device-key'), 'not a key');
    expect(() => loadIdentity(folder, noProtect)).toThrow(keyUnreadable);
    expect(fs.readFileSync(path.join(folder, 'device-key'), 'utf8')).toBe('not a key');
  });
});

describe('the serve entry of the device link', () => {
  const tailnet = JSON.stringify({ BackendState: 'Running', CertDomains: ['127.0.0.1'], Self: { HostName: 'desk-pc', DNSName: '127.0.0.1.', OS: 'windows', Online: true, UserID: 1 }, User: { '1': { LoginName: 'owner@example.com' } } });
  const entry = (port: number, handlers: Record<string, unknown> = { '/': { Proxy: `http://127.0.0.1:${port}` } }): object => ({ TCP: { '47811': { HTTPS: true } }, Web: { '127.0.0.1:47811': { Handlers: handlers } } });

  function runner(initial: object) {
    let config = initial;
    const calls: string[] = [];
    const run: TailscaleRun = async (args) => {
      const call = args.join(' ');
      calls.push(call);
      if (call === 'status --json') return { code: 0, stdout: tailnet, stderr: '', missing: false };
      if (call === 'serve status --json') return { code: 0, stdout: JSON.stringify(config), stderr: '', missing: false };
      if (args[1] === '--bg') config = entry(Number(new URL(args.at(-1) ?? '').port));
      if (args.at(-1) === 'off') config = {};
      return { code: 0, stdout: '', stderr: '', missing: false };
    };
    return { run, calls, config: () => config, set: (next: object) => (config = next) };
  }

  function linked(name: string, enabled: boolean, run: TailscaleRun, devicePort = 0) {
    const settings: Settings = { ...defaultSettings, devicePort, devices: { ...defaultSettings.devices, enabled, name } };
    const logged: string[] = [];
    const devices = openDevices({ dataDir: path.join(tmp, name), db: store(name).db, settings: { current: () => settings, subscribe: () => () => {} }, tailscale: createTailscale(run), hostName: name, log: (event) => logged.push(event), protect: noProtect });
    opened.push(devices);
    return { devices, logged };
  }

  test('a start with the link off removes a stale serve entry of its device port, and no other serve entry', async () => {
    const stale = runner(entry(47810));
    const { devices, logged } = linked('desk-pc', false, stale.run, 47810);
    await devices.setEnabled(false);
    expect(stale.calls).toEqual(['serve status --json', 'serve --https=47811 off']);
    expect(stale.config()).toEqual({});
    expect(logged).toContain('device-stale-serve-removed');
    const others = [
      entry(47999),
      entry(47810, { '/': { Proxy: 'http://127.0.0.1:47810' }, '/notes': { Proxy: 'http://127.0.0.1:9000' } }),
      entry(47810, { '/': { Path: 'C:\\work\\demo' } }),
      { TCP: { '443': { HTTPS: true } }, Web: { '127.0.0.1:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:47810' } } } } },
      { TCP: { '47811': { HTTPS: true, TCPForward: '127.0.0.1:47810' } } },
    ];
    for (const [index, other] of others.entries()) {
      const kept = runner(other);
      const { devices: next } = linked(`spare-pc-${index}`, false, kept.run, 47810);
      await next.setEnabled(false);
      expect(kept.calls).toEqual(['serve status --json']);
      expect(kept.config()).toEqual(other);
    }
  });

  test('a link off and a close remove the serve entry of the link, but not an entry that another program took', async () => {
    const off = runner({});
    const { devices } = linked('desk-pc', true, off.run);
    await devices.setEnabled(true);
    expect(off.config()).toEqual(entry(devices.port() ?? 0));
    await devices.setEnabled(false);
    expect(off.calls.at(-1)).toBe('serve --https=47811 off');
    expect(off.config()).toEqual({});

    const closed = runner({});
    const { devices: quitting } = linked('travel-laptop', true, closed.run);
    await quitting.setEnabled(true);
    expect(closed.config()).toEqual(entry(quitting.port() ?? 0));
    await quitting.close();
    expect(closed.config()).toEqual({});

    const taken = runner({});
    const { devices: other } = linked('spare-pc', true, taken.run);
    await other.setEnabled(true);
    taken.set(entry(47999));
    await other.setEnabled(false);
    expect(taken.calls.at(-1)).toBe('serve status --json');
    expect(taken.config()).toEqual(entry(47999));
  });
});

test('the share Agents has its own column, so an older build still reads the other shares and never falls back to all of them', async () => {
  const desk = await device('desk-pc');
  const card = cardOf('travel-laptop');
  desk.trust.pair(card, Date.now());
  desk.trust.setShares(card.deviceId, { control: false, agents: false });
  expect(desk.trust.get(card.deviceId)?.shares).toEqual({ control: false, agents: false });
  const { DatabaseSync } = await import('node:sqlite');
  const raw = new DatabaseSync(path.join(tmp, 'desk-pc', 'side-store.db'), { readOnly: true });
  expect(raw.prepare('SELECT shares, share_agents FROM devices').get()).toEqual({ shares: '{"control":false}', share_agents: 0 });
  raw.close();
  desk.trust.setShares(card.deviceId, { agents: true });
  expect(desk.trust.get(card.deviceId)?.shares).toEqual({ agents: true });
  desk.trust.setShares(card.deviceId, null);
  expect(desk.trust.get(card.deviceId)?.shares).toBeNull();
});

test('the read of an answer of another device stops at its limit, so a large body costs no memory', async () => {
  let pulls = 0;
  const endless = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulls += 1;
      controller.enqueue(new Uint8Array(1024 * 1024));
    },
  });
  expect(await limitedText(new Response(endless), 4096)).toBeNull();
  expect(pulls).toBeLessThan(4);
  expect(await limitedText(new Response('{"app":"harness"}'), 4096)).toBe('{"app":"harness"}');
  expect(await limitedText(new Response('x'.repeat(4097)), 4096)).toBeNull();
});
