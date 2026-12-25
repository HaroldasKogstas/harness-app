import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { RegionProps } from '../Page.tsx';
import type { LogRow } from '../Graph.tsx';
import { keepLast } from '../kept.ts';
import { keepScroll, keptScroll } from './stack.ts';

const pageSize = 200;
const askAgainMs = 500;
const storesKept = 6;
const gapMost = 10;

type Store = { snapshot: string; pages: Map<number, { rows: LogRow[]; count: number }>; loading: Set<string>; loose: Map<number, LogRow> };

const stores = new Map<string, Store>();

const fresh = (snapshot: string): Store => ({ snapshot, pages: new Map(), loading: new Set(), loose: new Map() });

function keepStore(repo: string, store: Store): void {
  stores.delete(repo);
  stores.set(repo, store);
  if (stores.size > storesKept) stores.delete(stores.keys().next().value ?? '');
}

const rowIn = (store: Store, index: number): LogRow | undefined => store.pages.get(Math.floor(index / pageSize))?.rows[index % pageSize] ?? store.loose.get(index);

export function rowOfSha(repo: string, sha: string): LogRow | undefined {
  const store = stores.get(repo);
  if (store === undefined) return undefined;
  for (const { rows } of store.pages.values()) {
    const row = rows.find((item) => item.sha === sha);
    if (row !== undefined) return row;
  }
  return [...store.loose.values()].find((item) => item.sha === sha);
}

export function runsOf(indexes: readonly number[]): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  for (const index of [...indexes].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last !== undefined && index - last[1] <= gapMost && index - last[0] < pageSize) last[1] = Math.max(last[1], index);
    else runs.push([index, index]);
  }
  return runs;
}

export function useLog({ api, page }: RegionProps, area: RefObject<HTMLElement | null>, scrollKey: string, rowHeight: number) {
  const repo = page.repo ?? '';
  const log = keepLast('log', page.repo, api.useData('log', page.repo));
  const store = useRef<Store>(stores.get(repo) ?? fresh(''));
  const shown = useRef<[number, number]>([0, 20]);
  const jump = useRef<number | null>(null);
  const [round, setRound] = useState(0);
  const redraw = (): void => setRound((count) => count + 1);
  const count = log?.count ?? 0;
  const snapshot = log?.snapshot ?? null;

  const ask = async (target: Store, from: number, size: number, place: (rows: LogRow[]) => void): Promise<void> => {
    const id = `${from}+${size}`;
    if (target.loading.has(id)) return;
    target.loading.add(id);
    const answer = await api.call('logRows', { repo, snapshot: target.snapshot, from, count: size }).catch(() => null);
    if (answer !== null && 'rows' in answer) place(answer.rows);
    else await new Promise((resolve) => setTimeout(resolve, askAgainMs));
    target.loading.delete(id);
    if (store.current === target) redraw();
  };
  const readPage = (target: Store, number: number): Promise<void> => {
    const asked = count;
    return ask(target, number * pageSize, pageSize, (rows) => target.pages.set(number, { rows, count: asked }));
  };
  const pagesOf = (first: number, last: number): number[] => {
    const numbers: number[] = [];
    for (let number = Math.max(0, Math.floor(first / pageSize)); number <= Math.floor(Math.min(count - 1, last) / pageSize); number++) numbers.push(number);
    return numbers;
  };
  const find = (sha: string): Promise<number | null> => api.call('logFind', { repo, sha }).then(({ row }) => row, () => null);

  useEffect(() => {
    if (snapshot === null || store.current.snapshot === snapshot) return;
    const old = store.current;
    let live = true;
    void (async () => {
      const next = fresh(snapshot);
      const top = keptScroll(scrollKey) ?? 0;
      const first = Math.floor(top / rowHeight);
      const anchor = old.snapshot === '' || first === 0 ? null : (rowIn(old, first)?.sha ?? null);
      const at = anchor === null ? first : ((await find(anchor)) ?? first);
      await Promise.all(pagesOf(at, at + shown.current[1] - shown.current[0]).map((number) => readPage(next, number)));
      if (!live) return;
      store.current = next;
      keepStore(repo, next);
      if (anchor !== null) jump.current = at * rowHeight + (top % rowHeight);
      redraw();
    })();
    return () => {
      live = false;
    };
  }, [snapshot]);

  useLayoutEffect(() => {
    if (jump.current === null) return;
    keepScroll(scrollKey, jump.current);
    if (area.current !== null) area.current.scrollTop = jump.current;
    jump.current = null;
  }, [round]);

  const want = (first: number, last: number): void => {
    shown.current = [first, last];
    const now = store.current;
    if (now.snapshot !== snapshot || snapshot === null || count === 0) return;
    for (const number of pagesOf(first, last)) {
      const got = now.pages.get(number);
      const full = Math.min(pageSize, count - number * pageSize);
      if (got === undefined || (got.rows.length < full && got.count < count)) void readPage(now, number);
    }
  };
  const wantRows = (indexes: readonly number[]): void => {
    const now = store.current;
    if (now.snapshot !== snapshot || snapshot === null) return;
    for (const [from, to] of runsOf(indexes.filter((index) => rowIn(now, index) === undefined))) void ask(now, from, to - from + 1, (rows) => rows.forEach((row, at) => now.loose.set(from + at, row)));
  };
  return { log, count, snapshot, ready: store.current.snapshot !== '', current: store.current.snapshot === snapshot, round, rowAt: (index: number): LogRow | undefined => rowIn(store.current, index), want, wantRows, find };
}
