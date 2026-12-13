export type PictureView = { scale: number; x: number; y: number };

export const fitView: PictureView = { scale: 1, x: 0, y: 0 };

const step = 1.1;
const least = 0.25;
const most = 8;

export function zoomAt(view: PictureView, way: 1 | -1, at: { x: number; y: number }): PictureView {
  const raw = Math.min(most, Math.max(least, view.scale * step ** way));
  if (Math.abs(raw - 1) < 0.001 || (view.scale < 1 && raw > 1) || (view.scale > 1 && raw < 1)) return fitView;
  const ratio = raw / view.scale;
  return { scale: raw, x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio };
}

export const isFit = (view: PictureView): boolean => view.scale === 1 && view.x === 0 && view.y === 0;
