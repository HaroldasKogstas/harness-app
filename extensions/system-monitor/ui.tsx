import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { colorEntry, colorsVersion, cssColor, defineUi, drawSoon, onColors, onFrame, seriesOf, shownNetworks, type ClockGap, type MenuEntry, type ModuleProps, type Pc, type PcBase, type PcChoice, type PcPick, type SystemDisk, type SystemGpu, type SystemHistory, type SystemNetwork, type SystemSample, type SystemState } from '@harness/extension-api';
import { coreBar, coreCell, evenColumns, drawCores, drawGraph, drawGrid, drawScale, lagOf, type Graph, type GraphLine, type Scale, type Track } from './draw.ts';
import { formatBytes, formatCount, formatDuration, formatGiB, formatPercent, formatRate, formatRates, formatSpeed, niceTop, shortRate, shortRates, spaceTone } from './format.ts';
import { createIntake } from './intake.ts';
import { appendSample, bridgedGap, highest } from './series.ts';
import { defaultRange, parts, ranges, shared, type Part, type View } from './shared.ts';

type Place = 'bottom' | 'rail';

const defaultColors: Record<Part, string> = { cpu: '--chart-1', memory: '--model-5', gpu: '--green', network: '--model-4', disk: '--lime' };
const bases: Record<Place, PcBase> = { bottom: 'session', rail: 'all' };
const partWords: Partial<Record<Part, string>> = { gpu: 'GPU', network: 'Adapter', disk: 'Disk' };
const colorSettings = { cpu: 'cpuColor', memory: 'memoryColor', gpu: 'gpuColor', network: 'networkColor', disk: 'diskColor' } as const satisfies Record<Part, string>;
const sentColor = '--model-7';
const modifiedColor = '--acc2';
const standbyColor = '--model-3';
const titles: Record<Part, string> = { cpu: 'CPU', memory: 'RAM', gpu: 'GPU', network: 'Network', disk: 'Disk' };
const icons: Record<Part, string> = {
  cpu: 'M5 5h14v14H5ZM9 9h6v6H9ZM9 2v3M15 2v3M9 19v3M15 19v3M19 9h3M19 15h3M2 9h3M2 15h3',
  memory: 'M6 19v2M10 19v2M14 19v2M18 19v2M4 7h16v12H4ZM8 11h2M14 11h2',
  gpu: 'M2 6h20v11H2ZM6 17v3M17 17v3M7 11.5a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M15 10h3M15 13h3',
  network: 'M7 18V5M3 9l4-4 4 4M17 6v13M13 15l4 4 4-4',
  disk: 'M3 13h18M6 5h12l3 8v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5ZM7 16h.01M11 16h.01',
};
const reducedQuery = '(prefers-reduced-motion: reduce)';
const graphPoints = 300;
const bottomSteps = 150;
const againMs = 5000;
const freshMs = 5000;
const homeId = '';
const noGap: ClockGap = { gap: 0, late: 0 };
const dash = '—';
const css = cssColor;
const rangeTitle = (seconds: number): string => ranges.find((range) => range.seconds === seconds)?.title ?? `${seconds} s`;
const celsius = (value: number | undefined): string | null => (value === undefined ? null : `${Math.round(value)}°C`);

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia(reducedQuery).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(reducedQuery);
    const change = (): void => setReduced(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  return reduced;
}

function useVisible(): boolean {
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');
  useEffect(() => {
    const change = (): void => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, []);
  return visible;
}

function useInView(element: RefObject<HTMLElement | null>): boolean {
  const [inView, setInView] = useState(true);
  useEffect(() => {
    const target = element.current;
    if (target === null || typeof IntersectionObserver !== 'function') return;
    const observer = new IntersectionObserver((entries) => setInView(entries.some((entry) => entry.isIntersecting)));
    observer.observe(target);
    return () => observer.disconnect();
  }, [element]);
  return inView;
}

function useWidth(element: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const target = element.current;
    if (target === null) return;
    const measure = (): void => setWidth(target.clientWidth);
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(measure);
    observer.observe(target);
    return () => observer.disconnect();
  }, [element]);
  return width;
}

function useLoop(canvas: RefObject<HTMLCanvasElement | null>, draw: (element: HTMLCanvasElement, time: number) => void, lag: number | null, range: number, steps = Infinity): void {
  const reduced = useReducedMotion();
  const visible = useVisible();
  const inView = useInView(canvas);
  useEffect(() => {
    const element = canvas.current;
    if (element === null || !visible || !inView || lag === null) return;
    const still = Date.now() - lag;
    const paint = (): void => draw(element, reduced ? still : Date.now() - lag);
    const cancel = drawSoon(paint);
    const stop = reduced ? undefined : onFrame(paint, range / Math.max(1, Math.min(steps, element.clientWidth)));
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(paint) : null;
    resize?.observe(element);
    return () => {
      cancel();
      stop?.();
      resize?.disconnect();
    };
  }, [canvas, draw, lag, range, steps, reduced, visible, inView]);
}

function Icon({ part }: { part: Part }) {
  return (
    <span className="slot-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d={icons[part]} />
      </svg>
    </span>
  );
}

function GraphCanvas({ graph, className, label, steps }: { graph: Graph; className: string; label: string; steps?: number }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const draw = useMemo(() => (element: HTMLCanvasElement, time: number) => drawGraph(element, graph, time), [graph]);
  useLoop(canvas, draw, lagOf(graph.lines.map((line) => line.track)), graph.range, steps);
  return <canvas ref={canvas} aria-label={label} role="img" data-testid="system-graph" className={className} />;
}

function StillCanvas({ scale, draw: paint, id }: { scale: Scale; draw(canvas: HTMLCanvasElement, scale: Scale): void; id: string }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const { top, short, bottom, span, font } = scale;
  const scheme = useSyncExternalStore(onColors, colorsVersion);
  useEffect(() => {
    const element = canvas.current;
    if (element === null) return;
    const draw = (): void => paint(element, { top, short, bottom, span, font });
    const cancel = drawSoon(draw);
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(draw) : null;
    resize?.observe(element);
    return () => {
      cancel();
      resize?.disconnect();
    };
  }, [top, short, bottom, span, font, paint, scheme]);
  return <canvas ref={canvas} aria-hidden="true" data-testid={id} className="absolute inset-0 h-full w-full" />;
}

function Plot({ graph, scale, label, className, steps, labels = true }: { graph: Graph; scale: Scale; label: string; className: string; steps?: number; labels?: boolean }) {
  return (
    <span className={`relative block ${className}`}>
      <StillCanvas scale={scale} draw={drawGrid} id="system-grid" />
      <GraphCanvas key={graph.lines.length === 0 ? 'empty' : 'lines'} graph={graph} label={label} steps={steps} className="absolute inset-0 h-full w-full" />
      {labels && <StillCanvas scale={scale} draw={drawScale} id="system-scale" />}
    </span>
  );
}

type Unit = 'percent' | 'bytes' | 'rate';

type Feed = { id: string; sample: SystemSample | null; clock: ClockGap; text: string | null };

type PcFeed = Feed & { pc: Pc };

type Ask = { ask: string; at: number; t: number; until: number; hole: boolean };

const sameLines = (one: readonly GraphLine[], two: readonly GraphLine[]): boolean =>
  one.length === two.length &&
  one.every((line, index) => {
    const other = two[index];
    return other !== undefined && line.key === other.key && line.color === other.color && line.top === other.top && line.track.series === other.track.series && line.track.gap === other.track.gap && line.track.late === other.track.late;
  });

function useGraph(lines: readonly GraphLine[], range: number, top: number): Graph {
  const kept = useRef(lines);
  if (!sameLines(kept.current, lines)) kept.current = lines;
  const shown = kept.current;
  return useMemo(() => ({ lines: shown, range: range * 1000, top }), [shown, range, top]);
}

const scaleText = (unit: Unit, top: number): string => (unit === 'percent' ? `${top}%` : unit === 'bytes' ? `${formatGiB(top)} GB` : formatRate(top));


const valueFont = 'font-mono text-xs leading-[12px] font-medium';
const valueLine = `ml-auto min-w-0 overflow-hidden text-ellipsis whitespace-pre ${valueFont}`;

function Meter({ value, total, color, label }: { value: number | undefined; total: number | undefined; color: string; label: string }) {
  const percent = value === undefined || total === undefined || total <= 0 ? 0 : Math.min(100, Math.max(0, (value / total) * 100));
  return (
    <span role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)} className="block h-1.5 w-full min-w-0 overflow-hidden rounded-full bg-meter">
      <span className="block h-full rounded-full" style={{ width: `${percent}%`, background: css(color) }} />
    </span>
  );
}

function Facts({ items }: { items: ReadonlyArray<readonly [string, string | null | undefined]> }) {
  const shown = items.filter((item): item is readonly [string, string] => item[1] !== null && item[1] !== undefined);
  return (
    <dl className="grid grid-cols-[repeat(auto-fill,minmax(118px,1fr))] gap-x-3 gap-y-1.5 in-data-phone:grid-cols-[repeat(auto-fill,minmax(min(150px,calc(50%_-_6px)),1fr))]">
      {shown.map(([name, value]) => (
        <div key={name} className="flex min-w-0 flex-col">
          <dt className="type-status-label truncate in-data-phone:whitespace-normal">{name}</dt>
          <dd className="truncate font-mono text-sm text-text in-data-phone:text-balance in-data-phone:[overflow-wrap:anywhere] in-data-phone:whitespace-normal" data-hover={value}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Top({ title, items, format }: { title: string; items: ReadonlyArray<{ name: string; count: number; value: number }> | undefined; format(value: number): string }) {
  if (items?.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <h3 className="type-status-label">{title}</h3>
      <ol className="flex flex-col gap-0.5 font-mono text-sm">
        {items === undefined && Array.from({ length: 5 }, (_, index) => <li key={index}>{'\u00a0'}</li>)}
        {items?.map((item) => (
          <li key={item.name} className="flex min-w-0 items-baseline gap-2">
            <span className="flex min-w-0 flex-1 gap-1.5 text-muted" title={item.count > 1 ? `${item.name} · ${item.count} processes` : item.name}>
              <span className="truncate">{item.name}</span>
              {item.count > 1 && <span className="flex-none text-faint">×{item.count}</span>}
            </span>
            <span className="flex-none whitespace-pre text-text">{format(item.value)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Legend({ items }: { items: ReadonlyArray<{ color: string; name: string; value: string }> }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs">
      {items.map((item) => (
        <span key={item.name} className="flex min-w-0 items-center gap-1.5">
          <span aria-hidden="true" className="size-2 flex-none rounded-full" style={{ background: css(item.color) }} />
          <span className="text-muted">{item.name}</span>
          <span className="whitespace-pre text-text">{item.value}</span>
        </span>
      ))}
    </div>
  );
}

const pick = (values: Record<string, number>, keys: readonly string[]): Record<string, number> => Object.fromEntries(keys.flatMap((key) => (values[key] === undefined ? [] : [[key, values[key]]])));

const gpuOf = (sample: SystemSample | null | undefined, device: string | undefined): SystemGpu | undefined => sample?.gpus?.find((gpu) => gpu.id === device) ?? sample?.gpus?.[0];

const networkOf = (sample: SystemSample | null | undefined, device: string | undefined): SystemNetwork | undefined => (device === undefined ? undefined : sample?.networks?.find((network) => network.id === device));

const diskOf = (sample: SystemSample | null | undefined, device: string | undefined): SystemDisk | undefined => (device === undefined ? undefined : sample?.disks?.find((disk) => disk.id === device));

const diskName = (disk: SystemDisk): string => `Disk ${disk.id}${disk.volumes.length === 0 ? '' : ` (${disk.volumes.map((volume) => volume.letter).join(' ')})`}`;

const kindOf = (disk: SystemDisk): string | null => (disk.kind === undefined && disk.bus === undefined ? null : [disk.kind?.toUpperCase(), disk.bus === undefined ? undefined : disk.kind === undefined ? disk.bus : `(${disk.bus})`].filter((part) => part !== undefined).join(' '));

export default defineUi(shared, (api) => {
  const intake = createIntake();

  function feedOf(id: string, state: SystemState | undefined, at: number): Feed {
    const error = state?.error ?? null;
    const last = error === null ? intake.last(id) : null;
    const kept = last !== null && (id === homeId || Date.now() - last.at < freshMs) ? last : null;
    const taken = state?.sample == null ? kept : intake.take(id, state.sample, at);
    return { id, sample: taken?.sample ?? null, clock: taken?.clock ?? noGap, text: taken === null ? error : null };
  }

  function useHome(on = true): Feed {
    const visible = useVisible();
    return feedOf(homeId, api.useData('state', visible && on ? 'live' : null), Date.now());
  }

  const usePicked = (place: Place, part: Part): PcPick => api.usePcPick(useView(place, part).pcs, bases[place]);

  function useFeeds(pick: PcPick): PcFeed[] {
    const home = useHome(pick.here);
    const answers = api.usePeerData('state', pick.peers, 'live');
    return pick.pcs.map((pc): PcFeed => {
      if (pc.here) return { ...home, pc };
      const answer = answers.find((item) => item.device === pc.deviceId);
      if (answer?.state === 'missing') return { id: pc.deviceId, sample: null, clock: noGap, text: answer.text, pc };
      return { ...feedOf(pc.deviceId, answer?.state === 'ok' ? answer.value : undefined, answer?.state === 'ok' ? (answer.at ?? Date.now()) : 0), pc };
    });
  }

  function useTracks(feeds: readonly Feed[], keysOf: (sample: SystemSample, feed: Feed) => readonly string[], range: number, on: boolean): (feed: Feed) => Track {
    const [known, setKnown] = useState<Readonly<Record<string, SystemHistory>>>({});
    const asks = useRef(new Map<string, Ask>());
    const wants = feeds.flatMap((feed) => {
      const { id, sample } = feed;
      const keys = !on || sample === null ? [] : keysOf(sample, feed);
      return sample === null || keys.length === 0 ? [] : [{ id, sample, keys }];
    });
    useEffect(() => {
      for (const { id, sample, keys } of wants) {
        const ask = JSON.stringify([range, keys]);
        const last = asks.current.get(id);
        if (last?.ask === ask) {
          if (sample.t === last.t) continue;
          if (sample.t < last.t || sample.t - Math.max(last.t, last.until) > bridgedGap) last.hole = true;
          last.t = sample.t;
          if (!last.hole || Date.now() - last.at < againMs) {
            const values = pick(seriesOf(sample), keys);
            setKnown((current) => (current[id] === undefined ? current : { ...current, [id]: appendSample(current[id], sample.t, values) }));
            continue;
          }
        }
        const next: Ask = { ask, at: Date.now(), t: sample.t, until: 0, hole: false };
        asks.current.set(id, next);
        api.call('history', { keys: [...keys], range: range * 1000, points: graphPoints }, id === homeId ? {} : { device: id }).then(
          (value) => {
            if (asks.current.get(id) !== next) return;
            next.until = value.start + ((value.values[keys[0] ?? '']?.length ?? 1) - 1) * value.step;
            setKnown((current) => ({ ...current, [id]: value }));
          },
          () => {
            next.hole = true;
          },
        );
      }
    }, [JSON.stringify(wants.map(({ id, sample, keys }) => [id, sample.t, keys])), range]);
    return ({ id, clock }) => ({ series: on ? (known[id] ?? null) : null, ...clock });
  }

  function viewOf(place: Place, part: Part): View {
    return api.getSetting(place)?.[part] ?? {};
  }

  function useView(place: Place, part: Part): View {
    return api.useSetting(place)?.[part] ?? {};
  }

  const graphOn = (view: View): boolean => view.graph ?? true;
  const rangeOf = (view: View): number => (ranges.some((range) => range.seconds === view.range) ? (view.range ?? defaultRange) : defaultRange);

  function setView(place: Place, part: Part, change: Partial<View>): void {
    const all = { ...(api.getSetting(place) ?? {}) };
    const next: View = Object.fromEntries(Object.entries({ ...all[part], ...change }).filter(([, value]) => value !== undefined));
    if (Object.keys(next).length === 0) delete all[part];
    else all[part] = next;
    api.setSetting(place, Object.keys(all).length === 0 ? undefined : all);
  }

  function devicesOf(part: Part): Array<{ id: string | undefined; name: string }> {
    const latest = intake.last(homeId)?.sample;
    if (part === 'gpu') return (latest?.gpus ?? []).map((gpu, index) => ({ id: index === 0 ? undefined : gpu.id, name: index === 0 ? `${gpu.name} (default)` : gpu.name }));
    if (part === 'network') return [{ id: undefined, name: 'All adapters (default)' }, ...(latest?.networks ?? []).map((network) => ({ id: network.id, name: network.name }))];
    if (part === 'disk') return [{ id: undefined, name: 'All disks (default)' }, ...(latest?.disks ?? []).map((disk) => ({ id: disk.id, name: `${diskName(disk)}${disk.name === undefined ? '' : ` · ${disk.name}`}` }))];
    return [];
  }

  function useColors(): Record<Part, string> {
    const cpu = api.useSetting('cpuColor') ?? defaultColors.cpu;
    const memory = api.useSetting('memoryColor') ?? defaultColors.memory;
    const gpu = api.useSetting('gpuColor') ?? defaultColors.gpu;
    const network = api.useSetting('networkColor') ?? defaultColors.network;
    const disk = api.useSetting('diskColor') ?? defaultColors.disk;
    return useMemo(() => ({ cpu, memory, gpu, network, disk }), [cpu, memory, gpu, network, disk]);
  }

  const setColor = (part: Part, value: string): void => api.setSetting(colorSettings[part], value);

  const tiles = new Map<Part, { here: boolean; several: boolean }>();

  function viewEntries(place: Place, part: Part): MenuEntry[] {
    const view = viewOf(place, part);
    const on = graphOn(view);
    const range = rangeOf(view);
    const entries: MenuEntry[] = [
      { id: 'graph', label: 'History graph', checked: on, run: () => setView(place, part, { graph: on ? false : undefined }) },
      {
        id: 'range',
        label: `Range: ${rangeTitle(range)}`,
        items: ranges.map((each) => ({ id: `range-${each.seconds}`, label: each.seconds === defaultRange ? `${each.title} (default)` : each.title, checked: each.seconds === range, run: () => setView(place, part, { range: each.seconds === defaultRange ? undefined : each.seconds }) })),
      },
    ];
    if (place === 'bottom') entries.push({ id: 'scale', label: 'Scale labels', checked: view.scale ?? false, run: () => setView(place, part, { scale: view.scale === true ? undefined : true }) });
    if (place === 'rail' && part === 'cpu') {
      const cores = view.cores ?? 'bars';
      const choices = [
        { id: 'bars', title: 'Bars (default)' },
        { id: 'graphs', title: 'Graphs' },
        { id: 'off', title: 'Off' },
      ] as const;
      entries.push({ id: 'cores', label: `Cores: ${choices.find((choice) => choice.id === cores)?.title.replace(' (default)', '') ?? ''}`, items: choices.map((choice) => ({ id: `cores-${choice.id}`, label: choice.title, checked: choice.id === cores, run: () => setView(place, part, { cores: choice.id === 'bars' ? undefined : choice.id }) })) });
    }
    const tile = place === 'bottom' ? tiles.get(part) : undefined;
    const devices = place === 'bottom' && tile?.here !== false ? devicesOf(part) : [];
    if (devices.length > 1) {
      const device = view.device;
      entries.push({
        id: 'device',
        label: `${partWords[part] ?? ''}${tile?.several === true ? ' of this PC' : ''}: ${devices.find((each) => each.id === device)?.name.replace(' (default)', '') ?? devices[0]?.name.replace(' (default)', '') ?? ''}`,
        items: devices.map((each) => ({ id: `device-${each.id ?? 'default'}`, label: each.name, checked: each.id === device || (each.id === undefined && !devices.some((other) => other.id === device)), run: () => setView(place, part, { device: each.id }) })),
      });
    }
    entries.push({ ...colorEntry({ id: 'color', label: 'Color', value: api.getSetting(colorSettings[part]) ?? defaultColors[part], fallback: defaultColors[part], onPick: (value) => setColor(part, value), onOther: () => api.openSettings(api.name) }), ...(tile?.several === true ? { off: 'Each line has the color of its Device' } : {}) });
    return entries;
  }

  type Bottom = { label: string; wide: string; value: string; short: string[]; hover: string; brief: string; lines: Array<{ key: string; color: string }>; top: number | null; unit: Unit; full?: boolean };

  function bottomOf(part: Part, sample: SystemSample, view: View, colors: Record<Part, string>): Bottom {
    if (part === 'cpu') {
      const cpu = sample.cpu;
      return {
        label: 'CPU',
        wide: ['CPU', cpu?.ghz === undefined ? null : `${cpu.ghz.toFixed(2)} GHz`, celsius(cpu?.temp)].filter((item) => item !== null).join(' · '),
        value: formatPercent(cpu?.use),
        short: [],
        hover: [cpu?.name ?? 'CPU', `Use ${formatPercent(cpu?.use, 0)}`, cpu?.ghz === undefined ? null : `Speed ${cpu.ghz.toFixed(2)} GHz${cpu.baseGhz === undefined ? '' : ` (base ${cpu.baseGhz.toFixed(2)} GHz)`}`, `Processes ${formatCount(cpu?.processes)} · Threads ${formatCount(cpu?.threads)} · Handles ${formatCount(cpu?.handles)}`, `Up time ${formatDuration(cpu?.uptime)}`, cpu?.temp === undefined ? null : `Temperature ${celsius(cpu.temp)}`].filter((line) => line !== null).join('\n'),
        brief: [formatPercent(cpu?.use, 0), cpu?.ghz === undefined ? null : `${cpu.ghz.toFixed(2)} GHz`, celsius(cpu?.temp)].filter((item) => item !== null).join(' · '),
        lines: [{ key: 'cpu', color: colors.cpu }],
        top: 100,
        unit: 'percent',
      };
    }
    if (part === 'memory') {
      const memory = sample.memory;
      const total = formatGiB(memory?.total);
      return {
        label: 'RAM',
        wide: memory === undefined ? 'RAM' : `RAM · ${formatPercent((memory.used / memory.total) * 100, 0)}`,
        value: `${formatGiB(memory?.used).padStart(total.length, ' ')} / ${total} GB`,
        short: [`${formatGiB(memory?.used).padStart(total.length, ' ')}/${total}G`, memory === undefined ? formatPercent(undefined) : formatPercent((memory.used / memory.total) * 100)],
        hover: memory === undefined ? 'RAM' : ['RAM', `In use ${formatBytes(memory.used)} of ${formatBytes(memory.total)} (${formatPercent((memory.used / memory.total) * 100, 0)})`, `Available ${formatBytes(memory.available)}`, memory.committed === undefined ? null : `Committed ${formatBytes(memory.committed)} of ${formatBytes(memory.commitLimit)}`, memory.cached === undefined ? null : `Cached ${formatBytes(memory.cached)}`].filter((line) => line !== null).join('\n'),
        brief: memory === undefined ? dash : `${formatGiB(memory.used)} of ${total} GB (${formatPercent((memory.used / memory.total) * 100, 0)})`,
        lines: [{ key: 'memory', color: colors.memory }],
        top: memory?.total ?? null,
        unit: 'bytes',
      };
    }
    if (part === 'gpu') {
      const gpu = gpuOf(sample, view.device);
      return {
        label: 'GPU',
        wide: ['GPU', gpu?.name ?? null, celsius(gpu?.temp)].filter((item) => item !== null).join(' · '),
        value: `${formatPercent(gpu?.use)}  ${formatGiB(gpu?.dedicated).padStart(4, ' ')} GB`,
        short: [formatPercent(gpu?.use)],
        hover:
          gpu === undefined
            ? 'No GPU'
            : [gpu.name, `Use ${formatPercent(gpu.use, 0)}`, `Dedicated memory ${formatBytes(gpu.dedicated)} of ${formatBytes(gpu.dedicatedTotal)}`, `Shared memory ${formatBytes(gpu.shared)} of ${formatBytes(gpu.sharedTotal)}`, gpu.temp === undefined ? null : `Temperature ${celsius(gpu.temp)}`, gpu.power === undefined ? null : `Power ${gpu.power.toFixed(0)} W${gpu.powerLimit === undefined ? '' : ` of ${gpu.powerLimit.toFixed(0)} W`}`].filter((line) => line !== null).join('\n'),
        brief: gpu === undefined ? 'no GPU' : [formatPercent(gpu.use, 0), `${formatGiB(gpu.dedicated)} of ${formatGiB(gpu.dedicatedTotal)} GB`, celsius(gpu.temp), gpu.name].filter((item) => item !== null).join(' · '),
        lines: gpu === undefined ? [] : [{ key: `gpu.${gpu.id}`, color: colors.gpu }],
        top: 100,
        unit: 'percent',
      };
    }
    if (part === 'network') {
      const one = networkOf(sample, view.device);
      const summed = one === undefined ? shownNetworks(sample) : [one];
      const received = one === undefined ? seriesOf(sample)['net.received'] : one.received;
      const sent = one === undefined ? seriesOf(sample)['net.sent'] : one.sent;
      const prefix = one === undefined ? 'net' : `net.${one.id}`;
      return {
        label: one === undefined ? 'Network' : `Network · ${one.name}`,
        wide: `Network · ${summed.map((network) => network.name).join(', ')}`,
        value: formatRates('↓', received, '↑', sent),
        short: [shortRates('↓', received, '↑', sent), (sent ?? 0) > (received ?? 0) ? `↑${shortRate(sent)}` : `↓${shortRate(received)}`],
        hover: [`Network · ${summed.map((network) => network.name).join(', ')}`, `Received ${formatRate(received)} · Sent ${formatRate(sent)}`, `Since the start: ${formatBytes(summed.reduce((sum, network) => sum + (network.receivedTotal ?? 0), 0))} received, ${formatBytes(summed.reduce((sum, network) => sum + (network.sentTotal ?? 0), 0))} sent`].join('\n'),
        brief: `↓ ${formatRate(received)} · ↑ ${formatRate(sent)}`,
        lines: [
          { key: `${prefix}.received`, color: colors.network },
          { key: `${prefix}.sent`, color: sentColor },
        ],
        top: null,
        unit: 'rate',
      };
    }
    const one = diskOf(sample, view.device);
    const values = seriesOf(sample);
    const active = one === undefined ? values.disk : one.active;
    const full = (one === undefined ? (sample.disks ?? []) : [one]).flatMap((disk) => disk.volumes).filter((volume) => spaceTone(volume.free, volume.total) === '--red');
    const read = one === undefined ? values['disk.read'] : one.read;
    const write = one === undefined ? values['disk.write'] : one.write;
    return {
      label: one === undefined ? 'Disk' : `Disk · ${diskName(one)}`,
      wide: one === undefined ? `Disk · ${(sample.disks ?? []).length} disks` : `Disk · ${diskName(one)}${one.name === undefined ? '' : ` · ${one.name}`}`,
      value: `${formatPercent(active)}  ${formatRates('R', read, 'W', write)}`,
      short: [`${formatPercent(active)} ${shortRates('R', read, 'W', write)}`, formatPercent(active)],
      hover: [one === undefined ? 'All disks: the busiest disk, and the sum of the rates' : `${diskName(one)}${one.name === undefined ? '' : ` · ${one.name}`}`, `Active time ${formatPercent(active, 0)}`, `Read ${formatRate(read)} · Write ${formatRate(write)}`, ...(one === undefined ? (sample.disks ?? []).map((disk) => `${diskName(disk)}: ${formatPercent(disk.active, 0)}`) : []), ...full.map((volume) => `${volume.letter} is nearly full: ${formatBytes(volume.free)} free of ${formatBytes(volume.total)}`)].join('\n'),
      brief: [formatPercent(active, 0), `R ${formatRate(read)}`, `W ${formatRate(write)}`, ...full.map((volume) => `${volume.letter} is nearly full`)].join(' · '),
      full: full.length > 0,
      lines: [{ key: one === undefined ? 'disk' : `disk.${one.id}`, color: colors.disk }],
      top: 100,
      unit: 'percent',
    };
  }

  function BottomModule({ part, size }: { part: Part; size: ModuleProps['size'] }) {
    const pick = usePicked('bottom', part);
    const feeds = useFeeds(pick);
    const view = useView('bottom', part);
    const low = size?.low === true;
    const on = graphOn(view) && !low;
    const range = rangeOf(view);
    const colors = useColors();
    const live = feeds.filter((feed) => feed.text === null);
    const rows = live.map((feed) => ({ ...feed, shown: feed.sample === null ? null : bottomOf(part, feed.sample, feed.pc.here ? view : { ...view, device: undefined }, colors) }));
    const several = rows.length > 1;
    tiles.set(part, { here: pick.here, several });
    const one = several ? undefined : rows[0];
    const shown = one?.shown ?? null;
    const trackOf = useTracks(live, (_sample, { id }) => rows.find((row) => row.id === id)?.shown?.lines.map((line) => line.key) ?? [], range, on);
    const lines = rows.flatMap((row) => (row.shown?.lines ?? []).map((line): GraphLine => ({ ...line, track: trackOf(row), ...(several ? { color: row.pc.color, ...(row.shown?.top == null ? {} : { top: row.shown.top }) } : {}) })));
    const peak = Math.max(0, ...lines.map(({ key, track }) => (track.series === null ? 0 : highest(track.series, [key]))));
    const top = several && part !== 'network' ? 100 : (shown?.top ?? niceTop(peak, 1000));
    const graph = useGraph(lines, range, top);
    const unit = part === 'network' ? 'rate' : several ? 'percent' : (shown?.unit ?? 'percent');
    const scale = useMemo<Scale>(() => ({ top: scaleText(unit, top), short: scaleText(unit, top), bottom: '0', span: range * 1000, font: 8 }), [unit, top, range]);
    const tall = size?.height === 2;
    const wide = size?.width === 2;
    const label = shown === null ? titles[part] : wide || tall ? shown.wide : shown.label;
    const off = feeds.flatMap(({ text }) => (text === null ? [] : [text]));
    const title = [...(several ? [titles[part], ...rows.map((row) => `${row.pc.name}: ${row.shown?.brief ?? '…'}`)] : [...(pick.marks && one !== undefined ? [one.pc.name] : []), shown?.hover ?? titles[part]]), ...off].join('\n');
    const value = shown?.value ?? (off.length === 0 ? <api.Wait text="Reading…" className="min-h-0 text-inherit" /> : dash);
    const valueClass = `type-status-value flex-none whitespace-pre ${tall ? 'text-lg leading-[20px]' : ''}`;
    const tone = shown?.full === true && !pick.marks ? { color: css('--red') } : undefined;
    const shortOf = (item: Bottom): string => (part === 'network' ? item.short[0] : item.short.at(-1)) ?? item.value;
    const items = (rows.length > 0 ? rows : feeds.map((feed) => ({ ...feed, shown: null }))).map((row) => ({
      pc: row.pc,
      forms: row.shown === null ? [row.text === null ? '…' : dash] : low ? [shortOf(row.shown)] : [row.shown.value, ...row.shown.short],
      color: row.shown?.full === true ? css('--red') : undefined,
    }));
    const least = Math.ceil(titles[part].length * 6.7);
    const openPanel = (): void => api.showRail(`${api.name}.${part}-panel`);
    if (low) {
      return (
        <button type="button" className="status-brief" data-hover={title} data-testid={`system-${part}`} onClick={openPanel}>
          <span className="status-name" style={tone}>
            {titles[part]}
          </span>
          {pick.marks ? <api.FitPcs items={items} valueClassName="type-status-value" /> : <span className={`type-status-value text-left ${part === 'network' ? 'min-w-[11ch]' : 'min-w-[4ch]'}`}>{shown === null ? '…' : shortOf(shown).trim()}</span>}
        </button>
      );
    }
    return (
      <button type="button" className="flex min-w-0 flex-1 items-center gap-2.5 self-stretch text-left" onClick={openPanel}>
        <Icon part={part} />
        {on ? (
          <span className="flex min-w-0 flex-1 flex-col self-stretch py-1" data-hover={title} data-testid={`system-${part}`}>
            {pick.marks ? (
              <api.FitPcs label={label} items={items} valueClassName={valueFont} labelLeast={least} />
            ) : shown === null ? (
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="type-status-label min-w-0 flex-1 truncate">{label}</span>
                <span className={valueLine}>{value}</span>
              </span>
            ) : (
              <api.FitRow label={tone === undefined ? label : <span style={tone}>{label}</span>} forms={[shown.value, ...shown.short]} valueClassName={valueFont} labelLeast={least} />
            )}
            <Plot graph={graph} scale={scale} label={`${titles[part]} history`} steps={bottomSteps} labels={view.scale === true} className="mt-[3px] min-h-0 flex-1" />
          </span>
        ) : (
          <span className="flex min-w-0 flex-1 flex-col self-stretch py-1.5" data-hover={title} data-testid={`system-${part}`}>
            <span className={`type-status-label ${tall ? 'line-clamp-2 break-words' : 'truncate'}`} style={tone}>
              {label}
            </span>
            {pick.marks ? <api.FitPcs items={items} valueClassName={`type-status-value ${tall ? 'text-lg leading-[20px]' : ''}`} /> : shown === null ? <span className={`${valueClass} truncate`}>{value}</span> : <api.FitText forms={[shown.value, ...shown.short]} className={valueClass} />}
          </span>
        )}
      </button>
    );
  }

  function Head({ big, sub, title }: { big: ReactNode; sub: ReactNode; title?: string }) {
    return (
      <div className="@container min-w-0" title={title}>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span className="min-w-[3ch] flex-none font-mono text-xl leading-[24px] font-semibold whitespace-pre text-text @max-[13rem]:text-lg">{big}</span>
          <span className={`min-w-0 text-sm text-muted ${typeof sub === 'string' ? 'truncate' : 'flex flex-wrap gap-x-3'}`}>{sub}</span>
        </div>
      </div>
    );
  }

  function PanelGraph({ lines, range, top, unit, name, mark = '' }: { lines: GraphLine[]; range: number; top: number; unit: Unit; name: string; mark?: string }) {
    const graph = useGraph(lines, range, top);
    const scale = useMemo<Scale>(() => ({ top: `${mark}${scaleText(unit, top)} · ${rangeTitle(range)}`, short: `${mark}${scaleText(unit, top)}`, bottom: '0', span: range * 1000, font: 9 }), [unit, top, range, mark]);
    return <Plot graph={graph} scale={scale} label={name} className="h-[72px] flex-none" />;
  }

  type DetailProps = { id: string; sample: SystemSample; track: Track; view: View; alone: boolean };

  const foldPrefix = (pc: string): string => (pc === homeId ? '' : `${pc}/`);

  function useFolds() {
    const folded = api.useSetting('folded') ?? [];
    const toggle = (id: string): void => {
      const now = api.getSetting('folded') ?? [];
      const next = now.includes(id) ? now.filter((each) => each !== id) : [...now, id];
      api.setSetting('folded', next.length === 0 ? undefined : next);
    };
    return { folded, toggle };
  }

  function Block({ id, name, icon, forms = [''], shows = false, folded, onToggle, always, children }: { id: string; name: string; icon?: ReactNode; forms?: readonly string[]; shows?: boolean; folded: boolean; onToggle(id: string): void; always?: ReactNode; children: ReactNode }) {
    return (
      <section className="flex flex-col gap-2 border-t border-line pt-2 first:border-t-0 first:pt-0 [button+&]:border-t-0 [button+&]:pt-0" aria-label={name}>
        <button type="button" aria-expanded={!folded} onClick={() => onToggle(id)} className="phone-hit flex min-w-0 items-center gap-2 text-left" title={folded ? `Show ${name}` : `Fold ${name}`}>
          <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true" className={`flex-none text-faint ${folded ? '-rotate-90' : ''}`}>
            <path d="m6 9 6 6 6-6" />
          </svg>
          {icon}
          <span className="min-w-0 flex-1">
            <api.FitRow label={name} labelClassName="min-w-0 flex-1 truncate text-base text-text in-data-phone:line-clamp-2 in-data-phone:whitespace-normal" labelLeast={64} forms={folded || shows ? forms : ['']} valueClassName="font-mono text-sm text-muted" />
          </span>
        </button>
        {always}
        {!folded && children}
      </section>
    );
  }

  function CoreBars({ each, color }: { each: readonly number[]; color: string }) {
    const box = useRef<HTMLDivElement | null>(null);
    const width = useWidth(box);
    return (
      <div ref={box} role="group" aria-label="Logical processors" className="grid gap-1" style={{ gridTemplateColumns: `repeat(${evenColumns(width, each.length, coreBar)}, minmax(0, 1fr))` }}>
        {each.map((use, index) => (
          <span key={index} data-hover={`CPU ${index}: ${Math.round(use)}%`} className="relative block h-7 overflow-hidden rounded-[2px] bg-meter">
            <span className="absolute inset-x-0 bottom-0 block" style={{ height: `${Math.min(100, Math.max(0, use))}%`, background: css(color) }} />
          </span>
        ))}
      </div>
    );
  }

  function CoreGraphs({ track, count, range, each, color }: { track: Track; count: number; range: number; each: readonly number[]; color: string }) {
    const canvas = useRef<HTMLCanvasElement | null>(null);
    const width = useWidth(canvas);
    const [hover, setHover] = useState<number | null>(null);
    const { series, gap, late } = track;
    const draw = useMemo(() => (element: HTMLCanvasElement, time: number) => drawCores(element, { series, gap, late }, count, range * 1000, color, time), [series, gap, late, count, range, color]);
    useLoop(canvas, draw, lagOf([track]), range * 1000);
    const columns = evenColumns(width, count, coreCell);
    const rows = Math.ceil(count / columns);
    const move = (event: MouseEvent<HTMLCanvasElement>): void => {
      const box = event.currentTarget.getBoundingClientRect();
      const scale = box.width / Math.max(1, width);
      const cell = (width - (columns - 1) * coreCell.gap) / columns;
      const column = Math.floor((event.clientX - box.left) / scale / (cell + coreCell.gap));
      const row = Math.floor((event.clientY - box.top) / scale / (coreCell.height + coreCell.gap));
      const index = row * columns + column;
      setHover(index >= 0 && index < count ? index : null);
    };
    return (
      <canvas
        ref={canvas}
        role="img"
        aria-label="History of each logical processor"
        data-hover={hover === null ? undefined : `CPU ${hover}: ${Math.round(each[hover] ?? 0)}%`}
        onMouseMove={move}
        onMouseLeave={() => setHover(null)}
        className="block w-full"
        style={{ height: rows * coreCell.height + (rows - 1) * coreCell.gap }}
      />
    );
  }

  function CpuDetails({ sample, track, view, alone }: DetailProps) {
    const colors = useColors();
    const { cpu } = sample;
    if (cpu === undefined) return <api.Wait text="Reading the PC…" />;
    const range = rangeOf(view);
    const cores = view.cores ?? 'bars';
    const each = cpu.each ?? [];
    return (
      <>
        {alone && <Head big={formatPercent(cpu.use, 0)} sub={cpu.name ?? 'CPU'} title={cpu.name} />}
        {alone && graphOn(view) && <PanelGraph lines={[{ key: 'cpu', color: colors.cpu, track }]} range={range} top={100} name="CPU history" unit="percent" />}
        {cores === 'bars' && each.length > 0 && <CoreBars each={each} color={colors.cpu} />}
        {cores === 'graphs' && each.length > 0 && <CoreGraphs track={track} count={each.length} range={range} each={each} color={colors.cpu} />}
        <Facts
          items={[
            ['Speed', cpu.ghz === undefined ? null : `${cpu.ghz.toFixed(2)} GHz`],
            ['Base speed', cpu.baseGhz === undefined ? null : `${cpu.baseGhz.toFixed(2)} GHz`],
            ['Temperature', celsius(cpu.temp)],
            ['Cores', cpu.cores === undefined ? null : String(cpu.cores)],
            ['Logical processors', String(cpu.logical)],
            ['Processes', formatCount(cpu.processes)],
            ['Threads', formatCount(cpu.threads)],
            ['Handles', formatCount(cpu.handles)],
            ['Up time', formatDuration(cpu.uptime)],
          ]}
        />
        <Top title="Most CPU" items={cpu.top} format={(value) => formatPercent(value, 5)} />
      </>
    );
  }

  function MemoryDetails({ sample, track, view, alone }: DetailProps) {
    const colors = useColors();
    const { memory } = sample;
    if (memory === undefined) return <api.Wait text="Reading the PC…" />;
    const modified = memory.modified ?? 0;
    const standby = memory.standby ?? 0;
    const free = memory.free ?? Math.max(0, memory.available - standby);
    const inUse = Math.max(0, memory.used - modified);
    const parts = [
      { name: 'In use', value: inUse, color: colors.memory },
      { name: 'Modified', value: modified, color: modifiedColor },
      { name: 'Standby', value: standby, color: standbyColor },
      { name: 'Free', value: free, color: '--meter' },
    ];
    const whole = parts.reduce((sum, part) => sum + part.value, 0) || 1;
    return (
      <>
        {alone && <Head big={`${formatGiB(memory.used)} / ${formatGiB(memory.total)} GB`} sub={formatPercent((memory.used / memory.total) * 100, 0)} />}
        {alone && graphOn(view) && <PanelGraph lines={[{ key: 'memory', color: colors.memory, track }]} range={rangeOf(view)} top={memory.total} name="RAM history" unit="bytes" />}
        <div className="flex flex-col gap-1.5">
          <div role="img" aria-label="How the memory is used" className="flex h-3 overflow-hidden rounded-[2px] bg-meter">
            {parts.map((part) => (
              <span key={part.name} data-hover={`${part.name}: ${formatBytes(part.value)}`} className="block h-full" style={{ width: `${(part.value / whole) * 100}%`, background: css(part.color) }} />
            ))}
          </div>
          <Legend items={parts.map((part) => ({ color: part.color, name: part.name, value: formatBytes(part.value) }))} />
        </div>
        <Facts
          items={[
            ['Available', formatBytes(memory.available)],
            ['Committed', memory.committed === undefined ? null : `${formatBytes(memory.committed)} / ${formatBytes(memory.commitLimit)}`],
            ['Cached', memory.cached === undefined ? null : formatBytes(memory.cached)],
            ['Paged pool', memory.paged === undefined ? null : formatBytes(memory.paged)],
            ['Non-paged pool', memory.nonPaged === undefined ? null : formatBytes(memory.nonPaged)],
            ['Page file', memory.pageFileTotal === undefined ? null : `${formatPercent(memory.pageFileUse, 0)} of ${formatBytes(memory.pageFileTotal)}`],
          ]}
        />
        <Top title="Most memory" items={memory.top} format={(value) => formatBytes(value).padStart(8, ' ')} />
      </>
    );
  }

  function GpuDetails({ id: pc, sample, track, view, alone }: DetailProps) {
    const colors = useColors();
    const { folded, toggle } = useFolds();
    const { gpus } = sample;
    if (gpus === undefined) return <p className="text-sm text-muted">Windows shows no GPU.</p>;
    const strong = gpus[0];
    return (
      <>
        {alone && <Head big={formatPercent(strong?.use, 0)} sub={gpus.length === 1 ? (celsius(strong?.temp) ?? '') : (strong?.name ?? 'GPU')} />}
        {gpus.map((gpu, index) => {
          const more = index > 0;
          const id = `${foldPrefix(pc)}${more ? 'gpu-more' : 'gpu'}:${gpu.id}`;
          const engines = gpu.engines ?? [];
          return (
            <Block key={gpu.id} id={id} name={gpu.name} forms={[`${formatPercent(gpu.use)}${gpu.temp === undefined ? '' : ` · ${celsius(gpu.temp)}`}`, formatPercent(gpu.use)]} shows={gpus.length > 1} folded={folded.includes(id) !== more} onToggle={toggle}>
              {(alone || more) && graphOn(view) && <PanelGraph lines={[{ key: `gpu.${gpu.id}`, color: colors.gpu, track }]} range={rangeOf(view)} top={100} name={`${gpu.name} history`} unit="percent" />}
              {engines.length > 0 && (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-x-3 gap-y-1 in-data-phone:grid-cols-[repeat(auto-fill,minmax(min(150px,calc(50%_-_6px)),1fr))]">
                  {engines.map((engine) => (
                    <div key={engine.name} className="flex min-w-0 items-center gap-2 font-mono text-xs">
                      <span className="w-[12ch] flex-none truncate text-muted" title={engine.name}>
                        {engine.name}
                      </span>
                      <Meter value={engine.use} total={100} color={colors.gpu} label={engine.name} />
                      <span className="w-[4ch] flex-none text-right whitespace-pre text-text">{formatPercent(engine.use)}</span>
                    </div>
                  ))}
                </div>
              )}
              {[
                { name: 'Dedicated memory', used: gpu.dedicated, total: gpu.dedicatedTotal },
                { name: 'Shared memory', used: gpu.shared, total: gpu.sharedTotal },
              ].map((bar) =>
                bar.total === undefined ? null : (
                  <div key={bar.name} className="flex flex-col gap-1">
                    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm">
                      <span className="type-status-label min-w-0 flex-auto truncate">{bar.name}</span>
                      <span className="flex-none font-mono text-text">{`${formatGiB(bar.used)} / ${formatGiB(bar.total)} GB`}</span>
                    </div>
                    <Meter value={bar.used} total={bar.total} color={colors.gpu} label={bar.name} />
                  </div>
                ),
              )}
              <Facts
                items={[
                  ['Temperature', celsius(gpu.temp)],
                  ['Fan', gpu.fan === undefined && gpu.fanRpm === undefined ? null : [gpu.fan === undefined ? null : `${gpu.fan}%`, gpu.fanRpm === undefined ? null : `${gpu.fanRpm} rpm`].filter((item) => item !== null).join(' · ')],
                  ['Power', gpu.power === undefined ? null : `${gpu.power.toFixed(0)} W${gpu.powerLimit === undefined ? '' : ` / ${gpu.powerLimit} W`}`],
                  ['Clock', gpu.clock === undefined ? null : `${gpu.clock} MHz`],
                  ['Memory clock', gpu.memoryClock === undefined ? null : `${gpu.memoryClock} MHz`],
                ]}
              />
            </Block>
          );
        })}
      </>
    );
  }

  function NetworkDetails({ id: pc, sample, track, view, alone }: DetailProps) {
    const colors = useColors();
    const { folded, toggle } = useFolds();
    if (sample.networks === undefined) return <p className="text-sm text-muted">No network adapter is up.</p>;
    const networks = [...sample.networks].sort((a, b) => Number(b.hardware) - Number(a.hardware));
    const values = seriesOf(sample);
    return (
      <>
        {alone && <Head big={`↓ ${formatRate(values['net.received'])}`.padEnd(10, ' ')} sub={`↑ ${formatRate(values['net.sent'])}`} title="The sum of the hardware adapters" />}
        {networks.map((network) => {
          const id = `${foldPrefix(pc)}network:${network.id}`;
          const lines = [
            { key: `net.${network.id}.received`, color: colors.network, track },
            { key: `net.${network.id}.sent`, color: sentColor, track },
          ];
          const top = niceTop(track.series === null ? 0 : highest(track.series, lines.map((line) => line.key)), 1000);
          return (
            <Block key={network.id} id={id} name={network.name} forms={[formatRates('↓', network.received, '↑', network.sent), shortRates('↓', network.received, '↑', network.sent), `↓${shortRate(network.received)}`]} folded={folded.includes(id) === network.hardware} onToggle={toggle}>
              <Legend
                items={[
                  { color: colors.network, name: 'Received', value: formatRate(network.received) },
                  { color: sentColor, name: 'Sent', value: formatRate(network.sent) },
                ]}
              />
              {graphOn(view) && <PanelGraph lines={lines} range={rangeOf(view)} top={top} name={`${network.name} history`} unit="rate" />}
              <Facts
                items={[
                  ['Adapter', network.description ?? null],
                  ['Link speed', network.speed === undefined ? null : formatSpeed(network.speed)],
                  ['IPv4 address', network.ipv4 ?? null],
                  ['Received', network.receivedTotal === undefined ? null : formatBytes(network.receivedTotal)],
                  ['Sent', network.sentTotal === undefined ? null : formatBytes(network.sentTotal)],
                  ['Kind', network.hardware ? 'Hardware' : 'Virtual or tunnel'],
                ]}
              />
            </Block>
          );
        })}
      </>
    );
  }

  function DiskDetails({ id: pc, sample, track, view, alone }: DetailProps) {
    const colors = useColors();
    const { folded, toggle } = useFolds();
    const { disks } = sample;
    if (disks === undefined) return <p className="text-sm text-muted">Windows shows no disk.</p>;
    const values = seriesOf(sample);
    return (
      <>
        {alone && <Head big={formatPercent(values.disk, 0)} sub={<><span className="inline-block min-w-[6.5em]">{`R ${formatRate(values['disk.read'])}`}</span><span>{`W ${formatRate(values['disk.write'])}`}</span></>} title="The busiest disk, and the sum of the rates" />}
        {alone && graphOn(view) && <PanelGraph lines={[{ key: 'disk', color: colors.disk, track }]} range={rangeOf(view)} top={100} name="Disk history" unit="percent" />}
        {disks.map((disk) => {
          const id = `${foldPrefix(pc)}disk-facts:${disk.id}`;
          const several = disks.length > 1;
          const volumes = disk.volumes.map((volume) => {
            const used = volume.total === undefined || volume.free === undefined ? undefined : volume.total - volume.free;
            const tone = spaceTone(volume.free, volume.total);
            return (
              <div key={volume.letter} className="flex flex-col gap-1">
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm">
                  <span className="min-w-0 flex-auto truncate text-muted">{`${volume.letter}${volume.label === undefined ? '' : ` ${volume.label}`}`}</span>
                  <span className="font-mono text-text" style={tone === null ? undefined : { color: css(tone) }} title={tone === null ? undefined : `${volume.letter} is nearly full`}>{volume.total === undefined ? dash : `${formatBytes(volume.free)} free of ${formatBytes(volume.total)}`}</span>
                </div>
                <Meter value={used} total={volume.total} color={tone ?? colors.disk} label={`Used space of ${volume.letter}`} />
              </div>
            );
          });
          return (
            <Block key={disk.id} id={id} name={`${diskName(disk)}${disk.name === undefined ? '' : ` · ${disk.name}`}`} forms={[formatPercent(disk.active)]} shows folded={folded.includes(id) !== several} onToggle={toggle} always={volumes}>
              {graphOn(view) && several && <PanelGraph lines={[{ key: `disk.${disk.id}`, color: colors.disk, track }]} range={rangeOf(view)} top={100} name={`${diskName(disk)} history`} unit="percent" />}
              <Facts
                items={[
                  ['Read', formatRate(disk.read)],
                  ['Write', formatRate(disk.write)],
                  ['Response time', disk.response === undefined ? null : `${disk.response.toFixed(1)} ms`],
                  ['Kind', kindOf(disk)],
                ]}
              />
            </Block>
          );
        })}
      </>
    );
  }

  const details: Record<Part, (props: DetailProps) => ReactNode> = { cpu: CpuDetails, memory: MemoryDetails, gpu: GpuDetails, network: NetworkDetails, disk: DiskDetails };

  function keysOf(part: Part, view: View, sample: SystemSample, open: boolean): string[] {
    if (part === 'cpu') return ['cpu', ...(open && view.cores === 'graphs' ? (sample.cpu?.each ?? []).map((_, index) => `cpu.${index}`) : [])];
    if (part === 'memory') return ['memory'];
    if (part === 'gpu') return (sample.gpus ?? []).slice(0, open ? undefined : 1).map((gpu) => `gpu.${gpu.id}`);
    if (part === 'network') return ['net.received', 'net.sent', ...(open ? (sample.networks ?? []).flatMap((network) => [`net.${network.id}.received`, `net.${network.id}.sent`]) : [])];
    return ['disk', ...(open ? (sample.disks ?? []).map((disk) => `disk.${disk.id}`) : [])];
  }

  type Sum = { big: string; sub: string; lines: ReadonlyArray<{ key: string; top?: number }> };

  function sumOf(part: Part, sample: SystemSample): Sum {
    const values = seriesOf(sample);
    if (part === 'cpu') return { big: formatPercent(sample.cpu?.use, 0), sub: sample.cpu?.name ?? 'CPU', lines: [{ key: 'cpu' }] };
    if (part === 'memory') {
      const { memory } = sample;
      return memory === undefined ? { big: dash, sub: '', lines: [] } : { big: formatPercent((memory.used / memory.total) * 100, 0), sub: `${formatGiB(memory.used)} / ${formatGiB(memory.total)} GB`, lines: [{ key: 'memory', top: memory.total }] };
    }
    if (part === 'gpu') {
      const gpu = sample.gpus?.[0];
      return { big: formatPercent(gpu?.use, 0), sub: gpu?.name ?? 'No GPU', lines: gpu === undefined ? [] : [{ key: `gpu.${gpu.id}` }] };
    }
    if (part === 'network') return { big: `↓ ${formatRate(values['net.received'])}`, sub: `↑ ${formatRate(values['net.sent'])}`, lines: [{ key: 'net.received' }, { key: 'net.sent' }] };
    return { big: formatPercent(values.disk, 0), sub: `R ${formatRate(values['disk.read'])}  W ${formatRate(values['disk.write'])}`, lines: [{ key: 'disk' }] };
  }

  const PcIcon = ({ pc }: { pc: Pc }) => <api.DeviceIcon device={pc.deviceId} color={pc.color} off={!pc.online} />;

  function Together({ part, feeds, trackOf, view }: { part: Part; feeds: readonly PcFeed[]; trackOf(feed: Feed): Track; view: View }) {
    const sums = feeds.map((feed) => ({ feed, sum: feed.sample === null ? null : sumOf(part, feed.sample) }));
    const graphs = (part === 'network' ? ['↓ ', '↑ '] : ['']).map((mark, index) => {
      const lines = sums.flatMap(({ feed, sum }): GraphLine[] => {
        const line = sum?.lines[index];
        return line === undefined ? [] : [{ ...line, color: feed.pc.color, track: trackOf(feed) }];
      });
      const top = part === 'network' ? niceTop(Math.max(0, ...lines.map(({ key, track }) => (track.series === null ? 0 : highest(track.series, [key])))), 1000) : 100;
      return { mark, lines, top, name: part === 'network' ? `${index === 0 ? 'Received' : 'Sent'} history of each PC` : `${titles[part]} history of each PC` };
    });
    return (
      <>
        <dl className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-x-3 gap-y-2">
          {sums.map(({ feed: { id, pc }, sum }) => (
            <div key={id} data-pc={pc.deviceId} title={sum === null ? pc.name : `${pc.name}\n${sum.sub}`} className="flex min-w-0 flex-col">
              <dt className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
                <PcIcon pc={pc} />
                <span className="truncate">{pc.name}</span>
              </dt>
              <dd className="font-mono text-lg leading-[24px] font-semibold whitespace-pre text-text">{sum?.big ?? '…'}</dd>
              <dd className="truncate text-sm text-muted">{sum?.sub ?? '\u00a0'}</dd>
            </div>
          ))}
        </dl>
        {graphOn(view) && graphs.map(({ mark, lines, top, name }) => <PanelGraph key={name} lines={lines} range={rangeOf(view)} top={top} name={name} unit={part === 'network' ? 'rate' : 'percent'} mark={mark} />)}
      </>
    );
  }

  function Panel({ part }: { part: Part }) {
    const view = useView('rail', part);
    const feeds = useFeeds(usePicked('rail', part));
    const { folded, toggle } = useFolds();
    const live = feeds.filter((feed) => feed.text === null);
    const several = live.length > 1;
    const foldOf = (id: string): string => (id === homeId ? `fold:${part}` : `open:${part}:${id}`);
    const isOpen = (id: string): boolean => !several || folded.includes(foldOf(id)) !== (id === homeId);
    const trackOf = useTracks(live, (sample, feed) => keysOf(part, view, sample, isOpen(feed.id)), rangeOf(view), graphOn(view) || (part === 'cpu' && view.cores === 'graphs'));
    const Details = details[part];
    return (
      <div className="flex flex-col gap-3" data-testid={`system-${part}-panel`}>
        {several && <Together part={part} feeds={live} trackOf={trackOf} view={view} />}
        {live.map((feed) => {
          const { id, pc, sample } = feed;
          const shown = !isOpen(id) ? null : sample === null ? <api.Wait text={pc.here ? 'Reading the PC…' : `Reading ${pc.name}…`} /> : <Details id={id} sample={sample} track={trackOf(feed)} view={view} alone={!several} />;
          if (!several) return <Fragment key={id}>{shown}</Fragment>;
          return (
            <Block key={id} id={foldOf(id)} name={pc.name} icon={<PcIcon pc={pc} />} folded={shown === null} onToggle={toggle}>
              {shown}
            </Block>
          );
        })}
        {feeds.map(({ id, pc, text }) =>
          text === null ? null : (
            <p key={id} className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
              {!pc.here && <PcIcon pc={pc} />}
              <span className="min-w-0">{text}</span>
            </p>
          ),
        )}
      </div>
    );
  }

  function HeaderValue({ part }: { part: Part }) {
    const feeds = useFeeds(usePicked('rail', part)).filter((feed) => feed.text === null);
    const values = feeds.flatMap(({ pc, sample }) => (sample === null ? [] : [{ pc, text: sumOf(part, sample).big }]));
    if (feeds.length < 2) return values.map(({ pc, text }) => <span key={pc.deviceId} className="flex-none font-mono text-xs text-muted">{text}</span>);
    return (
      <span className="flex h-lh min-w-0 flex-wrap justify-end gap-x-2.5 overflow-hidden font-mono text-xs text-muted">
        {values.map(({ pc, text }) => (
          <span key={pc.deviceId} className="flex flex-none items-center gap-1">
            <PcIcon pc={pc} />
            {text}
          </span>
        ))}
      </span>
    );
  }

  const bottom = (part: Part) =>
    function SystemModule({ size }: ModuleProps) {
      return <BottomModule part={part} size={size} />;
    };

  const header = (part: Part) =>
    function SystemHeader({ open }: ModuleProps) {
      return open === true ? null : <HeaderValue part={part} />;
    };

  const panel = (part: Part) =>
    function SystemPanel() {
      return <Panel part={part} />;
    };

  const pcsOf = (place: Place, part: Part): PcChoice => ({ base: bases[place], value: () => viewOf(place, part).pcs, useValue: () => useView(place, part).pcs, onChange: (pcs) => setView(place, part, { pcs }) });

  const colorTitle = (part: Part): string => `${titles[part]} color`;

  function SystemSettings() {
    const colors = useColors();
    return (
      <>
        {parts.map((part) => (
          <api.ColorPicker key={part} title={colorTitle(part)} value={colors[part]} fallback={defaultColors[part]} onChange={(value) => setColor(part, value)} />
        ))}
      </>
    );
  }

  return {
    modules: [
      ...(['cpu', 'memory', 'gpu', 'network', 'disk'] as const).map((part) => ({ id: part, place: 'status-line' as const, everywhere: true as const, title: titles[part], component: bottom(part), pcs: pcsOf('bottom', part), menu: () => viewEntries('bottom', part) })),
      ...(['cpu', 'memory', 'gpu', 'network', 'disk'] as const).map((part) => ({ id: `${part}-panel`, place: 'rail' as const, title: titles[part], component: panel(part), header: header(part), pcs: pcsOf('rail', part), menu: () => viewEntries('rail', part), ofPc: true as const })),
    ],
    settings: { title: 'System monitor', group: 'panels', names: parts.map(colorTitle), component: SystemSettings },
  };
});
