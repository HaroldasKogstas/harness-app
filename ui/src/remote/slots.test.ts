import { expect, test } from 'vitest';
import { seated, type Slot, type SlotRules, type Want } from './slots.ts';

const desk = '6f1c2a90-3b4d-4e5f-8a7b-1c2d3e4f5a6b';
const laptop = '7a2d3b91-4c5e-4f60-9b8c-2d3e4f5a6b7c';

const session = (tab: string, sessionId: string, device = desk): Want => ({ tab, kind: 'session', base: device, target: `${device}/${sessionId}`, state: { device, view: 'session', sessionId } });
const page = (tab: string, name: string, sessionId?: string): Want => ({ tab, kind: 'page', base: `${desk}/${name}`, target: `${desk}/${name}`, state: { device: desk, view: 'page', page: name, ...(sessionId === undefined ? {} : { sessionId }) } });

function desktop(given: Partial<SlotRules> = {}) {
  let count = 0;
  let slots: Slot[] = [];
  const rules: SlotRules = { limit: 5, spare: null, loads: true, takes: () => true, ended: () => false, nextId: () => `f${++count}`, ...given };
  return (wants: Want[], shown: string[], more: Partial<SlotRules> = {}): string[] => {
    slots = seated(slots, wants, shown, { ...rules, ...more });
    return slots.map((slot) => `${slot.id} ${slot.tab ?? '-'} ${slot.state.sessionId ?? slot.state.page}`);
  };
}

test('the next Session in the same Tab uses the loaded frame, and so does Back', () => {
  const show = desktop();
  expect(show([session('t1', 'a')], ['t1'])).toEqual(['f1 t1 a']);
  expect(show([session('t1', 'b')], ['t1'])).toEqual(['f1 t1 b']);
  expect(show([session('t1', 'a')], ['t1'])).toEqual(['f1 t1 a']);
});

test('a frame whose Tab shows something local waits, and the next Session of that PC takes it, the exact one first', () => {
  const show = desktop();
  show([session('t1', 'a'), session('t2', 'b')], ['t1']);
  show([session('t1', 'a'), session('t2', 'b')], ['t2']);
  expect(show([], ['t1'])).toEqual(['f2 - b', 'f1 - a']);
  expect(show([session('t3', 'b')], ['t3'])).toEqual(['f2 t3 b', 'f1 - a']);
  expect(show([session('t3', 'b'), session('t4', 'c')], ['t4'])).toEqual(['f1 t4 c', 'f2 t3 b']);
  expect(show([session('t3', 'b'), session('t4', 'c'), session('t5', 'd', laptop)], ['t5'])).toEqual(['f3 t5 d', 'f1 t4 c', 'f2 t3 b']);
});

test('a PC with no loaded frame gets one ahead for a Session that you may open, and that Session or another one takes it', () => {
  const { tab: _, ...first } = session('', 'a');
  const ahead = { spare: desk, first };
  const show = desktop();
  expect(show([], ['t1'], ahead)).toEqual(['f1 - a']);
  expect(show([], ['t1'], { ...ahead, loads: false })).toEqual(['f1 - a']);
  expect(show([session('t1', 'a')], ['t1'])).toEqual(['f1 t1 a']);
  const other = desktop();
  other([], [], ahead);
  expect(other([session('t1', 'b')], ['t1'])).toEqual(['f1 t1 b']);
  const loaded = desktop();
  loaded([session('t1', 'c')], ['t1']);
  loaded([], []);
  expect(loaded([], [], ahead)).toEqual(['f1 - c']);
});

test('a page and a Session never share a frame, and Back from the page finds the frame of the Session', () => {
  const show = desktop();
  show([session('t1', 'a')], ['t1']);
  expect(show([page('t1', 'git')], ['t1'])).toEqual(['f2 t1 git', 'f1 - a']);
  expect(show([session('t1', 'a')], ['t1'])).toEqual(['f1 t1 a', 'f2 - git']);
});

test('the Git page of a PC stays loaded for the next Session, and an older build of that PC loads it again for a new place', () => {
  const show = desktop();
  show([page('t1', 'git', 'a')], ['t1']);
  show([], []);
  expect(show([page('t2', 'git', 'b')], ['t2'])).toEqual(['f1 t2 b']);
  const older = desktop({ takes: () => false });
  older([page('t1', 'git', 'a')], ['t1']);
  older([], []);
  expect(older([page('t2', 'git')], ['t2'])).toEqual(['f1 t2 git']);
  older([], []);
  expect(older([page('t2', 'git', 'b')], ['t2'])).toEqual(['f2 t2 b', 'f1 - git']);
});

test('a frame of an older build keeps its Session: another Session gets its own frame', () => {
  const show = desktop({ takes: () => false });
  show([session('t1', 'a')], ['t1']);
  show([], []);
  expect(show([session('t2', 'b')], ['t2'])).toEqual(['f2 t2 b', 'f1 - a']);
  expect(show([session('t2', 'a')], ['t2'])).toEqual(['f2 t2 a', 'f1 - a']);
});

test('a spare frame of the PC loads one time, stays past the limit, and the next new Tab takes it', () => {
  const show = desktop({ limit: 2, spare: desk });
  const tabs = [session('t1', 'a')];
  expect(show(tabs, ['t1'])).toEqual(['f1 t1 a', 'f2 - a']);
  expect(show(tabs, ['t1'])).toEqual(['f1 t1 a', 'f2 - a']);
  tabs.push(session('t2', 'b'));
  expect(show(tabs, ['t2'], { loads: false })).toEqual(['f2 t2 b', 'f1 t1 a']);
  expect(show(tabs, ['t2'])).toEqual(['f2 t2 b', 'f1 t1 a', 'f3 - b']);
  expect(show(tabs, ['t1'], { loads: false })).toEqual(['f1 t1 a', 'f2 t2 b', 'f3 - b']);
  tabs.push(session('t3', 'c'));
  expect(show(tabs, ['t3'], { loads: false })).toEqual(['f3 t3 c', 'f1 t1 a']);
});

test('a frame that ended is not used again, and the frame of a form goes with its Tab', () => {
  const show = desktop();
  show([session('t1', 'a')], ['t1']);
  expect(show([], [], { ended: () => true })).toEqual([]);
  show([{ ...page('t2', 'new-session'), kind: 'form' }], ['t2']);
  expect(show([{ ...page('t3', 'new-session'), kind: 'form' }], ['t3'])).toEqual(['f3 t3 new-session']);
  expect(show([], [])).toEqual([]);
});
