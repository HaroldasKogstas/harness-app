import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { elapsed, took as tookText } from '@harness/extension-api';
import { laneIds, type Bar, type LaneId, type Row, type Turn } from './shared.ts';

export const laneColors: Record<LaneId, string> = {
  wait: 'var(--faint)',
  model: 'var(--acc)',
  files: 'var(--chart-1)',
  shell: 'var(--muted)',
  web: 'var(--chart-7)',
  other: 'var(--chart-4)',
  agents: 'var(--chart-3)',
};

const laneNames: Record<LaneId, string> = { wait: 'Waiting', model: 'Model', files: 'Files', shell: 'Shell', web: 'Web', other: 'Other', agents: 'Agents' };

const axisH = 20;
const rowH = 24;
const trackH = 13;
const maxTracks = 4;
const shareH = 22;
const maxBarH = 28;
const charW = 0.6;
const steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400].map((s) => s * 1000);
const spans = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 300, 450, 600, 900, 1200, 1800, 2700, 3600, 5400, 7200, 10800, 14400, 21600, 28800, 43200, 86400].map((s) => s * 1000);

export function tickLabel(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  if (s < 3600) return s % 60 === 0 ? `${s / 60}m` : `${Math.floor(s / 60)}m${s % 60}s`;
  const m = Math.round(s / 60);
  return m % 60 === 0 ? `${m / 60}h` : `${Math.floor(m / 60)}h${m % 60}m`;
}

export function tickStep(span: number, px: number, minGap = 56): number {
  return steps.find((step) => (step / Math.max(1, span)) * px >= minGap) ?? steps.at(-1)!;
}

export function spanOf(turn: Turn, now: number): number {
  const ended = Math.max(turn.lastAt, ...turn.bars.map((bar) => bar.endedAt ?? bar.startedAt));
  if (!turn.running) return Math.max(1000, (turn.endedAt ?? ended) - turn.startedAt);
  const elapsed = Math.max(ended, now) - turn.startedAt;
  return spans.find((span) => span >= elapsed * 1.1) ?? Math.ceil((elapsed * 1.1) / 86_400_000) * 86_400_000;
}

export function shares(turn: Turn, now: number): Array<{ lane: LaneId; ms: number; part: number }> {
  const main = new Set(turn.rows.filter((row) => row.depth === 0).map((row) => row.id));
  const lanes = laneIds.filter((lane) => turn.bars.some((bar) => bar.lane === lane && main.has(bar.row)));
  const sums = lanes.map((lane) => {
    let ms = 0;
    let reach = -Infinity;
    for (const bar of turn.bars.filter((item) => item.lane === lane && main.has(item.row)).sort((a, b) => a.startedAt - b.startedAt)) {
      const end = bar.endedAt ?? Math.max(now, bar.startedAt);
      ms += Math.max(0, end - Math.max(reach, bar.startedAt));
      reach = Math.max(reach, end);
    }
    return { lane, ms };
  });
  const total = sums.reduce((sum, item) => sum + item.ms, 0) || 1;
  return sums.map((item) => ({ ...item, part: item.ms / total }));
}

export type Layout = { tops: Map<string, number>; heights: Map<string, number>; tracks: Map<string, { track: number; of: number }>; bottom: number; row: number; track: number };

const maxStretch = 3;
const leastStretch = 0.8;
const leastLabelH = 10;

export function stretchOf(natural: number, room: number): number {
  return natural <= 0 ? 1 : Math.min(maxStretch, Math.max(leastStretch, room / natural));
}

export function layoutRows(turn: Pick<Turn, 'rows' | 'bars'>, stretch = 1): Layout {
  const row = rowH * stretch;
  const track = trackH * stretch;
  const tops = new Map<string, number>();
  const heights = new Map<string, number>();
  const tracks = new Map<string, { track: number; of: number }>();
  let y = axisH;
  for (const item of turn.rows) {
    const ends: number[] = [];
    const placed: Array<[string, number]> = [];
    if (item.depth === 0) {
      for (const bar of turn.bars.filter((each) => each.row === item.id).sort((a, b) => a.startedAt - b.startedAt)) {
        let track = ends.findIndex((end) => end <= bar.startedAt);
        if (track < 0 && ends.length < maxTracks) track = ends.length;
        if (track < 0) track = ends.indexOf(Math.min(...ends));
        ends[track] = Math.max(ends[track] ?? -Infinity, bar.endedAt ?? Infinity, bar.startedAt);
        placed.push([bar.id, track]);
      }
    }
    const of = Math.max(1, ends.length);
    for (const [id, track] of placed) tracks.set(id, { track, of });
    const height = of === 1 ? row : 6 + of * track;
    tops.set(item.id, y);
    heights.set(item.id, height);
    y += height;
  }
  return { tops, heights, tracks, bottom: y, row, track };
}

const fit = (text: string, px: number, size: number): string => {
  const chars = Math.floor(px / (size * charW));
  if (chars >= text.length) return text;
  return chars < 3 ? '' : `${text.slice(0, chars - 1)}…`;
};

type Scale = { x0: number; x1: number; start: number; span: number };

const xOf = (scale: Scale, time: number): number => scale.x0 + ((time - scale.start) / scale.span) * (scale.x1 - scale.x0);

type Hover = { bar: Bar; x: number; y: number; h: number };

function BarMark({ bar, layout, scale, now, onHover, onPick }: { bar: Bar; layout: Layout; scale: Scale; now: number; onHover(hover: Hover | null): void; onPick(bar: Bar): void }) {
  const top = layout.tops.get(bar.row) ?? 0;
  const rowHeight = layout.heights.get(bar.row) ?? layout.row;
  const live = bar.status === 'run';
  const x = xOf(scale, bar.startedAt);
  const width = Math.max(2, xOf(scale, Math.min(bar.endedAt ?? now, scale.start + scale.span)) - x);
  const inner = bar.row.startsWith('agent:') && bar.span !== true;
  const place = layout.tracks.get(bar.id);
  const stacked = place !== undefined && place.of > 1;
  const h = inner ? 4 : bar.span === true ? layout.row - 8 : stacked ? Math.min(layout.track - 2, maxBarH) : Math.min(layout.row - 8, maxBarH);
  const y = inner ? top + layout.row - 8 : bar.span === true ? top + 4 : stacked ? top + 3 + place.track * layout.track + (layout.track - 2 - h) / 2 : top + (layout.row - h) / 2;
  const color = laneColors[bar.lane];
  const edge = bar.status === 'err' ? 'var(--red)' : color;
  const fill = bar.span === true ? (live ? 0.22 : 0.12) : live ? 0.55 : 0.3;
  const label = inner || (h < leastLabelH && bar.span !== true) ? '' : fit(bar.label, width - 10, 9);
  const textY = bar.span === true ? top + Math.min(10, layout.row - 12.5) : y + h / 2 + 0.5;
  const hit = { onPointerEnter: () => onHover({ bar, x: x + width / 2, y: top, h: rowHeight }), onPointerLeave: () => onHover(null), onClick: () => onPick(bar) };
  return (
    <g data-bar={bar.id} data-status={bar.status} style={{ cursor: bar.jump === undefined ? 'default' : 'pointer' }} {...hit}>
      <rect x={x} y={y} width={width} height={h} rx={inner ? 1.5 : 3} style={{ fill: color, stroke: edge }} fillOpacity={fill} strokeOpacity={live ? 1 : bar.span === true ? 0.45 : 0.7} strokeWidth={1} />
      {label !== '' && (
        <text x={x + 6} y={textY} dominantBaseline="middle" fontSize={9} style={{ fill: live ? 'var(--text)' : 'var(--muted)' }}>
          {label}
        </text>
      )}
      {live && !inner && <circle cx={x + width} cy={y + h / 2} r={stacked ? 2.5 : 3} style={{ fill: 'var(--text)' }} />}
      <rect x={Math.min(x, x + width / 2 - 3)} y={inner || !stacked ? top : top + 2 + place.track * layout.track} width={Math.max(6, width)} height={inner || !stacked ? rowHeight : layout.track} fill="transparent" />
    </g>
  );
}

const StaticBars = memo(function StaticBars({ bars, layout, scale, onHover, onPick }: { bars: readonly Bar[]; layout: Layout; scale: Scale; onHover(hover: Hover | null): void; onPick(bar: Bar): void }) {
  return bars.map((bar) => <BarMark key={bar.id} bar={bar} layout={layout} scale={scale} now={0} onHover={onHover} onPick={onPick} />);
});

function RowLabel({ row, y, height, gutter }: { row: Row; y: number; height: number; gutter: number }) {
  const indent = 4 + row.depth * 8;
  const size = row.depth === 0 ? 10 : 9;
  return (
    <text x={indent} y={y + height / 2} dominantBaseline="middle" fontSize={size} style={{ fill: row.depth === 0 ? 'var(--muted)' : 'var(--faint)' }}>
      <title>{row.title}</title>
      {fit(row.title, gutter - indent - 6, size)}
    </text>
  );
}

export function FlameView({ turn, now, width, onPick }: { turn: Turn; now: number; width: number; onPick(bar: Bar): void }) {
  const [hover, setHover] = useState<Hover | null>(null);
  const [room, setRoom] = useState({ area: 0, legend: 0 });
  const area = useRef<HTMLDivElement>(null);
  const legend = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const element = area.current;
    const list = legend.current;
    if (element === null || list === null) return;
    const measure = (): void => setRoom({ area: Math.floor(element.clientHeight), legend: Math.ceil(list.offsetHeight) + 4 });
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(element);
    observer?.observe(list);
    return () => observer?.disconnect();
  }, []);
  const gutter = Math.round(Math.min(96, Math.max(58, width * 0.26)));
  const span = spanOf(turn, now);
  const scale = useMemo<Scale>(() => ({ x0: gutter, x1: Math.max(gutter + 20, width - 4), start: turn.startedAt, span }), [gutter, width, turn.startedAt, span]);
  const natural = useMemo(() => layoutRows(turn), [turn]);
  const stretch = stretchOf(natural.bottom - axisH, room.area - room.legend - axisH - shareH);
  const least = useMemo(() => layoutRows(turn, leastStretch), [turn]);
  const layout = useMemo(() => (stretch === 1 ? natural : layoutRows(turn, stretch)), [natural, turn, stretch]);
  const done = useMemo(() => turn.bars.filter((bar) => bar.status !== 'run'), [turn.bars]);
  const live = turn.bars.filter((bar) => bar.status === 'run');
  const bottom = Math.max(layout.bottom, room.area - room.legend - shareH);
  const height = bottom + shareH;
  const step = tickStep(span, scale.x1 - scale.x0);
  const ticks = Array.from({ length: Math.floor(span / step) + 1 }, (_, k) => k * step);
  const split = shares(turn, now);
  const tip = hover === null ? null : tipOf(hover.bar, now);
  return (
    <div className="relative flex min-h-0 flex-1 flex-col" onPointerLeave={() => setHover(null)}>
      <div ref={area} className="overflow-hidden" style={{ flex: `1 1 ${natural.bottom + shareH + room.legend}px`, minHeight: Math.ceil(least.bottom) + shareH + room.legend }}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Turn ${turn.index}: ${turn.bars.length} bars`} className="block font-mono">
        {ticks.map((at) => {
          const x = xOf(scale, turn.startedAt + at);
          const text = tickLabel(at);
          return (
            <g key={at}>
              <line x1={x} y1={axisH - 6} x2={x} y2={bottom} style={{ stroke: 'var(--line)' }} strokeWidth={1} />
              {x + 3 + text.length * 8 * charW <= width && (
                <text x={x + 3} y={axisH - 10} fontSize={8} style={{ fill: 'var(--faint)' }}>
                  {text}
                </text>
              )}
            </g>
          );
        })}
        {turn.rows.map((row) => (
          <RowLabel key={row.id} row={row} y={layout.tops.get(row.id) ?? 0} height={layout.heights.get(row.id) ?? rowH} gutter={gutter} />
        ))}
        <StaticBars bars={done} layout={layout} scale={scale} onHover={setHover} onPick={onPick} />
        {live.map((bar) => (
          <BarMark key={bar.id} bar={bar} layout={layout} scale={scale} now={now} onHover={setHover} onPick={onPick} />
        ))}
        {turn.running && <line x1={xOf(scale, now)} y1={axisH - 8} x2={xOf(scale, now)} y2={bottom} style={{ stroke: 'var(--text)' }} strokeOpacity={0.5} strokeWidth={1} />}
        <text x={4} y={bottom + 12} dominantBaseline="middle" fontSize={9} style={{ fill: 'var(--faint)' }}>
          share
        </text>
        {split.reduce<{ x: number; marks: ReactNode[] }>(
          (acc, item) => {
            const w = (scale.x1 - scale.x0) * item.part;
            acc.marks.push(<rect key={item.lane} x={acc.x} y={bottom + 8} width={Math.max(0, w)} height={8} style={{ fill: laneColors[item.lane] }} fillOpacity={0.8} />);
            acc.x += w;
            return acc;
          },
          { x: scale.x0, marks: [] },
        ).marks}
      </svg>
      <ul ref={legend} aria-label="Share of the Turn" className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-muted" style={{ paddingLeft: width < 220 ? 4 : gutter }}>
        {split.map((item) => (
          <li key={item.lane} className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="inline-block size-2 rounded-[1px]" style={{ background: laneColors[item.lane], opacity: 0.8 }} />
            {`${laneNames[item.lane]} ${Math.round(item.part * 100)}%`}
          </li>
        ))}
      </ul>
      </div>
      {hover !== null && tip !== null && (
        <div
          role="tooltip"
          className="pointer-events-none absolute z-10 max-w-[260px] rounded-[3px] border border-line2 bg-raised px-2 py-1 text-[11px] leading-[16px] text-text shadow-[var(--shadow-float)]"
          style={{ left: Math.max(0, Math.min(width - 200, hover.x - 100)), top: hover.y > 70 ? hover.y - 44 : hover.y + hover.h + 2 }}
        >
          <p className="truncate">{tip.title}</p>
          <p className="text-muted">{tip.time}</p>
        </div>
      )}
    </div>
  );
}

export function tipOf(bar: Bar, now: number): { title: string; time: string } {
  const took = (bar.endedAt ?? now) - bar.startedAt;
  const time = bar.status === 'run' ? `running ${elapsed(took)}` : `${tookText(took)}${bar.status === 'err' ? ' · failed' : ''}`;
  const title = bar.span === true ? `Subagent · ${bar.label}` : bar.tool === 'Model' ? `Model · ${bar.label}` : bar.lane === 'wait' ? 'Waiting for the model' : bar.label === bar.tool ? bar.tool : `${bar.tool} · ${bar.label}`;
  return { title, time };
}
