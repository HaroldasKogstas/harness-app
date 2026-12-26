import { expect, test } from 'vitest';
import type { PeerAnswer } from './index.ts';
import { createClocks, everyPc, knownAnswers, pcsValue, pickedPcs, sessionPc, sessionValue, togglePc, type Pc, type PcPlace } from './pcs.ts';

const pc = (deviceId: string, here = false): Pc => ({ deviceId, name: deviceId, online: true, here, color: '#5b8def' });

const three = [pc('desk', true), pc('laptop'), pc('tower')];

const ids = (value: readonly string[] | undefined, pcs = three): string[] => pickedPcs(pcs, value).pcs.map((item) => item.deviceId);

test('all Devices are picked at first, a click takes one out or puts it back, and all of them picked by hand is the same as all', () => {
  expect(pickedPcs(three, undefined)).toMatchObject({ all: true, here: true, peers: [{ deviceId: 'laptop' }, { deviceId: 'tower' }] });
  const two = togglePc(three, undefined, 'laptop');
  expect(two).toEqual(['desk', 'tower']);
  expect(pickedPcs(three, two)).toMatchObject({ all: false, here: true, peers: [{ deviceId: 'tower' }] });
  expect(togglePc(three, two, 'laptop')).toBeUndefined();
  expect(togglePc(three, ['tower'], 'desk')).toEqual(['desk', 'tower']);
  expect(pickedPcs(three, ['tower'])).toMatchObject({ all: false, here: false, peers: [{ deviceId: 'tower' }] });
});

test('the last picked Device cannot go off', () => {
  expect(togglePc(three, ['tower'], 'tower')).toEqual(['tower']);
});

test('a new PC is in while all are picked and out while some are picked, and a choice of Devices that are gone is all of them', () => {
  const four = [...three, pc('mini')];
  expect(ids(undefined, four)).toEqual(['desk', 'laptop', 'tower', 'mini']);
  expect(ids(['desk', 'laptop'], four)).toEqual(['desk', 'laptop']);
  expect(ids(['desk', 'gone'])).toEqual(['desk']);
  expect(ids(['gone'])).toEqual(['desk', 'laptop', 'tower']);
  expect(togglePc(three, ['desk', 'gone'], 'laptop')).toEqual(['desk', 'laptop']);
});

const inTab = (session: string): PcPlace => ({ own: 'desk', session });

const shown = (value: readonly string[] | undefined, place: PcPlace): string => {
  const { pcs, marks } = pickedPcs(three, value, place);
  return `${pcs.map((item) => item.deviceId).join(' ')}${marks ? ' *' : ''}`;
};

const inStatus = (session: string): PcPlace => ({ ...inTab(session), base: 'session' });

test('the PC of the Session follows the Tab, all Devices stay in each Tab, and each place has its own first choice', () => {
  expect(shown([sessionPc], inTab('desk'))).toBe('desk');
  expect(shown([sessionPc], inTab('laptop'))).toBe('laptop *');
  expect(shown([sessionPc], inTab('gone'))).toBe('desk *');
  expect(shown(undefined, inTab('laptop'))).toBe('desk laptop tower *');
  expect(shown(undefined, inStatus('desk'))).toBe('desk');
  expect(shown(undefined, inStatus('laptop'))).toBe('laptop *');
  expect(shown(['gone'], inStatus('laptop'))).toBe('laptop *');
  expect(shown([everyPc], inStatus('desk'))).toBe('desk laptop tower *');
  expect(shown(['desk'], inStatus('laptop'))).toBe('desk *');
  expect(shown(['laptop', 'tower'], inStatus('laptop'))).toBe('laptop tower *');
});

test('in a remote Tab this PC is the one of the window, and not the PC that gives the page', () => {
  const inFrame = [pc('desk'), pc('laptop', true)];
  const place: PcPlace = { own: 'desk', session: 'laptop' };
  expect(pickedPcs(inFrame, ['desk'], place)).toMatchObject({ pcs: [{ deviceId: 'desk' }], here: false, peers: [{ deviceId: 'desk' }], marks: true });
  expect(pickedPcs(inFrame, [sessionPc], place)).toMatchObject({ pcs: [{ deviceId: 'laptop' }], here: true, peers: [], marks: true });
});

test('one PC has no marks', () => {
  expect(pickedPcs([pc('desk', true)], undefined).marks).toBe(false);
  expect(pickedPcs([pc('desk', true)], [sessionPc], inTab('desk')).marks).toBe(false);
});

test('a click on a PC ends the choice of the PC of the Session, and the first choice of a place is stored as no choice', () => {
  expect(togglePc(three, [sessionPc], 'tower')).toEqual(['tower']);
  expect(togglePc(three, undefined, 'desk', 'session')).toEqual(['desk']);
  expect(togglePc(three, ['desk'], 'desk', 'session')).toEqual(['desk']);
  expect(togglePc(three, ['desk'], 'laptop', 'session')).toEqual(['desk', 'laptop']);
  expect(togglePc(three, ['desk', 'laptop'], 'tower', 'session')).toEqual([everyPc]);
  expect(togglePc(three, [everyPc], 'tower', 'session')).toEqual(['desk', 'laptop']);
  expect([sessionValue(), sessionValue('session')]).toEqual([[sessionPc], undefined]);
  expect([pcsValue(three, three), pcsValue(three, three, 'session')]).toEqual([undefined, [everyPc]]);
});

test('the known answers of three PCs: a new one, the last one of a PC that is off, and none of a PC that never answered', () => {
  const answers: PeerAnswer<number>[] = [
    { device: 'desk', name: 'desk', state: 'ok', value: 1, late: false },
    { device: 'laptop', name: 'laptop', state: 'missing', off: true, text: 'laptop is offline', last: { value: 2, at: 50 } },
    { device: 'tower', name: 'tower', state: 'asking', last: null },
  ];
  expect(knownAnswers(answers)).toEqual([
    { device: 'desk', name: 'desk', value: 1, since: null },
    { device: 'laptop', name: 'laptop', value: 2, since: 50 },
  ]);
});

test('the clock of another PC comes from its quickest sample, with the delay of its slowest one in steps of 250 ms', () => {
  const clock = createClocks();
  expect(clock('laptop', 9_000_000, 9_003_400)).toEqual({ gap: 0, late: 0 });
  expect(clock('laptop', 9_001_000, 9_004_050)).toEqual({ gap: 3050, late: 0 });
  expect(clock('laptop', 9_002_000, 9_005_900)).toEqual({ gap: 3050, late: 750 });
  expect(clock('laptop', 9_003_000, 9_013_000)).toEqual({ gap: 3050, late: 2500 });
  expect(clock('tower', 9_003_000, 9_013_000)).toEqual({ gap: 0, late: 0 });
});

test('a sample after a pause, the same sample again, and an older one say nothing about the clock, and a clock that was set back starts again', () => {
  const clock = createClocks();
  clock('laptop', 1000, 9_000_000);
  clock('laptop', 9_000_000, 9_003_000);
  const known = clock('laptop', 9_001_000, 9_004_000);
  expect(known).toEqual({ gap: 3000, late: 0 });
  expect(clock('laptop', 9_001_000, 9_005_000)).toBe(known);
  expect(clock('laptop', 9_000_750, 9_005_000)).toBe(known);
  expect(clock('laptop', 1000, 9_000_000)).toBe(known);
  expect(clock('laptop', 8_000_000, 9_008_000)).toEqual({ gap: 1_008_000, late: 0 });
});
