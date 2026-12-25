import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent } from 'react';
import { colorsVersion, drawSoon, okAnswers, onColors, onFrame, type UiApi } from '@harness/extension-api';
import { angleOf, formatIdle, idleRadius } from './format.ts';
import { dotState, openFrom, pointIn, reducedMotion, useInView } from './flow.tsx';
import type { Blip, shared } from './shared.ts';

type Api = UiApi<typeof shared>;
type Colors = Record<'line' | 'line2' | 'text' | 'muted' | 'faint' | 'acc' | 'live' | 'unread' | 'well' | 'font', string>;
type Spot = { blip: Blip; x: number; y: number };
type Area = { left: number; top: number; right: number; bottom: number };

const tau = Math.PI * 2;
const sweepMs = 4000;
const leastNamedRadius = 90;
const nameSize = 12;
const ringSize = 11;
const longestName = 260;
const mouseReach = 14;
const fingerReach = 36;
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
  return { line: get('line'), line2: get('line2'), text: get('text'), muted: get('muted'), faint: get('faint'), acc: get('acc'), live: get('live'), unread: get('unread'), well: get('well'), font: get('font-sans') };
}

export function radiusOf(blip: Blip, now: number): number {
  if (blip.state === 'running') return 0.08 + (angleOf(`${blip.sessionId}:r`) / tau) * 0.12;
  return Math.min(0.97, idleRadius(now - blip.since));
}

const meet = (a: Area, b: Area): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

const cuts = new Map<string, { name: string; width: number }>();

function cutName(ctx: CanvasRenderingContext2D, name: string, room: number): { name: string; width: number } {
  const key = `${Math.round(room)} ${name}`;
  const known = cuts.get(key);
  if (known !== undefined) return known;
  let shown = name;
  for (let count = name.length - 1; count > 0 && ctx.measureText(shown).width > room; count--) shown = `${name.slice(0, count).trimEnd()}…`;
  if (cuts.size > 500) cuts.clear();
  const cut = { name: shown, width: ctx.measureText(shown).width };
  cuts.set(key, cut);
  return cut;
}

function draw(ctx: CanvasRenderingContext2D, c: Colors, w: number, h: number, blips: readonly Blip[], devices: ReadonlyMap<string, string>, t: number, reduced: boolean, hover: string | null): Spot[] {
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

  const taken: Area[] = [];
  const named = R >= leastNamedRadius;
  ctx.clearRect(0, 0, w, h);
  rings.forEach((label, index) => {
    const r = (R * (index + 1)) / rings.length;
    circle(cx, cy, r, c.line2);
    if (!named) return;
    text(label, cx + 5, cy + r - 10, c.faint, ringSize);
    taken.push({ left: cx, top: cy + r - 18, right: cx + 9 + ctx.measureText(label).width, bottom: cy + r });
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

  const first = (blip: Blip): number => (blip.sessionId === hover ? -1 : blipStates.findIndex((item) => item.id === blip.state));
  const places = [...blips]
    .sort((a, b) => first(a) - first(b))
    .map((blip) => {
      const angle = angleOf(blip.sessionId);
      const r = R * radiusOf(blip, now);
      return { blip, angle, x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) };
    });
  for (const { blip, x, y } of places) taken.push({ left: x - 7, top: y - 7, right: x + 7, bottom: y + (devices.has(blip.sessionId) ? 20 : 7) });
  const spots: Spot[] = [];
  for (const { blip, angle, x: restX, y: restY } of places) {
    const wobble = blip.state === 'running' && !reduced ? R * Math.sin(t / 300 + angle * 7) * 0.012 : 0;
    const x = restX + wobble * Math.cos(angle);
    const y = restY + wobble * Math.sin(angle);
    const picked = hover === blip.sessionId;
    const since = reduced ? 1 : (((sweep - angle) % tau) + tau) % tau / tau;
    const glow = Math.max(0, 1 - since * 2.2);
    const color = c[colorOf(blip.state)];
    if (blip.state === 'needs-you') {
      const part = reduced ? 0.4 : (t / 1400 + angle) % 1;
      ctx.globalAlpha = 0.7 * (1 - part);
      circle(x, y, 5 + part * 18, c.acc, 1.2);
    }
    ctx.globalAlpha = 0.12 + 0.3 * glow + (picked ? 0.25 : 0);
    dot(x, y, 9, color);
    ctx.globalAlpha = 1;
    dot(x, y, 3.6, color);
    if (picked) circle(x, y, 9, c.text);
    spots.push({ blip, x, y });
    if (!named) continue;
    ctx.font = font(nameSize);
    const { name, width } = cutName(ctx, blip.name, Math.min(longestName, w * 0.45));
    const sides = [
      { x: restX + 12, y: restY },
      { x: restX - 12 - width, y: restY },
      { x: restX - width / 2, y: restY - 17 },
      { x: restX - width / 2, y: restY + 17 },
    ];
    const side = sides.map((at) => ({ ...at, area: { left: at.x - 3, top: at.y - 8, right: at.x + width + 3, bottom: at.y + 8 } })).find(({ area }) => area.left >= 0 && area.right <= w && area.top >= 0 && area.bottom <= h && !taken.some((other) => meet(area, other)));
    if (side === undefined) continue;
    taken.push(side.area);
    text(name, side.x, side.y, blip.state === 'idle' && !picked ? c.faint : c.muted, nameSize);
    if (picked || (blip.state !== 'idle' && glow > 0)) {
      ctx.globalAlpha = picked ? 1 : glow;
      text(name, side.x, side.y, c.text, nameSize);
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
  return text === '' ? null : <span className="text-faint">{text}</span>;
}

const noDevices: ReadonlyMap<string, string> = new Map();

export function RadarView({ api, blips, devices = noDevices }: { api: Api; blips: readonly Blip[]; devices?: ReadonlyMap<string, string> }) {
  const phone = api.usePhone();
  const canvas = useRef<HTMLCanvasElement>(null);
  const badges = useRef(new Map<string, HTMLSpanElement>());
  const spots = useRef<Spot[]>([]);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const picked = blips.find((blip) => blip.sessionId === hoverId) ?? null;
  const spot = spots.current.find((item) => item.blip.sessionId === hoverId);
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
      spots.current = draw(ctx, colors, w, h, blips, devices, t, reduced, hoverId);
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
  }, [blips, devices, hoverId, scheme, inView]);

  const find = (event: { clientX: number; clientY: number }): Blip | null => {
    if (canvas.current === null) return null;
    const at = pointIn(canvas.current, event);
    const far = (item: Spot): number => Math.hypot(item.x - at.x, item.y - at.y);
    const best = spots.current.reduce<Spot | null>((kept, item) => (kept === null || far(item) < far(kept) ? item : kept), null);
    return best !== null && far(best) < (phone ? fingerReach : mouseReach) ? best.blip : null;
  };
  const open = (event: MouseEvent, blip: Blip | null): void => void (blip !== null && openFrom(api, blip.sessionId, event, devices.get(blip.sessionId) ?? null));
  const step = (event: KeyboardEvent): void => {
    const by = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (event.key === 'Enter' && picked !== null) api.openSession(picked.sessionId, { newTab: event.ctrlKey, device: devices.get(picked.sessionId) ?? null });
    if (by === 0 || blips.length === 0 || event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;
    event.preventDefault();
    const now = Date.now();
    const row = [...blips].sort((a, b) => radiusOf(a, now) - radiusOf(b, now));
    const at = row.findIndex((blip) => blip.sessionId === hoverId);
    setHoverId(row[at === -1 ? 0 : (at + by + row.length) % row.length]?.sessionId ?? null);
  };

  const counts = blipStates.map((item) => ({ ...item, count: blips.filter((blip) => blip.state === item.id).length }));
  const about = picked !== null && (
    <>
      <span className={phone ? 'agent-name' : 'flex items-center gap-1.5 text-text'}>
        {phone && <api.StateDot state={dotState(picked.state)} />}
        {devices.has(picked.sessionId) && <api.DeviceIcon device={devices.get(picked.sessionId) ?? ''} />}
        <api.StartedMark sessionId={picked.sessionId} device={devices.get(picked.sessionId) ?? null} />
        <span className={phone ? 'truncate' : ''}>{picked.name}</span>
      </span>
      <span className={phone ? 'agent-line text-faint' : 'flex min-w-0 gap-3 text-faint'}>
        <span>{`${blipStates.find((item) => item.id === picked.state)?.title ?? ''}${picked.state === 'running' ? '' : ` · last work ${formatIdle(Date.now() - picked.since)} ago`}`}</span>
        <span className={phone ? 'ml-auto flex-none' : ''}>{devices.has(picked.sessionId) ? <PeerLook api={api} sessionId={picked.sessionId} device={devices.get(picked.sessionId) ?? ''} /> : <Look api={api} sessionId={picked.sessionId} />}</span>
      </span>
    </>
  );

  return (
    <div className="radar @container select-none">
      {blips.length === 0 && <p className="absolute inset-x-0 bottom-1/2 mb-9 px-3 text-center text-muted">No Session was active in the last 2 hours</p>}
      <canvas
        ref={canvas}
        data-testid="agents-radar"
        role="img"
        tabIndex={phone ? undefined : 0}
        aria-label={`Fleet radar: ${counts.map((item) => `${item.count} ${item.title.toLowerCase()}`).join(', ')}`}
        className={`min-h-0 w-full flex-1 outline-none ${phone ? 'touch-pan-y' : picked === null ? '' : 'cursor-pointer'}`}
        onPointerDown={(event) => phone && setHoverId(find(event)?.sessionId ?? null)}
        onPointerMove={(event) => setHoverId(find(event)?.sessionId ?? null)}
        onPointerLeave={() => !phone && setHoverId(null)}
        onKeyDown={step}
        onBlur={() => !phone && setHoverId(null)}
        onClick={(event) => !phone && open(event, find(event))}
        onMouseDown={(event) => event.button === 1 && event.preventDefault()}
        onAuxClick={(event) => event.button === 1 && open(event, find(event))}
      />
      {blips.map(({ sessionId }) => {
        const device = devices.get(sessionId);
        return device === undefined ? null : (
          <span key={sessionId} ref={(element) => void (element === null ? badges.current.delete(sessionId) : badges.current.set(sessionId, element))} className="pointer-events-none absolute top-0 left-0">
            <api.DeviceIcon device={device} />
          </span>
        );
      })}
      {!phone && picked !== null && spot !== undefined && (
        <div role="tooltip" style={{ ...(spot.x > (canvas.current?.clientWidth ?? 0) / 2 ? { right: `calc(100% - ${spot.x - 14}px)` } : { left: spot.x + 14 }), ...(spot.y > (canvas.current?.clientHeight ?? 0) / 2 ? { bottom: `calc(100% - ${spot.y - 10}px)` } : { top: spot.y + 10 }) }} className="pointer-events-none absolute z-10 flex w-max max-w-[320px] flex-col rounded-[3px] [overflow-wrap:anywhere] border border-line2 bg-raised px-2.5 py-1.5 text-sm shadow-[var(--shadow-float)]">
          {about}
        </div>
      )}
      <div className="radar-side">
        {phone && (
          <div className="flex min-h-16 flex-none flex-col justify-center border-y border-line">
            {picked === null ? (
              <p className="px-3 text-center text-muted">Tap a dot to see its Session</p>
            ) : (
              <button type="button" className="agent-row" onClick={(event) => open(event, picked)}>
                {about}
              </button>
            )}
          </div>
        )}
        <p className="hidden flex-none px-2 pt-2 pb-1 @min-[260px]:block text-center text-sm text-faint">Each dot is a Session. The closer to the center, the more recent its work.</p>
        <div aria-label="Legend" className="flex flex-none flex-wrap justify-center gap-x-6 gap-y-1 @max-[260px]:gap-x-3 @max-[260px]:[&_[data-word]]:hidden px-2 pb-3 text-sm text-muted">
          {counts.map((item) => (
            <span key={item.id} title={item.title} className="flex items-center gap-1.5">
              <span className="inline-block size-[7px] rounded-full" style={{ background: `var(--${item.color})` }} />
              <span data-word>{item.title}</span>
              <span className="text-faint tabular-nums">{item.count}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
