import { useEffect, useState } from 'react';
import { defineUi, type ModuleProps } from '@harness/extension-api';
import { describeNow, foldRows, formatMs, MapView, moving, nameOf } from './map.tsx';
import { shared, type Board, type Entry } from './shared.ts';

const reducedMotion = (): boolean => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

function useClock(board: Board | null | undefined, reduced: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (board == null) return;
    let frame = 0;
    const tick = (): void => {
      const time = Date.now();
      setNow(time);
      frame = document.visibilityState === 'visible' && moving(board, time, reduced) ? requestAnimationFrame(tick) : 0;
    };
    const wake = (): void => {
      if (frame === 0 && document.visibilityState === 'visible') tick();
    };
    tick();
    document.addEventListener('visibilitychange', wake);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [board, reduced]);
  return now;
}

const markOf = (entry: Entry): string => (entry.mark === 'switch' ? '◆' : entry.status === 'run' ? '●' : entry.status === 'ok' ? '·' : '✕');
const toneOf = (entry: Entry): string => (entry.mark === 'switch' ? 'text-acc2' : entry.status === 'run' ? 'text-acc' : entry.status === 'ok' ? 'text-faint' : 'text-red');

function Feed({ board }: { board: Board }) {
  const rows = foldRows(board.entries);
  if (rows.length === 0) return <p className="text-faint">Nothing yet.</p>;
  return (
    <ol aria-label="Feed" className="flex flex-col">
      {rows.map(({ entry, times, tookMs }) => {
        const took = entry.endedAt === undefined ? 'running' : tookMs > 0 ? formatMs(tookMs) : '';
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
}

export default defineUi(shared, (api) => {
  function LotMap({ sessionId }: ModuleProps) {
    const board = api.useData('board', sessionId);
    const reduced = reducedMotion();
    const now = useClock(board, reduced);
    if (sessionId === null) return <p className="text-[12.5px] text-faint">Open a Session to see its map</p>;
    if (board === undefined) return <api.Wait text="Reading the map…" />;
    if (board === null) return <p className="text-[12.5px] text-faint">This Session has no transcript yet</p>;
    return (
      <div className="flex flex-col gap-3 font-mono text-[11px] leading-[18px]">
        <MapView board={board} now={now} reduced={reduced} />
        <p className="truncate text-text">{describeNow(board)}</p>
        <Feed board={board} />
      </div>
    );
  }

  return { railParts: [{ id: 'map', title: 'Map', component: LotMap }] };
});
