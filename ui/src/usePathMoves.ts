import { useEffect, useRef, useState } from 'react';
import type { Draft, FilePart } from '@harness/protocol/draft';
import { pathSpansOf } from '@harness/protocol/file-refs';
import type { NewSessionState } from '@harness/protocol/launch';
import { noMoves, type PathMoves, type PathStay } from '@harness/protocol/network-paths';
import { movedDraft, wholeText } from './pathMoves.ts';

export type PathLink = {
  device: string | null;
  name: string;
  here: string;
  place?: Pick<NewSessionState, 'folder' | 'away'>;
  switched?(text: string, from: PathLink): Promise<PathMoves>;
  pasted?(text: string): Promise<PathMoves>;
  attach?(file: string): Promise<FilePart | null>;
};

type Box = { read(): Draft | null; show(next: Draft): void; send(now: boolean): void };

export type Stay = PathStay & { own: boolean };

export function usePathMoves(paths: PathLink | undefined, box: Box): { device: string | null; stays: readonly Stay[]; out: boolean; holds(now: boolean): boolean; pasted(text: string, at: number): void } {
  const [stays, setStays] = useState<readonly Stay[]>([]);
  const [out, setOut] = useState(0);
  const work = useRef<{ out: number; last: Promise<void>; send: boolean | null }>({ out: 0, last: Promise.resolve(), send: null });
  const latest = useRef(box);
  latest.current = box;
  const before = useRef(paths);
  const target = paths?.device ?? null;
  const [device, setDevice] = useState(target);

  function move(ask: () => Promise<PathMoves>, own: boolean, to?: string | null): void {
    const queue = work.current;
    setOut(++queue.out);
    queue.last = queue.last
      .then(ask)
      .catch(() => noMoves)
      .then((found) => {
        if (to !== undefined) setDevice(to);
        const draft = latest.current.read();
        if (draft === null) return;
        const next = movedDraft(draft, found.moves);
        if (next !== draft) latest.current.show(next);
        setStays((old) => [...(to === undefined ? old : []), ...found.stays.map((stay) => ({ ...stay, own }))]);
      })
      .finally(() => {
        setOut(--queue.out);
        const send = queue.send;
        if (queue.out > 0 || send === null) return;
        queue.send = null;
        latest.current.send(send);
      });
  }

  useEffect(() => {
    const from = before.current;
    before.current = paths;
    if (paths?.switched === undefined || from === undefined || from.device === paths.device) {
      if (work.current.out === 0) setDevice(target);
      return;
    }
    const { switched } = paths;
    setStays([]);
    move(
      () => {
        const text = wholeText(latest.current.read() ?? { parts: [] });
        return pathSpansOf(text).length === 0 ? Promise.resolve(noMoves) : switched(text, from);
      },
      from.device === null,
      paths.device,
    );
  }, [paths]);

  return {
    device,
    stays,
    out: out > 0,
    holds(now) {
      if (work.current.out === 0) return false;
      work.current.send = now;
      return true;
    },
    pasted(text, at) {
      const ask = paths?.pasted;
      if (ask === undefined || pathSpansOf(text).length === 0) return;
      move(() => ask(text).then(({ moves, stays: kept }) => ({ moves: moves.map((item) => ({ ...item, index: item.index + at })), stays: kept })), true);
    },
  };
}
