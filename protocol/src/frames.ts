type Draw = (time: number) => void;
type Drawing = { draw: Draw; gap: number; drawn: number };
type Page = { requestAnimationFrame(draw: Draw): number; cancelAnimationFrame(frame: number): void };

export const frameMs = 1000 / 30;
const earlyMs = 6;

const page = globalThis as unknown as Page;
const drawings = new Set<Drawing>();
let timer: ReturnType<typeof setTimeout> | undefined;
let frame = 0;
let running = true;
let batch = (draw: () => void): void => draw();

function plan(time: number): void {
  clearTimeout(timer);
  timer = undefined;
  if (!running || frame !== 0 || drawings.size === 0) return;
  const next = Math.min(...[...drawings].map((drawing) => drawing.drawn + drawing.gap)) - time;
  timer = setTimeout(() => {
    timer = undefined;
    frame = page.requestAnimationFrame(run);
  }, Math.max(0, next - earlyMs - (performance.now() - time)));
}

function run(time: number): void {
  frame = 0;
  const past = [...drawings].filter((drawing) => time - drawing.drawn >= drawing.gap - frameMs / 2);
  const slow = past.length > 0 && past.every((drawing) => drawing.gap > 2 * frameMs);
  const due = slow ? [...drawings].filter((drawing) => time - drawing.drawn >= drawing.gap / 2) : past;
  for (const drawing of due) drawing.drawn = time;
  plan(time);
  batch(() => {
    for (const drawing of due) if (drawings.has(drawing)) drawing.draw(time);
  });
}

export function batchFrames(next: (draw: () => void) => void): void {
  batch = next;
}

export function runFrames(next: boolean): void {
  running = next;
  if (next) return plan(performance.now());
  clearTimeout(timer);
  page.cancelAnimationFrame(frame);
  timer = undefined;
  frame = 0;
}

export function onFrame(draw: Draw, gap = frameMs): () => void {
  const now = performance.now();
  const drawing: Drawing = { draw, gap: Math.max(frameMs, gap), drawn: now };
  drawings.add(drawing);
  plan(now);
  return () => {
    drawings.delete(drawing);
    if (drawings.size > 0) return;
    clearTimeout(timer);
    page.cancelAnimationFrame(frame);
    timer = undefined;
    frame = 0;
  };
}
