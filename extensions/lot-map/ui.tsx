import { memo, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { colorsVersion, defineUi, drawSoon, elapsed, onColors, onFrame, took as tookText, type ModuleProps } from '@harness/extension-api';
import { c, drawOver, drawUnder, moving, stillKey, top, type Colors } from './draw.ts';
import { describeNow, foldRows, MapGround, MapSigns, nameOf } from './map.tsx';
import { shared, type Board, type Entry } from './shared.ts';

const reducedMotion = (): boolean => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

function readColors(element: Element): Colors {
  const style = getComputedStyle(element);
  return Object.fromEntries(Object.values(c).map((name) => [name, style.getPropertyValue(name).trim()])) as Colors;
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

function useMap(board: Board, reduced: boolean): { box: RefObject<HTMLDivElement | null>; under: RefObject<HTMLCanvasElement | null>; over: RefObject<HTMLCanvasElement | null>; signs: RefObject<SVGSVGElement | null>; now: number } {
  const box = useRef<HTMLDivElement>(null);
  const under = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const signs = useRef<SVGSVGElement>(null);
  const scale = useRef(1);
  const colors = useRef<(Colors & { scheme: number }) | null>(null);
  const paint = useRef<(time: number) => void>(() => undefined);
  const [now, setNow] = useState(() => Date.now());
  const inView = useInView(box);
  const scheme = useSyncExternalStore(onColors, colorsVersion);
  useLayoutEffect(() => {
    const sheets = [under.current?.getContext('2d'), over.current?.getContext('2d')];
    if (sheets[0] != null && colors.current?.scheme !== scheme) colors.current = { scheme, ...readColors(sheets[0].canvas) };
    paint.current = (time) => {
      [drawUnder, drawOver].forEach((draw, index) => {
        const ctx = sheets[index];
        if (ctx == null || colors.current === null) return;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
        ctx.setTransform(scale.current, 0, 0, scale.current, 0, top * scale.current);
        draw(ctx, colors.current, board, time, reduced);
      });
    };
    if (!inView) return;
    let shown = '';
    const draw = (time: number): void => {
      paint.current(time);
      const next = `${Math.ceil(time / 1000)}|${stillKey(board, time)}`;
      if (next !== shown) setNow(time);
      shown = next;
    };
    const cancel = drawSoon(() => draw(Date.now()));
    if (!moving(board, Date.now(), reduced)) return cancel;
    const stop = onFrame(() => {
      const time = Date.now();
      draw(time);
      if (!moving(board, time, reduced)) stop();
    });
    return () => {
      cancel();
      stop();
    };
  }, [board, reduced, inView, scheme]);
  useLayoutEffect(() => {
    const sheets = [under.current, over.current].filter((sheet) => sheet !== null);
    if (sheets[0] === undefined || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(([entry]) => {
      const size = entry?.devicePixelContentBoxSize[0];
      if (size === undefined) return;
      for (const sheet of sheets) {
        sheet.width = size.inlineSize;
        sheet.height = size.blockSize;
      }
      scale.current = (signs.current?.getScreenCTM()?.a ?? 1) * devicePixelRatio;
      paint.current(Date.now());
    });
    observer.observe(sheets[0], { box: 'device-pixel-content-box' });
    return () => observer.disconnect();
  }, []);
  return { box, under, over, signs, now };
}

const markOf = (entry: Entry): string => (entry.mark === 'switch' ? '◆' : entry.status === 'run' ? '●' : entry.status === 'ok' ? '·' : '✕');
const toneOf = (entry: Entry): string => (entry.mark === 'switch' ? 'text-acc2' : entry.status === 'run' ? 'text-acc' : entry.status === 'ok' ? 'text-faint' : 'text-red');

const Feed = memo(function Feed({ board, second }: { board: Board; second: number }) {
  const rows = foldRows(board.entries);
  if (rows.length === 0) return <p className="text-faint">Nothing yet</p>;
  return (
    <ol aria-label="Feed" className="flex flex-col">
      {rows.map(({ entry, times, tookMs }) => {
        const took = entry.endedAt === undefined ? elapsed(second * 1000 - entry.startedAt) : tookMs > 0 ? tookText(tookMs) : '';
        return (
          <li key={entry.id} className={`grid grid-cols-[1ch_7ch_minmax(0,1fr)_auto] gap-x-2 ${toneOf(entry)}`}>
            <span>{markOf(entry)}</span>
            <span>{nameOf(entry.station)}</span>
            <span className="truncate" title={entry.label}>
              {`${entry.label}${times > 1 ? `  +${times - 1}` : ''}`}
            </span>
            <span>{took}</span>
          </li>
        );
      })}
    </ol>
  );
});

const Empty = ({ children }: { children: string }) => <p className="text-[12.5px] text-faint">{children}</p>;

let lastHeight = 560;

function LiveMap({ board }: { board: Board }) {
  const { box, under, over, signs, now } = useMap(board, reducedMotion());
  useLayoutEffect(() => {
    const height = box.current?.offsetHeight ?? 0;
    if (height > 0) lastHeight = height;
  }, [board]);
  return (
    <div ref={box} className="flex flex-col gap-3 font-mono text-[11px] leading-[18px]">
      <div className="relative mx-auto w-full max-w-[520px]">
        <MapGround board={board} />
        <canvas ref={under} aria-hidden="true" className="absolute inset-0 h-full w-full" />
        <MapSigns ref={signs} board={board} now={now} />
        <canvas ref={over} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />
      </div>
      <p className="truncate text-text" title={describeNow(board)}>
        {describeNow(board)}
      </p>
      <Feed board={board} second={Math.ceil(now / 1000)} />
    </div>
  );
}

export default defineUi(shared, (api) => {
  function LotMap({ sessionId }: ModuleProps) {
    const board = api.useData('board', sessionId);
    if (sessionId === null) return <Empty>No Session is open</Empty>;
    if (board === undefined) {
      return (
        <div style={{ minHeight: lastHeight }}>
          <api.Wait text="Reading the map…" />
        </div>
      );
    }
    if (board === null) return <Empty>Nothing yet</Empty>;
    return <LiveMap board={board} />;
  }

  return { railParts: [{ id: 'map', title: 'Map', component: LotMap }] };
});
