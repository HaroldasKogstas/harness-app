type Draw = (time: number) => void;
type Drawing = { draw: Draw; gap: number; drawn: number };
type Page = { requestAnimationFrame(draw: Draw): number; cancelAnimationFrame(frame: number): void };

export const frameMs = 1000 / 30;
export const lateMs = 100;
export const paceMs = 3000;
export const slowGap = 500;
const earlyMs = 6;
const longestWait = 1000;

export function framePace(): (wait: number) => boolean {
  let slow = false;
  let sum = 0;
  return (wait) => {
    const late = wait > lateMs;
    if (slow) sum = late ? 0 : sum + slowGap;
    else sum = late ? sum + Math.min(wait, longestWait) : Math.max(0, sum - 4 * frameMs);
    if (sum >= paceMs) {
      slow = !slow;
      sum = 0;
    }
    return slow;
  };
}

const page = globalThis as unknown as Page;
const drawings = new Set<Drawing>();
const waiting = new Set<Draw>();
let timer: ReturnType<typeof setTimeout> | undefined;
let frame = 0;
let soon = 0;
let asked = 0;
let running = true;
let drawingNow = false;
let slow = false;
let pace = framePace();
let batch = (draw: () => void): void => draw();

const gapOf = (drawing: Drawing): number => (slow ? Math.max(slowGap, drawing.gap) : drawing.gap);

function plan(time: number): void {
  clearTimeout(timer);
  timer = undefined;
  if (!running || frame !== 0 || drawings.size === 0) return;
  const next = Math.min(...[...drawings].map((drawing) => drawing.drawn + gapOf(drawing))) - time;
  timer = setTimeout(() => {
    timer = undefined;
    asked = performance.now();
    frame = page.requestAnimationFrame(run);
  }, Math.max(0, next - earlyMs - (performance.now() - time)));
}

function askSoon(): void {
  if (!running || drawingNow || soon !== 0 || waiting.size === 0) return;
  soon = page.requestAnimationFrame((time) => {
    soon = 0;
    drawAll(time, []);
  });
}

function drawAll(time: number, due: readonly Drawing[]): void {
  drawingNow = true;
  try {
    if (due.length > 0) {
      batch(() => {
        for (const drawing of due) if (drawings.has(drawing)) drawing.draw(time);
      });
    }
    if (waiting.size === 0) return;
    batch(() => {
      for (const draw of [...waiting]) if (waiting.delete(draw)) draw(time);
    });
  } finally {
    drawingNow = false;
    askSoon();
  }
}

function run(time: number): void {
  frame = 0;
  slow = pace(performance.now() - asked);
  const past = [...drawings].filter((drawing) => time - drawing.drawn >= gapOf(drawing) - frameMs / 2);
  const rare = past.length > 0 && past.every((drawing) => gapOf(drawing) > 2 * frameMs);
  const due = rare ? [...drawings].filter((drawing) => time - drawing.drawn >= gapOf(drawing) / 2) : past;
  for (const drawing of due) drawing.drawn = time;
  plan(time);
  drawAll(time, due);
}

export function drawSoon(draw: Draw): () => void {
  waiting.add(draw);
  askSoon();
  return () => void waiting.delete(draw);
}

export function batchFrames(next: (draw: () => void) => void): void {
  batch = next;
}

export function runFrames(next: boolean): void {
  running = next;
  if (next) {
    askSoon();
    return plan(performance.now());
  }
  clearTimeout(timer);
  page.cancelAnimationFrame(frame);
  page.cancelAnimationFrame(soon);
  timer = undefined;
  frame = 0;
  soon = 0;
  slow = false;
  pace = framePace();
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
