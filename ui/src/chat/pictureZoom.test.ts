import { expect, test } from 'vitest';
import { editorCap } from '../promptHeight.ts';
import { fitScale, keepInView, nextScale, panBy, swipeStep, wheelStep, zoomTo, type PictureView } from './pictureZoom.ts';

const picture = { width: 2000, height: 1000 };
const stage = { width: 1000, height: 800 };
const under = (view: PictureView, at: { x: number; y: number }) => ({ x: (at.x - view.x) / view.scale, y: (at.y - view.y) / view.scale });

test('the fit scale leaves the margin, and it never makes a small picture larger than 100%', () => {
  expect(fitScale(picture, stage, 20)).toBeCloseTo(0.48);
  expect(fitScale({ width: 1000, height: 10000 }, stage, 0)).toBeCloseTo(0.08);
  expect(fitScale({ width: 990, height: 400 }, stage, 20)).toBe(1);
  expect(fitScale({ width: 16, height: 16 }, stage, 20)).toBe(1);
});

test('a swipe goes on after a third of the width or with a fast flick, and a flick back stays', () => {
  expect(swipeStep(-130, 360, 0)).toBe(1);
  expect(swipeStep(130, 360, 0)).toBe(-1);
  expect(swipeStep(-60, 360, -0.1)).toBe(0);
  expect(swipeStep(-60, 360, -0.8)).toBe(1);
  expect(swipeStep(-60, 360, 0.8)).toBe(0);
  expect(swipeStep(-12, 360, -0.8)).toBe(0);
});

test('a zoom keeps the point of the picture under the mouse pointer while the picture covers the view', () => {
  let view = keepInView({ scale: 1, x: -300, y: -100 }, picture, stage);
  for (const at of [{ x: 500, y: 400 }, { x: 300, y: 500 }, { x: 700, y: 300 }]) {
    const before = under(view, at);
    view = zoomTo(view, view.scale * 1.25, at, picture, stage);
    expect(under(view, at).x).toBeCloseTo(before.x);
    expect(under(view, at).y).toBeCloseTo(before.y);
  }
});

test('the edge of a large picture stops at the edge of the view, and a small picture stays in the middle', () => {
  expect(keepInView({ scale: 1, x: 300, y: -900 }, picture, stage)).toEqual({ scale: 1, x: 0, y: -200 });
  expect(keepInView({ scale: 0.5, x: -4000, y: 4000 }, picture, stage)).toEqual({ scale: 0.5, x: 0, y: 150 });
});

test('the wheel zooms by its notches: one notch by the percent of the setting, and ten tenths of a notch by the same', () => {
  expect(wheelStep(25, -1)).toBeCloseTo(1.25);
  expect(wheelStep(25, 1)).toBeCloseTo(0.8);
  expect(wheelStep(60, -3)).toBeCloseTo(1.6 ** 3);
  expect(wheelStep(25, -0.1) ** 10).toBeCloseTo(1.25);
});

test('a zoom stops at the fit size and at 100% on its way, and it stays between 10% and 2000%', () => {
  expect(nextScale(0.45, 1.25, 0.48)).toBe(0.48);
  expect(nextScale(0.48, 1.25, 0.48)).toBeCloseTo(0.6);
  expect(nextScale(0.9, 1.25, 0.48)).toBe(1);
  expect(nextScale(1.1, 0.8, 0.48)).toBe(1);
  expect(nextScale(1, 0.8, 0.48)).toBeCloseTo(0.8);
  expect(nextScale(0.5, 4, 0.48)).toBe(1);
  expect(nextScale(18, 1.25, 0.48)).toBe(20);
  expect(nextScale(0.11, 0.5, 0.48)).toBe(0.1);
  expect(nextScale(0.05, 0.5, 0.04)).toBe(0.04);
});

test('the wheel moves a large picture up and down, Shift and the wheel to the side, a touchpad both ways, and a wide picture that is not high to the side', () => {
  const from = { scale: 1, x: -300, y: -100 };
  expect(panBy(from, { deltaX: 0, deltaY: 50, shiftKey: false }, picture, stage)).toEqual({ scale: 1, x: -300, y: -150 });
  expect(panBy(from, { deltaX: 0, deltaY: 50, shiftKey: true }, picture, stage)).toEqual({ scale: 1, x: -350, y: -100 });
  expect(panBy(from, { deltaX: 100, deltaY: 0, shiftKey: true }, picture, stage)).toEqual({ scale: 1, x: -400, y: -100 });
  expect(panBy(from, { deltaX: 10, deltaY: 20, shiftKey: false }, picture, stage)).toEqual({ scale: 1, x: -310, y: -120 });
  expect(panBy({ scale: 0.7, x: -100, y: 50 }, { deltaX: 0, deltaY: 100, shiftKey: false }, picture, stage)).toEqual({ scale: 0.7, x: -200, y: 50 });
  expect(panBy({ scale: 0.4, x: 100, y: 200 }, { deltaX: 0, deltaY: 100, shiftKey: false }, picture, stage)).toEqual({ scale: 0.4, x: 100, y: 200 });
});

test('the text of the Prompt box gets the room that leaves the chat 60% of the chat view, and never less than its floor of 3 lines', () => {
  expect(editorCap({ view: 1000, rest: 100, floor: 78 })).toBe(300);
  expect(editorCap({ view: 1000, rest: 400, floor: 78 })).toBe(78);
  expect(editorCap({ view: 300, rest: 90, floor: 78 })).toBe(78);
});
