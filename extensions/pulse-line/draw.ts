import type { ClockGap } from '@harness/extension-api';
import type { Overlap, PulseView } from './shared.ts';

export const msPerPx = 30;
const tallPx = 60;
const chartMs = 30_000;
const chartSteps = [15, 25, 50, 75, 100, 150, 250, 500, 750, 1000];
const sampleStep = 1.5;
const gridMs = 250;
export const nearPx = 4;
export const padSamples = 3;
export const lagMs = 750;
export const peerLateMs = 750;
const markRowPx = 11;
const wordRowPx = 12;

export type PulseLine = { series: PulseView | null; color: string; late: number };

export const endOf = (lines: readonly PulseLine[]): number => Math.max(-Infinity, ...lines.map((line) => line.series?.end ?? -Infinity));

export function timeOf(lines: readonly PulseLine[], now: number, reduced = false): number {
  const end = endOf(lines);
  const time = now - lagMs - Math.max(0, ...lines.map((line) => line.late));
  if (end === -Infinity) return reduced ? now : time;
  return reduced ? end : Math.min(time, end);
}

const moved = (series: PulseView, gap: number): PulseView => ({
  ...series,
  end: series.end + gap,
  marks: series.marks.map((mark) => ({ ...mark, at: mark.at + gap })),
  spans: series.spans.map((span) => ({ ...span, from: span.from + gap, to: span.to === null ? null : span.to + gap })),
});

export const onClock = (series: PulseView | null | undefined, { gap, late }: ClockGap): Omit<PulseLine, 'color'> => ({ series: series == null || gap === 0 ? (series ?? null) : moved(series, gap), late });

export function valueAt(series: PulseView | null, time: number): { rate: number; state: string | null } {
  if (series === null) return { rate: 0, state: null };
  const span = series.spans.find((each) => each.from <= time && (each.to === null || time < each.to));
  return { rate: Math.round(rateAt(series, time)), state: span?.label ?? null };
}

export function markRows(marks: ReadonlyArray<{ x: number; wide: number }>, count = 3): number[] {
  const edges = new Array<number>(count).fill(-Infinity);
  return marks.map(({ x, wide }) => {
    const row = edges.findIndex((edge) => x - 3 - wide >= edge + 4);
    for (let below = 0; below <= Math.max(0, row); below++) edges[below] = x;
    return row;
  });
}

export function formatTokens(count: number): string {
  if (count < 1000) return String(Math.round(count));
  if (count < 999_950) return `${(count / 1000).toFixed(1)}k`;
  return `${(count / 1_000_000).toFixed(1)}M`;
}

export function rateAt(series: PulseView, time: number): number {
  const count = series.rates.length;
  if (count === 0) return 0;
  const first = series.end - (count - 1) * series.step;
  if (time >= series.end) return series.rates[count - 1] ?? 0;
  if (time <= first + series.step && count * series.step >= chartMs - series.step) return series.rates[1] ?? 0;
  if (time < first - series.step) return 0;
  const place = (time - first) / series.step;
  const low = Math.floor(place);
  const part = (1 - Math.cos((place - low) * Math.PI)) / 2;
  const a = low < 0 ? 0 : (series.rates[low] ?? 0);
  const b = series.rates[low + 1] ?? a;
  return a + (b - a) * part;
}

export function sampleTimes(from: number, to: number, perPx: number): number[] {
  const parts = Math.ceil(gridMs / (sampleStep * perPx));
  const times = [from];
  for (let slot = Math.floor((from * parts) / gridMs) + 1; (slot * gridMs) / parts < to; slot++) times.push((slot * gridMs) / parts);
  times.push(to);
  return times;
}

export type Stretch = { from: number; to: number; glow: boolean };

export function stretchesOf(lines: ReadonlyArray<readonly number[]>, front: number | null): Stretch[][] {
  return lines.map((line, at) => {
    const count = line.length;
    if (at === front) return count === 0 ? [] : [{ from: 0, to: count - 1, glow: true }];
    const close = line.map((height, index) => lines.some((other, place) => place !== at && Math.abs((other[index] ?? 0) - height) <= nearPx));
    const runs: Array<{ from: number; to: number; over: boolean }> = [];
    for (let index = 0; index < count; index++) {
      const over = close.slice(Math.max(0, index - padSamples), index + padSamples + 1).includes(true);
      const last = runs.at(-1);
      if (last?.over === over) last.to = index;
      else runs.push({ from: index, to: index, over });
    }
    return runs.map((run) => ({ from: run.from, to: Math.min(count - 1, run.to + 1), glow: !run.over }));
  });
}

export const frontOf = (overlap: Overlap, session: boolean): number | null => (!session || overlap === 'both' ? null : overlap === 'session' ? 0 : 1);

export function orderOf(count: number, front: number | null): number[] {
  const order = Array.from({ length: count }, (_, index) => count - 1 - index);
  return front === null ? order : [...order.filter((index) => index < front), ...order.filter((index) => index >= front)];
}

export const tallScale = 40;
const labelShare = 0.3;

export function frameOf(height: number): { pad: number; base: number; height: number } {
  return { pad: height >= tallPx ? 10 : 4, base: height - 2, height };
}

function drawScale(context: CanvasRenderingContext2D, top: number, width: number, frame: { pad: number; base: number; height: number }, color: (name: string) => string): void {
  const text = `${top} tok/s`;
  if (context.measureText(text).width > width * labelShare) return;
  context.fillStyle = color('--faint');
  context.textBaseline = 'top';
  context.fillText(text, 2, frame.pad + 1);
  if (frame.height < tallScale) return;
  context.textBaseline = 'bottom';
  context.fillText('0', 2, frame.base - 1);
}

export function drawPulse(canvas: HTMLCanvasElement, lines: readonly PulseLine[], time: number, scale = true): boolean {
  return drawLines(canvas, lines, null, time, false, scale);
}

export function drawChart(canvas: HTMLCanvasElement, lines: readonly PulseLine[], front: number | null, time: number): boolean {
  return drawLines(canvas, lines, front, time, true, true);
}

function drawLines(canvas: HTMLCanvasElement, lines: readonly PulseLine[], front: number | null, time: number, chart: boolean, scale: boolean): boolean {
  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width === 0 || height === 0) return false;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const context = canvas.getContext('2d');
  if (context === null) return false;
  const style = getComputedStyle(canvas);
  const color = (name: string): string => style.getPropertyValue(name).trim();
  const paint = (value: string): string => (value.startsWith('--') ? color(value) : value);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);

  const font = `${chart ? 9 : 8}px ${color('--font-mono') || 'monospace'}`;
  context.font = font;
  const tall = chart || height >= tallPx;
  const lineWidth = chart ? 1.6 : tall ? 1.8 : 1.2;
  const right = width - lineWidth * 2.6;
  const from = time - (chart ? chartMs : right * msPerPx);
  let top = 60;
  let moving = false;
  for (const { series } of lines) {
    if (series === null) continue;
    for (let index = 0; index < series.rates.length; index++) {
      const at = series.end - (series.rates.length - 1 - index) * series.step;
      const rate = series.rates[index] ?? 0;
      if (at >= from - series.step && rate > 0) {
        moving = true;
        top = Math.max(top, Math.ceil(rate / 30) * 30);
      }
    }
    if (series.marks.some((mark) => mark.at >= from) || (chart && series.spans.some((span) => (span.to ?? Infinity) >= from))) moving = true;
  }
  top = 4 * (chartSteps.find((each) => each * 4 >= top) ?? Math.ceil(top / 4000) * 1000);
  const left = chart ? Math.ceil(context.measureText(String(top)).width) + 6 : 0;
  const plot = right - left;
  const perPx = chart ? chartMs / plot : msPerPx;

  const pad = chart ? wordRowPx + 8 : tall ? 10 : 4;
  const base = chart ? height - 14 : height - 2;
  const room = base - pad;
  const xOf = (at: number): number => right - (time - at) / perPx;
  const yOf = (series: PulseView | null, at: number): number => base - Math.min(1.05, series === null ? 0 : rateAt(series, at) / top) * room;

  if (chart) {
    context.lineWidth = 1;
    context.strokeStyle = color('--line');
    context.fillStyle = color('--faint');
    context.beginPath();
    context.textAlign = 'right';
    context.textBaseline = 'middle';
    for (let part = 0; part <= 4; part++) {
      const y = Math.round(base - (room * part) / 4) + 0.5;
      context.moveTo(left, y);
      context.lineTo(width, y);
      context.fillText(String(Math.round((top * part) / 4)), left - 4, y);
    }
    context.textAlign = 'center';
    context.textBaseline = 'bottom';
    const labelEvery = Math.max(1, Math.ceil((context.measureText('-25s').width + 6) / (5000 / perPx)));
    for (let back = 5000; back < chartMs; back += 5000) {
      const x = Math.round(xOf(time - back)) + 0.5;
      context.moveTo(x, pad);
      context.lineTo(x, base);
      if ((back / 5000) % labelEvery === 0) context.fillText(`-${back / 1000}s`, x, height);
    }
    context.stroke();
  } else if (scale) drawScale(context, top, width, frameOf(height), color);

  const banded = lines[0];
  if (chart && banded?.series != null) {
    context.textAlign = 'left';
    context.textBaseline = 'top';
    for (const span of banded.series.spans) {
      const low = Math.max(left, xOf(span.from));
      const high = Math.min(right, xOf(Math.min(span.to ?? time, time)));
      if (high <= low) continue;
      context.globalAlpha = 0.07;
      context.fillStyle = paint(banded.color);
      context.fillRect(low, 0, high - low, base);
      context.globalAlpha = 1;
      context.fillStyle = color('--faint');
      if (context.measureText(span.label).width + 8 <= high - low) context.fillText(span.label, low + 4, 3);
    }
  }

  const times = sampleTimes(from, time, perPx);
  const xs = times.map(xOf);
  const samples = lines.map((line) => times.map((at) => yOf(line.series, at)));
  const parts = stretchesOf(samples, front);
  for (const index of orderOf(lines.length, front)) {
    const line = lines[index];
    const ys = samples[index] ?? [];
    const stretches = parts[index] ?? [];
    if (line === undefined) continue;
    const accent = paint(line.color);
    const gradient = context.createLinearGradient(left, 0, width, 0);
    gradient.addColorStop(0, 'transparent');
    gradient.addColorStop(chart ? 0.12 : 0.3, accent);
    gradient.addColorStop(1, accent);
    context.strokeStyle = gradient;
    context.lineWidth = lineWidth;
    context.lineJoin = 'round';
    context.shadowColor = accent;
    for (const stretch of stretches) {
      context.beginPath();
      for (let at = stretch.from; at <= stretch.to; at++) {
        if (at === stretch.from) context.moveTo(xs[at] ?? left, ys[at] ?? base);
        else context.lineTo(xs[at] ?? left, ys[at] ?? base);
      }
      context.shadowBlur = stretch.glow ? 7 : 0;
      context.stroke();
    }
    context.shadowBlur = 0;
    if (!stretches.some((stretch) => stretch.to === ys.length - 1)) continue;

    const endY = yOf(line.series, time);
    context.globalAlpha = 0.3;
    context.fillStyle = accent;
    context.beginPath();
    context.arc(right, endY, lineWidth * 2.6, 0, Math.PI * 2);
    context.fill();
    context.globalAlpha = 1;
    context.fillStyle = color('--text');
    context.beginPath();
    context.arc(right, endY, lineWidth * 1.3, 0, Math.PI * 2);
    context.fill();
  }

  if (chart || tall) {
    const key = (mark: { at: number; tokens: number }): string => `${mark.at}:${mark.tokens}`;
    const own = new Set((lines[0]?.series?.marks ?? []).map(key));
    const marks = lines
      .flatMap((line, index) => (line.series?.marks ?? []).filter((mark) => index === 0 || !own.has(key(mark))).map((mark) => ({ ...mark, accent: paint(line.color) })))
      .sort((a, b) => a.at - b.at);
    context.font = font;
    context.textAlign = 'right';
    context.textBaseline = 'top';
    context.lineWidth = 1.5;
    const labels = marks.map((mark) => {
      const text = `+${formatTokens(mark.tokens)}`;
      return { text, x: xOf(mark.at), wide: context.measureText(text).width };
    });
    const rows = markRows(labels);
    for (const [index, mark] of marks.entries()) {
      const { text, wide } = labels[index] ?? { text: '', wide: 0 };
      const row = rows[index] ?? -1;
      const x = Math.round(xOf(mark.at)) + 0.5;
      const start = x - 3 - wide;
      if (x < left || x > right + 1) continue;
      context.globalAlpha = 0.9 * Math.min(1, (x - left) / 24);
      context.strokeStyle = mark.accent;
      context.fillStyle = mark.accent;
      context.beginPath();
      context.moveTo(x, pad);
      context.lineTo(x, pad + 6 + Math.max(0, row) * markRowPx);
      context.stroke();
      if (row < 0 || start < left) continue;
      context.globalAlpha = 0.9 * Math.min(1, (start - left) / 24);
      context.fillText(text, x - 3, pad + row * markRowPx);
    }
    context.globalAlpha = 1;
  }

  return moving;
}
