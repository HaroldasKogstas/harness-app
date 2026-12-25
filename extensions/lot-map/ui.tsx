import { memo, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { colorsVersion, defineUi, drawSoon, elapsed, onColors, onFrame, took as tookText, type ModuleProps } from '@harness/extension-api';
import { c, drawOver, drawUnder, moving, stillKey, top, width, type Colors } from './draw.ts';
import { describeNow, foldRows, MapGround, MapLabels, MapSigns, nameOf, useOnly } from './map.tsx';
import { shared, type Board, type Entry, type StationId } from './shared.ts';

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

function useMap(board: Board, reduced: boolean): { box: RefObject<HTMLDivElement | null>; under: RefObject<HTMLCanvasElement | null>; over: RefObject<HTMLCanvasElement | null>; now: number } {
  const box = useRef<HTMLDivElement>(null);
  const under = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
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
      scale.current = size.inlineSize / width;
      paint.current(Date.now());
    });
    observer.observe(sheets[0], { box: 'device-pixel-content-box' });
    return () => observer.disconnect();
  }, []);
  return { box, under, over, now };
}

const markOf = (entry: Entry): string => (entry.mark === 'switch' ? '◆' : entry.status === 'run' ? '●' : entry.status === 'ok' ? '·' : '✕');
const toneOf = (entry: Entry): string => (entry.mark === 'switch' ? 'text-acc2' : entry.status === 'run' ? 'text-acc' : entry.status === 'ok' ? 'text-faint' : 'text-red');

const fewRows = 8;
const feedHeight = fewRows * 18 + 22;
const callOf = (entry: Entry): string | null => (entry.agentId === undefined && !/:(you|model|switch|done|compact|hook)$/.test(entry.id) ? entry.id : null);

const Feed = memo(function Feed({ board, second, only, phone, onCall }: { board: Board; second: number; only: StationId | null; phone: boolean; onCall(call: string): void }) {
  const [all, setAll] = useState(false);
  const rows = foldRows(only === null ? board.entries : board.entries.filter((entry) => entry.station === only));
  const shown = all ? rows : rows.slice(0, fewRows);
  return (
    <div className="flex flex-col items-start" style={phone ? undefined : { minHeight: feedHeight }}>
      {rows.length === 0 && only !== null && <p className="text-faint">{`${nameOf(only)} did nothing in the last steps`}</p>}
      <ol aria-label="Feed" className="flex w-full flex-col">
        {shown.map(({ entry, times, tookMs }) => {
          const took = entry.endedAt === undefined ? elapsed(second * 1000 - entry.startedAt) : tookMs > 0 ? tookText(tookMs) : '';
          const call = callOf(entry);
          const label = `${entry.label}${times > 1 ? `  +${times - 1}` : ''}`;
          const plain = entry.status === 'ok' && entry.mark !== 'switch';
          return (
            <li key={entry.id} className={`grid grid-cols-[1ch_7ch_minmax(0,1fr)_auto] gap-x-2 ${phone ? 'relative min-h-11 items-center' : ''} ${toneOf(entry)}`}>
              <span>{markOf(entry)}</span>
              <span>{nameOf(entry.station)}</span>
              {call === null ? (
                <span className={`truncate ${plain ? 'text-muted' : ''}`} data-hover={entry.label}>
                  {label}
                </span>
              ) : (
                <button type="button" onClick={() => onCall(call)} className={`truncate text-left hover:text-text ${phone ? 'h-11 after:absolute after:inset-0' : ''} ${plain ? 'text-muted' : ''}`} data-hover={entry.label}>
                  {label}
                </button>
              )}
              <span className="tabular-nums">{took}</span>
            </li>
          );
        })}
      </ol>
      {rows.length > fewRows && (
        <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="phone-hit mt-1 text-left text-muted hover:text-text">
          {all ? 'Show fewer' : `Show ${rows.length - fewRows} more`}
        </button>
      )}
    </div>
  );
});

let lastHeight = 460;

function LiveMap({ board, phone, onCall }: { board: Board; phone: boolean; onCall(call: string): void }) {
  const { box, under, over, now } = useMap(board, reducedMotion());
  const [only, toggleOnly] = useOnly(board);
  useLayoutEffect(() => {
    const height = box.current?.offsetHeight ?? 0;
    if (height > 0) lastHeight = height;
  }, [board]);
  return (
    <div ref={box} className="flex flex-col gap-3 font-mono text-xs leading-[18px]">
      <div role="group" aria-label={`Work map. ${describeNow(board)}`} className="@container relative mx-auto w-full max-w-[520px]">
        <MapGround board={board} />
        <canvas ref={under} aria-hidden="true" className="absolute inset-0 h-full w-full" />
        <MapSigns board={board} now={now} only={only} />
        <MapLabels board={board} now={now} only={only} onOnly={toggleOnly} />
        <canvas ref={over} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />
      </div>
      <p className="truncate text-text" data-hover={describeNow(board)}>
        {describeNow(board)}
      </p>
      <Feed board={board} second={Math.ceil(now / 1000)} only={only} phone={phone} onCall={onCall} />
    </div>
  );
}

export default defineUi(shared, (api) => {
  function LotMap({ sessionId }: ModuleProps) {
    const board = api.useData('board', sessionId);
    const phone = api.usePhone();
    if (sessionId === null) return <p data-none>no Session</p>;
    if (board === undefined) {
      return (
        <div style={{ minHeight: lastHeight }}>
          <api.Wait text="Reading the map…" />
        </div>
      );
    }
    if (board === null) return <p data-none>none yet</p>;
    return <LiveMap key={sessionId} board={board} phone={phone} onCall={(toolUseId) => api.openSession(sessionId, { at: { kind: 'tool', toolUseId } })} />;
  }

  return { railParts: [{ id: 'map', title: 'Map', component: LotMap }] };
});
