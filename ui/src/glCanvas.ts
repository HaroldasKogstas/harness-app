import { recordGl, type GlAnswer, type GlAsk, type GlSurface } from '@harness/protocol/gl-calls';

const mostWaiting = 2;
const fastMs = 250;
const pictures = new Map<number, (answer: GlAnswer) => void>();
let worker: Worker | undefined;
let last = 0;

function workerNow(): Worker {
  if (worker !== undefined) return worker;
  worker = new Worker(new URL('./glWorker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<GlAnswer>) => pictures.get(data.id)?.(data);
  return worker;
}

export function cardIsFast(): Promise<boolean> {
  if (typeof Worker === 'undefined') return Promise.resolve(false);
  const id = ++last;
  return new Promise((resolve) => {
    pictures.set(id, ({ ms = fastMs }) => {
      pictures.delete(id);
      resolve(ms < fastMs);
    });
    workerNow().postMessage({ id, probe: true } satisfies GlAsk);
  });
}

export function openGl(canvas: HTMLCanvasElement): GlSurface {
  const id = ++last;
  const to = workerNow();
  const send = (ask: GlAsk, moved: Transferable[] = []): void => to.postMessage(ask, moved);
  const paper = canvas.transferControlToOffscreen();
  send({ id, canvas: paper }, [paper]);
  let waiting = 0;
  let next: (() => void) | null = null;
  pictures.set(id, ({ event }) => {
    if (event !== undefined) return void canvas.dispatchEvent(new Event(event));
    waiting--;
    const again = next;
    next = null;
    again?.();
  });
  return {
    ...recordGl((calls) => {
      waiting++;
      send({ id, calls });
    }),
    behind(again) {
      if (waiting < mostWaiting) return false;
      next = again;
      return true;
    },
    end() {
      pictures.delete(id);
      send({ id, end: true });
    },
  };
}
