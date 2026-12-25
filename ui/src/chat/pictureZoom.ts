export type Size = { width: number; height: number };
export type Point = { x: number; y: number };
export type PictureView = { scale: number; x: number; y: number };

const most = 20;
const least = 0.1;

export const zoomStep = (percent: number): number => 1 + percent / 100;

export const wheelStep = (percent: number, notches: number): number => zoomStep(percent) ** -notches;

export function fitScale(picture: Size, stage: Size, margin: number): number {
  if (picture.width <= stage.width && picture.height <= stage.height) return 1;
  return Math.min(1, Math.max(1, stage.width - 2 * margin) / picture.width, Math.max(1, stage.height - 2 * margin) / picture.height);
}

export function swipeStep(moved: number, width: number, speed: number): -1 | 0 | 1 {
  if (Math.abs(moved) < width * 0.3 && !(Math.abs(speed) > 0.4 && moved * speed > 0 && Math.abs(moved) > 24)) return 0;
  return moved < 0 ? 1 : -1;
}

const inside = (at: number, picture: number, stage: number): number => (picture <= stage ? (stage - picture) / 2 : Math.min(0, Math.max(stage - picture, at)));

export const keepInView = (view: PictureView, picture: Size, stage: Size): PictureView => ({
  scale: view.scale,
  x: inside(view.x, picture.width * view.scale, stage.width),
  y: inside(view.y, picture.height * view.scale, stage.height),
});

export function zoomTo(view: PictureView, scale: number, at: Point, picture: Size, stage: Size): PictureView {
  const ratio = scale / view.scale;
  return keepInView({ scale, x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio }, picture, stage);
}

export function nextScale(from: number, step: number, fit: number): number {
  const to = Math.min(most, Math.max(Math.min(least, fit), from * step));
  const stops = [fit, 1].filter((stop) => (to > from ? stop > from * 1.001 && stop < to * 1.001 : stop < from * 0.999 && stop > to * 0.999));
  return stops.length === 0 ? to : to > from ? Math.min(...stops) : Math.max(...stops);
}

export function panBy(view: PictureView, wheel: { deltaX: number; deltaY: number; shiftKey: boolean }, picture: Size, stage: Size): PictureView {
  const wide = picture.width * view.scale > stage.width;
  const high = picture.height * view.scale > stage.height;
  const aside = wheel.deltaX === 0 && (wheel.shiftKey || (wide && !high));
  const [dx, dy] = aside ? [wheel.deltaY, 0] : [wheel.deltaX, wheel.deltaY];
  return keepInView({ ...view, x: view.x - dx, y: view.y - dy }, picture, stage);
}
