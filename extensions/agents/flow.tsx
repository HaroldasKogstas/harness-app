import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from 'react';
import { clock, colorsVersion, drawSoon, elapsed, onColors, onFrame, took, type SessionState, type UiApi } from '@harness/extension-api';
import { formatTokens } from './format.ts';
import { fitLayout, listLayout, listLeastWidth, type Edge, type Placed } from './layout.ts';
import { drawEdges, drawTravel, readMotionColors, type MotionColors } from './motion.ts';
import { tickSpan, type Agent, type AgentState, type Call, type FlowSession, type shared } from './shared.ts';

type Api = UiApi<typeof shared>;
type View = { x: number; y: number; k: number };

const minZoom = 0.15;
const maxZoom = 2;
const dragStartPx = 4;
const callsTop = 84;
const callLine = 17;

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
      scale.current = entry.contentRect.width === 0 ? 1 : (entry.target.getBoundingClientRect().width * devicePixelRatio) / entry.contentRect.width;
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

const dotState = (state: AgentState): SessionState => ({
  state: state === 'running' ? 'running' : state === 'needs-you' ? 'needs-you' : 'idle',
  needs: state === 'needs-you' ? { kind: 'permission', detail: null } : null,
  tasks: false,
  busy: state === 'running',
  turnEnd: null,
  unread: state === 'unread',
});

const stateWords: Record<AgentState, string> = { running: 'Working', 'needs-you': 'Needs you', unread: 'Unread', idle: 'Idle', done: 'Done', error: 'Failed' };

const callTone = (call: Call): string => (call.status === 'run' ? 'text-acc2' : call.status === 'err' ? 'text-red' : 'text-faint');
const callMark = (call: Call): string => (call.status === 'run' ? '●' : call.status === 'err' ? '✕' : '✓');

function openFrom(api: Api, sessionId: string, event: ReactMouseEvent, device: string | null = null): void {
  api.openSession(sessionId, { newTab: event.ctrlKey || event.metaKey || event.button === 1, device });
}

function Kind({ agent }: { agent: Agent }) {
  const parts = [agent.type, agent.model, agent.effort].filter((part) => part !== null);
  if (parts.length === 0) return null;
  const title = [agent.type, agent.model, agent.effort === null ? null : `${agent.effort} effort`].filter((part) => part !== null).join(' · ');
  return (
    <span data-kind className="contents whitespace-pre text-faint">
      {parts.map((part, index) => (
        <span key={index} data-kind-part={index === 0 && agent.type !== null ? 'type' : 'value'} title={title} className={`${index === 0 ? 'ml-auto' : ''} ${index === 0 && agent.type !== null ? 'min-w-[4ch] shrink-[10000] truncate' : 'flex-none'}`}>
          {`${index === 0 ? '' : ' · '}${part}`}
        </span>
      ))}
    </span>
  );
}

function Glow({ still }: { still: boolean }) {
  const element = useRef<HTMLSpanElement>(null);
  const inView = useInView(element);
  return <span ref={element} aria-hidden className="pointer-events-none absolute inset-[-1px] rounded-[inherit] shadow-[var(--glow-row)]" style={still || !inView ? undefined : { animation: 'prompt-breathe 1.6s ease-in-out infinite alternate' }} />;
}

const Box = memo(function Box({ api, placed, device, now, still }: { api: Api; placed: Placed; device: string | null; now: number; still: boolean }) {
  const { agent, sessionId } = placed;
  const working = agent.state === 'running';
  const dim = agent.state === 'done' || agent.state === 'error';
  const sub = agent.parent !== null;
  const calls = agent.calls.filter((call) => call.id !== agent.now?.id).slice(-Math.max(1, Math.floor((placed.height - callsTop) / callLine))).reverse();
  const doing = agent.now === null ? (working ? 'Thinking' : agent.detail ?? stateWords[agent.state]) : null;
  return (
    <button
      type="button"
      data-box={agent.id}
      data-state={agent.state}
      title={sub ? `${agent.name} · open its Session` : `Open ${agent.name}`}
      onClick={(event) => openFrom(api, sessionId, event, device)}
      onMouseDown={(event) => event.button === 1 && event.preventDefault()}
      onAuxClick={(event) => event.button === 1 && openFrom(api, sessionId, event, device)}
      style={{ left: placed.x, top: placed.y, width: placed.width, height: placed.height }}
      className={`absolute flex flex-col overflow-visible rounded-[6px] border bg-glass px-3 pt-2.5 pb-2 text-left font-mono text-[11px] leading-[17px] hover:bg-hover ${working ? 'border-[var(--acc-line)]' : agent.state === 'needs-you' ? 'border-acc' : 'border-line2'} ${dim ? 'opacity-55' : ''}`}
    >
      {working && <Glow still={still} />}
      <span className="flex min-w-0 items-center">
        {agent.state === 'error' ? <span className="dot" style={{ background: 'var(--red)' }} /> : <api.StateDot state={dotState(agent.state)} />}
        {device !== null && !sub && <api.DeviceIcon device={device} className="ml-2" />}
        <span className={`mx-2 max-w-fit min-w-0 flex-[1_1_18ch] truncate font-sans text-[13px] ${sub ? 'text-muted' : 'text-text'}`}>{agent.name}</span>
        <Kind agent={agent} />
      </span>
      <span className="mt-1 flex min-w-0 gap-1.5">
        {agent.now !== null ? (
          <>
            <span className="max-w-[45%] flex-none truncate text-acc2" data-hover={agent.now.tool}>
              {agent.now.tool}
            </span>
            <span className="min-w-0 flex-1 truncate text-text" data-hover={agent.now.label}>
              {agent.now.label}
            </span>
            <span className="flex-none text-faint">{elapsed(now - agent.now.at)}</span>
          </>
        ) : (
          <span className={`min-w-0 flex-1 truncate ${working ? 'text-acc2' : agent.state === 'needs-you' ? 'text-acc' : 'text-faint'}`} data-hover={doing ?? ''}>
            {doing}
          </span>
        )}
      </span>
      <span className="flex gap-3 text-faint">
        {agent.tokens !== null && <span title="The size of the context at the last reply">{`${formatTokens(agent.tokens)} context`}</span>}
        <span>{`${agent.uses} ${agent.uses === 1 ? 'tool' : 'tools'}`}</span>
      </span>
      <span className="mt-1.5 flex min-h-0 flex-1 flex-col border-t border-line pt-1">
        {agent.uses === 0 && <span className="text-faint">No tool calls yet</span>}
        {calls.map((call) => (
          <span key={call.id} className={`grid grid-cols-[1.5ch_minmax(0,auto)_minmax(0,1fr)_auto] gap-x-1.5 ${callTone(call)}`}>
            <span>{callMark(call)}</span>
            <span className="truncate">{call.tool}</span>
            <span className="truncate text-faint" title={call.label}>
              {call.label}
            </span>
            <span className="text-faint">{call.took !== null ? took(call.took) : call.status === 'run' && now > 0 ? elapsed(now - call.at) : ''}</span>
          </span>
        ))}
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

function Canvas({ width, height, list, motion, tools, onSize, children }: { width: number; height: number; list: boolean; motion: Motion | null; tools?: ReactNode; onSize(size: { width: number; height: number }): void; children: ReactNode }) {
  const pad = list ? 12 : 40;
  const host = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: pad, y: pad, k: 1 });
  const { under, over } = useMotion(view, motion);
  const fitting = useRef<'all' | 'width' | null>(list ? 'width' : 'all');
  const fitted = useRef(0);
  const drag = useRef<{ x: number; y: number; view: View; moves: boolean } | null>(null);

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

  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    const observer = new ResizeObserver(() => {
      onSize({ width: element.clientWidth, height: element.clientHeight });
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
      fitting.current = null;
      const box = element.getBoundingClientRect();
      const px = event.clientX - box.left;
      const py = event.clientY - box.top;
      setView((old) => {
        const k = clamp(old.k * Math.exp(-event.deltaY * 0.0015), minZoom, maxZoom);
        return { k, x: px - ((px - old.x) * k) / old.k, y: py - ((py - old.y) * k) / old.k };
      });
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => {
      observer.disconnect();
      element.removeEventListener('wheel', wheel);
    };
  }, [fit, onSize, list, pad]);

  const zoomBy = (factor: number): void => {
    const box = host.current?.getBoundingClientRect();
    if (box === undefined) return;
    fitting.current = null;
    setView((old) => {
      const k = clamp(old.k * factor, minZoom, maxZoom);
      const px = box.width / 2;
      const py = box.height / 2;
      return { k, x: px - ((px - old.x) * k) / old.k, y: py - ((py - old.y) * k) / old.k };
    });
  };

  const controls = (
    <div className={`flex items-center gap-1 whitespace-nowrap ${list ? 'ml-auto min-w-0 flex-wrap justify-end' : 'absolute top-2 right-2'}`}>
      <button type="button" aria-label="Zoom out" title={list ? 'Zoom out (Alt+wheel)' : 'Zoom out'} className="btn btn-secondary w-[30px] px-0" onClick={() => zoomBy(1 / 1.25)}>
        −
      </button>
      <span className="w-[5ch] text-center font-mono text-[11px] text-faint">{`${Math.round(view.k * 100)}%`}</span>
      <button type="button" aria-label="Zoom in" title={list ? 'Zoom in (Alt+wheel)' : 'Zoom in'} className="btn btn-secondary w-[30px] px-0" onClick={() => zoomBy(1.25)}>
        +
      </button>
      <button
        type="button"
        className="btn btn-secondary"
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
      className="relative min-h-0 flex-1 cursor-grab select-none overflow-hidden rounded-[6px] border border-line bg-well active:cursor-grabbing"
      style={{ backgroundImage: 'radial-gradient(var(--dots) 1px, transparent 1px)', backgroundSize: `${24 * view.k}px ${24 * view.k}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
      onPointerDown={(event) => {
        if (event.button !== 0 || (event.target as Element).closest('button:not([data-box])') !== null) return;
        drag.current = { x: event.clientX, y: event.clientY, view, moves: false };
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (start === null) return;
        if (!start.moves) {
          if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < dragStartPx) return;
          start.moves = true;
          event.currentTarget.setPointerCapture(event.pointerId);
        }
        fitting.current = null;
        setView({ ...start.view, x: start.view.x + event.clientX - start.x, y: start.view.y + event.clientY - start.y });
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
      onDragStart={(event) => event.preventDefault()}
    >
      {motion !== null && <canvas ref={under} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />}
      <div className="absolute top-0 left-0 origin-top-left" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, width, height }}>
        {children}
      </div>
      {motion !== null && <canvas ref={over} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />}
      {!list && controls}
    </div>
  );

  if (!list) return canvas;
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

function Timeline({ api, sessions, devices, now }: { api: Api; sessions: readonly FlowSession[]; devices: ReadonlyMap<string, string>; now: number }) {
  const start = now - tickSpan;
  const x = (at: number): number => clamp(((at - start) / tickSpan) * 100, 0, 100);
  return (
    <section aria-label="Timeline" className="flex max-h-[30%] flex-none flex-col overflow-y-auto rounded-[6px] border border-line bg-glass px-3 py-2 font-mono text-[11px]">
      <div className="grid grid-cols-[clamp(160px,24%,420px)_minmax(0,1fr)] gap-x-3 text-faint">
        <span>Tool calls</span>
        <span className="flex justify-between">
          <span>10 min ago</span>
          <span>5 min ago</span>
          <span>{`now, ${clock(now)}`}</span>
        </span>
      </div>
      {sessions.map((session) => (
        <div key={session.sessionId} className="grid grid-cols-[clamp(160px,24%,420px)_minmax(0,1fr)] items-center gap-x-3">
          <button type="button" className="flex min-w-0 items-center gap-1.5 text-left text-muted hover:text-text" title={session.name} onClick={(event) => openFrom(api, session.sessionId, event, devices.get(session.sessionId) ?? null)}>
            {devices.has(session.sessionId) && <api.DeviceIcon device={devices.get(session.sessionId) ?? ''} />}
            <span className="min-w-0 truncate">{session.name}</span>
          </button>
          <svg className="h-[14px] w-full" viewBox="0 0 100 14" preserveAspectRatio="none" aria-label={`${session.ticks.length} tool calls of ${session.name}`}>
            <line x1={0} y1={7} x2={100} y2={7} style={{ stroke: 'var(--line)' }} strokeWidth={1} vectorEffect="non-scaling-stroke" />
            {session.ticks.map((tick, index) => {
              const left = x(tick.at);
              const right = tick.took === null ? (tick.status === 'run' ? x(now) : left) : x(tick.at + tick.took);
              const sub = tick.agent !== session.sessionId;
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
        </div>
      ))}
      <div className="mt-1 flex gap-4 text-faint">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-[5px] w-[10px]" style={{ background: 'var(--acc2)' }} />
          Main agent
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-[5px] w-[10px]" style={{ background: 'var(--chart-3)' }} />
          Subagents
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-[5px] w-[10px]" style={{ background: 'var(--live)' }} />
          Runs now
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-[11px] w-[3px]" style={{ background: 'var(--red)' }} />
          Failed
        </span>
      </div>
    </section>
  );
}

const noDevices: ReadonlyMap<string, string> = new Map();

export function FlowView({ api, sessions, devices = noDevices, list = false, tools }: { api: Api; sessions: readonly FlowSession[]; devices?: ReadonlyMap<string, string>; list?: boolean; tools?: ReactNode }) {
  const now = useNow(1000);
  const frame = useRef<HTMLDivElement>(null);
  const still = reducedMotion() || !useInView(frame, sessions.length > 0);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const onSize = useCallback((next: { width: number; height: number }) => setSize((old) => (old !== null && Math.abs(old.width - next.width) < 1 && Math.abs(old.height - next.height) < 1 ? old : next)), []);
  const placed = useMemo(() => (list ? listLayout(sessions) : fitLayout(sessions, size)), [list, sessions, size]);
  const motion = useMemo(() => (still || !placed.edges.some((edge) => edge.live) ? null : { edges: placed.edges, boxes: placed.boxes }), [still, placed]);
  if (sessions.length === 0) {
    const empty = (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 rounded-[6px] border border-line bg-well p-3 text-center">
        <p className="text-muted">No Session is live</p>
        <p className="text-[12.5px] text-faint">A Session shows here while it works, waits for you, or has a running process.</p>
      </div>
    );
    if (!list) return empty;
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <div className="flex flex-none items-center gap-2">{tools}</div>
        {empty}
      </div>
    );
  }
  return (
    <div ref={frame} className="flex min-h-0 flex-1 flex-col gap-3">
      <Canvas width={list ? Math.max(placed.width, listLeastWidth) : placed.width} height={placed.height} list={list} motion={motion} tools={tools} onSize={onSize}>
        {motion === null && (
          <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width={placed.width} height={placed.height}>
            {placed.edges.map((edge) => (
              <Connector key={edge.id} edge={edge} />
            ))}
          </svg>
        )}
        {placed.boxes.map((box) => (
          <Box key={box.agent.id} api={api} placed={box} device={devices.get(box.sessionId) ?? null} now={box.agent.now === null && !box.agent.calls.some((call) => call.status === 'run') ? 0 : now} still={still} />
        ))}
      </Canvas>
      {!list && <Timeline api={api} sessions={sessions} devices={devices} now={now} />}
    </div>
  );
}
