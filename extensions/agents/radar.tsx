import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { colorsVersion, drawSoon, okAnswers, onColors, onFrame, type UiApi } from '@harness/extension-api';
import { angleOf, formatIdle, idleRadius } from './format.ts';
import { reducedMotion, useInView } from './flow.tsx';
import type { Blip, shared } from './shared.ts';

type Api = UiApi<typeof shared>;
type Colors = Record<'line' | 'line2' | 'text' | 'muted' | 'faint' | 'acc' | 'live' | 'unread' | 'well' | 'font', string>;
type Spot = { blip: Blip; x: number; y: number };

const tau = Math.PI * 2;
const sweepMs = 4000;
const leastNamedRadius = 90;
const rings = ['now', '5 min ago', '30 min ago', '2 h ago'];

export const blipStates: ReadonlyArray<{ id: Blip['state']; title: string; color: keyof Colors }> = [
  { id: 'running', title: 'Running', color: 'live' },
  { id: 'needs-you', title: 'Needs you', color: 'acc' },
  { id: 'unread', title: 'Unread', color: 'unread' },
  { id: 'idle', title: 'Idle', color: 'faint' },
];

const colorOf = (state: Blip['state']): keyof Colors => blipStates.find((item) => item.id === state)?.color ?? 'faint';

function readColors(element: Element): Colors {
  const style = getComputedStyle(element);
  const get = (name: string): string => style.getPropertyValue(`--${name}`).trim();
  return { line: get('line'), line2: get('line2'), text: get('text'), muted: get('muted'), faint: get('faint'), acc: get('acc'), live: get('live'), unread: get('unread'), well: get('well'), font: get('font-mono') };
}

export function radiusOf(blip: Blip, now: number): number {
  if (blip.state === 'running') return 0.08 + (angleOf(`${blip.sessionId}:r`) / tau) * 0.12;
  return Math.min(0.97, idleRadius(now - blip.since));
}

function draw(ctx: CanvasRenderingContext2D, c: Colors, w: number, h: number, blips: readonly Blip[], t: number, reduced: boolean, hover: string | null): Spot[] {
  const cx = w / 2;
  const cy = h / 2;
  const R = Math.max(40, Math.min(w, h) / 2 - 28);
  const now = Date.now();
  const font = (size: number, weight = 400): string => `${weight} ${size}px ${c.font}`;
  const circle = (x: number, y: number, r: number, color: string, width = 1): void => {
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0, r), 0, tau);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  };
  const dot = (x: number, y: number, r: number, color: string): void => {
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0, r), 0, tau);
    ctx.fillStyle = color;
    ctx.fill();
  };
  const text = (value: string, x: number, y: number, color: string, size: number, weight = 400): void => {
    ctx.font = font(size, weight);
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(value, x, y);
  };

  ctx.clearRect(0, 0, w, h);
  rings.forEach((label, index) => {
    const r = (R * (index + 1)) / rings.length;
    circle(cx, cy, r, c.line2);
    if (R >= leastNamedRadius) text(label, cx + 4, cy + r - 8, c.faint, 9);
  });
  ctx.beginPath();
  ctx.moveTo(cx - R, cy);
  ctx.lineTo(cx + R, cy);
  ctx.moveTo(cx, cy - R);
  ctx.lineTo(cx, cy + R);
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 1;
  ctx.stroke();

  const sweep = reduced ? -Math.PI / 2 : ((t / sweepMs) * tau) % tau;
  if (!reduced) {
    ctx.fillStyle = c.acc;
    for (let index = 0; index < 44; index++) {
      const a = sweep - index * 0.02;
      ctx.globalAlpha = 0.17 * (1 - index / 44);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, R, a - 0.021, a);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + R * Math.cos(sweep), cy + R * Math.sin(sweep));
    ctx.strokeStyle = c.acc;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  const spots: Spot[] = [];
  const names: Array<{ left: number; right: number; y: number }> = [];
  const first = (blip: Blip): number => (blip.sessionId === hover ? -1 : blipStates.findIndex((item) => item.id === blip.state));
  for (const blip of [...blips].sort((a, b) => first(a) - first(b))) {
    const angle = angleOf(blip.sessionId);
    const wobble = blip.state === 'running' && !reduced ? Math.sin(t / 300 + angle * 7) * 0.012 : 0;
    const r = R * (radiusOf(blip, now) + wobble);
    const x = cx + r * Math.cos(angle);
    const y = cy + r * Math.sin(angle);
    const since = reduced ? 1 : (((sweep - angle) % tau) + tau) % tau / tau;
    const glow = Math.max(0, 1 - since * 2.2);
    const color = c[colorOf(blip.state)];
    if (blip.state === 'needs-you') {
      const part = reduced ? 0.4 : (t / 1400 + angle) % 1;
      ctx.globalAlpha = 0.7 * (1 - part);
      circle(x, y, 5 + part * 18, c.acc, 1.2);
    }
    ctx.globalAlpha = 0.12 + 0.3 * glow + (hover === blip.sessionId ? 0.25 : 0);
    dot(x, y, 9, color);
    ctx.globalAlpha = 1;
    dot(x, y, 3.6, color);
    const name = blip.name.length > 24 ? `${blip.name.slice(0, 23)}…` : blip.name;
    const idle = blip.state === 'idle';
    ctx.font = font(10);
    const width = ctx.measureText(name).width;
    const labelX = x + 9 + width <= w ? x + 9 : Math.max(2, x - 9 - width);
    spots.push({ blip, x, y });
    if (hover !== blip.sessionId && (R < leastNamedRadius || names.some((other) => Math.abs(other.y - y) < 12 && labelX < other.right + 6 && labelX + width > other.left - 6))) continue;
    names.push({ left: labelX, right: labelX + width, y });
    text(name, labelX, y - 9, idle && hover !== blip.sessionId ? c.faint : c.muted, 10);
    if (!idle && glow > 0) {
      ctx.globalAlpha = glow;
      text(name, labelX, y - 9, c.text, 10);
      ctx.globalAlpha = 1;
    }
  }
  dot(cx, cy, 3, c.text);
  return spots;
}

function PeerLook({ api, sessionId, device }: { api: Api; sessionId: string; device: string }) {
  const peers = api.usePeerDevices();
  const one = useMemo(() => peers.filter((peer) => peer.deviceId === device), [peers, device]);
  return <LookText look={okAnswers(api.usePeerData('look', one, sessionId))[0]?.value} />;
}

function Look({ api, sessionId }: { api: Api; sessionId: string }) {
  return <LookText look={api.useData('look', sessionId)} />;
}

function LookText({ look }: { look: { model: string | null; effort: string | null } | null | undefined }) {
  const text = [look?.model ?? null, look?.effort ?? null].filter((part) => part !== null).join(' · ');
  return text === '' ? null : <span className="font-mono text-[11px] text-faint">{text}</span>;
}

const noDevices: ReadonlyMap<string, string> = new Map();

export function RadarView({ api, blips, devices = noDevices }: { api: Api; blips: readonly Blip[]; devices?: ReadonlyMap<string, string> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const badges = useRef(new Map<string, HTMLSpanElement>());
  const spots = useRef<Spot[]>([]);
  const [hover, setHover] = useState<{ spot: Spot; x: number; y: number } | null>(null);
  const hoverId = hover?.spot.blip.sessionId ?? null;
  const hoverDevice = hoverId === null ? null : (devices.get(hoverId) ?? null);
  const scheme = useSyncExternalStore(onColors, colorsVersion);
  const inView = useInView(canvas);

  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext('2d');
    if (element === null || ctx === null || ctx === undefined || !inView) return;
    const colors = readColors(element);
    const reduced = reducedMotion();
    const paint = (t: number): void => {
      const dpr = globalThis.devicePixelRatio || 1;
      const w = element.clientWidth;
      const h = element.clientHeight;
      if (element.width !== Math.round(w * dpr) || element.height !== Math.round(h * dpr)) {
        element.width = Math.round(w * dpr);
        element.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      spots.current = draw(ctx, colors, w, h, blips, t, reduced, hoverId);
      for (const { blip, x, y } of spots.current) badges.current.get(blip.sessionId)?.style.setProperty('transform', `translate(${Math.round(x) - 6}px, ${Math.round(y) + 8}px)`);
    };
    const still = (): void => paint(0);
    let cancel = drawSoon(reduced ? still : paint);
    const stop = reduced ? undefined : onFrame(paint);
    const timer = reduced ? setInterval(() => (cancel = drawSoon(still)), 5000) : undefined;
    return () => {
      cancel();
      stop?.();
      clearInterval(timer);
    };
  }, [blips, hoverId, scheme, inView]);

  const find = (clientX: number, clientY: number): { spot: Spot; x: number; y: number } | null => {
    const box = canvas.current?.getBoundingClientRect();
    if (box === undefined) return null;
    const x = clientX - box.left;
    const y = clientY - box.top;
    let best: Spot | null = null;
    let distance = 14;
    for (const spot of spots.current) {
      const d = Math.hypot(spot.x - x, spot.y - y);
      if (d < distance) {
        distance = d;
        best = spot;
      }
    }
    return best === null ? null : { spot: best, x, y };
  };

  const counts = blipStates.map((item) => ({ ...item, count: blips.filter((blip) => blip.state === item.id).length }));
  const now = Date.now();

  return (
    <div className="@container relative flex min-h-0 flex-1 select-none flex-col rounded-[6px] border border-line bg-well">
      {blips.length === 0 && <p className="absolute inset-x-0 top-1/2 text-center text-faint">No Session was active in the last 2 hours</p>}
      <canvas
        ref={canvas}
        data-testid="agents-radar"
        role="img"
        aria-label={`Fleet radar: ${counts.map((item) => `${item.count} ${item.title.toLowerCase()}`).join(', ')}`}
        className={`min-h-0 w-full flex-1 ${hover === null ? '' : 'cursor-pointer'}`}
        onPointerMove={(event) => setHover(find(event.clientX, event.clientY))}
        onPointerLeave={() => setHover(null)}
        onClick={(event) => {
          const found = find(event.clientX, event.clientY);
          if (found !== null) api.openSession(found.spot.blip.sessionId, { newTab: event.ctrlKey || event.metaKey, device: devices.get(found.spot.blip.sessionId) ?? null });
        }}
        onMouseDown={(event) => event.button === 1 && event.preventDefault()}
        onAuxClick={(event) => {
          const found = find(event.clientX, event.clientY);
          if (event.button === 1 && found !== null) api.openSession(found.spot.blip.sessionId, { newTab: true, device: devices.get(found.spot.blip.sessionId) ?? null });
        }}
      />
      {blips.map(({ sessionId }) => {
        const device = devices.get(sessionId);
        return device === undefined ? null : (
          <span key={sessionId} ref={(element) => void (element === null ? badges.current.delete(sessionId) : badges.current.set(sessionId, element))} className="pointer-events-none absolute top-0 left-0">
            <api.DeviceIcon device={device} />
          </span>
        );
      })}
      {hover !== null && (
        <div role="tooltip" style={{ left: hover.spot.x + 14, top: hover.spot.y + 10 }} className="pointer-events-none absolute z-10 flex max-w-[320px] flex-col rounded-[3px] [overflow-wrap:anywhere] border border-line2 bg-raised px-2.5 py-1.5 text-[12px] shadow-[var(--shadow-float)]">
          <span className="flex items-center gap-1.5 text-text">
            {hoverDevice !== null && <api.DeviceIcon device={hoverDevice} />}
            {hover.spot.blip.name}
          </span>
          {hoverDevice === null ? <Look api={api} sessionId={hover.spot.blip.sessionId} /> : <PeerLook api={api} sessionId={hover.spot.blip.sessionId} device={hoverDevice} />}
          <span className="text-faint">
            {`${blipStates.find((item) => item.id === hover.spot.blip.state)?.title ?? ''}${hover.spot.blip.state === 'running' ? '' : ` · last work ${formatIdle(now - hover.spot.blip.since)} ago`}`}
          </span>
        </div>
      )}
      <p className="hidden flex-none px-2 pb-1 @min-[260px]:block text-center text-[12px] text-faint">Each dot is a Session. The closer to the center, the more recent its work.</p>
      <div aria-label="Legend" className="flex flex-none flex-wrap justify-center gap-x-6 gap-y-1 @max-[260px]:gap-x-3 @max-[260px]:[&_[data-word]]:hidden px-2 pb-3 text-[12px] text-muted">
        {counts.map((item) => (
          <span key={item.id} title={item.title} className="flex items-center gap-1.5">
            <span className="inline-block size-[7px] rounded-full" style={{ background: `var(--${item.color})` }} />
            <span data-word>{item.title}</span>
            <span className="text-faint">{item.count}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
