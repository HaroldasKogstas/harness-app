import type { Size } from './pictureZoom.ts';

export type Crop = { x: number; y: number; width: number; height: number };

export function cropFor(picture: Size, box: Size): Crop {
  const ratio = Math.min(picture.width / box.width, picture.height / box.height);
  const [width, height] = [box.width * ratio, box.height * ratio];
  return { x: (picture.width - width) / 2, y: (picture.height - height) / 2, width, height };
}

type Span = { from: number; weights: Float32Array };

function spansOf(from: number, to: number): Span[] {
  const step = from / to;
  return Array.from({ length: to }, (_, index) => {
    const [start, end] = [index * step, Math.min(from, (index + 1) * step)];
    const first = Math.floor(start);
    const last = Math.max(first + 1, Math.ceil(end - 1e-6));
    return { from: first, weights: Float32Array.from({ length: last - first }, (_none, at) => (Math.min(end, first + at + 1) - Math.max(start, first + at)) / (end - start)) };
  });
}

export function shrinkPixels(source: Uint8ClampedArray, from: Size, to: Size): Uint8ClampedArray<ArrayBuffer> {
  const columns = spansOf(from.width, to.width);
  const rows = spansOf(from.height, to.height);
  const out = new Uint8ClampedArray(to.width * to.height * 4);
  const line = new Float32Array(from.width * 4);
  rows.forEach((row, y) => {
    line.fill(0);
    row.weights.forEach((weight, index) => {
      let read = (row.from + index) * from.width * 4;
      for (let write = 0; write < line.length; write += 4, read += 4) {
        const alpha = (source[read + 3] as number) * weight;
        (line[write] as number) += (source[read] as number) * alpha;
        (line[write + 1] as number) += (source[read + 1] as number) * alpha;
        (line[write + 2] as number) += (source[read + 2] as number) * alpha;
        (line[write + 3] as number) += alpha;
      }
    });
    columns.forEach((column, x) => {
      let [red, green, blue, alpha] = [0, 0, 0, 0];
      column.weights.forEach((weight, index) => {
        const read = (column.from + index) * 4;
        red += (line[read] as number) * weight;
        green += (line[read + 1] as number) * weight;
        blue += (line[read + 2] as number) * weight;
        alpha += (line[read + 3] as number) * weight;
      });
      if (alpha <= 0) return;
      const write = (y * to.width + x) * 4;
      out[write] = red / alpha;
      out[write + 1] = green / alpha;
      out[write + 2] = blue / alpha;
      out[write + 3] = alpha;
    });
  });
  return out;
}

export function boxFor(picture: Size, height: number, least: number, most: number): Size {
  return { width: Math.max(1, Math.round(height * Math.min(most, Math.max(least, picture.width / picture.height)))), height: Math.max(1, Math.round(height)) };
}
