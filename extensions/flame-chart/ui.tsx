import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { defineUi, type ModuleProps } from '@harness/extension-api';
import { FlameView, formatMs } from './chart.tsx';
import { shared, turnKey, type Bar, type Flame, type Turn } from './shared.ts';

const reducedMotion = (): boolean => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

function useClock(running: boolean, reduced: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    let frame = 0;
    let timer: ReturnType<typeof setInterval> | undefined;
    let last = 0;
    const tick = (time: number): void => {
      if (time - last >= 66) {
        last = time;
        setNow(Date.now());
      }
      frame = document.visibilityState === 'visible' ? requestAnimationFrame(tick) : 0;
    };
    const wake = (): void => {
      if (!reduced && frame === 0 && document.visibilityState === 'visible') frame = requestAnimationFrame(tick);
    };
    setNow(Date.now());
    if (reduced) timer = setInterval(() => setNow(Date.now()), 1000);
    else frame = requestAnimationFrame(tick);
    document.addEventListener('visibilitychange', wake);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [running, reduced]);
  return now;
}

export function useWidth(): [RefObject<HTMLDivElement | null>, number] {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(280);
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    const measure = (): void => setWidth(Math.max(160, Math.floor(element.clientWidth)));
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(element);
    return () => observer?.disconnect();
  }, []);
  return [box, width];
}

const pad = (value: number): string => String(value).padStart(2, '0');

export function startLabel(time: number, today = new Date()): string {
  const date = new Date(time);
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return date.toDateString() === today.toDateString() ? clock : `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${clock}`;
}

const stepButton = 'grid h-5 min-w-5 place-items-center rounded-[3px] border border-line2 px-1 text-muted hover:text-text disabled:opacity-40 disabled:hover:text-muted';

export default defineUi(shared, (api) => {
  function Header({ turn, count, now, current, onStep, onNow }: { turn: Turn; count: number; now: number; current: boolean; onStep(index: number): void; onNow(): void }) {
    const took = (turn.endedAt ?? Math.max(now, turn.lastAt)) - turn.startedAt;
    return (
      <div className="flex items-center gap-1.5">
        <button type="button" className={stepButton} aria-label="Older Turn" title="Older Turn" disabled={turn.index <= 1} onClick={() => onStep(turn.index - 1)}>
          ‹
        </button>
        <button type="button" className={stepButton} aria-label="Newer Turn" title="Newer Turn" disabled={turn.index >= count} onClick={() => onStep(turn.index + 1)}>
          ›
        </button>
        <p className="min-w-0 truncate text-muted">
          {`Turn ${turn.index} of ${count}`}
          <span className="text-faint">{` · ${startLabel(turn.startedAt)}`}</span>
        </p>
        {!current && (
          <button type="button" className={`${stepButton} text-[10px]`} title="Go to the current Turn" onClick={onNow}>
            Now
          </button>
        )}
        <p className={`ml-auto shrink-0 font-semibold ${turn.running ? 'text-text' : 'text-muted'}`}>{formatMs(took)}</p>
      </div>
    );
  }

  function Chart({ sessionId, flame, current, onStep, onNow }: { sessionId: string; flame: Flame & { turn: Turn }; current: boolean; onStep(index: number): void; onNow(): void }) {
    const [box, width] = useWidth();
    const now = useClock(flame.turn.running, reducedMotion());
    const pick = useCallback((bar: Bar) => {
      if (bar.jump !== undefined) api.openSession(sessionId, { at: { kind: 'tool', toolUseId: bar.jump } });
    }, [sessionId]);
    return (
      <div ref={box} className="flex min-h-0 flex-1 flex-col gap-2">
        <Header turn={flame.turn} count={flame.count} now={now} current={current} onStep={onStep} onNow={onNow} />
        <FlameView turn={flame.turn} now={now} width={width} onPick={pick} />
      </div>
    );
  }

  function SessionFlame({ sessionId }: { sessionId: string }) {
    const [index, setIndex] = useState<number | null>(null);
    const data = api.useData('turn', turnKey(sessionId, index));
    const kept = useRef<Flame | null | undefined>(undefined);
    if (data !== undefined) kept.current = data;
    const flame = data ?? kept.current;
    if (flame === undefined) return <api.Wait text="Reading the Turns…" />;
    if (flame === null) return <p className="text-[12.5px] text-faint">This Session has no transcript yet</p>;
    if (flame.turn === null) return <p className="text-[12.5px] text-faint">No Turn yet</p>;
    const step = (next: number): void => setIndex(next >= flame.count ? null : Math.max(1, next));
    return <Chart sessionId={sessionId} flame={flame as Flame & { turn: Turn }} current={index === null} onStep={step} onNow={() => setIndex(null)} />;
  }

  function FlamePart({ sessionId }: ModuleProps) {
    if (sessionId === null) return <p className="text-[12.5px] text-faint">Open a Session to see its Turns</p>;
    return (
      <div className="flex min-h-0 flex-1 flex-col font-mono text-[11px] leading-[18px]">
        <SessionFlame key={sessionId} sessionId={sessionId} />
      </div>
    );
  }

  return { railParts: [{ id: 'flame', title: 'Timeline', component: FlamePart, height: { min: 120, max: 1600 } }] };
});
