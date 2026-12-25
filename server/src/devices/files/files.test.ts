import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ServerMessage } from '@harness/protocol';
import { sharesFor, type DeviceCard } from '@harness/protocol/devices';
import { phoneFaultText, type PhoneFilesAction, type PhoneFilesAnswer, type PhoneJob, type PhoneTransfer } from '@harness/protocol/phone-files';
import { defaultSettings, type Settings } from '@harness/protocol/settings';
import { migrations } from '../../migrations.ts';
import { openSideStore, type SideStore } from '../../side-store.ts';
import { openDevices, type Devices } from '../devices.ts';
import { loadIdentity, publicKeyOf, type Identity } from '../identity.ts';
import { alertsRoute } from '../link/alerts.ts';
import { answerHeader, answerText, bodyHash, signedHeaders, signedText, streamHash } from '../signed.ts';
import { fakeTailscale } from '../tailscale.ts';
import { openPhoneFiles, type PhoneFiles } from './files.ts';
import { createPhoneJobs, type JobLimits } from './jobs.ts';
import { filePaths } from './routes.ts';
import { restartText, unfinishedFile } from './transfers.ts';

const noProtect = () => {};

let tmp: string;
let store: SideStore;
let devices: Devices;
let phoneFiles: PhoneFiles;
let settings: Settings;
let transfers: PhoneTransfer[];

type Reply = { status: number; body: string; headers: http.IncomingHttpHeaders };

const phoneCard = (identity: Identity): DeviceCard => ({ deviceId: identity.deviceId, name: 'pocket-phone', kind: 'phone', icon: 'phone', publicKey: identity.publicKey, origin: null });

async function start(limits: Partial<JobLimits> = {}, holdMs = 600): Promise<void> {
  settings = { ...defaultSettings, devicePort: 0, devices: { ...defaultSettings.devices, enabled: true, name: 'desk-pc' } };
  devices = openDevices({ dataDir: path.join(tmp, 'pc'), db: store.db, settings: { current: () => settings, subscribe: () => () => {} }, tailscale: fakeTailscale(), hostName: 'desk-pc', log: () => {}, protect: noProtect });
  phoneFiles = openPhoneFiles({ devices, dataDir: tmp, log: () => {}, limits: { waitMs: 20_000, quickMs: 20_000, idleMs: 20_000, cutMs: 50, ...limits } });
  devices.routes.add(alertsRoute({ reader: { newest: () => 7, since: (cursor) => ({ cursor, alerts: [] }), done: () => [] }, trust: devices.trust, shares: (device) => sharesFor(device.kind, settings.devices.shares, device.shares), files: phoneFiles.waits, holdMs, tickMs: 20 }));
  phoneFiles.attach((message) => {
    if (message.type === 'phone-transfers') transfers = message.transfers;
  });
  await expect.poll(() => devices.link().state).toBe('on');
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-phone-files-'));
  store = openSideStore(path.join(tmp, 'store'), migrations);
  transfers = [];
});

afterEach(async () => {
  phoneFiles.close();
  await devices.close();
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

function phone(name = 'phone', kind: DeviceCard['kind'] = 'phone') {
  const identity = loadIdentity(path.join(tmp, name), noProtect);
  devices.trust.pair({ ...phoneCard(identity), kind, origin: kind === 'pc' ? 'http://127.0.0.1:1' : null }, Date.now());
  const headers = (method: string, url: string, hash: string) => {
    const [time, nonce] = [String(Date.now()), randomBytes(16).toString('base64url')];
    return { [signedHeaders.device]: identity.deviceId, [signedHeaders.time]: time, [signedHeaders.nonce]: nonce, [signedHeaders.signature]: identity.sign(signedText(method, url, time, nonce, hash, devices.identity().deviceId)) };
  };
  const call = (method: string, url: string, options: { body?: string | Buffer; stream?: boolean; length?: number; cutAt?: number; headers?: Record<string, string> } = {}): Promise<Reply> =>
    new Promise((resolve, reject) => {
      const body = options.body ?? '';
      const given = options.headers ?? headers(method, url, options.stream === true ? streamHash : bodyHash(body));
      const req = http.request({ host: '127.0.0.1', port: devices.port() ?? 0, method, path: url, headers: { ...given, ...(method === 'GET' ? {} : { 'content-length': options.length ?? Buffer.byteLength(body) }) } }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8'), headers: res.headers }));
        res.on('error', reject);
      });
      req.on('error', reject);
      if (options.cutAt === undefined && options.length === undefined) req.end(body);
      else {
        req.write(Buffer.from(body).subarray(0, options.cutAt));
        if (options.cutAt !== undefined) setTimeout(() => req.destroy(), 30);
      }
    });
  const poll = (query: string): Promise<Reply> => call('GET', `/device/alerts${query}`);
  const jobsOf = (reply: Reply): PhoneJob[] => (JSON.parse(reply.body) as { jobs?: PhoneJob[] }).jobs ?? [];
  const next = async (): Promise<PhoneJob[]> => jobsOf(await call('POST', filePaths.next, { body: '{}' }));
  const given: PhoneJob[] = [];
  const result = async (id: string, answer: unknown): Promise<Reply> => {
    const reply = await call('POST', `${filePaths.result}/${id}`, { body: JSON.stringify(answer) });
    given.push(...jobsOf(reply));
    return reply;
  };
  const take = async (op: string): Promise<PhoneJob> => {
    await expect.poll(async () => given.push(...(await next())) > 0).toBe(true);
    const job = given.shift() as PhoneJob;
    expect(job.op).toBe(op);
    return job;
  };
  return { identity, headers, call, poll, next, result, take };
}

let count = 0;

const ask = (device: string, action: PhoneFilesAction): Promise<PhoneFilesAnswer> =>
  new Promise((resolve) => {
    const id = ++count;
    phoneFiles.handle({ type: 'phone-files', id, device, action }, (message: ServerMessage) => {
      if (message.type === 'phone-files' && message.id === id) resolve(message.answer);
    });
  });

const list: PhoneFilesAction = { kind: 'list', path: '/storage/emulated/0/DCIM' };

const listed = { ok: true, entries: [{ n: 'Camera', d: true, s: 0, m: 5 }, { n: 'a\nb', d: false, s: 1, m: null }], more: false, free: 9 };

test('a waiting job ends the long poll at once, goes to its phone one time, and takes one answer', async () => {
  await start({}, 20_000);
  const mine = phone();
  const held = mine.poll('?cursor=7&files=1');
  await expect.poll(() => phoneFiles.waits.sharing(mine.identity.deviceId)).toBe('on');
  const asked = ask(mine.identity.deviceId, list);
  const at = Date.now();
  expect(JSON.parse((await held).body)).toEqual({ cursor: 7, alerts: [], files: true });
  expect(Date.now() - at).toBeLessThan(10_000);
  const jobs = await mine.next();
  expect(jobs).toEqual([{ op: 'list', path: '/storage/emulated/0/DCIM', id: expect.stringMatching(/^[0-9a-f]{32}$/) as string }]);
  expect(await mine.next()).toEqual([]);
  const id = jobs[0]?.id ?? '';
  expect((await mine.result(id, listed)).status).toBe(200);
  expect(await asked).toEqual({ ok: true, path: '/storage/emulated/0/DCIM', more: false, unusable: 1, free: 9, entries: [{ name: 'Camera', folder: true, size: 0, modified: 5 }] });
  expect((await mine.result(id, listed)).status).toBe(404);
});

test('another phone, a PC, and a request with no signature get no job and cannot answer one', async () => {
  await start();
  const mine = phone();
  const other = phone('other');
  const pc = phone('laptop', 'pc');
  await mine.poll('?alerts=0&files=1&hold=0');
  const asked = ask(mine.identity.deviceId, list);
  expect(await other.next()).toEqual([]);
  expect((await pc.call('POST', filePaths.next, { body: '{}' })).status).toBe(403);
  expect((await mine.call('POST', filePaths.next, { body: '{}', headers: {} })).status).toBe(401);
  const id = (await mine.next())[0]?.id ?? '';
  expect((await other.result(id, { ok: false, code: 'failed', error: 'Gone.' })).status).toBe(403);
  expect((await pc.result(id, listed)).status).toBe(403);
  expect((await other.call('POST', `${filePaths.upload}/${id}`, { body: 'x', stream: true })).status).toBe(403);
  expect((await other.call('GET', `${filePaths.download}/${id}`)).status).toBe(403);
  await mine.result(id, listed);
  expect(await asked).toMatchObject({ ok: true });
});

test('the PC signs each answer with jobs for the request of the phone, and the same request works one time', async () => {
  await start();
  const mine = phone();
  const headers = mine.headers('POST', filePaths.next, bodyHash('{}'));
  const reply = await mine.call('POST', filePaths.next, { body: '{}', headers });
  const { createVerify } = await import('node:crypto');
  const signedBy = (nonce: string, body: string) => createVerify('sha256').update(answerText(mine.identity.deviceId, nonce, bodyHash(body))).verify(publicKeyOf(devices.identity().publicKey) ?? '', String(reply.headers[answerHeader]), 'base64');
  expect(signedBy(headers[signedHeaders.nonce] ?? '', reply.body)).toBe(true);
  expect(signedBy(randomBytes(16).toString('base64url'), reply.body)).toBe(false);
  expect(signedBy(headers[signedHeaders.nonce] ?? '', `${reply.body} `)).toBe(false);
  expect((await mine.call('POST', filePaths.next, { body: '{}', headers })).status).toBe(403);
});

test('a stream needs the signature of a stream before its body, and a stream signature opens no other route', async () => {
  await start();
  const mine = phone();
  const url = `${filePaths.upload}/${'0'.repeat(32)}`;
  expect((await mine.call('POST', url, { body: 'hello' })).status).toBe(403);
  expect((await mine.call('POST', url, { body: 'hello', headers: {} })).status).toBe(401);
  expect((await mine.call('POST', url, { body: 'hello', stream: true })).status).toBe(404);
  expect((await mine.call('POST', filePaths.next, { body: '{}', stream: true })).status).toBe(403);
});

test('a copy writes whole files under free names, and a cut or a too long upload leaves no file', async () => {
  await start();
  const mine = phone();
  const id = mine.identity.deviceId;
  const folder = path.join(tmp, 'into');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'a.txt'), 'old');
  await mine.poll('?alerts=0&files=1&hold=0');
  const copy = (size: number): Promise<PhoneFilesAnswer> => ask(id, { kind: 'copy', folder, entries: [{ path: '/storage/emulated/0/a.txt', folder: false, size, modified: 1_700_000_000_000 }] });
  expect(await copy(5)).toEqual({ ok: true, text: null });
  const read = await mine.take('read');
  expect(read).toMatchObject({ op: 'read', path: '/storage/emulated/0/a.txt' });
  expect((await mine.call('POST', `${filePaths.upload}/${read?.id ?? ''}`, { body: 'hello', stream: true })).status).toBe(200);
  await expect.poll(() => transfers[0]?.state).toBe('done');
  expect((await mine.call('POST', `${filePaths.upload}/${read?.id ?? ''}`, { body: 'again', stream: true })).status).toBe(404);
  expect([fs.readFileSync(path.join(folder, 'a.txt'), 'utf8'), fs.readFileSync(path.join(folder, 'a (2).txt'), 'utf8')]).toEqual(['old', 'hello']);
  expect(fs.statSync(path.join(folder, 'a (2).txt')).mtimeMs).toBe(1_700_000_000_000);

  await copy(10);
  for (let count = 0; count < 2; count++) {
    const job = await mine.take('read');
    await expect(mine.call('POST', `${filePaths.upload}/${job.id}`, { body: 'half a file', stream: true, length: 100, cutAt: 4 })).rejects.toThrow();
  }
  await expect.poll(() => transfers[0]?.state).toBe('failed');
  expect(transfers[0]?.failed).toEqual(['a.txt: The phone stopped in the middle of the file.']);
  expect(fs.readdirSync(folder).sort()).toEqual(['a (2).txt', 'a.txt']);
  expect(fs.existsSync(path.join(tmp, unfinishedFile))).toBe(false);
});

test('a send gives the content of the picked file one time, and a cancel ends its job', async () => {
  await start();
  const mine = phone();
  const file = path.join(tmp, 'note.txt');
  fs.writeFileSync(file, 'hello phone');
  await mine.poll('?alerts=0&files=1&hold=0');
  const send = () => ask(mine.identity.deviceId, { kind: 'send', folder: '/storage/emulated/0/Download', files: [file] });
  const storages = { ok: true, storages: [{ path: '/storage/emulated/0', name: 'Internal storage', total: 100, free: 50 }] };
  expect(await send()).toEqual({ ok: true, text: null });
  await mine.result((await mine.take('roots')).id, storages);
  const write = await mine.take('write');
  expect(write).toMatchObject({ folder: '/storage/emulated/0/Download', name: 'note.txt', size: 11 });
  expect((await mine.call('GET', `${filePaths.download}/${write.id}`)).body).toBe('hello phone');
  expect((await mine.call('GET', `${filePaths.download}/${write.id}`)).status).toBe(409);
  await mine.result(write.id, { ok: true, name: 'note (2).txt' });
  await expect.poll(() => transfers[0]?.state).toBe('done');

  await send();
  await mine.result((await mine.take('roots')).id, storages);
  const second = await mine.take('write');
  phoneFiles.handle({ type: 'phone-transfer-end', transfer: transfers[0]?.id ?? '' }, () => {});
  await expect.poll(() => transfers[0]?.state).toBe('stopped');
  expect((await mine.call('GET', `${filePaths.download}/${second.id}`)).status).toBe(404);

  await send();
  await mine.result((await mine.take('roots')).id, { ok: true, storages: [{ ...storages.storages[0], free: 3 }] });
  await expect.poll(() => transfers[0]?.error).toBe('The phone has not enough free space.');
});

test('a send of a folder makes its folders on the phone, follows no link, and names the link that it skips', async () => {
  await start();
  const mine = phone();
  const [folder, secret] = [path.join(tmp, 'photos'), path.join(tmp, 'secret')];
  fs.mkdirSync(path.join(folder, 'inner'), { recursive: true });
  fs.mkdirSync(secret);
  fs.writeFileSync(path.join(secret, 'key.txt'), 'secret');
  fs.writeFileSync(path.join(folder, 'a.txt'), 'first');
  fs.writeFileSync(path.join(folder, 'inner', 'b.txt'), 'second');
  fs.symlinkSync(secret, path.join(folder, 'link'), 'junction');
  await mine.poll('?alerts=0&files=1&hold=0');
  await ask(mine.identity.deviceId, { kind: 'send', folder: '/storage/emulated/0/DCIM', files: [folder] });
  await mine.result((await mine.take('roots')).id, { ok: true, storages: [{ path: '/storage/emulated/0', name: 'Internal storage', total: 100, free: 50 }] });
  const outer = await mine.take('mkdir');
  expect(outer).toMatchObject({ folder: '/storage/emulated/0/DCIM', name: 'photos', free: true });
  await mine.result(outer.id, { ok: true, name: 'photos (2)' });
  const inner = await mine.take('mkdir');
  expect(inner).toMatchObject({ folder: '/storage/emulated/0/DCIM/photos (2)', name: 'inner', free: true });
  await mine.result(inner.id, { ok: true, name: 'inner' });
  const got: Record<string, string> = {};
  for (let count = 0; count < 2; count++) {
    const job = await mine.take('write');
    if (job.op !== 'write') throw new Error('not a write');
    got[`${job.folder}/${job.name}`] = (await mine.call('GET', `${filePaths.download}/${job.id}`)).body;
    await mine.result(job.id, { ok: true, name: job.name });
  }
  expect(got).toEqual({ '/storage/emulated/0/DCIM/photos (2)/a.txt': 'first', '/storage/emulated/0/DCIM/photos (2)/inner/b.txt': 'second' });
  await expect.poll(() => transfers[0]?.state).toBe('failed');
  expect(transfers[0]).toMatchObject({ files: 2, filesDone: 2, error: '1 item was not copied.', failed: ['link: It is a link, so it was not copied.'] });
});

test('a phone that does not take, does not answer, or stops a stream ends the job with plain words', async () => {
  await start({ waitMs: 3_000, quickMs: 500, idleMs: 500 });
  const mine = phone();
  const id = mine.identity.deviceId;
  expect(await ask(id, list)).toEqual({ ok: false, fault: 'silent', error: phoneFaultText.silent });
  const asked = ask(id, list);
  await expect.poll(async () => (await mine.next()).length).toBe(1);
  expect(await asked).toMatchObject({ fault: 'silent' });
  const folder = path.join(tmp, 'into');
  fs.mkdirSync(folder);
  await ask(id, { kind: 'copy', folder, entries: [{ path: '/storage/emulated/0/a.txt', folder: false, size: 9, modified: null }] });
  const read = await mine.take('read');
  void mine.call('POST', `${filePaths.upload}/${read.id}`, { body: 'x', stream: true, length: 9 }).catch(() => {});
  await expect.poll(() => transfers[0]?.state, { timeout: 20_000 }).toBe('failed');
  expect(fs.readdirSync(folder)).toEqual([]);
});

test('the phone tells what it shares, and the PC says in plain words why it cannot open the files', async () => {
  await start();
  const mine = phone();
  const id = mine.identity.deviceId;
  for (const [query, fault] of [['?cursor=7', 'old-app'], ['?alerts=0&files=0&hold=0', 'off'], ['?alerts=0&files=2&hold=0', 'no-permission']] as const) {
    await mine.poll(query);
    expect(await ask(id, list)).toEqual({ ok: false, fault, error: phoneFaultText[fault] });
  }
  expect(await ask(devices.identity().deviceId, list)).toMatchObject({ ok: false, error: 'This phone is not paired with this PC.' });
  await mine.poll('?alerts=0&files=1&hold=0');
  const asked = ask(id, list);
  await mine.result((await mine.next())[0]?.id ?? '', { ok: false, code: 'refused', error: 'This path is not in the shared storage of the phone.' });
  expect(await asked).toEqual({ ok: false, fault: 'failed', error: 'This path is not in the shared storage of the phone.' });
});

test('an old app gets no new field and no early answer, and the files need no share, only the trust', async () => {
  await start();
  const mine = phone();
  const id = mine.identity.deviceId;
  await mine.poll('?alerts=0&files=1&hold=0');
  const waiting = ask(id, list);
  const at = Date.now();
  expect(JSON.parse((await mine.poll('?cursor=7')).body)).toEqual({ cursor: 7, alerts: [] });
  expect(Date.now() - at).toBeGreaterThan(400);
  await mine.result((await mine.next())[0]?.id ?? '', listed);
  expect(await waiting).toMatchObject({ ok: true });
  settings = { ...settings, devices: { ...settings.devices, shares: { sessions: false } } };
  expect((await mine.poll('?cursor=7')).status).toBe(403);
  expect(JSON.parse((await mine.poll('?cursor=7&files=1&hold=0')).body)).toEqual({ cursor: 7, alerts: [], files: false, refused: true });
  const asked = ask(id, list);
  expect(JSON.parse((await mine.poll('?alerts=0&files=1')).body)).toMatchObject({ files: true });
  await mine.result((await mine.next())[0]?.id ?? '', listed);
  expect(await asked).toMatchObject({ ok: true });
  devices.trust.setState(id, 'removed');
  expect((await mine.poll('?alerts=0&files=1')).status).toBe(403);
});

test('a change of the switch on the phone ends its held long poll at once', async () => {
  await start({}, 20_000);
  const mine = phone();
  const held = mine.poll('?cursor=7&files=0');
  await expect.poll(() => phoneFiles.waits.sharing(mine.identity.deviceId)).toBe('off');
  const at = Date.now();
  await mine.poll('?alerts=0&files=1&hold=0');
  expect(JSON.parse((await held).body)).toEqual({ cursor: 7, alerts: [], files: false });
  expect(Date.now() - at).toBeLessThan(10_000);
});

test('the jobs of a phone, the body of an answer, and the small jobs at the same time have limits', async () => {
  await start({ open: 6 });
  const mine = phone();
  const id = mine.identity.deviceId;
  await mine.poll('?alerts=0&files=1&hold=0');
  const asked = Array.from({ length: 7 }, () => ask(id, list));
  expect(await asked[6]).toMatchObject({ ok: false, fault: 'failed', error: expect.stringMatching(/^Too many file jobs/) as string });
  const jobs = await mine.next();
  expect(jobs).toHaveLength(4);
  const large = { ok: true, more: false, free: 0, entries: Array.from({ length: 2_000 }, (_, index) => ({ n: `photo ${index} ${'x'.repeat(60)}`, d: false, s: index, m: index })) };
  expect(JSON.stringify(large).length).toBeGreaterThan(64 * 1024);
  expect((await mine.result(jobs[0]?.id ?? '', large)).status).toBe(200);
  await expect(mine.result('f'.repeat(32), large).then((reply) => reply.status)).rejects.toThrow();
  expect(await asked[0]).toMatchObject({ ok: true });
});

test('a removed phone loses its jobs, and a transfer that a stop of the server cut shows as not complete', async () => {
  const folder = path.join(tmp, 'into');
  const transfer = 'c'.repeat(32);
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, `~harness-${transfer}-0011aabb.part`), 'half');
  fs.writeFileSync(path.join(folder, 'keep.txt'), '');
  fs.writeFileSync(path.join(tmp, unfinishedFile), JSON.stringify([{ id: transfer, device: 'x', way: 'to-pc', label: 'a.txt', place: folder, startedAt: 5 }]));
  await start();
  await expect.poll(() => fs.readdirSync(folder)).toEqual(['keep.txt']);
  expect(transfers).toMatchObject([{ id: transfer, state: 'failed', error: restartText, label: 'a.txt' }]);
  const mine = phone();
  await mine.poll('?alerts=0&files=1&hold=0');
  const asked = ask(mine.identity.deviceId, list);
  devices.trust.setState(mine.identity.deviceId, 'removed');
  expect(await asked).toMatchObject({ ok: false, error: 'This phone is not paired now.' });
});

test('a job that waits behind a long stream gets its full time when its turn comes', async () => {
  await start();
  const jobs = createPhoneJobs({ waitMs: 200, idleMs: 5_000, streams: 1 });
  const read = (name: string) => jobs.run<'read'>('phone', { op: 'read', path: `/storage/emulated/0/${name}` }).then(() => 'done', (error: Error) => error.message);
  void read('long.mp4');
  const first = jobs.next('phone')[0]?.id ?? '';
  const second = read('next.mp4');
  await new Promise((resolve) => setTimeout(resolve, 150));
  const claim = jobs.find('phone', first);
  if (claim.ok) claim.job.settle({ ok: true });
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(jobs.next('phone')).toMatchObject([{ path: '/storage/emulated/0/next.mp4' }]);
  jobs.endAll();
  expect(await second).toBe('The Harness stops.');
});

test('a job that the phone lost on its way goes to the phone again, and the copy goes on', async () => {
  await start({ idleMs: 2_000 });
  const mine = phone();
  const folder = path.join(tmp, 'into');
  fs.mkdirSync(folder);
  await mine.poll('?alerts=0&files=1&hold=0');
  await ask(mine.identity.deviceId, { kind: 'copy', folder, entries: ['a.txt', 'b.txt'].map((name) => ({ path: `/storage/emulated/0/${name}`, folder: false, size: 5, modified: null })) });
  const taken: PhoneJob[] = [];
  await expect.poll(async () => taken.push(...(await mine.next()))).toBe(2);
  await mine.call('POST', `${filePaths.upload}/${taken[0]?.id ?? ''}`, { body: 'hello', stream: true });
  const again = await mine.take('read');
  expect(again).toMatchObject({ path: '/storage/emulated/0/b.txt' });
  await mine.call('POST', `${filePaths.upload}/${again.id}`, { body: 'world', stream: true });
  await expect.poll(() => transfers[0]?.state).toBe('done');
  expect(fs.readdirSync(folder).sort()).toEqual(['a.txt', 'b.txt']);
});

test('a cancel while the PC opens the file sends nothing to the phone', async () => {
  await start();
  const mine = phone();
  const file = path.join(tmp, 'note.txt');
  fs.writeFileSync(file, 'hello phone');
  await mine.poll('?alerts=0&files=1&hold=0');
  await ask(mine.identity.deviceId, { kind: 'send', folder: '/storage/emulated/0/Download', files: [file] });
  await mine.result((await mine.take('roots')).id, { ok: true, storages: [{ path: '/storage/emulated/0', name: 'Internal storage', total: 100, free: 50 }] });
  const write = await mine.take('write');
  const { open } = fs.promises;
  const slow = vi.spyOn(fs.promises, 'open').mockImplementation(async (...given) => {
    await new Promise((resolve) => setTimeout(resolve, 200));
    return open(...given);
  });
  const got = mine.call('GET', `${filePaths.download}/${write.id}`).then((reply) => reply.body, () => 'cut');
  await expect.poll(() => slow.mock.calls.length).toBe(1);
  phoneFiles.handle({ type: 'phone-transfer-end', transfer: transfers[0]?.id ?? '' }, () => {});
  expect(await got).not.toBe('hello phone');
  slow.mockRestore();
  await expect.poll(() => transfers[0]?.state).toBe('stopped');
});

test('a cancel while the PC counts the files stops the count', async () => {
  await start();
  const mine = phone();
  const folder = path.join(tmp, 'photos');
  fs.mkdirSync(folder);
  for (let index = 0; index < 100; index++) fs.writeFileSync(path.join(folder, `${index}.txt`), '');
  await mine.poll('?alerts=0&files=1&hold=0');
  const { lstat } = fs.promises;
  const slow = vi.spyOn(fs.promises, 'lstat').mockImplementation((async (file: string) => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    return lstat(file);
  }) as typeof lstat);
  await ask(mine.identity.deviceId, { kind: 'send', folder: '/storage/emulated/0/Download', files: [folder] });
  await expect.poll(() => slow.mock.calls.length).toBeGreaterThan(2);
  phoneFiles.handle({ type: 'phone-transfer-end', transfer: transfers[0]?.id ?? '' }, () => {});
  await expect.poll(() => transfers[0]?.state, { timeout: 10_000 }).toBe('stopped');
  expect(slow.mock.calls.length).toBeLessThan(50);
  slow.mockRestore();
});

test('a delete counts each item that stays, also when the phone names only some of them', async () => {
  await start();
  const mine = phone();
  await mine.poll('?alerts=0&files=1&hold=0');
  const paths = Array.from({ length: 151 }, (_, index) => `/storage/emulated/0/Download/${index}.txt`);
  const asked = ask(mine.identity.deviceId, { kind: 'delete', paths });
  await mine.result((await mine.take('delete')).id, { ok: true, deleted: 1, failed: paths.slice(1, 101).map((item) => ({ path: item, error: 'Android does not allow this.' })) });
  expect(await asked).toEqual({ ok: true, text: '150 not deleted. 1.txt: Android does not allow this. 2.txt: Android does not allow this. 3.txt: Android does not allow this.' });
});

test('a file that this PC cannot store ends the upload of the phone at once, also after its last byte', async () => {
  await start();
  const mine = phone();
  const folder = path.join(tmp, 'into');
  fs.mkdirSync(folder);
  await mine.poll('?alerts=0&files=1&hold=0');
  const full = vi.spyOn(fs.promises, 'rename').mockRejectedValue(Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' }));
  await ask(mine.identity.deviceId, { kind: 'copy', folder, entries: [{ path: '/storage/emulated/0/a.txt', folder: false, size: 5, modified: null }] });
  const job = await mine.take('read');
  const ended = await Promise.race([mine.call('POST', `${filePaths.upload}/${job.id}`, { body: 'hello', stream: true }).then(() => 'answer', () => 'cut'), new Promise((resolve) => setTimeout(() => resolve('nothing'), 10_000))]);
  full.mockRestore();
  expect(ended).not.toBe('nothing');
  await expect.poll(() => transfers[0]?.state).toBe('failed');
  expect(transfers[0]?.error).toBe('The drive is full.');
  expect(fs.readdirSync(folder)).toEqual([]);
});
