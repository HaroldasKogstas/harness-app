import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { colorsVersion, drawSoon, elapsed, onColors, onFrame, took, type SessionState, type UiApi } from '@harness/extension-api';
import { formatTokens } from './format.ts';
import { boxWidth, canvasPad, layout, listLayout, listLeastWidth, listPad, movedView, nextBox, planFor, scaled, type Edge, type Layout, type Placed, type Plan, type View } from './layout.ts';
import { drawEdges, drawTravel, readMotionColors, type MotionColors } from './motion.ts';
import { tickSpan, type Agent, type AgentState, type Call, type FlowSession, type shared } from './shared.ts';

type Api = UiApi<typeof shared>;

const minZoom = 0.15;
const maxZoom = 2;
const dragStartPx = 4;
const boxLine = 17;
const boxEdges = 18;
const callsEdge = 9;
const wideBox = 380;
const revealRoom = 12;
const longName = 40;

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

export const reducedMotion = (): boolean => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

export function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

export function useInView(element: RefObject<HTMLElement | null>, there = true): boolean {
  const [inView, setInView] = useState(true);
  useEffect(() => {
    if (element.current === null || typeof IntersectionObserver !== 'function') return;
    const observer = new IntersectionObserver((entries) => setInView(entries.some((entry) => entry.isIntersecting)));
    observer.observe(element.current);
    return () => observer.disconnect();
  }, [element, there]);
  return inView;
}

type Point = { x: number; y: number };

type Motion = { edges: readonly Edge[]; boxes: readonly Placed[] };

function useMotion(view: View, motion: Motion | null): { under: RefObject<HTMLCanvasElement | null>; over: RefObject<HTMLCanvasElement | null> } {
  const under = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const scale = useRef(1);
  const colors = useRef<MotionColors | null>(null);
  const paint = useRef<(time: number) => void>(() => undefined);
  const scheme = useSyncExternalStore(onColors, colorsVersion);
  const on = motion !== null;
  useLayoutEffect(() => {
    if (under.current !== null) colors.current = readMotionColors(under.current);
  }, [on, scheme]);
  useLayoutEffect(() => {
    paint.current = (time) => {
      if (motion === null || colors.current === null) return;
      for (const sheet of [under.current, over.current]) {
        const ctx = sheet?.getContext('2d');
        if (sheet == null || ctx == null) return;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, sheet.width, sheet.height);
        const k = scale.current * view.k;
        ctx.setTransform(k, 0, 0, k, scale.current * view.x, scale.current * view.y);
        if (sheet === under.current) drawEdges(ctx, colors.current, motion.edges, time / 1000);
        else drawTravel(ctx, colors.current, motion.edges, motion.boxes, time / 1000);
      }
    };
    return drawSoon((time) => paint.current(time));
  }, [view, motion, scheme]);
  useLayoutEffect(() => {
    if (!on) return;
    const sheets = [under.current, over.current].filter((sheet) => sheet !== null);
    const stop = onFrame((time) => paint.current(time));
    if (sheets[0] === undefined || typeof ResizeObserver !== 'function') return stop;
    const observer = new ResizeObserver(([entry]) => {
      const size = entry?.devicePixelContentBoxSize[0];
      if (entry === undefined || size === undefined) return;
      for (const sheet of sheets) {
        sheet.width = size.inlineSize;
        sheet.height = size.blockSize;
      }
      scale.current = entry.contentRect.width === 0 ? 1 : size.inlineSize / entry.contentRect.width;
      paint.current(performance.now());
    });
    observer.observe(sheets[0], { box: 'device-pixel-content-box' });
    return () => {
      stop();
      observer.disconnect();
    };
  }, [on]);
  return { under, over };
}

export const dotState = (state: AgentState): SessionState => ({
  state: state === 'running' ? 'running' : state === 'needs-you' ? 'needs-you' : 'idle',
  needs: state === 'needs-you' ? { kind: 'permission', detail: null } : null,
  tasks: false,
  busy: state === 'running',
  turnEnd: null,
  unread: state === 'unread',
});

const stateWords: Record<AgentState, string> = { running: 'Working', 'needs-you': 'Needs you', unread: 'Finished', idle: 'Idle', done: 'Done', error: 'Failed' };

const callTone = (call: Call): string => (call.status === 'run' ? 'text-acc2' : call.status === 'err' ? 'text-red' : 'text-faint');
const callMark = (call: Call): string => (call.status === 'run' ? '●' : call.status === 'err' ? '✕' : '✓');

export function openFrom(api: Api, sessionId: string, event: ReactMouseEvent, device: string | null = null): void {
  api.openSession(sessionId, { newTab: event.ctrlKey || event.metaKey || event.button === 1, device });
}

export const countsOf = (agent: Agent): string => [agent.tokens === null ? null : `${formatTokens(agent.tokens)} context`, `${agent.uses} ${agent.uses === 1 ? 'tool' : 'tools'}`].filter((part) => part !== null).join(' · ');

export const doingOf = (agent: Agent): string => (agent.state === 'running' ? 'Thinking' : (agent.detail ?? stateWords[agent.state]));

export function Kind({ agent }: { agent: Agent }) {
  const values = [agent.model, agent.effort].filter((part) => part !== null).join(' · ');
  return (
    <span data-kind className="flex min-w-0 whitespace-pre">
      {agent.type !== null && (
        <span data-kind-part="type" className="min-w-[4ch] truncate">
          {agent.type}
        </span>
      )}
      {values !== '' && (
        <span data-kind-part="value" className="flex-none">
          {`${agent.type === null ? '' : ' · '}${values}`}
        </span>
      )}
    </span>
  );
}

export function Doing({ agent, now }: { agent: Agent; now: number }) {
  if (agent.now !== null && agent.state === 'needs-you')
    return (
      <>
        <span className="min-w-0 flex-1 truncate text-acc">{doingOf(agent)}</span>
        <span className="flex-none text-faint tabular-nums">{elapsed(now - agent.now.at)}</span>
      </>
    );
  if (agent.now === null) return <span className={`min-w-0 truncate ${agent.state === 'running' ? 'text-acc2' : agent.state === 'needs-you' ? 'text-acc' : 'text-faint'}`}>{doingOf(agent)}</span>;
  return (
    <>
      <span className="max-w-[45%] flex-none truncate text-acc2">{agent.now.tool}</span>
      <span className="min-w-0 flex-1 truncate text-muted">{agent.now.label}</span>
      <span className="flex-none text-faint tabular-nums">{elapsed(now - agent.now.at)}</span>
    </>
  );
}

export function AgentDot({ api, agent }: { api: Api; agent: Agent }) {
  if (agent.state === 'done') return <span aria-hidden="true" className="w-2 flex-none text-center text-xs text-faint">✓</span>;
  return agent.state === 'error' ? <span className="dot" style={{ background: 'var(--red)' }} /> : <api.StateDot state={dotState(agent.state)} />;
}

function Glow({ still }: { still: boolean }) {
  const element = useRef<HTMLSpanElement>(null);
  const inView = useInView(element);
  return <span ref={element} aria-hidden className="pointer-events-none absolute inset-[-1px] rounded-[inherit] shadow-[var(--glow-row)]" style={still || !inView ? undefined : { animation: 'prompt-breathe 1.6s ease-in-out infinite alternate' }} />;
}

const Box = memo(function Box({ api, placed, device, now, still }: { api: Api; placed: Placed; device: string | null; now: number; still: boolean }) {
  const { agent, sessionId, width, height } = placed;
  const working = agent.state === 'running';
  const dim = agent.state === 'done' || agent.state === 'error';
  const sub = agent.parent !== null;
  const kind = [agent.type, agent.model, agent.effort === null ? null : `${agent.effort} effort`].filter((part) => part !== null).join(' · ');
  const counts = countsOf(agent);
  const facts = kind === '' ? [counts] : width < wideBox ? [<Kind key="kind" agent={agent} />, counts] : [
    <span key="facts" className="flex min-w-0 gap-3">
      <Kind agent={agent} />
      <span className="ml-auto flex-none">{counts}</span>
    </span>,
  ];
  const lines = Math.floor((height - boxEdges) / boxLine);
  const room = Math.floor((height - boxEdges - callsEdge) / boxLine) - 2 - facts.length;
  const calls = room < 1 ? [] : agent.calls.filter((call) => call.id !== agent.now?.id).slice(-room).reverse();
  const waits = agent.state === 'needs-you';
  const whole = width >= boxWidth && agent.name.length <= longName && (waits ? doingOf(agent).length : (agent.now?.label.length ?? 0)) < longName;
  const doing = agent.now === null ? doingOf(agent) : `${waits ? doingOf(agent) : `${agent.now.tool} ${agent.now.label}`} · ${elapsed(now - agent.now.at)}`;
  return (
    <button
      type="button"
      data-box={agent.id}
      data-state={agent.state}
      data-hover={whole ? undefined : [agent.name, doing, kind, counts].filter((line) => line !== '').join('\n')}
      onClick={(event) => openFrom(api, sessionId, event, device)}
      onMouseDown={(event) => event.button === 1 && event.preventDefault()}
      onAuxClick={(event) => event.button === 1 && openFrom(api, sessionId, event, device)}
      style={{ left: placed.x, top: placed.y, width, height }}
      className={`absolute flex flex-col justify-center overflow-visible rounded-[6px] border bg-glass px-2.5 text-left text-sm leading-[17px] text-faint hover:bg-hover focus-visible:bg-hover ${working ? 'border-[var(--acc-line)]' : agent.state === 'needs-you' ? 'border-acc' : 'border-line2'}`}
    >
      {working && <Glow still={still} />}
      <span className={`flex flex-col overflow-hidden ${room < 1 ? '' : 'h-[calc(100%-16px)]'} ${dim ? 'opacity-55' : ''}`}>
        <span className="flex min-w-0 flex-none items-center gap-2 pl-0.5">
          <AgentDot api={api} agent={agent} />
          {device !== null && !sub && <api.DeviceIcon device={device} />}
          {!sub && <api.StartedMark sessionId={sessionId} device={device} />}
          <span className={`min-w-0 truncate text-base ${sub ? 'text-muted' : 'text-text'}`}>{agent.name}</span>
        </span>
        {lines > 1 && (
          <span className="flex min-w-0 flex-none gap-1.5">
            <Doing agent={agent} now={now} />
          </span>
        )}
        {facts.slice(0, Math.max(0, lines - 2)).map((fact, index) => (
          <span key={index} className="flex-none truncate tabular-nums">
            {fact}
          </span>
        ))}
        {calls.length > 0 && (
          <span className="mt-1 flex flex-none flex-col border-t border-line pt-1 font-mono text-xs leading-[17px]">
            {calls.map((call) => (
              <span key={call.id} className={`grid grid-cols-[1.5ch_minmax(0,auto)_minmax(0,1fr)_auto] gap-x-1.5 ${callTone(call)}`}>
                <span>{callMark(call)}</span>
                <span className="truncate">{call.tool}</span>
                <span className="truncate text-faint">{call.label}</span>
                <span className="text-faint">{call.took !== null ? took(call.took) : call.status === 'run' && now > 0 ? elapsed(now - call.at) : ''}</span>
              </span>
            ))}
          </span>
        )}
      </span>
    </button>
  );
});

function Connector({ edge }: { edge: Edge }) {
  return (
    <g data-edge={edge.id}>
      <path d={edge.path} fill="none" style={{ stroke: edge.live ? 'var(--acc)' : 'var(--line2)' }} strokeWidth={edge.live ? 1.4 : 1.2} strokeDasharray={edge.live ? '5 4' : undefined} strokeOpacity={edge.live ? 0.8 : 1} />
      <circle cx={edge.to.x} cy={edge.to.y} r={2.5} style={{ fill: edge.live ? 'var(--acc)' : 'var(--line2)' }} />
    </g>
  );
}

type CanvasProps = { placed: Layout; width: number; list: boolean; still: boolean; tools?: ReactNode; bar?: HTMLElement | null; onSize(size: { width: number; height: number }): void; children(shown: Layout, live: boolean): ReactNode };

export function pointIn(element: Element, event: { clientX: number; clientY: number }): Point {
  const box = element.getBoundingClientRect();
  const unzoom = box.width === 0 ? 1 : (element as HTMLElement).offsetWidth / box.width;
  return { x: (event.clientX - box.left) * unzoom, y: (event.clientY - box.top) * unzoom };
}

function Canvas({ placed, width, list, still, tools, bar = null, onSize, children }: CanvasProps) {
  const pad = list ? listPad : canvasPad;
  const { height } = placed;
  const host = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: pad, y: pad, k: 1 });
  const grow = Math.max(1, view.k);
  const shownLayout = useMemo(() => scaled(placed, view.k / grow), [placed, view.k, grow]);
  const live = !still && placed.edges.some((edge) => edge.live);
  const { under, over } = useMotion(
    useMemo(() => ({ x: view.x, y: view.y, k: grow }), [view.x, view.y, grow]),
    useMemo(() => (live ? { edges: shownLayout.edges, boxes: shownLayout.boxes } : null), [live, shownLayout]),
  );
  const fitting = useRef<'all' | 'width' | null>(list ? 'width' : 'all');
  const fitted = useRef(0);
  const drag = useRef<{ from: Point[]; view: View; moves: boolean } | null>(null);
  const points = useRef(new Map<number, Point>());

  const fit = useCallback(() => {
    const element = host.current;
    const mode = fitting.current;
    if (element === null || mode === null || width === 0 || element.clientWidth === 0) return;
    if (mode === 'width' && width <= fitted.current) return;
    fitted.current = width;
    const across = (element.clientWidth - pad * 2) / width;
    const k = clamp(mode === 'all' ? Math.min(across, (element.clientHeight - pad * 2) / height) : across, minZoom, 1);
    setView({ k, x: mode === 'all' ? (element.clientWidth - width * k) / 2 : pad, y: mode === 'all' ? Math.max(pad, (element.clientHeight - height * k) / 2) : pad });
    if (list && mode === 'all') fitting.current = null;
  }, [width, height, pad, list]);

  useLayoutEffect(fit, [fit]);

  const shown = useRef({ view, height });
  shown.current = { view, height };

  useLayoutEffect(() => {
    const room = host.current?.clientHeight ?? 0;
    if (!list || room === 0) return;
    setView((old) => {
      const y = Math.max(old.y, Math.min(pad, room - pad - height * old.k));
      return y === old.y ? old : { ...old, y };
    });
  }, [list, height, pad]);

  const zoomAt = (factor: number, { x, y }: Point): void => {
    fitting.current = null;
    setView((old) => {
      const k = clamp(old.k * factor, minZoom, maxZoom);
      return { k, x: x - ((x - old.x) * k) / old.k, y: y - ((y - old.y) * k) / old.k };
    });
  };

  useLayoutEffect(() => {
    const element = host.current;
    if (element === null) return;
    const measure = (): void => onSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(() => {
      measure();
      fit();
    });
    observer.observe(element);
    const wheel = (event: WheelEvent): void => {
      if (list && !event.altKey && !event.shiftKey) {
        const now = shown.current;
        const least = Math.min(pad, element.clientHeight - pad - now.height * now.view.k);
        const y = clamp(now.view.y - event.deltaY, Math.min(least, now.view.y), Math.max(pad, now.view.y));
        if (Math.abs(y - now.view.y) < 0.5) return;
        event.preventDefault();
        setView((old) => ({ ...old, y }));
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (list && !event.altKey) {
        setView((old) => ({ ...old, x: old.x - (event.deltaY === 0 ? event.deltaX : event.deltaY) }));
        return;
      }
      zoomAt(Math.exp(-event.deltaY * 0.0015), pointIn(element, event));
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => {
      observer.disconnect();
      element.removeEventListener('wheel', wheel);
    };
  }, [fit, onSize, list, pad]);

  const zoomBy = (factor: number): void => zoomAt(factor, { x: (host.current?.clientWidth ?? 0) / 2, y: (host.current?.clientHeight ?? 0) / 2 });

  const reveal = (id: string): void => {
    const box = placed.boxes.find((item) => item.agent.id === id);
    const element = host.current;
    if (box === undefined || element === null) return;
    const into = (start: number, size: number, room: number): number => (start < revealRoom ? revealRoom - start : start + size > room - revealRoom ? Math.max(revealRoom - start, room - revealRoom - start - size) : 0);
    const { x, y, k } = shown.current.view;
    const by = { x: into(x + box.x * k, box.width * k, element.clientWidth), y: into(y + box.y * k, box.height * k, element.clientHeight) };
    if (by.x === 0 && by.y === 0) return;
    fitting.current = null;
    setView((old) => ({ ...old, x: old.x + by.x, y: old.y + by.y }));
  };
  const grab = (moves: boolean): void => {
    drag.current = points.current.size === 0 ? null : { from: [...points.current.values()], view: shown.current.view, moves };
  };
  const release = (event: { pointerId: number }): void => {
    if (points.current.delete(event.pointerId)) grab(true);
  };

  const controls = (
    <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1 whitespace-nowrap">
      <button type="button" aria-label="Zoom out" title={list ? 'Zoom out (Alt+wheel)' : 'Zoom out'} disabled={view.k <= minZoom} className="btn btn-plain size-7 px-0" onClick={() => zoomBy(1 / 1.25)}>
        −
      </button>
      <span data-testid="agents-zoom" className="w-[5ch] text-center text-sm text-muted tabular-nums">{`${Math.round(view.k * 100)}%`}</span>
      <button type="button" aria-label="Zoom in" title={list ? 'Zoom in (Alt+wheel)' : 'Zoom in'} disabled={view.k >= maxZoom} className="btn btn-plain size-7 px-0" onClick={() => zoomBy(1.25)}>
        +
      </button>
      <button
        type="button"
        className="btn btn-secondary h-7 px-2.5 text-sm"
        onClick={() => {
          fitting.current = 'all';
          fit();
        }}
      >
        Fit all
      </button>
    </div>
  );

  const canvas = (
    <div
      ref={host}
      data-testid="agents-canvas"
      className={`relative min-h-0 flex-1 cursor-grab select-none overflow-clip rounded-[6px] border border-line bg-well active:cursor-grabbing ${list ? 'touch-pan-y' : 'touch-none'}`}
      style={{ backgroundImage: 'radial-gradient(var(--dots) 1px, transparent 1px)', backgroundSize: `${24 * view.k}px ${24 * view.k}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
      onPointerDown={(event) => {
        if (event.button !== 0 || (event.target as Element).closest('button:not([data-box])') !== null) return;
        points.current.set(event.pointerId, pointIn(event.currentTarget, event));
        grab(false);
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (start === null || !points.current.has(event.pointerId)) return;
        if (event.buttons === 0) return release(event);
        points.current.set(event.pointerId, pointIn(event.currentTarget, event));
        const now = [...points.current.values()];
        if (!start.moves && now.length === 1 && Math.hypot((now[0]?.x ?? 0) - (start.from[0]?.x ?? 0), (now[0]?.y ?? 0) - (start.from[0]?.y ?? 0)) < dragStartPx) return;
        start.moves = true;
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId);
        fitting.current = null;
        setView(movedView(start.view, start.from, now, minZoom, maxZoom));
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onDragStart={(event) => event.preventDefault()}
      onFocus={(event) => event.target instanceof HTMLElement && event.target.matches(':focus-visible') && reveal(event.target.dataset.box ?? '')}
      onKeyDown={(event) => {
        const next = event.ctrlKey || event.altKey || event.shiftKey || event.metaKey ? null : nextBox(placed.boxes, (event.target as HTMLElement).dataset.box ?? '', event.key);
        if (next === null) return;
        event.preventDefault();
        [...event.currentTarget.querySelectorAll<HTMLElement>('[data-box]')].find((box) => box.dataset.box === next.agent.id)?.focus();
      }}
    >
      {live && <canvas ref={under} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />}
      <div className="absolute top-0 left-0 origin-top-left" style={{ transform: `translate(${view.x}px, ${view.y}px)${grow === 1 ? '' : ` scale(${grow})`}`, width: shownLayout.width, height: shownLayout.height }}>
        {children(shownLayout, live)}
      </div>
      {live && <canvas ref={over} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />}
    </div>
  );

  if (!list) {
    return (
      <>
        {bar !== null && createPortal(controls, bar)}
        {canvas}
      </>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-none flex-wrap items-center gap-2">
        {tools}
        {controls}
      </div>
      {canvas}
    </div>
  );
}

export function Strip({ session, now }: { session: FlowSession; now: number }) {
  const start = now - tickSpan;
  const x = (at: number): number => clamp(((at - start) / tickSpan) * 100, 0, 100);
  return (
    <svg className="h-[14px] w-full" viewBox="0 0 100 14" preserveAspectRatio="none" role="img" aria-label={`${session.ticks.length} tool calls of ${session.name} in the last 10 minutes`}>
      <line x1={0} y1={7} x2={100} y2={7} style={{ stroke: 'var(--line)' }} strokeWidth={1} vectorEffect="non-scaling-stroke" />
      {session.ticks.map((tick, index) => {
        const left = x(tick.at);
        const right = tick.took === null ? (tick.status === 'run' ? x(now) : left) : x(tick.at + tick.took);
        const sub = tick.agent !== session.sessionId;
        if (tick.status === 'run' && !sub && session.state === 'needs-you') return <rect key={index} x={left} y={2.5} width={Math.max(0.25, right - left)} height={4} fill="none" style={{ stroke: 'var(--acc)' }} strokeWidth={1} vectorEffect="non-scaling-stroke" />;
        return (
          <rect
            key={index}
            x={left}
            y={tick.status === 'err' ? 0 : sub ? 8 : 2}
            width={Math.max(0.25, right - left)}
            height={tick.status === 'err' ? 14 : 5}
            style={{ fill: tick.status === 'err' ? 'var(--red)' : tick.status === 'run' ? 'var(--live)' : sub ? 'var(--chart-3)' : 'var(--acc2)' }}
            opacity={tick.status === 'ok' ? 0.75 : 1}
          />
        );
      })}
    </svg>
  );
}

const keys = [
  { title: 'Main agent', size: 'h-[5px] w-[10px]', style: { background: 'var(--acc2)' } },
  { title: 'Subagents', size: 'h-[5px] w-[10px]', style: { background: 'var(--chart-3)' } },
  { title: 'Runs now', size: 'h-[5px] w-[10px]', style: { background: 'var(--live)' } },
  { title: 'Waits for you', size: 'h-[6px] w-[11px]', style: { border: '1px solid var(--acc)' } },
  { title: 'Failed', size: 'h-[11px] w-[3px]', style: { background: 'var(--red)' } },
];

export function StripKey() {
  return (
    <>
      {keys.map(({ title, size, style }) => (
        <span key={title} className="flex items-center gap-1.5 whitespace-nowrap">
          <span className={`inline-block ${size}`} style={style} />
          {title}
        </span>
      ))}
    </>
  );
}

function Timeline({ api, sessions, devices, now }: { api: Api; sessions: readonly FlowSession[]; devices: ReadonlyMap<string, string>; now: number }) {
  return (
    <section aria-label="Tool calls of the last 10 minutes" className="flex max-h-[30%] flex-none flex-col gap-1 pb-4 text-sm">
      <div className="flex flex-none items-center gap-x-4 text-faint">
        <span className="text-muted">Tool calls</span>
        <StripKey />
      </div>
      <div className="min-h-0 overflow-y-auto">
        {sessions.map((session) => (
          <div key={session.sessionId} className="grid h-6 grid-cols-[clamp(160px,24%,420px)_minmax(0,1fr)] items-center gap-x-3">
            <button type="button" className="flex min-w-0 items-center gap-1.5 text-left text-muted hover:text-text" onClick={(event) => openFrom(api, session.sessionId, event, devices.get(session.sessionId) ?? null)}>
              {devices.has(session.sessionId) && <api.DeviceIcon device={devices.get(session.sessionId) ?? ''} />}
              <api.StartedMark sessionId={session.sessionId} device={devices.get(session.sessionId) ?? null} />
              <span className="min-w-0 truncate" title={session.name}>
                {session.name}
              </span>
            </button>
            <Strip session={session} now={now} />
          </div>
        ))}
      </div>
      <div className="grid flex-none grid-cols-[clamp(160px,24%,420px)_minmax(0,1fr)] gap-x-3 text-xs text-faint">
        <span className="col-start-2 flex justify-between">
          <span>10 min ago</span>
          <span>5 min ago</span>
          <span>now</span>
        </span>
      </div>
    </section>
  );
}

const noDevices: ReadonlyMap<string, string> = new Map();

type FlowProps = { api: Api; sessions: readonly FlowSession[]; devices?: ReadonlyMap<string, string>; list?: boolean; tools?: ReactNode; bar?: HTMLElement | null; onRadar?: () => void };

export function NoFlow({ onRadar, className = '' }: { onRadar?: (() => void) | undefined; className?: string }) {
  return (
    <p className={`flex min-h-9 flex-wrap items-center gap-x-3 gap-y-2 text-muted ${className}`}>
      No Session is live. One shows here while it works or waits for you.
      {onRadar !== undefined && (
        <button type="button" className="btn btn-secondary h-7" onClick={onRadar}>
          Show the Radar
        </button>
      )}
    </p>
  );
}

export function FlowView({ api, sessions, devices = noDevices, list = false, tools, bar, onRadar }: FlowProps) {
  const now = useNow(1000);
  const frame = useRef<HTMLDivElement>(null);
  const inView = useInView(frame, sessions.length > 0);
  const still = reducedMotion() || !inView;
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const onSize = useCallback((next: { width: number; height: number }) => setSize((old) => (old !== null && Math.abs(old.width - next.width) < 1 && Math.abs(old.height - next.height) < 1 ? old : next)), []);
  const plan = useRef<Plan | null>(null);
  const placed = useMemo((): Layout => {
    if (list) return listLayout(sessions);
    if (size !== null) plan.current = planFor(sessions, size, plan.current);
    return layout(sessions, plan.current ?? undefined);
  }, [list, sessions, size]);
  if (sessions.length === 0) {
    if (!list) return <NoFlow onRadar={onRadar} />;
    return (
      <div className="flow-tools flex min-h-0 flex-1 flex-col gap-2">
        <div className="flex flex-none items-center gap-2">{tools}</div>
        <p data-none>none live</p>
      </div>
    );
  }
  return (
    <div ref={frame} className="flex min-h-0 flex-1 flex-col gap-3">
      <Canvas placed={placed} width={list ? Math.max(placed.width, listLeastWidth) : placed.width} list={list} still={still} tools={tools} bar={bar ?? null} onSize={onSize}>
        {(shown, live) => (
          <>
            {!live && (
              <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width={shown.width} height={shown.height}>
                {shown.edges.map((edge) => (
                  <Connector key={edge.id} edge={edge} />
                ))}
              </svg>
            )}
            {shown.boxes.map((box) => (
              <Box key={box.agent.id} api={api} placed={box} device={devices.get(box.sessionId) ?? null} now={box.agent.now === null && !box.agent.calls.some((call) => call.status === 'run') ? 0 : now} still={still} />
            ))}
          </>
        )}
      </Canvas>
      {!list && <Timeline api={api} sessions={sessions} devices={devices} now={now} />}
    </div>
  );
}
