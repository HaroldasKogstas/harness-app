import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { PcNetwork } from '@harness/protocol/network-paths';
import { createLane, createNetworkFiles, provenName, type FileReads, type NetworkPeer } from './network-files.ts';

beforeEach(() => void vi.useFakeTimers());

afterEach(() => void vi.useRealTimers());

const never = (): Promise<never> => new Promise(() => {});

const broken = (code: string) => (): Promise<never> => Promise.reject(Object.assign(new Error(code), { code }));

test('one read runs at a time, and a read that does not end gives up after its limit and still keeps the next one out', async () => {
  const lane = createLane({ limitMs: 3_000, waitMs: 5_000 });
  const second = vi.fn(async () => 'b');
  const end = Promise.withResolvers<string>();
  const first = lane('desk-pc', () => end.promise);
  const waiting = lane('travel-laptop', second);
  await vi.advanceTimersByTimeAsync(3_000);
  expect(await first).toBeNull();
  expect(second).not.toHaveBeenCalled();
  end.resolve('late');
  await vi.advanceTimersByTimeAsync(0);
  expect(await waiting).toBe('b');
});

test('a read that waits behind a stuck one gives up after its own limit and never runs', async () => {
  const lane = createLane({ limitMs: 3_000, waitMs: 5_000 });
  const second = vi.fn(async () => 'b');
  void lane('desk-pc', never);
  const waiting = lane('travel-laptop', second);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(await waiting).toBeNull();
  expect(second).not.toHaveBeenCalled();
});

test('a computer that fails rests for 1, then 5, then 15 minutes, so a wrong saved password cannot lock an account', async () => {
  const lane = createLane();
  const refused = vi.fn(broken('UNKNOWN'));
  let tries = 0;
  for (let second = 0; second < 40 * 60; second += 5) {
    void lane('desk-pc', refused);
    await vi.advanceTimersByTimeAsync(5_000);
    tries = refused.mock.calls.length;
  }
  expect(tries).toBe(5);
  expect(await lane('travel-laptop', async () => 'a')).toBe('a');
});

test('a missing file is no fault of the computer, and one good read ends its row of faults', async () => {
  const lane = createLane();
  const missing = vi.fn(broken('ENOENT'));
  await lane('desk-pc', missing);
  await lane('desk-pc', missing);
  expect(missing).toHaveBeenCalledTimes(2);
  await lane('desk-pc', broken('UNKNOWN'));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(await lane('desk-pc', async () => 'a')).toBe('a');
  await lane('desk-pc', broken('UNKNOWN'));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(await lane('desk-pc', async () => 'b')).toBe('b');
});

const desk: PcNetwork = { computer: 'desk-pc', folders: [{ name: 'work', path: 'C:\\work' }] };

const travel: PcNetwork = { computer: 'travel-laptop', folders: [{ name: 'C', path: 'C:\\' }] };

const peer = (change: Partial<NetworkPeer> = {}): NetworkPeer => ({ device: 'laptop-id', name: 'travel-laptop', network: travel, origin: 'https://travel-laptop.demo-net.ts.net', online: true, ...change });

const facts = { size: 3, mtimeMs: 1, file: true, folder: false };

function files(peers: NetworkPeer[], own: PcNetwork | null = desk) {
  const reads = { stat: vi.fn(async () => facts), open: vi.fn(async () => facts), read: vi.fn(async () => Buffer.from('abc')), real: vi.fn(async (file: string) => file) } satisfies FileReads;
  return { reads, files: createNetworkFiles({ own: () => own, peers: () => peers, reads }) };
}

test('a network path of this PC is its local path, and Windows is not asked', async () => {
  const { reads, files: found } = files([peer()]);
  expect(found.home('\\\\desk-pc\\work\\a.png')).toBe('C:\\work\\a.png');
  expect(found.home('\\\\desk-pc\\private\\a.png')).toBeNull();
  expect(await found.stat('\\\\desk-pc\\work\\a.png')).toBeNull();
  expect(reads.stat).not.toHaveBeenCalled();
});

test('a read goes only to a shared folder of a paired PC that is on, and never to a stranger', async () => {
  const { reads, files: found } = files([peer()]);
  expect(await found.stat('\\\\travel-laptop\\C\\a.png')).toEqual(facts);
  expect(String(await found.read('\\\\travel-laptop\\C\\a.png'))).toBe('abc');
  const calls = reads.stat.mock.calls.length;
  for (const text of ['\\\\evil\\C\\a.png', '\\\\travel-laptop.evil.example\\C\\a.png', '\\\\100.64.0.9\\C\\a.png', '\\\\travel-laptop\\C$\\a.png', '\\\\travel-laptop\\D\\a.png', '\\\\travel-laptop\\C\\..\\..\\evil\\a.png', '\\\\?\\UNC\\travel-laptop\\C\\a.png', '\\\\localhost\\C\\a.png', '//travel-laptop/C/a.png', '\\\\travel-laptop@80\\C\\a.png']) {
    expect(found.peer(text), text).toBeNull();
    expect(await found.stat(text), text).toBeNull();
    expect(await found.open(text), text).toBeNull();
    expect(await found.read(text), text).toBeNull();
  }
  expect(reads.stat).toHaveBeenCalledTimes(calls);
  const off = files([peer({ online: false })]);
  expect(await off.files.stat('\\\\travel-laptop\\C\\a.png')).toBeNull();
  expect(off.files.peer('\\\\travel-laptop\\C\\a.png')?.device).toBe('laptop-id');
  expect(off.reads.stat).not.toHaveBeenCalled();
});

test('a file on a drive of this PC goes through the drive, because a first sign-in by name can take 5 seconds; a drive that is not connected gives way to its own address, and a refused sign-in or a missing file gets no second sign-in', async () => {
  const shared = '\\\\travel-laptop\\C\\work\\a.md';
  const [onLetter, onAddress] = ['T:\\work\\a.md', '\\\\100.64.0.2\\C\\work\\a.md'];
  const openWith = async (faults: Record<string, string>) => {
    const asked: string[] = [];
    const answer = async (file: string) => {
      asked.push(file);
      const code = faults[file];
      if (code !== undefined) throw Object.assign(new Error(code), { code });
      return facts;
    };
    const found = createNetworkFiles({ own: () => desk, peers: () => [peer()], drive: (text) => (text === shared ? { path: onLetter, target: onAddress } : null), reads: { stat: answer, open: answer, read: async () => Buffer.from('abc'), real: async (file) => file } });
    return { path: (await found.open(shared))?.path ?? null, asked };
  };
  expect(await openWith({})).toEqual({ path: onLetter, asked: [onLetter] });
  expect(await openWith({ [onLetter]: 'ENOENT' })).toEqual({ path: null, asked: [onLetter, 'T:\\'] });
  expect(await openWith({ [onLetter]: 'ENOENT', 'T:\\': 'ENOENT' })).toEqual({ path: onAddress, asked: [onLetter, 'T:\\', onAddress] });
  expect(await openWith({ [onLetter]: 'UNKNOWN' })).toEqual({ path: null, asked: [onLetter] });
  expect(await openWith({ [onLetter]: 'ENOENT', 'T:\\': 'UNKNOWN' })).toEqual({ path: null, asked: [onLetter, 'T:\\'] });
});

test('a paired PC cannot take the name of another computer: its name is the first part of its tailnet address, it is not the name of this PC, and only one PC has it', () => {
  const file = '\\\\travel-laptop\\C\\a.png';
  expect(files([peer({ origin: 'https://pocket-pc.demo-net.ts.net' })]).files.peer(file)).toBeNull();
  expect(files([peer({ origin: null })]).files.peer(file)).toBeNull();
  expect(files([peer(), peer({ device: 'other-id' })]).files.peer(file)).toBeNull();
  expect(files([peer({ network: { ...travel, computer: 'desk-pc' }, origin: 'https://desk-pc.demo-net.ts.net' })]).files.peer('\\\\desk-pc\\C\\a.png')).toBeNull();
  expect(provenName('desk-pc', 'https://desk-pc.demo-net.ts.net:47811')).toBe(true);
  expect(provenName('desk-pc', 'https://desk-pc-2.demo-net.ts.net')).toBe(false);
  expect(provenName('nas', 'http://127.0.0.1:54602')).toBe(false);
});
