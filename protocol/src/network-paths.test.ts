import { expect, test } from 'vitest';
import { ComputerName, homeOf, MappedDrive, onDrive, ownPathOf, restIn, seenFrom, SharedFolder, sharedPathOf, withPlaces, type Networks } from './network-paths.ts';

const desk = { computer: 'desk-pc', folders: [{ name: 'C', path: 'C:\\' }, { name: 'art', path: 'C:\\work\\art' }, { name: 'D', path: 'D:\\' }] };

test('a file gets the network path of the shared folder with the longest path that holds it, and it comes back to the same text', () => {
  for (const [file, shared] of [
    ['C:\\work\\demo\\Screen shot 1.png', '\\\\desk-pc\\C\\work\\demo\\Screen shot 1.png'],
    ['C:\\work\\art\\logo.png', '\\\\desk-pc\\art\\logo.png'],
    ['D:\\notes.txt', '\\\\desk-pc\\D\\notes.txt'],
    ['C:\\work\\art', '\\\\desk-pc\\art'],
    ['D:\\', '\\\\desk-pc\\D\\'],
  ] as const) {
    expect(sharedPathOf(file, desk)).toBe(shared);
    expect(ownPathOf(shared, desk)).toBe(file);
  }
  expect(sharedPathOf('C:\\work\\artwork\\a.png', desk)).toBe('\\\\desk-pc\\C\\work\\artwork\\a.png');
  expect(sharedPathOf('C:/work/a.png', desk)).toBe('\\\\desk-pc\\C\\work\\a.png');
  expect(sharedPathOf('E:\\a.png', desk)).toBeNull();
  expect(sharedPathOf('C:\\a.png', null)).toBeNull();
});

test('a network path of another computer, of an unknown share, or with a step up is no path of this computer', () => {
  expect(ownPathOf('\\\\DESK-PC\\c\\work\\a.png', desk)).toBe('C:\\work\\a.png');
  for (const text of ['\\\\travel-laptop\\C\\a.png', '\\\\desk-pc\\E\\a.png', '\\\\desk-pc\\art\\..\\secret.txt', '\\\\desk-pc\\art/../secret.txt', '\\\\desk-pc\\C\\a.png:stream', '\\\\desk-pc', 'C:\\work\\a.png', '\\\\desk-pc.demo-net.ts.net\\C\\a.png']) expect(ownPathOf(text, desk)).toBeNull();
  expect(ownPathOf('\\\\desk-pc\\C\\a.png', null)).toBeNull();
});

test('a computer name is one plain name: no address, no dot, no number, and not this PC under another name', () => {
  for (const name of ['desk-pc', 'travel_laptop', 'pc2']) expect(ComputerName.safeParse(name).success).toBe(true);
  for (const name of ['', 'Desk-PC', 'evil.example.com', '100.64.0.1', '2130706433', '0x7f000001', 'localhost', '-pc', 'a b', '.', '?', 'pc\\C', 'pc@80', 'x'.repeat(64)]) expect(ComputerName.safeParse(name).success).toBe(false);
});

test('a shared folder has a plain name and a full path, and an admin share of Windows does not count', () => {
  expect(SharedFolder.safeParse({ name: 'My files', path: 'D:\\My files' }).success).toBe(true);
  for (const bad of [{ name: 'C$', path: 'C:\\' }, { name: 'a\\b', path: 'C:\\' }, { name: '', path: 'C:\\' }, { name: 'pipe', path: 'C:\\' }, { name: '..', path: 'C:\\' }, { name: 'C', path: 'work' }, { name: 'C', path: '\\\\nas\\x' }, { name: 'C', path: 'C:\\a"b' }]) expect(SharedFolder.safeParse(bad).success).toBe(false);
});

test('the rest of a path in a folder keeps its letters, and a sibling with a longer name is not in the folder', () => {
  expect(restIn('C:\\work\\demo', 'c:\\Work\\demo\\src\\A.ts')).toBe('\\src\\A.ts');
  expect(restIn('C:\\work\\demo\\', 'C:\\work\\demo')).toBe('');
  expect(restIn('C:\\work\\demo', 'C:\\work\\demo-2\\a.ts')).toBeNull();
});

const networks: Networks = {
  own: { computer: 'travel-laptop', folders: [{ name: 'C', path: 'C:\\' }] },
  drives: [{ letter: 'Q', target: '\\\\desk-pc\\D' }, { letter: 'R', target: '\\\\desk-pc\\D\\code\\' }, { letter: 'Z', target: '\\\\demo-nas\\media' }],
  pcs: [{ device: 'desk', network: desk }],
};

test('a folder on a drive of another PC is a folder of that PC, with its own path there, and a folder of this PC or of an unknown computer stays as it is', () => {
  for (const [text, device, path] of [
    ['Q:\\code\\demo', 'desk', 'D:\\code\\demo'],
    ['q:/code/demo', 'desk', 'D:\\code/demo'],
    ['Q:\\', 'desk', 'D:\\'],
    ['R:\\demo', 'desk', 'D:\\code\\demo'],
    ['\\\\DESK-PC\\art\\logos', 'desk', 'C:\\work\\art\\logos'],
    ['\\\\travel-laptop\\C\\work', null, 'C:\\work'],
    ['Z:\\films', null, 'Z:\\films'],
    ['D:\\code\\demo', null, 'D:\\code\\demo'],
    ['Q:demo', null, 'Q:demo'],
  ] as const)
    expect(homeOf(text, networks), text).toEqual({ device, path });
  expect(homeOf('Q:\\code\\demo', { ...networks, pcs: [] })).toEqual({ device: null, path: 'Q:\\code\\demo' });
  expect(homeOf('Q:\\code\\demo', { ...networks, pcs: [...networks.pcs, { device: 'other', network: desk }] })).toEqual({ device: null, path: 'Q:\\code\\demo' });
  expect(withPlaces([{ path: 'Q:\\code\\demo', name: 'demo', newest: 1 }, { path: 'C:\\work', name: 'work', newest: 2 }], networks)).toEqual([{ path: 'Q:\\code\\demo', name: 'demo', newest: 1, on: { device: 'desk', path: 'D:\\code\\demo' } }, { path: 'C:\\work', name: 'work', newest: 2 }]);
});

test('a drive that is mapped to the address or to the full tailnet name of a paired PC is a drive of that PC, and an address of another computer is not', () => {
  const names = ['desk-pc.demo-net.ts.net', '100.64.0.1'];
  const mapped = (target: string): Networks => ({ ...networks, drives: [{ letter: 'Q', target }], pcs: [{ device: 'desk', network: desk, names }] });
  for (const target of ['\\\\100.64.0.1\\D', '\\\\desk-pc.demo-net.ts.net\\D', '\\\\DESK-PC.Demo-Net.ts.net\\d\\', '\\\\Desk-PC\\D']) {
    expect(homeOf('Q:\\code\\demo', mapped(target)), target).toEqual({ device: 'desk', path: 'D:\\code\\demo' });
    expect(seenFrom(null, { device: 'desk', path: 'D:\\code\\demo' }, mapped(target)), target).toBe('Q:\\code\\demo');
  }
  expect(homeOf('\\\\100.64.0.1\\d\\code', mapped('\\\\100.64.0.1\\D'))).toEqual({ device: 'desk', path: 'D:\\code' });
  for (const target of ['\\\\100.64.0.2\\D', '\\\\desk-pc.other-net.ts.net\\D', '\\\\100.64.0.1\\private']) {
    expect(homeOf('Q:\\code\\demo', mapped(target)), target).toEqual({ device: null, path: 'Q:\\code\\demo' });
    expect(seenFrom(null, { device: 'desk', path: 'D:\\code\\demo' }, mapped(target)), target).toBe('\\\\desk-pc\\D\\code\\demo');
  }
  expect(onDrive('\\\\desk-pc\\D\\code\\a.md', mapped('\\\\100.64.0.1\\D'))).toEqual({ path: 'Q:\\code\\a.md', target: '\\\\100.64.0.1\\D\\code\\a.md' });
  expect(onDrive('\\\\desk-pc\\C\\a.md', mapped('\\\\100.64.0.1\\D'))).toBeNull();
  const two = mapped('\\\\100.64.0.1\\D');
  expect(homeOf('Q:\\code', { ...two, pcs: [...two.pcs, { device: 'other', network: { ...desk, computer: 'other-pc' }, names: ['100.64.0.1'] }] })).toEqual({ device: null, path: 'Q:\\code' });
});

test('this PC sees a folder of another PC through the drive with the longest path, else by its network path, and the other PC sees a folder of this PC by its network path', () => {
  const there = (path: string) => seenFrom(null, { device: 'desk', path }, networks);
  expect(['D:\\art', 'D:\\', 'D:\\code\\demo', 'D:\\code', 'C:\\work\\demo', 'E:\\x'].map(there)).toEqual(['Q:\\art', 'Q:\\', 'R:\\demo', 'R:\\', '\\\\desk-pc\\C\\work\\demo', null]);
  expect(seenFrom('desk', { device: null, path: 'C:\\work' }, networks)).toBe('\\\\travel-laptop\\C\\work');
  expect(seenFrom('desk', { device: null, path: 'D:\\work' }, networks)).toBeNull();
  expect(seenFrom('desk', { device: 'desk', path: 'E:\\x' }, networks)).toBe('E:\\x');
});

test('only a letter with a network path is a drive of another computer', () => {
  const ok = (letter: string, target: string): boolean => MappedDrive.safeParse({ letter, target }).success;
  expect([ok('Q', '\\\\desk-pc\\D'), ok('Q', '\\\\desk-pc\\D\\code'), ok('', '\\\\desk-pc\\D'), ok('Q', 'D:\\code'), ok('Q', '\\\\desk-pc')]).toEqual([true, true, false, false, false]);
});
