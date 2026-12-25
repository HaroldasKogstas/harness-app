import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { allSearchFilters, searchKinds, type SearchList, type SearchListRequest, type SearchResult } from '@harness/protocol/search';
import { defaultSettings, type Settings } from '@harness/protocol/settings';
import { migrations } from '../migrations.ts';
import { openSideStore, type SideStore } from '../side-store.ts';
import { openDevices, type Devices } from './devices.ts';
import { loadIdentity } from './identity.ts';
import { joinOffer } from './pairing.ts';
import { answerOf, DeviceSearchRequest, deviceSearchPath, listRequest, openDeviceSearch, readAnswer, wireRequest, type DeviceSearchLink } from './search.ts';
import { createSigner } from './signed.ts';
import { fakeTailscale } from './tailscale.ts';

let tmp: string;
let stores: SideStore[];
let opened: Devices[];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-device-search-'));
  stores = [];
  opened = [];
});

afterEach(async () => {
  for (const devices of opened) await devices.close();
  for (const store of stores) store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const session = (sessionId: string, name: string): SearchResult => ({
  sessionId,
  origin: 'harness',
  name,
  archived: false,
  unimportant: false,
  project: { name: 'demo-game', path: 'C:\\work\\demo' },
  lastActivity: 2_000,
  created: 1_000,
  length: 6,
  size: 4_096,
  hits: 2,
  snippets: [{ kind: 'prompt', text: 'Fix the build of the demo', marks: [[0, 13]], sidePath: false }],
  match: { score: 1, why: 'The term in the name.' },
});

const sessions = [session('11111111-2222-4333-8444-555555555555', 'Fix the build'), session('66666666-7777-4888-8999-aaaaaaaaaaaa', 'Draw the map')];

const fakeList = async (request: SearchListRequest): Promise<SearchList> => {
  const found = sessions.filter((item) => (item.name ?? '').toLowerCase().includes(request.query.main.toLowerCase()));
  return { results: found, total: found.length, weak: 0, near: 0, top: 0.7, resultProjects: 1, part: request.part, projects: [] };
};

const request = (main: string): SearchListRequest => ({ query: { main, name: '', scope: [...searchKinds], typos: true }, filters: allSearchFilters, sort: 'match', reversed: false, part: 0 });

async function device(name: string, options: { search?: boolean } = {}): Promise<{ devices: Devices; settings: Settings; search: DeviceSearchLink | null }> {
  const settings: Settings = { ...defaultSettings, devicePort: 0, devices: { ...defaultSettings.devices, enabled: true, name } };
  const store = openSideStore(path.join(tmp, name), migrations);
  stores.push(store);
  const devices = openDevices({ dataDir: path.join(tmp, name), db: store.db, settings: { current: () => settings, subscribe: () => () => {} }, tailscale: fakeTailscale(), hostName: name, log: () => {}, protect: () => {} });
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
  const search = options.search === false ? null : openDeviceSearch({ routes: devices.routes, trust: devices.trust, signer: devices.signer, settings: () => settings.devices, on: () => devices.link().state === 'on', list: fakeList });
  return { devices, settings, search };
}

async function pair(home: Devices, asker: Devices): Promise<void> {
  const offer = home.pairing.open('pc');
  expect(await joinOffer({ origin: home.origin() ?? '', code: offer.code, self: asker.card(), trust: asker.trust })).toMatchObject({ ok: true });
}

describe('the wire form', () => {
  test('a request goes and comes back the same, and the home side ignores a field or a kind that it does not know', () => {
    const asked: SearchListRequest = { ...request('fix build'), sort: 'activity', reversed: true, part: 2, query: { main: 'fix build', name: 'demo', scope: ['prompt', 'reply'], typos: false } };
    expect(listRequest(DeviceSearchRequest.parse(wireRequest(asked)))).toEqual(asked);
    const newer = { ...wireRequest(asked), v: 2, color: 'blue', scope: ['prompt', 'pictures'], sort: 'stars', filters: { origins: ['cli', 'phone'], later: true } };
    const read = listRequest(DeviceSearchRequest.parse(newer));
    expect(read.query.scope).toEqual(['prompt']);
    expect(read.sort).toBe('match');
    expect(read.filters).toEqual({ ...allSearchFilters, origins: ['cli'] });
  });

  test('a query of more than 2,000 characters is a wrong form', () => {
    expect(DeviceSearchRequest.safeParse({ ...wireRequest(request('x'.repeat(2_000))) }).success).toBe(true);
    expect(DeviceSearchRequest.safeParse({ ...wireRequest(request('x'.repeat(2_001))) }).success).toBe(false);
  });

  test('an answer of a wrong form is dropped, and a bad snippet or mark is dropped alone', () => {
    expect(readAnswer({ v: 1, total: 1 })).toBeNull();
    expect(readAnswer({ v: 1, total: 1, results: [{ sessionId: '../../etc' }] })).toBeNull();
    expect(readAnswer({ v: 1, total: 51, results: Array.from({ length: 51 }, (_, index) => ({ sessionId: `s${index}` })) })).toBeNull();
    const read = readAnswer({ v: 1, total: 1, later: 'yes', results: [{ sessionId: 's1', origin: 'watch', snippets: [{ kind: 'pictures', text: 'a' }, { kind: 'reply', text: 'Fix the build', marks: [[0, 3], [2, 5], [4, 99], [8, 13]] }] }] });
    expect(read?.top).toBeNull();
    expect(read?.results[0]).toMatchObject({ sessionId: 's1', origin: 'cli', name: null, project: null, hits: 0, snippets: [{ kind: 'reply', marks: [[0, 3], [8, 13]], sidePath: false }] });
  });
});

describe('POST /device/search', () => {
  test('a paired PC finds a Session of the other PC, and with the share search off it does not', async () => {
    const desk = await device('desk-pc');
    const laptop = await device('travel-laptop');
    await pair(desk.devices, laptop.devices);
    const deskId = desk.devices.identity().deviceId;
    const found = await laptop.search?.ask(deskId, request('build'));
    expect(found).toMatchObject({ state: 'ok', list: { total: 1, top: 0.7, results: [{ sessionId: sessions[0]?.sessionId, name: 'Fix the build', project: { path: 'C:\\work\\demo' } }] } });
    desk.settings.devices = { ...desk.settings.devices, shares: { search: false } };
    expect(await laptop.search?.ask(deskId, request('build'))).toEqual({ state: 'refused' });
    desk.settings.devices = { ...desk.settings.devices, shares: {} };
    desk.devices.trust.setShares(laptop.devices.identity().deviceId, { sessions: false });
    expect(await laptop.search?.ask(deskId, request('build'))).toEqual({ state: 'refused' });
  });

  test('a snippet of the other PC keeps the place of its message, and a place of a wrong form is dropped alone', async () => {
    const place = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const placed: SearchResult = { ...session('77777777-8888-4999-8aaa-bbbbbbbbbbbb', 'Fix the lamp'), snippets: [{ kind: 'reply', text: 'The lamp is on', marks: [[4, 8]], sidePath: false, uuid: place }] };
    const list: SearchList = { results: [placed], total: 1, weak: 0, near: 0, resultProjects: 1, part: 0, projects: [] };
    expect(readAnswer(JSON.parse(JSON.stringify(answerOf(list))))?.results[0]?.snippets).toEqual(placed.snippets);
    const bad = readAnswer({ v: 1, total: 1, results: [{ sessionId: 's1', snippets: [{ kind: 'reply', text: 'The lamp', uuid: '../etc' }] }] });
    expect(bad?.results[0]?.snippets).toEqual([{ kind: 'reply', text: 'The lamp', marks: [], sidePath: false }]);
  });

  test('a body of a wrong form gets 400, a request with no signature 401, and a device that is not trusted 403', async () => {
    const desk = await device('desk-pc');
    const laptop = await device('travel-laptop');
    await pair(desk.devices, laptop.devices);
    const deskCard = laptop.devices.trust.trusted(desk.devices.identity().deviceId);
    if (deskCard === null) throw new Error('not paired');
    const wrong = await laptop.devices.signer().signedFetch(deskCard, 'POST', deviceSearchPath, { v: 1, main: 7 });
    expect([wrong.status, await wrong.json()]).toEqual([400, { error: 'The request has a wrong form.' }]);
    const plain = await fetch(new URL(deviceSearchPath, deskCard.origin ?? ''), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(wireRequest(request('build'))) });
    expect(plain.status).toBe(401);
    const stranger = createSigner({ identity: loadIdentity(path.join(tmp, 'stranger'), () => {}), trust: { trusted: () => null } });
    const unknown = await stranger.signedFetch(deskCard, 'POST', deviceSearchPath, wireRequest(request('build')));
    expect([unknown.status, await unknown.json()]).toEqual([403, { error: 'The device is not trusted.' }]);
  });

  test('a PC of an older build with no search route counts as one that does not answer', async () => {
    const desk = await device('desk-pc', { search: false });
    const laptop = await device('travel-laptop');
    await pair(desk.devices, laptop.devices);
    expect(await laptop.search?.ask(desk.devices.identity().deviceId, request('build'))).toEqual({ state: 'silent' });
    expect(await laptop.search?.ask('00000000-0000-4000-8000-000000000000', request('build'))).toEqual({ state: 'off' });
  });
});
