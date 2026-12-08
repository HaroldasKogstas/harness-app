import { expect, test } from 'vitest';
import { placeNotices, type Notice, type NoticeAnchor, type PlacedNotices } from './LocalNotices.tsx';

type Row = { id: string; kind: string };

const row = (id: string, kind = 'turn'): Row => ({ id, kind });
const notice = (id: number): Notice => ({ id, text: `Notice ${id}` });
const shape = (placed: PlacedNotices<Row>[]): string[] => placed.map((item) => ('row' in item ? `${item.row.id}${item.inside === undefined ? '' : `[${item.inside.map((one) => one.id).join('+')}]`}` : item.notices.map((one) => one.id).join('+')));

test('a notice sits after the row that was the last row when it came, and newer rows come under it', () => {
  const anchors = new Map<number, NoticeAnchor>();
  expect(shape(placeNotices([row('a'), row('b')], [notice(1), notice(2)], anchors, true))).toEqual(['a', 'b', '1+2']);
  expect(shape(placeNotices([row('a'), row('b'), row('c'), row('d')], [notice(1), notice(2), notice(3)], anchors, true))).toEqual(['a', 'b', '1+2', 'c', 'd', '3']);
});

test('a notice that comes while a Turn runs with no reply yet sits inside that Turn, so the later parts of the Turn and the next rows come under it', () => {
  const anchors = new Map<number, NoticeAnchor>();
  expect(shape(placeNotices([row('p1', 'prompt'), row('t1')], [notice(1)], anchors, true, 't1'))).toEqual(['p1', 't1[1]']);
  expect(shape(placeNotices([row('p1', 'prompt'), row('t1')], [notice(1), notice(2)], anchors, true, null))).toEqual(['p1', 't1[1]', '2']);
  expect(shape(placeNotices([row('p1', 'prompt'), row('t1'), row('p2', 'prompt'), row('t2')], [notice(1), notice(2)], anchors, true, null))).toEqual(['p1', 't1[1]', '2', 'p2', 't2']);
});

test('a notice waits at the end until the chat and its end are loaded, and a notice of an empty chat sits at the top', () => {
  const anchors = new Map<number, NoticeAnchor>();
  expect(shape(placeNotices([], [notice(1)], anchors, false))).toEqual(['1']);
  expect(shape(placeNotices([row('a'), row('gap-below', 'gap')], [notice(1)], anchors, true))).toEqual(['a', 'gap-below', '1']);
  expect(shape(placeNotices([], [notice(1)], anchors, true))).toEqual(['1']);
  expect(shape(placeNotices([row('a')], [notice(1)], anchors, true))).toEqual(['1', 'a']);
});

test('a notice whose row is above the loaded part hides, and one whose row is gone moves to the end', () => {
  const anchors = new Map<number, NoticeAnchor>([[1, { row: 'old' }], [2, { row: null }]]);
  expect(shape(placeNotices([row('gap-above', 'gap'), row('x')], [notice(1), notice(2)], anchors, true))).toEqual(['gap-above', 'x']);
  expect(shape(placeNotices([row('x'), row('y')], [notice(1), notice(2)], anchors, true))).toEqual(['2', 'x', 'y', '1']);
});
