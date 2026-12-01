import { useEffect, useMemo, useRef, useState, type ComponentType, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { defineUi, type FitRowProps, type MenuEntry, type ModuleProps } from '@harness/extension-api';
import { drawChart, drawPulse, timeOf, valueAt, type PulseLine } from './draw.ts';
import { drawGrid } from './grid.ts';
import { shared, type Legend, type Overlap, type PulseView } from './shared.ts';

const pulsePath = 'M3 12h4l3-8 4 16 3-8h4';
const reducedQuery = '(prefers-reduced-motion: reduce)';
const sessionDefault = '--model-2';
const allDefault = '--red';
const palette = [
  { value: '--acc', name: 'Orange' },
  { value: '--model-2', name: 'Amber' },
  { value: '--red', name: 'Red' },
  { value: '--model-7', name: 'Pink' },
  { value: '--model-5', name: 'Violet' },
  { value: '--chart-1', name: 'Blue' },
  { value: '--model-4', name: 'Teal' },
  { value: '--green', name: 'Green' },
];

type ColorSetting = 'sessionColor' | 'allColor';
type ScaleSetting = 'sessionScale' | 'allScale';

const colorName = (value: string): string => palette.find((each) => each.value === value)?.name ?? value;
const cssColor = (value: string): string => (value.startsWith('--') ? `var(${value})` : value);
const hexOf = (text: string): string | null => {
  const match = /^#?([0-9a-f]{6})$/i.exec(text.trim());
  return match?.[1] === undefined ? null : `#${match[1].toLowerCase()}`;
};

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

function useShown(element: RefObject<HTMLElement | null>): boolean {
  const [inView, setInView] = useState(true);
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');
  useEffect(() => {
    const change = (): void => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', change);
    const target = element.current;
    const observer = target === null || typeof IntersectionObserver !== 'function' ? null : new IntersectionObserver((entries) => setInView(entries.some((entry) => entry.isIntersecting)));
    if (target !== null) observer?.observe(target);
    return () => {
      document.removeEventListener('visibilitychange', change);
      observer?.disconnect();
    };
  }, [element]);
  return inView && visible;
}

function useCanvas(lines: readonly PulseLine[], chart: boolean, overlap: Overlap = 'both', scale = true): RefObject<HTMLCanvasElement | null> {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const reduced = useReducedMotion();
  const shown = useShown(canvas);
  useEffect(() => {
    const element = canvas.current;
    if (element === null || !shown) return;
    const series = lines.map((line) => line.series);
    const end = Math.max(-Infinity, ...series.map((item) => item?.end ?? -Infinity));
    let frame = 0;
    const draw = (): void => {
      const time = timeOf(series, Date.now(), reduced);
      const moving = chart ? drawChart(element, lines, overlap, time) : drawPulse(element, lines[0]?.series ?? null, lines[0]?.color ?? sessionDefault, time, scale);
      frame = moving && !reduced && time < end ? requestAnimationFrame(draw) : 0;
    };
    draw();
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => frame === 0 && draw()) : null;
    resize?.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      resize?.disconnect();
    };
  }, [lines, chart, overlap, scale, shown, reduced]);
  return canvas;
}

type Now = { rate: number; state: string | null };

function useNow(...series: Array<PulseView | null>): Now[] {
  const reduced = useReducedMotion();
  const [values, setValues] = useState<Now[]>(() => series.map(() => ({ rate: 0, state: null })));
  useEffect(() => {
    const end = Math.max(-Infinity, ...series.map((item) => item?.end ?? -Infinity));
    let frame = 0;
    const tick = (): void => {
      const time = timeOf(series, Date.now(), reduced);
      const next = series.map((item) => valueAt(item, time));
      setValues((current) => (next.every((value, index) => value.rate === current[index]?.rate && value.state === current[index]?.state) ? current : next));
      frame = !reduced && time < end ? requestAnimationFrame(tick) : 0;
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [reduced, ...series]);
  return values;
}

function Icon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={pulsePath} />
    </svg>
  );
}

const valueFont = 'font-mono text-[11px] leading-[12px] font-medium';
const valueLine = `ml-auto min-w-0 overflow-hidden text-ellipsis whitespace-pre ${valueFont}`;

function GridCanvas() {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const element = canvas.current;
    if (element === null) return;
    const draw = (): void => drawGrid(element);
    draw();
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(draw) : null;
    resize?.observe(element);
    return () => resize?.disconnect();
  }, []);
  return <canvas ref={canvas} aria-hidden="true" className="absolute inset-0 h-full w-full" />;
}

const rateForms = (rate: number): string[] => {
  const number = String(rate).padStart(4, ' ');
  return [`${number} tok/s`, `${number} t/s`, number];
};

function Cell({ label, value, forms, title, series, color, scale, FitRow }: { label: string; value: ReactNode; forms: readonly string[] | null; title: string; series: PulseView | null; color: string; scale: boolean; FitRow: ComponentType<FitRowProps> }) {
  const lines = useMemo(() => [{ series, color }], [series, color]);
  const canvas = useCanvas(lines, false, 'both', scale);
  return (
    <>
      <span className="slot-icon" aria-hidden="true">
        <Icon />
      </span>
      <span className="flex min-w-0 flex-1 flex-col self-stretch py-1" data-hover={title}>
        {forms === null ? (
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="type-status-label min-w-0 flex-1 truncate">{label}</span>
            <span className={valueLine}>{value}</span>
          </span>
        ) : (
          <FitRow label={label} forms={forms} valueClassName={valueFont} />
        )}
        <span className="relative mt-[3px] min-h-0 flex-1">
          <GridCanvas />
          <canvas ref={canvas} aria-hidden="true" data-testid="pulse-line" className="absolute inset-0 h-full w-full" />
        </span>
      </span>
    </>
  );
}

const sessionHint = 'Pulse\nOutput tokens per second of this Session and its subagents: the text, the shown thinking, and the tool input as they stream, and the live estimate of hidden thinking. Output that the Harness learns only later, such as a reply of a subagent, shows when it comes: a short spike at its mean rate, and a mark at the top with its token count. A value never changes after it shows. The label says what the Session does: waiting until the model shows work, thinking, or the tool that runs.';
const allHint = 'Pulse · all\nOutput tokens per second of all Sessions together, with the same rules as the Pulse line of a Session. The label gives the number of busy Sessions.';
const busyText = (count: number): string => `${count} busy`;

const overlapChoices: ReadonlyArray<{ value: Overlap; label: string }> = [
  { value: 'both', label: 'Show both' },
  { value: 'session', label: 'This Session first' },
  { value: 'all', label: 'All Sessions first' },
];

const legendDefault: Legend = 'lines';
const legendChoices: ReadonlyArray<{ value: Legend; label: string }> = [
  { value: 'line', label: 'On one line' },
  { value: 'wrap', label: 'On one line, wrap when it does not fit' },
  { value: 'lines', label: 'On separate lines' },
];
const legendLayouts: Record<Legend, string> = { line: 'flex-nowrap items-center overflow-hidden', wrap: 'flex-wrap items-center', lines: 'flex-col' };
const choiceLabel = (choice: { value: Legend; label: string }): string => (choice.value === legendDefault ? `${choice.label} (default)` : choice.label);
const valueWidth = 'inline-block min-w-[10ch] text-right tabular-nums';

export default defineUi(shared, (api) => {
  const defaults: Record<ColorSetting, string> = { sessionColor: sessionDefault, allColor: allDefault };
  const setColor = (setting: ColorSetting, value: string): void => api.setSetting(setting, value === defaults[setting] ? undefined : value);
  const setLegend = (value: Legend): void => api.setSetting('legend', value === legendDefault ? undefined : value);

  const colorEntry = (setting: ColorSetting, title: string, value: string): MenuEntry => ({
    id: setting,
    label: `${title}: ${colorName(value)}`,
    items: [
      ...palette.map((each) => ({ id: `${setting}-${each.value}`, label: each.value === defaults[setting] ? `${each.name} (default)` : each.name, checked: each.value === value, run: () => setColor(setting, each.value) })),
      { id: `${setting}-other`, label: 'Other color…', checked: !palette.some((each) => each.value === value), run: () => api.openSettings(api.name) },
    ],
  });

  const scaleEntry = (setting: ScaleSetting): MenuEntry => {
    const on = api.getSetting(setting) ?? true;
    return { id: setting, label: 'Scale labels', checked: on, run: () => api.setSetting(setting, on ? false : undefined) };
  };

  function PulseModule({ sessionId }: ModuleProps) {
    const pulse = api.useData('pulse', sessionId);
    const color = api.useSetting('sessionColor') ?? sessionDefault;
    const scale = api.useSetting('sessionScale') ?? true;
    const series = pulse ?? null;
    const [now] = useNow(series);
    const label = now?.state == null ? 'Pulse' : `Pulse · ${now.state}`;
    const value = sessionId === null ? '—' : pulse === undefined ? <api.Wait text="Reading…" className="min-h-0 text-inherit" /> : null;
    return <Cell label={label} value={value} forms={value === null ? rateForms(now?.rate ?? 0) : null} title={sessionHint} series={series} color={color} scale={scale} FitRow={api.FitRow} />;
  }

  function PulseAllModule() {
    const all = api.useData('all');
    const color = api.useSetting('allColor') ?? allDefault;
    const scale = api.useSetting('allScale') ?? true;
    const [now] = useNow(all ?? null);
    const label = all === undefined || all.busy === 0 ? 'Pulse · all' : `Pulse · all · ${busyText(all.busy)}`;
    const value = all === undefined ? <api.Wait text="Reading…" className="min-h-0 text-inherit" /> : null;
    return <Cell label={label} value={value} forms={value === null ? rateForms(now?.rate ?? 0) : null} title={allHint} series={all ?? null} color={color} scale={scale} FitRow={api.FitRow} />;
  }

  function Rate({ color, name, tool, rate }: { color: string; name: string; tool?: string | null; rate: string }) {
    return (
      <span className="flex min-w-[calc(10ch+1.5rem)] items-center gap-1.5">
        <span aria-hidden="true" className="h-0.5 w-3 flex-none rounded-full" style={{ background: cssColor(color) }} />
        <span className="flex min-w-0 text-muted">
          <span className="truncate">{name}</span>
          {tool != null && <span className="min-w-0 shrink-[100] truncate">{` · ${tool}`}</span>}
        </span>
        <span className={`flex-none font-semibold text-text ${valueWidth}`}>{rate}</span>
      </span>
    );
  }

  function PulsePart({ sessionId }: ModuleProps) {
    const shown = api.useSetting('lines') ?? 'both';
    const overlap = api.useSetting('overlap') ?? 'session';
    const legend = api.useSetting('legend') ?? legendDefault;
    const sessionColor = api.useSetting('sessionColor') ?? sessionDefault;
    const allColor = api.useSetting('allColor') ?? allDefault;
    const showSession = shown !== 'all';
    const showAll = shown !== 'session';
    const pulse = api.useData('pulse', showSession ? sessionId : null);
    const all = api.useData('all');
    const lines = useMemo(() => [...(showSession ? [{ series: pulse ?? null, color: sessionColor }] : []), ...(showAll ? [{ series: all ?? null, color: allColor }] : [])], [showSession, showAll, pulse, all, sessionColor, allColor]);
    const canvas = useCanvas(lines, true, overlap);
    const [sessionNow, allNow] = useNow(showSession ? (pulse ?? null) : null, showAll ? (all ?? null) : null);
    const session = sessionId === null ? '—' : `${sessionNow?.rate ?? 0} tok/s`;
    const tool = sessionNow?.state ?? null;
    const toggle = (line: 'session' | 'all', on: boolean): MenuEntry => ({
      id: `line-${line}`,
      label: line === 'session' ? 'This Session' : 'All Sessions',
      checked: on,
      ...(on && shown !== 'both' ? { off: 'At least one line stays on' } : {}),
      run: () => api.setSetting('lines', on ? (line === 'session' ? 'all' : 'session') : undefined),
    });
    const menu = (event: MouseEvent): void => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      api.openMenu({
        label: 'Pulse menu',
        at: { x: event.clientX, y: event.clientY },
        groups: [
          [toggle('session', showSession), toggle('all', showAll)],
          [
            {
              id: 'overlap',
              label: `Overlap: ${overlapChoices.find((choice) => choice.value === overlap)?.label ?? ''}`,
              items: overlapChoices.map((choice) => ({ id: `overlap-${choice.value}`, label: choice.value === 'session' ? `${choice.label} (default)` : choice.label, checked: choice.value === overlap, run: () => api.setSetting('overlap', choice.value === 'session' ? undefined : choice.value) })),
            },
            {
              id: 'legend',
              label: `Legend: ${legendChoices.find((choice) => choice.value === legend)?.label ?? ''}`,
              items: legendChoices.map((choice) => ({ id: `legend-${choice.value}`, label: choiceLabel(choice), checked: choice.value === legend, run: () => setLegend(choice.value) })),
            },
          ],
          [colorEntry('sessionColor', 'Color of This Session', sessionColor), colorEntry('allColor', 'Color of All Sessions', allColor)],
        ],
      });
    };
    return (
      <div className="flex min-h-[70px] flex-1 flex-col gap-2 font-mono text-[11px] leading-[16px]" data-hover={[...(showSession ? [sessionHint] : []), ...(showAll ? [allHint] : [])].join('\n\n')} onContextMenu={menu}>
        <div className={`flex gap-x-4 gap-y-1 ${legendLayouts[legend]}`}>
          {showSession && <Rate color={sessionColor} name="This Session" tool={tool} rate={session} />}
          {showAll && <Rate color={allColor} name="All Sessions" tool={all === undefined || all.busy === 0 ? null : busyText(all.busy)} rate={all === undefined ? '…' : `${allNow?.rate ?? 0} tok/s`} />}
        </div>
        <div className="relative min-h-0 flex-1">
          <canvas ref={canvas} aria-hidden="true" data-testid="pulse-chart" className="absolute inset-0 h-full w-full" />
        </div>
      </div>
    );
  }

  function ColorRow({ setting, title }: { setting: ColorSetting; title: string }) {
    const value = api.useSetting(setting) ?? defaults[setting];
    const [text, setText] = useState(value.startsWith('#') ? value : '');
    useEffect(() => setText((current) => (value.startsWith('#') ? (hexOf(current) === value ? current : value) : '')), [value]);
    const type = (next: string): void => {
      setText(next);
      const hex = hexOf(next);
      if (hex !== null) setColor(setting, hex);
    };
    return (
      <div className="flex flex-wrap items-center gap-3 py-1.5">
        <span className="min-w-48">{title}</span>
        <span role="group" aria-label={title} className="flex items-center gap-1.5">
          {palette.map((each) => (
            <button key={each.value} type="button" aria-label={each.name} title={each.name} aria-pressed={each.value === value} onClick={() => setColor(setting, each.value)} className={`size-5 rounded-full ${each.value === value ? 'outline-2 outline-offset-2 outline-text' : ''}`} style={{ background: cssColor(each.value) }} />
          ))}
        </span>
        <input type="text" aria-label={`Other color of ${title}`} placeholder="Other: hex" spellCheck={false} className="field h-7 w-28 font-mono" value={text} onChange={(event) => type(event.target.value)} />
        {value.startsWith('#') && <span aria-hidden="true" className="size-5 rounded-full outline-2 outline-offset-2 outline-text" style={{ background: value }} />}
        {value !== defaults[setting] && (
          <button type="button" aria-label={`Reset ${title}`} className="btn btn-plain text-muted" onClick={() => setColor(setting, defaults[setting])}>
            Reset
          </button>
        )}
      </div>
    );
  }

  function PulseSettings() {
    const shown = api.useSetting('lines') ?? 'both';
    const overlap = api.useSetting('overlap') ?? 'session';
    const legend = api.useSetting('legend') ?? legendDefault;
    const turn = (line: 'session' | 'all', on: boolean): void => api.setSetting('lines', on ? undefined : line === 'session' ? 'all' : 'session');
    return (
      <>
        <div className="flex flex-wrap items-center gap-3 py-1.5">
          <span className="min-w-48">Pulse lines</span>
          <api.Checkbox checked={shown !== 'all'} disabled={shown === 'session'} title={shown === 'session' ? 'At least one line stays on' : undefined} onChange={(on) => turn('session', on)}>
            This Session
          </api.Checkbox>
          <api.Checkbox checked={shown !== 'session'} disabled={shown === 'all'} title={shown === 'all' ? 'At least one line stays on' : undefined} onChange={(on) => turn('all', on)}>
            All Sessions
          </api.Checkbox>
        </div>
        <div className="flex flex-wrap items-center gap-3 py-1.5">
          <span className="min-w-48">Where the Pulse lines overlap</span>
          <api.Select label="Where the Pulse lines overlap" value={overlap} options={overlapChoices.map((choice) => ({ value: choice.value, label: choice.value === 'session' ? `${choice.label} (default)` : choice.label }))} onChange={(value) => api.setSetting('overlap', value === 'session' ? undefined : value)} />
        </div>
        <div className="flex flex-wrap items-center gap-3 py-1.5">
          <span className="min-w-48">Pulse legend</span>
          <api.Select label="Pulse legend" value={legend} options={legendChoices.map((choice) => ({ value: choice.value, label: choiceLabel(choice) }))} onChange={setLegend} />
        </div>
        <ColorRow setting="sessionColor" title="Pulse color of This Session" />
        <ColorRow setting="allColor" title="Pulse color of All Sessions" />
      </>
    );
  }

  return {
    modules: [
      { id: 'pulse', place: 'status-line', title: 'Pulse line', component: PulseModule, menu: () => [colorEntry('sessionColor', 'Color', api.getSetting('sessionColor') ?? sessionDefault), scaleEntry('sessionScale')] },
      { id: 'pulse-all', place: 'status-line', title: 'Pulse line · all', component: PulseAllModule, menu: () => [colorEntry('allColor', 'Color', api.getSetting('allColor') ?? allDefault), scaleEntry('allScale')] },
    ],
    railParts: [{ id: 'chart', title: 'Pulse', component: PulsePart, height: { min: 180, max: 1200, initial: 260 } }],
    settings: { title: 'Pulse', names: ['Pulse lines', 'Where the Pulse lines overlap', 'Pulse legend','Pulse color of This Session', 'Pulse color of All Sessions'], component: PulseSettings },
  };
});
