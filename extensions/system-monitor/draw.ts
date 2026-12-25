import type { SystemHistory } from '@harness/extension-api';
import { valueAt } from './series.ts';

export type Track = { series: SystemHistory | null; gap: number; late: number };

export type GraphLine = { key: string; color: string; track: Track; top?: number };

export type Graph = { lines: readonly GraphLine[]; range: number; top: number };

export function lagOf(tracks: readonly Track[]): number | null {
  const steps = tracks.flatMap(({ series }) => (series === null ? [] : [series.step]));
  return steps.length === 0 ? null : Math.max(...steps) * 1.5 + Math.max(...tracks.map((track) => track.late));
}

export type Scale = { top: string; short: string; bottom: string; span: number; font: number };

const sampleStep = 1.5;
const timeSteps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600].map((seconds) => seconds * 1000);
const columnPx = 48;
export const tallGraph = 40;

export function gridOf(width: number, height: number, span: number): { rows: number; step: number } {
  return { rows: height >= tallGraph ? 4 : 2, step: timeSteps.find((each) => each < span && (each / span) * width >= columnPx) ?? span };
}

type Box = { x: number; y: number; width: number; height: number };

function prepare(canvas: HTMLCanvasElement): { context: CanvasRenderingContext2D; width: number; height: number; color(name: string): string } | null {
  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width === 0 || height === 0) return null;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const context = canvas.getContext('2d');
  if (context === null) return null;
  const style = getComputedStyle(canvas);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  return { context, width, height, color: (name) => (name.startsWith('--') ? style.getPropertyValue(name).trim() : name) };
}

function plot(context: CanvasRenderingContext2D, graph: Graph, box: Box, time: number, color: (name: string) => string, thin: boolean): void {
  const base = box.y + box.height - 1;
  const room = box.height - (thin ? 2 : 4);
  const lineWidth = thin ? 1 : 1.5;
  for (let order = graph.lines.length - 1; order >= 0; order--) {
    const line = graph.lines[order];
    if (line === undefined || line.track.series === null) continue;
    const { series, gap } = line.track;
    const from = time - gap - graph.range;
    const top = line.top ?? graph.top;
    const accent = color(line.color);
    const runs: Array<Array<[number, number]>> = [];
    let run: Array<[number, number]> = [];
    for (let x = 0; x <= box.width + 0.01; x += sampleStep) {
      const value = valueAt(series, line.key, from + (x / box.width) * graph.range);
      if (value === null) {
        if (run.length > 0) runs.push(run);
        run = [];
        continue;
      }
      run.push([box.x + Math.min(x, box.width), base - Math.min(1, Math.max(0, value / top)) * room]);
    }
    if (run.length > 0) runs.push(run);
    const fade = context.createLinearGradient(box.x, 0, box.x + box.width, 0);
    fade.addColorStop(0, 'transparent');
    fade.addColorStop(thin ? 0.04 : 0.08, accent);
    fade.addColorStop(1, accent);
    for (const points of runs) {
      const first = points[0];
      const last = points.at(-1);
      if (first === undefined || last === undefined) continue;
      context.beginPath();
      context.moveTo(first[0], base);
      for (const [x, y] of points) context.lineTo(x, y);
      context.lineTo(last[0], base);
      context.closePath();
      const fill = context.createLinearGradient(0, box.y, 0, base);
      fill.addColorStop(0, accent);
      fill.addColorStop(1, 'transparent');
      context.globalAlpha = graph.lines.length > 1 ? 0.12 : 0.2;
      context.fillStyle = fill;
      context.fill();
      context.globalAlpha = 1;
      context.beginPath();
      points.forEach(([x, y], index) => (index === 0 ? context.moveTo(x, y) : context.lineTo(x, y)));
      context.strokeStyle = fade;
      context.lineWidth = lineWidth;
      context.lineJoin = 'round';
      context.shadowColor = accent;
      context.shadowBlur = thin ? 0 : 5;
      context.stroke();
      context.shadowBlur = 0;
    }
  }
}

export function drawGraph(canvas: HTMLCanvasElement, graph: Graph, time: number): void {
  const ready = prepare(canvas);
  if (ready === null) return;
  const { context, width, height, color } = ready;
  plot(context, graph, { x: 0, y: 0, width, height }, time, color, false);
}

export function drawGrid(canvas: HTMLCanvasElement, scale: Scale): void {
  const ready = prepare(canvas);
  if (ready === null) return;
  const { context, width, height, color } = ready;
  const { rows, step } = gridOf(width, height, scale.span);
  const room = height - 4;
  context.lineWidth = 1;
  context.strokeStyle = color('--line');
  context.beginPath();
  for (let row = 0; row <= rows; row++) {
    const y = Math.round(height - 1 - (room * row) / rows) + 0.5;
    context.moveTo(0, y);
    context.lineTo(width, y);
  }
  const every = (step / scale.span) * width;
  for (let x = width - every; x > 1; x -= every) {
    context.moveTo(Math.round(x) + 0.5, 3);
    context.lineTo(Math.round(x) + 0.5, height);
  }
  context.stroke();
}

export const labelShare = 0.3;

export function drawScale(canvas: HTMLCanvasElement, scale: Scale): void {
  const ready = prepare(canvas);
  if (ready === null) return;
  const { context, width, height, color } = ready;
  context.font = `${scale.font}px ${color('--font-mono') || 'monospace'}`;
  const top = [scale.top, scale.short].find((text) => context.measureText(text).width <= width * labelShare);
  if (top === undefined) return;
  context.fillStyle = color('--faint');
  context.strokeStyle = color('--glass');
  context.lineWidth = 3;
  context.lineJoin = 'round';
  const label = (text: string, y: number): void => {
    context.strokeText(text, 2, y);
    context.fillText(text, 2, y);
  };
  context.textBaseline = 'top';
  label(top, 5);
  if (height < tallGraph) return;
  context.textBaseline = 'bottom';
  label(scale.bottom, height - 2);
}

export const coreCell = { width: 36, height: 26, gap: 4 };

export const coreBar = { width: 14, gap: 4 };

export function evenColumns(width: number, count: number, cell: { width: number; gap: number }): number {
  const most = Math.max(1, Math.min(count, Math.floor((width + cell.gap) / (cell.width + cell.gap))));
  for (let columns = most; columns * 2 > most; columns--) if (count % columns === 0) return columns;
  return Math.ceil(count / Math.ceil(count / most));
}

export function drawCores(canvas: HTMLCanvasElement, track: Track, count: number, range: number, colorName: string, time: number): void {
  const ready = prepare(canvas);
  if (ready === null) return;
  const { context, width, color } = ready;
  const columns = evenColumns(width, count, coreCell);
  const cell = (width - (columns - 1) * coreCell.gap) / columns;
  for (let index = 0; index < count; index++) {
    context.lineWidth = 1;
    context.strokeStyle = color('--line');
    const box = { x: (index % columns) * (cell + coreCell.gap), y: Math.floor(index / columns) * (coreCell.height + coreCell.gap), width: cell, height: coreCell.height };
    context.strokeRect(Math.round(box.x) + 0.5, Math.round(box.y) + 0.5, Math.round(box.width) - 1, box.height - 1);
    plot(context, { lines: [{ key: `cpu.${index}`, color: colorName, track }], range, top: 100 }, box, time, color, true);
  }
}
