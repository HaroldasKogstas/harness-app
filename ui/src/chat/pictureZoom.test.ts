import { expect, test } from 'vitest';
import { editorCap } from '../promptHeight.ts';
import { fitView, zoomAt, type PictureView } from './pictureZoom.ts';

const under = (view: PictureView, at: { x: number; y: number }) => ({ x: (at.x - view.x) / view.scale, y: (at.y - view.y) / view.scale });

test('a zoom step keeps the point of the picture under the mouse pointer, stays between 25% and 800%, and goes back to the fit size at 100%', () => {
  let view = fitView;
  for (const at of [{ x: 100, y: 50 }, { x: 300, y: 20 }, { x: 7, y: 400 }]) {
    const before = under(view, at);
    view = zoomAt(view, 1, at);
    expect(under(view, at).x).toBeCloseTo(before.x);
    expect(under(view, at).y).toBeCloseTo(before.y);
  }
  expect(view.scale).toBeCloseTo(1.331);
  for (let index = 0; index < 3; index++) view = zoomAt(view, -1, { x: 50, y: 50 });
  expect(view).toEqual(fitView);
  for (let index = 0; index < 40; index++) view = zoomAt(view, 1, { x: 10, y: 10 });
  expect(view.scale).toBe(8);
  for (let index = 0; index < 80; index++) view = zoomAt(view, -1, { x: 10, y: 10 });
  expect(view.scale).toBe(0.25);
  for (let index = 0; index < 14; index++) view = zoomAt(view, 1, { x: 10, y: 10 });
  expect(view.scale).toBeLessThan(1);
  view = zoomAt(view, 1, { x: 10, y: 10 });
  expect(view).toEqual(fitView);
});

test('the text of the Prompt box gets the room that leaves the chat 60% of the chat view, and never less than its floor of 3 lines', () => {
  expect(editorCap({ view: 1000, rest: 100, floor: 78 })).toBe(300);
  expect(editorCap({ view: 1000, rest: 400, floor: 78 })).toBe(78);
  expect(editorCap({ view: 300, rest: 90, floor: 78 })).toBe(78);
});
