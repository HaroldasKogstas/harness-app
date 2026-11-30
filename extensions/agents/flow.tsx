import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import type { SessionState, UiApi } from '@harness/extension-api';
import { clockOf, formatTokens, formatTook, kindParts } from './format.ts';
import { fitLayout, listLayout, type Edge, type Placed } from './layout.ts';
import { tickSpan, type Agent, type AgentState, type Call, type FlowSession, type shared } from './shared.ts';

type Api = UiApi<typeof shared>;
type View = { x: number; y: number; k: number };

const minZoom = 0.15;
const maxZoom = 2;
const callsTop = 84;
const callLine = 17;
const travelSpeed = 140;
const travelLimits = { min: 1.2, max: 3 };
const trailSpacing = 2.4;
const blinkPeak = 0.03;
const trail = [
  { r: 3, opacity: 1 },
  { r: 2.6, opacity: 0.5 },
  { r: 2.3, opacity: 0.36 },
  { r: 2, opacity: 0.25 },
  { r: 1.7, opacity: 0.16 },
  { r: 1.4, opacity: 0.09 },
  { r: 1.1, opacity: 0.04 },
];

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

function openFrom(api: Api, sessionId: string, event: ReactMouseEvent): void {
  api.openSession(sessionId, { newTab: event.ctrlKey || event.metaKey || event.button === 1 });
}

const kindShare = 0.5;
const monoChar = 6.25;
const boxChrome = 50;

function Kind({ agent, width }: { agent: Agent; width: number }) {
  const { type, model, effort } = kindParts(agent, Math.floor(((width - boxChrome) * kindShare) / monoChar));
  const parts = [type, model, effort].filter((part) => part !== null);
  if (parts.length === 0) return null;
  return (
    <span data-kind className="flex max-w-[50%] min-w-0 flex-none whitespace-pre text-faint" title={[agent.type, agent.model, agent.effort === null ? null : `${agent.effort} effort`].filter((part) => part !== null).join(' · ')}>
      {type !== null && <span className="min-w-0 truncate">{type}</span>}
      {model !== null && <span className={type === null ? 'min-w-0 truncate' : 'flex-none'}>{`${type === null ? '' : ' · '}${model}`}</span>}
      {effort !== null && <span className="flex-none">{`${parts.length > 1 ? ' · ' : ''}${effort}`}</span>}
    </span>
  );
}

const Box = memo(function Box({ api, placed, now }: { api: Api; placed: Placed; now: number }) {
  const { agent, sessionId } = placed;
  const working = agent.state === 'running';
  const dim = agent.state === 'done' || agent.state === 'error';
  const sub = agent.parent !== null;
  const calls = agent.calls.slice(-Math.max(1, Math.floor((placed.height - callsTop) / callLine))).reverse();
  const doing = agent.now === null ? (working ? 'Thinking' : agent.detail ?? stateWords[agent.state]) : null;
  return (
    <button
      type="button"
      data-box={agent.id}
      data-state={agent.state}
      title={sub ? `${agent.name} · open its Session` : `Open ${agent.name}`}
      onClick={(event) => openFrom(api, sessionId, event)}
      onAuxClick={(event) => event.button === 1 && openFrom(api, sessionId, event)}
      style={{ left: placed.x, top: placed.y, width: placed.width, height: placed.height }}
      className={`absolute flex flex-col overflow-visible rounded-[6px] border bg-glass px-3 pt-2.5 pb-2 text-left font-mono text-[11px] leading-[17px] hover:bg-hover ${working ? 'border-[var(--acc-line)]' : agent.state === 'needs-you' ? 'border-acc' : 'border-line2'} ${dim ? 'opacity-55' : ''}`}
    >
      {working && <span aria-hidden className="pointer-events-none absolute inset-[-1px] rounded-[inherit] shadow-[var(--glow-row)]" style={{ animation: 'prompt-breathe 1.6s ease-in-out infinite alternate' }} />}
      <span className="flex min-w-0 items-center gap-2">
        {agent.state === 'error' ? <span className="dot" style={{ background: 'var(--red)' }} /> : <api.StateDot state={dotState(agent.state)} />}
        <span className={`min-w-0 flex-1 truncate font-sans text-[13px] ${sub ? 'text-muted' : 'text-text'}`}>{agent.name}</span>
        <Kind agent={agent} width={placed.width} />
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
            <span className="flex-none text-faint">{formatTook(now - agent.now.at)}</span>
          </>
        ) : (
          <span className={`min-w-0 flex-1 truncate ${working ? 'text-acc2' : agent.state === 'needs-you' ? 'text-acc' : 'text-faint'}`} data-hover={doing ?? ''}>
            {doing}
          </span>
        )}
      </span>
      <span className="flex gap-3 text-faint">
        <span className={working ? 'text-muted' : ''}>{stateWords[agent.state]}</span>
        {agent.tokens !== null && <span>{formatTokens(agent.tokens)}</span>}
        <span>{`${agent.uses} ${agent.uses === 1 ? 'tool' : 'tools'}`}</span>
      </span>
      <span className="mt-1.5 flex min-h-0 flex-1 flex-col border-t border-line pt-1">
        {calls.length === 0 && <span className="text-faint">No tool calls yet</span>}
        {calls.map((call) => (
          <span key={call.id} className={`grid grid-cols-[1.5ch_minmax(0,auto)_minmax(0,1fr)_auto] gap-x-1.5 ${callTone(call)}`}>
            <span>{callMark(call)}</span>
            <span className="truncate">{call.tool}</span>
            <span className="truncate text-faint" title={call.label}>
              {call.label}
            </span>
            <span className="text-faint">{call.took === null ? clockOf(call.at) : formatTook(call.took)}</span>
          </span>
        ))}
      </span>
    </button>
  );
});

function Connector({ edge, reduced }: { edge: Edge; reduced: boolean }) {
  return (
    <g data-edge={edge.id}>
      <path d={edge.path} fill="none" style={{ stroke: edge.live ? 'var(--acc)' : 'var(--line2)' }} strokeWidth={edge.live ? 1.4 : 1.2} strokeDasharray={edge.live ? '5 4' : undefined} opacity={edge.live ? 0.8 : 1}>
        {edge.live && !reduced && <animate attributeName="stroke-dashoffset" from="18" to="0" dur="0.9s" repeatCount="indefinite" />}
      </path>
      <circle cx={edge.to.x} cy={edge.to.y} r={2.5} style={{ fill: edge.live ? 'var(--acc)' : 'var(--line2)' }} />
    </g>
  );
}

function Travel({ edge, target }: { edge: Edge; target: Placed | undefined }) {
  const seconds = clamp(edge.length / travelSpeed, travelLimits.min, travelLimits.max);
  const lag = (trailSpacing * seconds) / Math.max(1, edge.length);
  const time = (value: number): string => `${value.toFixed(3)}s`;
  return (
    <g data-travel={edge.id}>
      {trail.map((ghost, index) => (
        <circle key={index} r={ghost.r} opacity={ghost.opacity} style={{ fill: 'var(--live)' }}>
          <animateMotion dur={time(seconds)} begin={index === 0 ? '0s' : time(-(seconds - index * lag))} repeatCount="indefinite" path={edge.path} />
        </circle>
      ))}
      {target !== undefined && (
        <rect data-blink={target.agent.id} x={target.x} y={target.y} width={target.width} height={target.height} rx={6} opacity={0} style={{ fill: 'var(--text)' }}>
          <animate attributeName="opacity" values={`0;${blinkPeak};0;0`} keyTimes="0;0.05;0.4;1" calcMode="spline" keySplines="0.3 0 0.6 1;0.2 0 0.3 1;0 0 1 1" dur={time(seconds)} begin={time(seconds)} repeatCount="indefinite" />
        </rect>
      )}
    </g>
  );
}

function Canvas({ width, height, list, tools, onSize, children }: { width: number; height: number; list: boolean; tools?: ReactNode; onSize(size: { width: number; height: number }): void; children: ReactNode }) {
  const pad = list ? 12 : 40;
  const host = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: pad, y: pad, k: 1 });
  const fitting = useRef<'all' | 'width' | null>(list ? 'width' : 'all');
  const drag = useRef<{ x: number; y: number; view: View } | null>(null);

  const fit = useCallback(() => {
    const element = host.current;
    const mode = fitting.current;
    if (element === null || mode === null || width === 0 || element.clientWidth === 0) return;
    const across = (element.clientWidth - pad * 2) / width;
    const k = clamp(mode === 'all' ? Math.min(across, (element.clientHeight - pad * 2) / height) : across, minZoom, 1);
    setView({ k, x: (element.clientWidth - width * k) / 2, y: mode === 'all' ? Math.max(pad, (element.clientHeight - height * k) / 2) : pad });
  }, [width, height, pad]);

  useLayoutEffect(fit, [fit]);

  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    const observer = new ResizeObserver(() => {
      onSize({ width: element.clientWidth, height: element.clientHeight });
      fit();
    });
    observer.observe(element);
    const wheel = (event: WheelEvent): void => {
      event.preventDefault();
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
  }, [fit, onSize]);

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
    <div className={`flex items-center gap-1 whitespace-nowrap ${list ? 'ml-auto flex-none' : 'absolute top-2 right-2'}`}>
      <button type="button" aria-label="Zoom out" title="Zoom out" className="btn btn-secondary w-[30px] px-0" onClick={() => zoomBy(1 / 1.25)}>
        −
      </button>
      <span className="w-[5ch] text-center font-mono text-[11px] text-faint">{`${Math.round(view.k * 100)}%`}</span>
      <button type="button" aria-label="Zoom in" title="Zoom in" className="btn btn-secondary w-[30px] px-0" onClick={() => zoomBy(1.25)}>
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
        if (event.button !== 0 || (event.target as Element).closest('button') !== null) return;
        drag.current = { x: event.clientX, y: event.clientY, view };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (start === null) return;
        fitting.current = null;
        setView({ ...start.view, x: start.view.x + event.clientX - start.x, y: start.view.y + event.clientY - start.y });
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
    >
      <div className="absolute top-0 left-0 origin-top-left" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, width, height }}>
        {children}
      </div>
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

function Timeline({ api, sessions, now }: { api: Api; sessions: readonly FlowSession[]; now: number }) {
  const start = now - tickSpan;
  const x = (at: number): number => clamp(((at - start) / tickSpan) * 100, 0, 100);
  return (
    <section aria-label="Timeline" className="flex max-h-[30%] flex-none flex-col overflow-y-auto rounded-[6px] border border-line bg-glass px-3 py-2 font-mono text-[11px]">
      <div className="grid grid-cols-[160px_minmax(0,1fr)] gap-x-3 text-faint">
        <span>Tool calls</span>
        <span className="flex justify-between">
          <span>10 min ago</span>
          <span>5 min</span>
          <span>{clockOf(now)}</span>
        </span>
      </div>
      {sessions.map((session) => (
        <div key={session.sessionId} className="grid grid-cols-[160px_minmax(0,1fr)] items-center gap-x-3">
          <button type="button" className="truncate text-left text-muted hover:text-text" title={session.name} onClick={(event) => openFrom(api, session.sessionId, event)}>
            {session.name}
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

export function FlowView({ api, sessions, list = false, tools }: { api: Api; sessions: readonly FlowSession[]; list?: boolean; tools?: ReactNode }) {
  const now = useNow(1000);
  const reduced = reducedMotion();
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const onSize = useCallback((next: { width: number; height: number }) => setSize((old) => (old !== null && Math.abs(old.width - next.width) < 1 && Math.abs(old.height - next.height) < 1 ? old : next)), []);
  const placed = list ? listLayout(sessions, size === null ? null : size.width - 24) : fitLayout(sessions, size);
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
    <>
      <Canvas width={placed.width} height={placed.height} list={list} tools={tools} onSize={onSize}>
        <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width={placed.width} height={placed.height}>
          {placed.edges.map((edge) => (
            <Connector key={edge.id} edge={edge} reduced={reduced} />
          ))}
        </svg>
        {placed.boxes.map((box) => (
          <Box key={box.agent.id} api={api} placed={box} now={box.agent.now === null ? 0 : now} />
        ))}
        {!reduced && (
          <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width={placed.width} height={placed.height}>
            {placed.edges
              .filter((edge) => edge.live)
              .map((edge) => (
                <Travel key={edge.id} edge={edge} target={placed.boxes.find((box) => box.agent.id === edge.target)} />
              ))}
          </svg>
        )}
      </Canvas>
      {!list && <Timeline api={api} sessions={sessions} now={now} />}
    </>
  );
}
