import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { elapsed, took as tookText } from '@harness/extension-api';
import { laneIds, type Bar, type LaneId, type Row, type Turn } from './shared.ts';

export const laneColors: Record<LaneId, string> = {
  wait: 'var(--faint)',
  model: 'var(--acc)',
  files: 'var(--chart-1)',
  shell: 'var(--muted)',
  web: 'var(--chart-7)',
  other: 'var(--chart-4)',
  you: 'var(--chart-5)',
  agents: 'var(--chart-3)',
};

const laneNames: Record<LaneId, string> = { wait: 'Waiting', model: 'Model', files: 'Files', shell: 'Shell', web: 'Web', other: 'Other', you: 'You', agents: 'Agents' };

const axisH = 20;
const rowH = 24;
const trackH = 16;
const maxTracks = 4;
const shareH = 22;
const maxBarH = 28;
const charW = 0.6;
const gutter = 56;
const nameH = 14;
const headH = 16;
const keptMost = 360;
const leastCut = 7;
const fonts = { axis: 10, bar: 11, row: 12 };
const tipW = 260;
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
  return steps.find((step) => (step / Math.max(1, span)) * px >= minGap) ?? Math.ceil((minGap * span) / px / 86_400_000) * 86_400_000;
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

export function ownRows(turn: Pick<Turn, 'bars'>): Bar[] {
  const calls = new Set(turn.bars.filter((bar) => bar.span === true).map((bar) => bar.jump));
  return turn.bars.filter((bar) => bar.lane !== 'agents' || bar.span === true || !calls.has(bar.id));
}

export type Layout = { tops: Map<string, number>; heights: Map<string, number>; tracks: Map<string, { track: number; of: number; until?: number }>; bottom: number; row: number; track: number };

const maxStretch = 3;
const leastStretch = 0.75;
const leastLabelH = 11;

export function stretchOf(natural: number, room: number, fixed = 0): number {
  if (natural <= fixed) return 1;
  return room >= natural ? Math.min(maxStretch, room / natural) : Math.max(leastStretch, (room - fixed) / (natural - fixed));
}

export function layoutRows(turn: Pick<Turn, 'rows' | 'bars'>, stretch = 1): Layout {
  const row = rowH * stretch;
  const track = trackH * stretch;
  const tops = new Map<string, number>();
  const heights = new Map<string, number>();
  const tracks = new Map<string, { track: number; of: number; until?: number }>();
  let y = axisH;
  for (const item of turn.rows) {
    const ends: number[] = [];
    const newest: string[] = [];
    const until = new Map<string, number>();
    const placed: Array<[string, number]> = [];
    if (item.depth === 0) {
      for (const bar of turn.bars.filter((each) => each.row === item.id).sort((a, b) => a.startedAt - b.startedAt)) {
        let track = ends.findIndex((end) => end <= bar.startedAt);
        if (track < 0 && ends.length < maxTracks) track = ends.length;
        if (track < 0) {
          track = ends.indexOf(Math.min(...ends));
          until.set(newest[track] as string, bar.startedAt);
        }
        newest[track] = bar.id;
        ends[track] = Math.max(ends[track] ?? -Infinity, bar.endedAt ?? Infinity, bar.startedAt);
        placed.push([bar.id, track]);
      }
    }
    const of = Math.max(1, ends.length);
    for (const [id, track] of placed) {
      const next = until.get(id);
      tracks.set(id, { track, of, ...(next === undefined ? {} : { until: next }) });
    }
    const height = item.depth > 0 ? Math.max(rowH, row) : ends.length === 0 ? headH : of === 1 ? row : 6 + of * track;
    tops.set(item.id, y);
    heights.set(item.id, height);
    y += height;
  }
  return { tops, heights, tracks, bottom: y, row, track };
}

export const fit = (text: string, px: number, size: number): string => {
  const chars = Math.floor(px / (size * charW));
  if (chars >= text.length) return text;
  return chars < leastCut ? '' : `${text.slice(0, chars - 1).trimEnd()}…`;
};

const percentOf = (share: { part: number }): number => Math.round(share.part * 100);
const shareHint = (share: { lane: LaneId; ms: number; part: number }): string => `${laneNames[share.lane]}: ${tookText(share.ms)}, ${percentOf(share)}% of the Turn`;

type Scale = { x0: number; x1: number; start: number; span: number };

const xOf = (scale: Scale, time: number): number => scale.x0 + ((time - scale.start) / scale.span) * (scale.x1 - scale.x0);

type Hover = { bar: Bar; x: number; y: number; h: number; touch: boolean };

type BarProps = { layout: Layout; scale: Scale; now: number; grow: number; onHover(hover: Hover | null): void; onPress(hover: Hover): void };

function BarMark({ bar, layout, scale, now, grow, onHover, onPress }: BarProps & { bar: Bar }) {
  const top = layout.tops.get(bar.row) ?? 0;
  const rowHeight = layout.heights.get(bar.row) ?? layout.row;
  const live = bar.status === 'run';
  const x = xOf(scale, bar.startedAt);
  const width = Math.max(2, xOf(scale, Math.min(bar.endedAt ?? now, scale.start + scale.span)) - x);
  const inner = bar.row.startsWith('agent:') && bar.span !== true;
  const place = layout.tracks.get(bar.id);
  const stacked = place !== undefined && place.of > 1;
  const spanH = Math.max(5, Math.min(layout.row - nameH - 2, maxBarH));
  const h = inner ? Math.max(3, spanH - 4) : bar.span === true ? spanH : stacked ? Math.min(layout.track - 2, maxBarH) : Math.min(layout.row - 8, maxBarH);
  const y = inner || bar.span === true ? top + nameH + (spanH - h) / 2 : stacked ? top + 3 + place.track * layout.track + (layout.track - 2 - h) / 2 : top + (layout.row - h) / 2;
  const color = laneColors[bar.lane];
  const edge = bar.status === 'err' ? 'var(--red)' : color;
  const fill = bar.span === true ? (live ? 0.22 : 0.12) : live ? 0.55 : 0.3;
  const size = fonts.bar + grow;
  const labelW = place?.until === undefined ? width : Math.min(width, xOf(scale, place.until) - x);
  const label = inner || bar.span === true || h < leastLabelH ? '' : fit(bar.label, labelW - 10, size);
  const at = { bar, x: x + width / 2, y: top, h: rowHeight };
  const hit = {
    onPointerEnter: (event: PointerEvent) => event.pointerType !== 'touch' && onHover({ ...at, touch: false }),
    onPointerLeave: (event: PointerEvent) => event.pointerType !== 'touch' && onHover(null),
    onClick: (event: MouseEvent) => onPress({ ...at, touch: (event.nativeEvent as { pointerType?: string }).pointerType === 'touch' }),
  };
  return (
    <g data-bar={bar.id} data-status={bar.status} style={{ cursor: bar.jump === undefined ? 'default' : 'pointer' }} {...hit}>
      <rect x={x} y={y} width={width} height={h} rx={inner ? 1.5 : 3} style={{ fill: color, stroke: edge }} fillOpacity={fill} strokeOpacity={live ? 1 : bar.span === true ? 0.45 : 0.7} strokeWidth={1} />
      {label !== '' && (
        <text x={x + 5} y={y + h / 2 + 0.5} dominantBaseline="middle" fontSize={size} style={{ fill: live ? 'var(--text)' : 'var(--muted)' }}>
          {label}
        </text>
      )}
      {live && !inner && <circle cx={x + width} cy={y + h / 2} r={stacked ? 2.5 : 3} style={{ fill: 'var(--text)' }} />}
      <rect x={Math.min(x, x + width / 2 - 3)} y={inner || !stacked ? top : top + 2 + place.track * layout.track} width={Math.max(6, width)} height={inner || !stacked ? rowHeight : layout.track} fill="transparent" />
    </g>
  );
}

const StaticBars = memo(function StaticBars({ bars, ...rest }: BarProps & { bars: readonly Bar[] }) {
  return bars.map((bar) => <BarMark key={bar.id} bar={bar} {...rest} />);
});

function RowLabel({ row, name, y, height, width, grow }: { row: Row; name: string; y: number; height: number; width: number; grow: number }) {
  if (row.depth === 0) {
    return (
      <text x={0} y={y + height / 2 + 0.5} dominantBaseline="middle" fontSize={fonts.row + grow} style={{ fill: 'var(--muted)' }}>
        {name}
      </text>
    );
  }
  const indent = row.depth * 8;
  const size = fonts.bar + grow;
  return (
    <text x={indent} y={y + nameH / 2 + 0.5} dominantBaseline="middle" fontSize={size} style={{ fill: 'var(--muted)', stroke: 'var(--glass)', strokeWidth: 3, paintOrder: 'stroke' }} pointerEvents="none">
      {fit(name, width - indent, size)}
    </text>
  );
}

export function FlameView({ turn: whole, now, width, phone = false, onPick }: { turn: Turn; now: number; width: number; phone?: boolean; onPick(bar: Bar): void }) {
  const grow = phone ? 1 : 0;
  const turn = useMemo(() => ({ ...whole, bars: ownRows(whole) }), [whole]);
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
  const tapped = useRef<string | null>(null);
  const press = useCallback((next: Hover) => {
    const again = tapped.current === next.bar.id;
    tapped.current = next.touch && !again ? next.bar.id : null;
    if (next.touch && !again) setHover(next);
    else onPick(next.bar);
  }, [onPick]);
  const names = useMemo(() => new Map(turn.bars.filter((bar) => bar.span === true).map((bar) => [bar.row, bar.label])), [turn.bars]);
  const span = spanOf(turn, now);
  const scale = useMemo<Scale>(() => ({ x0: gutter, x1: Math.max(gutter + 20, width - 4), start: turn.startedAt, span }), [width, turn.startedAt, span]);
  const natural = useMemo(() => layoutRows(turn), [turn]);
  const fixed = useMemo(() => layoutRows(turn, 0).bottom - axisH, [turn]);
  const stretch = stretchOf(natural.bottom - axisH, room.area - room.legend - axisH - shareH, fixed);
  const least = useMemo(() => layoutRows(turn, leastStretch), [turn]);
  const layout = useMemo(() => (stretch === 1 ? natural : layoutRows(turn, stretch)), [natural, turn, stretch]);
  const done = useMemo(() => turn.bars.filter((bar) => bar.status !== 'run'), [turn.bars]);
  const live = turn.bars.filter((bar) => bar.status === 'run');
  const bottom = Math.max(layout.bottom, room.area - room.legend - shareH);
  const height = bottom + shareH;
  const kept = useRef(0);
  kept.current = Math.max(kept.current, Math.min(keptMost, natural.bottom + shareH + room.legend));
  const step = tickStep(span, scale.x1 - scale.x0);
  const ticks = Array.from({ length: Math.floor(span / step) + 1 }, (_, k) => k * step);
  const split = shares(whole, now);
  const tip = hover === null ? null : tipOf(hover.bar, now);
  const tipBox = Math.min(tipW, width);
  const tipX = hover === null ? 0 : Math.max(0, Math.min(width - tipBox, hover.x - tipBox / 2));
  const tipSide = hover === null || tipX === hover.x - tipBox / 2 ? 'justify-center' : tipX === 0 ? 'justify-start' : 'justify-end';
  return (
    <div className="relative flex min-h-0 flex-1 flex-col" onPointerLeave={(event) => event.pointerType !== 'touch' && setHover(null)}>
      <div ref={area} className="overflow-hidden" style={{ flex: `1 1 ${Math.max(kept.current, natural.bottom + shareH + room.legend)}px`, minHeight: Math.ceil(least.bottom) + shareH + room.legend }}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Turn ${turn.index}: ${whole.bars.length} bars`} className="block font-mono">
        {ticks.map((at) => {
          const x = xOf(scale, turn.startedAt + at);
          const text = tickLabel(at);
          return (
            <g key={at}>
              <line x1={x} y1={axisH - 6} x2={x} y2={bottom} style={{ stroke: 'var(--line)' }} strokeWidth={1} />
              {x + 3 + text.length * (fonts.axis + grow) * charW <= width && (
                <text x={x + 3} y={axisH - 9} fontSize={fonts.axis + grow} style={{ fill: 'var(--faint)' }}>
                  {text}
                </text>
              )}
            </g>
          );
        })}
        {turn.rows.map((row) => (
          <RowLabel key={row.id} row={row} name={names.get(row.id) ?? row.title} y={layout.tops.get(row.id) ?? 0} height={layout.heights.get(row.id) ?? rowH} width={width} grow={grow} />
        ))}
        <StaticBars bars={done} layout={layout} scale={scale} now={0} grow={grow} onHover={setHover} onPress={press} />
        {live.map((bar) => (
          <BarMark key={bar.id} bar={bar} layout={layout} scale={scale} now={now} grow={grow} onHover={setHover} onPress={press} />
        ))}
        {turn.running && <line x1={xOf(scale, now)} y1={axisH - 8} x2={xOf(scale, now)} y2={bottom} style={{ stroke: 'var(--text)' }} strokeOpacity={0.5} strokeWidth={1} />}
        {split.reduce<{ x: number; marks: ReactNode[] }>(
          (acc, item) => {
            const w = width * item.part;
            acc.marks.push(<rect key={item.lane} x={acc.x} y={bottom + 8} width={Math.max(0, w)} height={8} style={{ fill: laneColors[item.lane] }} fillOpacity={0.8} data-hover={shareHint(item)} />);
            acc.x += w;
            return acc;
          },
          { x: 0, marks: [] },
        ).marks}
      </svg>
      <ul ref={legend} aria-label="Share of the Turn" className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted">
        {split.map((item) => (
          <li key={item.lane} className="flex items-center gap-1.5 whitespace-nowrap" data-hover={shareHint(item)}>
            <span className="inline-block size-2 rounded-[1px]" style={{ background: laneColors[item.lane], opacity: 0.8 }} />
            {`${laneNames[item.lane]} ${percentOf(item)}%`}
          </li>
        ))}
      </ul>
      </div>
      {hover !== null && tip !== null && (
        <div className={`pointer-events-none absolute z-10 flex ${tipSide} ${hover.y > 80 ? '-translate-y-full' : ''}`} style={{ left: tipX, width: tipBox, top: hover.y > 80 ? hover.y - 2 : hover.y + hover.h + 2 }}>
          <div role="tooltip" className="min-w-0 rounded-[3px] border border-line2 bg-raised px-2 py-1 font-sans text-sm leading-[17px] text-text shadow-(--shadow-float)">
            <p className="line-clamp-2 [overflow-wrap:anywhere]">{tip.title}</p>
            <p className="text-muted">{tip.time}</p>
            {hover.touch && hover.bar.jump !== undefined && <p className="text-muted">Tap again to open it in the chat</p>}
          </div>
        </div>
      )}
    </div>
  );
}

export function tipOf(bar: Bar, now: number): { title: string; time: string } {
  const took = (bar.endedAt ?? now) - bar.startedAt;
  const time = bar.status === 'run' ? `running ${elapsed(took)}` : `${tookText(took)}${bar.status === 'err' ? ' · failed' : ''}`;
  const title = bar.span === true ? `Subagent · ${bar.label}` : bar.tool === 'Model' ? `Model · ${bar.label}` : bar.lane === 'wait' ? 'Waiting for the model' : bar.lane === 'you' ? bar.label.replace(/^./, (first) => first.toUpperCase()) : bar.label === bar.tool ? bar.tool : `${bar.tool} · ${bar.label}`;
  return { title, time };
}
