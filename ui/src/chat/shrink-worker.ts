import type { Size } from './pictureZoom.ts';
import { boxFor, cropFor, shrinkPixels } from './shrink.ts';

export type ThumbBox = Size | { height: number; least: number; most: number };
export type ShrinkAsk = { id: number; src: string; box: ThumbBox; tag: string | null };
export type ShrinkAnswer = { id: number } & ({ kind: 'made'; bitmap: ImageBitmap; natural: Size; tag: string | null } | { kind: 'same' } | { kind: 'gone' } | { kind: 'broken' });

const mostPixels = 32e6;
const pixelsFrom = 3;

async function shrink(picture: ImageBitmap, to: Size): Promise<ImageBitmap> {
  const crop = cropFor(picture, to);
  const less = Math.min(1, Math.sqrt(mostPixels / (crop.width * crop.height)));
  const grows = crop.width <= to.width;
  const size = grows ? to : { width: Math.max(to.width, Math.round(crop.width * less)), height: Math.max(to.height, Math.round(crop.height * less)) };
  const canvas = new OffscreenCanvas(size.width, size.height);
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  if (pen === null) throw new Error('No canvas');
  pen.imageSmoothingQuality = 'high';
  pen.imageSmoothingEnabled = crop.width * pixelsFrom > to.width;
  pen.drawImage(picture, crop.x, crop.y, crop.width, crop.height, 0, 0, size.width, size.height);
  if (grows) return canvas.transferToImageBitmap();
  return createImageBitmap(new ImageData(shrinkPixels(pen.getImageData(0, 0, size.width, size.height).data, size, to), to.width, to.height));
}

async function answer({ id, src, box, tag }: ShrinkAsk): Promise<ShrinkAnswer> {
  const response = await fetch(src).catch(() => null);
  if (response === null || !response.ok) return { id, kind: response?.status === 404 ? 'gone' : 'broken' };
  const newTag = response.headers.get('ETag');
  if (tag !== null && newTag === tag) {
    void response.body?.cancel();
    return { id, kind: 'same' };
  }
  try {
    const picture = await createImageBitmap(await response.blob());
    const natural = { width: picture.width, height: picture.height };
    const bitmap = await shrink(picture, 'least' in box ? boxFor(natural, box.height, box.least, box.most) : box);
    picture.close();
    return { id, kind: 'made', bitmap, natural, tag: newTag };
  } catch {
    return { id, kind: 'broken' };
  }
}

const port = self as unknown as { onmessage: ((event: MessageEvent<ShrinkAsk>) => void) | null; postMessage(message: ShrinkAnswer, transfer: Transferable[]): void };

port.onmessage = (event) => {
  void answer(event.data).then((made) => port.postMessage(made, made.kind === 'made' ? [made.bitmap] : []));
};
