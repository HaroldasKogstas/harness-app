import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { defineUi, elapsed, fullTime, onFrame, stamp, took as tookText, type ModuleProps } from '@harness/extension-api';
import { FlameView, spanOf } from './chart.tsx';
import { shared, turnKey, type Bar, type Flame, type Turn } from './shared.ts';

const reducedMotion = (): boolean => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

function useClock(running: boolean, reduced: boolean, gap: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    if (!reduced) return onFrame(() => setNow(Date.now()), gap);
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running, reduced, gap]);
  return now;
}

function useInView(element: RefObject<HTMLElement | null>): boolean {
  const [inView, setInView] = useState(true);
  useEffect(() => {
    if (element.current === null || typeof IntersectionObserver !== 'function') return;
    const observer = new IntersectionObserver((entries) => setInView(entries.some((entry) => entry.isIntersecting)));
    observer.observe(element.current);
    return () => observer.disconnect();
  }, [element]);
  return inView;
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
        <div className="min-w-0 flex-1 text-muted" title={fullTime(turn.startedAt)}>
          <api.FitText forms={[`Turn ${turn.index} of ${count} · ${stamp(turn.startedAt)}`, `Turn ${turn.index} of ${count}`, `${turn.index} of ${count}`, String(turn.index)]} />
        </div>
        {!current && (
          <button type="button" className={`${stepButton} text-[10px]`} title="Go to the current Turn" onClick={onNow}>
            Now
          </button>
        )}
        <p className={`ml-auto shrink-0 font-semibold ${turn.running ? 'text-text' : 'text-muted'}`}>{turn.running ? elapsed(took) : tookText(took)}</p>
      </div>
    );
  }

  function Chart({ sessionId, flame, current, onStep, onNow }: { sessionId: string; flame: Flame & { turn: Turn }; current: boolean; onStep(index: number): void; onNow(): void }) {
    const [box, width] = useWidth();
    const gap = Math.min(1000, Math.max(66, Math.round(spanOf(flame.turn, Date.now()) / (2 * width))));
    const inView = useInView(box);
    const now = useClock(flame.turn.running && inView, reducedMotion(), gap);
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
    if (flame === null) return <p className="font-sans text-[12.5px] text-faint">Nothing yet</p>;
    if (flame.turn === null) return <p className="font-sans text-[12.5px] text-faint">No Turn yet</p>;
    const step = (next: number): void => setIndex(next >= flame.count ? null : Math.max(1, next));
    return <Chart sessionId={sessionId} flame={flame as Flame & { turn: Turn }} current={index === null} onStep={step} onNow={() => setIndex(null)} />;
  }

  function FlamePart({ sessionId }: ModuleProps) {
    if (sessionId === null) return <p className="text-[12.5px] text-faint">No Session is open</p>;
    return (
      <div className="flex min-h-0 flex-1 flex-col font-mono text-[11px] leading-[18px]">
        <SessionFlame key={sessionId} sessionId={sessionId} />
      </div>
    );
  }

  return { railParts: [{ id: 'flame', title: 'Timeline', component: FlamePart, height: { min: 120, max: 1600 } }] };
});
