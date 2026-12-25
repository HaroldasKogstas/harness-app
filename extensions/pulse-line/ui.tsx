import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { colorEntry as paletteEntry, createClocks, cssColor, defineUi, drawSoon, onFrame, type ClockGap, type FitRowProps, type FitTextProps, type MenuEntry, type ModuleProps, type Pc } from '@harness/extension-api';
import { drawChart, drawPulse, endOf, frontOf, onClock, peerLateMs, timeOf, valueAt, type PulseLine } from './draw.ts';
import { drawGrid } from './grid.ts';
import { shared, type Legend, type Overlap, type PulseView } from './shared.ts';
import { useSyncExternalStore } from 'react';
import { colorsVersion, onColors } from '@harness/extension-api';

const pulsePath = 'M3 12h4l3-8 4 16 3-8h4';
const reducedQuery = '(prefers-reduced-motion: reduce)';
const sessionDefault = '--model-2';
const allDefault = '--red';

type ColorSetting = 'sessionColor' | 'allColor';
type ScaleSetting = 'sessionScale' | 'allScale';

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

function useCanvas(lines: readonly PulseLine[], chart: boolean, front: number | null = null, scale = true): RefObject<HTMLCanvasElement | null> {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const reduced = useReducedMotion();
  const shown = useShown(canvas);
  const scheme = useSyncExternalStore(onColors, colorsVersion);
  useEffect(() => {
    const element = canvas.current;
    if (element === null || !shown) return;
    const end = endOf(lines);
    let stop: (() => void) | null = null;
    const draw = (): void => {
      const time = timeOf(lines, Date.now(), reduced);
      const moving = chart ? drawChart(element, lines, front, time) : drawPulse(element, lines, time, scale);
      if (moving && !reduced && time < end) stop ??= onFrame(draw);
      else {
        stop?.();
        stop = null;
      }
    };
    const cancel = drawSoon(draw);
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => stop === null && draw()) : null;
    resize?.observe(element);
    return () => {
      cancel();
      stop?.();
      resize?.disconnect();
    };
  }, [lines, chart, front, scale, shown, reduced, scheme]);
  return canvas;
}

type Now = { rate: number; state: string | null };

const numberMs = 200;

function useNow(lines: readonly PulseLine[]): readonly Now[] {
  const reduced = useReducedMotion();
  const [values, setValues] = useState<readonly Now[]>([]);
  useLayoutEffect(() => {
    const end = endOf(lines);
    let stop: (() => void) | null = null;
    const tick = (): void => {
      const time = timeOf(lines, Date.now(), reduced);
      const next = lines.map((line) => valueAt(line.series, time));
      setValues((current) => (next.length === current.length && next.every((value, index) => value.rate === current[index]?.rate && value.state === current[index]?.state) ? current : next));
      if (!reduced && time < end) stop ??= onFrame(tick, numberMs);
      else {
        stop?.();
        stop = null;
      }
    };
    tick();
    return () => stop?.();
  }, [reduced, lines]);
  return values;
}

function Icon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={pulsePath} />
    </svg>
  );
}

const noGap: ClockGap = { gap: 0, late: 0 };
const noPcs: readonly Pc[] = [];
const home = '';

const valueFont = 'font-mono text-xs leading-[12px] font-medium';
const valueLine = `ml-auto min-w-0 overflow-hidden text-ellipsis whitespace-pre ${valueFont}`;

function GridCanvas() {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const scheme = useSyncExternalStore(onColors, colorsVersion);
  useEffect(() => {
    const element = canvas.current;
    if (element === null) return;
    const draw = (): void => drawGrid(element);
    const cancel = drawSoon(draw);
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(draw) : null;
    resize?.observe(element);
    return () => {
      cancel();
      resize?.disconnect();
    };
  }, [scheme]);
  return <canvas ref={canvas} aria-hidden="true" className="absolute inset-0 h-full w-full" />;
}

const rateForms = (rate: number): string[] => {
  const number = String(rate).padStart(4, ' ');
  return [`${number} tok/s`, `${number} t/s`, number];
};

function Cell({ base, label, value, forms, title, lines, scale, FitRow, FitText, low, onOpen }: { base: string; label: string; value: ReactNode; forms: readonly string[] | null; title: string; lines: readonly PulseLine[]; scale: boolean; FitRow: ComponentType<FitRowProps>; FitText: ComponentType<FitTextProps>; low: string | null; onOpen(): void }) {
  const canvas = useCanvas(lines, false, null, scale && low === null);
  if (low !== null) {
    return (
      <button type="button" className="status-brief" data-hover={title} data-none={value === '—' || (forms === null && low === 'Pulse') ? '' : undefined} onClick={onOpen}>
        <span className="status-name">{low}</span>
        <canvas ref={canvas} aria-hidden="true" data-testid="pulse-line" className="h-4 w-11" />
        <span className="type-status-value text-left" style={{ '--least': '10ch', '--least-tight': '8ch' } as CSSProperties}>
          {forms === null ? (
            '…'
          ) : (
            <>
              <span className="status-wide">{forms[0]?.trim()}</span>
              <span className="status-tight">{forms[1]?.trim()}</span>
            </>
          )}
        </span>
      </button>
    );
  }
  return (
    <button type="button" className="flex min-w-0 flex-1 items-center gap-2.5 self-stretch text-left" onClick={onOpen}>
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
          <FitRow label={<FitText forms={[label, base]} />} forms={forms} valueClassName={valueFont} labelLeast={Math.ceil(base.length * 6.8)} />
        )}
        <span className="relative mt-[3px] min-h-0 flex-1">
          <GridCanvas />
          <canvas ref={canvas} aria-hidden="true" data-testid="pulse-line" className="absolute inset-0 h-full w-full" />
        </span>
      </span>
    </button>
  );
}

const markHint = 'A mark such as +2.3k is output that came late, for example the reply of a subagent.';
const sessionHint = `Pulse: the output tokens per second of this Session and its subagents.\n${markHint}\nThe word says what the Session does: waiting, thinking, compacting, or the tool that runs.`;
const allHint = `Pulse · all: the output tokens per second of all Sessions together.\n${markHint}`;
const bothHint = `${sessionHint}\nThe second line is all Sessions together.`;
const pcsText = 'the output tokens per second of all Sessions of that Device together.';
const pcsHint = `Pulse · all: each line is ${pcsText}\n${markHint}`;
const bothPcsHint = `${sessionHint}\nEach line of a Device is ${pcsText}`;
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
  const clocks = createClocks();
  let ofPcs = false;

  const clockOf = (pc: string, series: PulseView | null | undefined, at = Date.now()): ClockGap => (series == null ? noGap : clocks(pc, series.end, at));

  const useLine = (series: PulseView | null | undefined, color: string): readonly PulseLine[] => useMemo(() => [{ ...onClock(series, clockOf(home, series)), color }], [series, color]);

  const defaults: Record<ColorSetting, string> = { sessionColor: sessionDefault, allColor: allDefault };
  const setColor = (setting: ColorSetting, value: string): void => api.setSetting(setting, value);
  const setLegend = (value: Legend): void => api.setSetting('legend', value);
  const openPart = (): void => api.showRail(`${api.name}.chart`);

  const colorEntry = (setting: ColorSetting, title: string, value: string): MenuEntry => paletteEntry({ id: setting, label: title, value, fallback: defaults[setting], onPick: (next) => setColor(setting, next), onOther: () => api.openSettings(api.name) });

  const scaleEntry = (setting: ScaleSetting): MenuEntry => {
    const on = api.getSetting(setting) ?? true;
    return { id: setting, label: 'Scale labels', checked: on, run: () => api.setSetting(setting, !on) };
  };

  function PulseModule({ sessionId, size }: ModuleProps) {
    const pulse = api.useData('pulse', sessionId);
    const color = api.useSetting('sessionColor') ?? sessionDefault;
    const scale = api.useSetting('sessionScale') ?? true;
    const lines = useLine(pulse, color);
    const [now] = useNow(lines);
    const label = now?.state == null ? 'Pulse' : `Pulse · ${now.state}`;
    const value = sessionId === null ? '—' : pulse === undefined ? <api.Wait text="Reading…" className="min-h-0 text-inherit" /> : null;
    return <Cell base="Pulse" label={label} value={value} forms={value === null ? rateForms(now?.rate ?? 0) : null} title={sessionHint} lines={lines} scale={scale} FitRow={api.FitRow} FitText={api.FitText} low={size?.low === true ? 'Pulse' : null} onOpen={openPart} />;
  }

  function PulseAllModule({ size }: ModuleProps) {
    const all = api.useData('all');
    const color = api.useSetting('allColor') ?? allDefault;
    const scale = api.useSetting('allScale') ?? true;
    const lines = useLine(all, color);
    const [now] = useNow(lines);
    const label = all === undefined || all.busy === 0 ? 'Pulse · all' : `Pulse · all · ${busyText(all.busy)}`;
    const value = all === undefined ? <api.Wait text="Reading…" className="min-h-0 text-inherit" /> : null;
    return <Cell base="Pulse · all" label={label} value={value} forms={value === null ? rateForms(now?.rate ?? 0) : null} title={allHint} lines={lines} scale={scale} FitRow={api.FitRow} FitText={api.FitText} low={size?.low === true ? 'All' : null} onOpen={openPart} />;
  }

  function Rate({ color, pc, name, tool, rate, own }: { color: string; pc?: Pc | undefined; name: string; tool?: string | null; rate: string; own: boolean }) {
    return (
      <span data-pc={pc?.deviceId} className="flex min-w-[calc(10ch+1.5rem)] items-center gap-1.5">
        <span aria-hidden="true" className="h-0.5 w-3 flex-none rounded-full" style={{ background: cssColor(color) }} />
        {pc !== undefined && <api.DeviceIcon device={pc.deviceId} color={pc.color} off={false} />}
        {own ? (
          <span className="min-w-0 flex-1 text-muted">
            <api.FitText forms={[...(tool == null ? [] : [`${name} · ${tool}`]), name, ...(pc === undefined ? [name.split(' ')[0] ?? name] : [])]} />
          </span>
        ) : (
          <span className="flex min-w-0 text-muted">
            <span className="truncate">{name}</span>
            {tool != null && <span className="min-w-0 shrink-[100] truncate">{`\u00a0· ${tool}`}</span>}
          </span>
        )}
        <span className={`flex-none font-semibold text-text ${own ? 'text-right tabular-nums' : valueWidth}`}>{rate}</span>
      </span>
    );
  }

  function partMenu(): MenuEntry[] {
    const shown = api.getSetting('lines') ?? 'both';
    const overlap = api.getSetting('overlap') ?? 'session';
    const legend = api.getSetting('legend') ?? legendDefault;
    const toggle = (line: 'session' | 'all'): MenuEntry => {
      const other = line === 'session' ? 'all' : 'session';
      const on = shown !== other;
      return { id: `line-${line}`, label: line === 'session' ? 'This Session' : 'All Sessions', checked: on, ...(on && shown !== 'both' ? { off: 'At least one line stays on' } : {}), run: () => api.setSetting('lines', on ? other : 'both') };
    };
    return [
      toggle('session'),
      toggle('all'),
      {
        id: 'overlap',
        label: `Overlap: ${overlapChoices.find((choice) => choice.value === overlap)?.label ?? ''}`,
        items: overlapChoices.map((choice) => ({ id: `overlap-${choice.value}`, label: choice.value === 'session' ? `${choice.label} (default)` : choice.label, checked: choice.value === overlap, run: () => api.setSetting('overlap', choice.value) })),
      },
      {
        id: 'legend',
        label: `Legend: ${legendChoices.find((choice) => choice.value === legend)?.label ?? ''}`,
        items: legendChoices.map((choice) => ({ id: `legend-${choice.value}`, label: choiceLabel(choice), checked: choice.value === legend, run: () => setLegend(choice.value) })),
      },
      colorEntry('sessionColor', 'Color of This Session', api.getSetting('sessionColor') ?? sessionDefault),
      { ...colorEntry('allColor', 'Color of All Sessions', api.getSetting('allColor') ?? allDefault), ...(ofPcs ? { off: 'Each line has the color of its Device' } : {}) },
    ];
  }

  function PulsePart({ sessionId }: ModuleProps) {
    const shown = api.useSetting('lines') ?? 'both';
    const overlap = api.useSetting('overlap') ?? 'session';
    const legend = api.useSetting('legend') ?? legendDefault;
    const sessionColor = api.useSetting('sessionColor') ?? sessionDefault;
    const allColor = api.useSetting('allColor') ?? allDefault;
    const showSession = shown !== 'all';
    const showAll = shown !== 'session';
    const { pcs, peers } = api.usePcPick(api.useSetting('pcs'));
    const pulse = api.useData('pulse', showSession ? sessionId : null);
    const all = api.useData('all');
    const answers = api.usePeerData('all', showAll ? peers : noPcs);
    const { sums, off, lines } = useMemo(() => {
      const clock = clockOf(home, all ?? pulse);
      const found = (showAll ? pcs : noPcs).map((pc): { pc: Pc; text: string | null; busy: number | null } & Omit<PulseLine, 'color'> => {
        if (pc.here) return { pc, text: null, busy: all?.busy ?? null, ...onClock(all, clock) };
        const answer = answers.find((item) => item.device === pc.deviceId);
        if (answer?.state === 'missing') return { pc, text: answer.text, busy: null, series: null, late: 0 };
        const value = answer?.state === 'ok' && !answer.late ? answer.value : null;
        const { gap, late } = clockOf(pc.deviceId, value, answer?.state === 'ok' ? answer.at : undefined);
        return { pc, text: null, busy: value?.busy ?? null, ...onClock(value, { gap, late: late + peerLateMs }) };
      });
      const live = found.filter(({ text }) => text === null);
      const sums = live.map(({ pc, busy, series, late }) => ({ pc: live.length > 1 ? pc : undefined, id: pc.deviceId, busy, series, late, color: live.length > 1 ? pc.color : allColor }));
      return { sums, off: found.filter(({ text }) => text !== null), lines: [...(showSession ? [{ ...onClock(pulse, clock), color: sessionColor }] : []), ...sums] };
    }, [showSession, showAll, pcs, pulse, all, answers, sessionColor, allColor]);
    ofPcs = sums.length > 1;
    const canvas = useCanvas(lines, true, frontOf(overlap, showSession));
    const nows = useNow(lines);
    const session = sessionId === null ? '—' : `${nows[0]?.rate ?? 0} tok/s`;
    const own = legend === 'lines';
    const hint = showSession ? (!showAll ? sessionHint : ofPcs ? bothPcsHint : bothHint) : ofPcs ? pcsHint : allHint;
    return (
      <div className="flex min-h-[70px] flex-1 flex-col gap-2 font-mono text-xs leading-[16px]" data-hover={hint}>
        <div className={`flex gap-x-4 gap-y-1 ${legendLayouts[legend === 'line' && sums.length + off.length > 1 ? 'wrap' : legend]}`}>
          {showSession && <Rate color={sessionColor} name="This Session" tool={nows[0]?.state} rate={session} own={own} />}
          {sums.map(({ pc, id, busy, color }, index) => (
            <Rate key={id} color={color} pc={pc} name={pc?.name ?? 'All Sessions'} tool={busy === null || busy === 0 ? null : busyText(busy)} rate={busy === null ? '…' : `${nows[index + (showSession ? 1 : 0)]?.rate ?? 0} tok/s`} own={own} />
          ))}
          {off.map(({ pc, text }) => (
            <span key={pc.deviceId} className="min-w-0 text-muted">
              {text}
            </span>
          ))}
        </div>
        <div className="relative min-h-0 flex-1">
          <canvas ref={canvas} aria-hidden="true" data-testid="pulse-chart" className="absolute inset-0 h-full w-full" />
        </div>
      </div>
    );
  }

  function ColorRow({ setting, title }: { setting: ColorSetting; title: string }) {
    return <api.ColorPicker title={title} value={api.useSetting(setting) ?? defaults[setting]} fallback={defaults[setting]} onChange={(value) => setColor(setting, value)} />;
  }

  function PulseSettings() {
    const shown = api.useSetting('lines') ?? 'both';
    const overlap = api.useSetting('overlap') ?? 'session';
    const legend = api.useSetting('legend') ?? legendDefault;
    const turn = (line: 'session' | 'all', on: boolean): void => api.setSetting('lines', on ? 'both' : line === 'session' ? 'all' : 'session');
    return (
      <>
        <api.SettingRow name="Pulse lines" changed={shown !== 'both'} onReset={() => api.setSetting('lines', undefined)}>
          <api.Checkbox checked={shown !== 'all'} disabled={shown === 'session'} title={shown === 'session' ? 'At least one line stays on' : undefined} onChange={(on) => turn('session', on)}>
            This Session
          </api.Checkbox>
          <api.Checkbox checked={shown !== 'session'} disabled={shown === 'all'} title={shown === 'all' ? 'At least one line stays on' : undefined} onChange={(on) => turn('all', on)}>
            All Sessions
          </api.Checkbox>
        </api.SettingRow>
        <api.SettingRow name="Where the Pulse lines overlap" changed={overlap !== 'session'} onReset={() => api.setSetting('overlap', undefined)} {...(shown === 'both' ? {} : { note: 'Has no effect while only one line shows.' })}>
          <api.Select label="Where the Pulse lines overlap" value={overlap} options={overlapChoices.map((choice) => ({ value: choice.value, label: choice.value === 'session' ? `${choice.label} (default)` : choice.label }))} onChange={(value) => api.setSetting('overlap', value)} />
        </api.SettingRow>
        <api.SettingRow name="Pulse legend" changed={legend !== legendDefault} onReset={() => setLegend(legendDefault)}>
          <api.Select label="Pulse legend" value={legend} options={legendChoices.map((choice) => ({ value: choice.value, label: choiceLabel(choice) }))} onChange={setLegend} />
        </api.SettingRow>
        <ColorRow setting="sessionColor" title="Pulse color of This Session" />
        <ColorRow setting="allColor" title="Pulse color of All Sessions" />
      </>
    );
  }

  return {
    modules: [
      { id: 'pulse', place: 'status-line', title: 'Pulse line', component: PulseModule, menu: () => [colorEntry('sessionColor', 'Color', api.getSetting('sessionColor') ?? sessionDefault), scaleEntry('sessionScale')] },
      { id: 'pulse-all', place: 'status-line', everywhere: true, title: 'Pulse line · all', component: PulseAllModule, menu: () => [colorEntry('allColor', 'Color', api.getSetting('allColor') ?? allDefault), scaleEntry('allScale')] },
    ],
    railParts: [{ id: 'chart', title: 'Pulse', component: PulsePart, menu: partMenu, pcs: { useValue: () => api.useSetting('pcs'), onChange: (pcs) => api.setSetting('pcs', pcs), off: () => (api.getSetting('lines') === 'session' ? 'Show All Sessions first' : undefined) }, height: { min: 180, max: 1200, initial: 260 } }],
    settings: { title: 'Pulse', group: 'panels', names: ['Pulse lines', 'Where the Pulse lines overlap', 'Pulse legend', 'Pulse color of This Session', 'Pulse color of All Sessions'], component: PulseSettings },
  };
});
