import { expect, test, vi } from 'vitest';
import type { Networks, PathPlace, PcNetwork } from '@harness/protocol/network-paths';
import type { Channel } from './devices/channel.ts';
import { createPathAsks, createPathLooks, pathMovesOf, type PathLook, type PathLooks } from './path-moves.ts';

const laptop = 'laptop-id';

const desk: PcNetwork = { computer: 'desk-pc', folders: [{ name: 'pictures', path: 'C:\\work\\pictures' }, { name: 'code', path: 'D:\\code' }] };

const travel: PcNetwork = { computer: 'travel-laptop', folders: [{ name: 'C', path: 'C:\\' }, { name: 'My files', path: 'E:\\files' }] };

const networks: Networks = { own: desk, drives: [], pcs: [{ device: laptop, network: travel, names: ['travel-laptop.demo-net.ts.net', '100.64.0.2'] }] };

const here: PathPlace = { device: null, folder: 'D:\\code\\demo' };

const there: PathPlace = { device: laptop, folder: 'C:\\work\\demo' };

const filesHere: Record<string, PathLook> = {
  'C:\\work\\pictures\\Screen shot 1.png': 'file',
  'D:\\code\\demo\\src\\a.ts': 'file',
  'D:\\code\\demo\\new.txt': 'file',
  'D:\\code\\demo': 'folder',
  'C:\\private\\plan.txt': 'file',
  'C:\\private\\old': 'folder',
};

const filesThere: Record<string, PathLook> = {
  'C:\\work\\demo\\src\\a.ts': 'file',
  'C:\\work\\demo': 'folder',
  'C:\\Users\\demo\\shot.png': 'file',
};

const looks = (change: Partial<PathLooks> = {}): PathLooks => ({
  networks: () => networks,
  full: (_device, text) => (/^[A-Za-z]:[\\/]/.test(text) ? text.replaceAll('/', '\\') : text === '~\\shot.png' ? 'C:\\work\\pictures\\Screen shot 1.png' : null),
  look: async (device, file) => (device === null ? filesHere : filesThere)[file] ?? 'none',
  ...change,
});

const moved = async (text: string, from = here, to = there, change: Partial<PathLooks> = {}): Promise<string> => {
  const { moves } = await pathMovesOf(looks(change), text, from, to);
  return [...moves].sort((a, b) => b.index - a.index).reduce((now, { index, path, to: next }) => now.slice(0, index) + next + now.slice(index + path.length), text);
};

test('on a switch of the PC a path in the Project goes to the same file there, each other path gets its network path, and the way back gives the old text', async () => {
  const text = 'See C:\\work\\pictures\\Screen shot 1.png and "D:\\code\\demo\\src\\a.ts":12, then `D:\\code\\demo\\new.txt`. The folder is D:\\code\\demo.';
  const away = 'See \\\\desk-pc\\pictures\\Screen shot 1.png and "C:\\work\\demo\\src\\a.ts":12, then `\\\\desk-pc\\code\\demo\\new.txt`. The folder is C:\\work\\demo.';
  expect(await moved(text)).toBe(away);
  expect(await moved(away, there, here)).toBe(text);
});

test('a path of the other PC gets its network path here, and a network path of this PC with spaces in its share comes home', async () => {
  expect(await moved('Look at C:\\Users\\demo\\shot.png', there, here)).toBe('Look at \\\\travel-laptop\\C\\Users\\demo\\shot.png');
  expect(await moved('Look at \\\\travel-laptop\\My files\\a b.txt and \\\\nas\\C\\x.txt')).toBe('Look at E:\\files\\a b.txt and \\\\nas\\C\\x.txt');
  expect(await moved('\\\\DESK-PC\\Pictures', there, here)).toBe('C:\\work\\pictures');
});

test('a path on a drive of the other PC becomes its own path there, by the name and by the address of that PC, and the way back gives the drive again', async () => {
  for (const target of ['\\\\travel-laptop\\C', '\\\\100.64.0.2\\C', '\\\\Travel-Laptop.demo-net.ts.net\\c']) {
    const mapped = { networks: () => ({ ...networks, drives: [{ letter: 'Q', target }] }), look: async (): Promise<PathLook> => 'file' };
    const typed = 'Look at Q:\\Users\\demo\\shot.png, "Q:\\my work\\a.ts":12';
    const there2 = 'Look at C:\\Users\\demo\\shot.png, "C:\\my work\\a.ts":12';
    expect(await moved(typed, here, there, mapped), target).toBe(there2);
    expect(await moved(there2, there, here, mapped), target).toBe(typed);
    expect(await moved('\\\\travel-laptop\\C\\Users\\a.png', there, here, mapped), target).toBe('Q:\\Users\\a.png');
  }
  const asked: Array<string | null> = [];
  const drive = { networks: () => ({ ...networks, drives: [{ letter: 'Q', target: '\\\\100.64.0.2\\C' }] }), look: async (device: string | null): Promise<PathLook> => (asked.push(device), 'file') };
  expect([await moved('Q:\\a.png', here, there, drive), asked]).toEqual(['C:\\a.png', [laptop]]);
  const looked = vi.fn(async (): Promise<PathLook> => 'file');
  expect(await moved('See \\\\100.64.0.2\\C\\Users\\a b.png and \\\\travel-laptop.demo-net.ts.net\\my files\\x.txt.', here, there, { look: looked })).toBe('See C:\\Users\\a b.png and E:\\files\\x.txt.');
  expect(await moved('See \\\\100.64.0.2\\C\\Users\\a.png', there, here, { look: looked })).toBe('See \\\\travel-laptop\\C\\Users\\a.png');
  for (const stranger of ['\\\\100.64.0.7\\C\\a.png', '\\\\travel-laptop.other-net.ts.net\\C\\a.png', '\\\\10.0.0.5\\share']) expect(await moved(stranger, here, there, { look: looked })).toBe(stranger);
  expect(looked).not.toHaveBeenCalled();
});

test('a path that is not there, a path of a stranger, and plain text stay as they are, and a short form becomes the full path', async () => {
  for (const text of ['Make C:\\work\\pictures\\next.png', 'C:\\work\\demo\\src\\a.ts is there', 'and/or https://example.com/c/a.png', '\\\\nas\\C\\x.txt']) expect(await moved(text)).toBe(text);
  expect(await moved('~\\shot.png please')).toBe('\\\\desk-pc\\pictures\\Screen shot 1.png please');
});

test('a path that no shared folder holds stays, and the answer names it with its full path', async () => {
  const found = await pathMovesOf(looks(), 'Read C:\\private\\plan.txt in C:\\private\\old please', here, there);
  expect(found).toEqual({ moves: [], stays: [{ path: 'C:\\private\\plan.txt', file: 'C:\\private\\plan.txt', folder: false }, { path: 'C:\\private\\old', file: 'C:\\private\\old', folder: true }] });
  const older = await pathMovesOf(looks({ networks: () => ({ own: null, drives: [], pcs: [] }) }), 'C:\\work\\pictures\\Screen shot 1.png', here, there);
  expect(older.stays).toHaveLength(1);
});

test('with no answer from the PC only a path with a sure end changes, and nothing is named as closed', async () => {
  const silent = { look: async (): Promise<PathLook> => 'unknown' };
  expect(await moved('C:\\work\\pictures\\Screen shot 1.png now', here, there, silent)).toBe('\\\\desk-pc\\pictures\\Screen shot 1.png now');
  expect(await moved('C:\\work\\pictures\\My notes now', here, there, silent)).toBe('C:\\work\\pictures\\My notes now');
  expect(await pathMovesOf(looks(silent), 'C:\\private\\plan.txt', here, there)).toEqual({ moves: [], stays: [] });
});

test('a network path of this PC comes home also when the PC that the form leaves is gone', async () => {
  expect(await moved('\\\\desk-pc\\pictures\\Screen shot 1.png', { device: 'gone-id', folder: null }, here)).toBe('C:\\work\\pictures\\Screen shot 1.png');
});

test('one Prompt looks at no more than 40 paths', async () => {
  const look = vi.fn(async (): Promise<PathLook> => 'none');
  await pathMovesOf(looks({ look }), Array.from({ length: 60 }, (_, place) => `C:\\a\\${place}.txt`).join('\n'), here, there);
  expect(look).toHaveBeenCalledTimes(40);
});

test('a look at this PC is for a remote window only at the files that it may see, and a look at the other PC goes to its shared folder when its Projects do not hold the file', async () => {
  const facts = { size: 1, mtimeMs: 1, file: true, folder: false };
  const stat = vi.fn(async () => facts);
  const ask = vi.fn(async (_device: string, file: string) => (file.startsWith('C:\\work') ? { folder: false, there: false } : { folder: false }));
  const local = vi.fn(async () => ({ isFile: () => true, isDirectory: () => false }));
  const found = createPathLooks({ networks: () => networks, files: { stat }, ask, allowed: async (file) => file.startsWith('D:\\code'), stat: local });
  expect(await found.look(null, 'D:\\code\\a.ts')).toBe('file');
  expect(await found.look(null, 'C:\\private\\plan.txt')).toBe('unknown');
  expect(local).toHaveBeenCalledTimes(1);
  expect(await found.look(laptop, 'C:\\work\\gone.ts')).toBe('none');
  expect(stat).not.toHaveBeenCalled();
  expect(await found.look(laptop, 'C:\\Users\\demo\\shot.png')).toBe('file');
  expect(stat).toHaveBeenCalledWith('\\\\travel-laptop\\C\\Users\\demo\\shot.png');
  expect(await found.look(laptop, 'F:\\x.png')).toBe('unknown');
  expect(found.full(laptop, '/c/work/a.ts')).toBe('C:\\work\\a.ts');
  expect(found.full(laptop, '%TEMP%\\a.ts')).toBeNull();
});

test('an ask at the other PC ends with its answer, with the end of the connection, or after its time', async () => {
  vi.useFakeTimers();
  try {
    const listeners = new Set<Parameters<Channel['subscribe']>[0]>();
    const states = new Set<Parameters<Channel['onState']>[0]>();
    const channel: Channel = {
      send: vi.fn(),
      subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)),
      onState: (listener) => (states.add(listener), () => states.delete(listener)),
      state: () => 'on',
      error: () => null,
      release: () => {},
    };
    const open = vi.fn(() => channel);
    const ask = createPathAsks({ open });
    const first = ask(laptop, null, 'C:\\a.txt');
    for (const listener of [...listeners]) listener({ type: 'path-kind', id: 1, folder: false, there: true });
    expect(await first).toEqual({ folder: false, there: true });
    const second = expect(ask(laptop, null, 'C:\\b.txt')).rejects.toThrow('is off');
    for (const listener of [...states]) listener('failed', 'travel-laptop is off.');
    await second;
    const third = expect(ask(laptop, null, 'C:\\c.txt')).rejects.toThrow('does not answer');
    await vi.advanceTimersByTimeAsync(3_000);
    await third;
    expect(listeners.size + states.size).toBe(0);
    expect(open).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});
