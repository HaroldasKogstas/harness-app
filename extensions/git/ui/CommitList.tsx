import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import type { MenuEntry, ResizeLimits, z } from '@harness/extension-api';
import type { Refs, RepoView, Tracker } from '../shared.ts';
import type { RegionProps } from './Page.tsx';
import { registerCommand } from './commands.ts';
import { keepLast } from './kept.ts';
import { Graph, graphColumns, lane, laneBg, laneText, laneWidth, nodeX, type LogRow } from './Graph.tsx';
import { chipGap, chipWidth, fitChips, hasFound, moreWidth, RefChip, refChips, stashChip, textWidth, withPlaces, type ChipLabel } from './refLabels.tsx';
import { SearchBar, setSearchCommit, useSearchFound } from './SearchBar.tsx';
import { commitMenu } from './commit-menu.ts';
import { defaultView, rowMenu, type MenuContext } from './sidebar/menus.ts';
import type { Row as SidebarRow } from './sidebar/rows.ts';
import { checkoutRef } from './branch/actions.tsx';
import { dropStashes, renameStash, stashMenu } from './stash/actions.tsx';
import { worktreeMenu } from './worktree/actions.tsx';
import { commitDrag } from './rebase/actions.tsx';
import { dropLook } from './drop-mark.ts';
import { AvatarPicture } from './github/Picture.tsx';

type Label = LogRow['refs'][number];
type Hover = { sha: string; x: number; y: number; rows: LogRow[] | null };
type BisectMark = 'good' | 'bad' | 'skipped';
type Page = { rows: LogRow[]; count: number };
type Store = { snapshot: string; pages: Map<number, Page>; loading: Set<number> };
type ViewPatch = Partial<z.infer<typeof RepoView>>;
type ColumnName = 'author' | 'sha' | 'date';

const pageSize = 200;
const askAgainMs = 500;
const rowHeights = { 'top-bottom': 24, 'side-by-side': 44 } as const;
const overscan = 30;
const subjectLeast = 560;
const subjectReserve = 48;
const columnOrder: readonly ColumnName[] = ['author', 'sha', 'date'];
const columnLimits: Record<ColumnName, ResizeLimits> = {
  author: { min: 80, max: 480, initial: 170 },
  sha: { min: 56, max: 200, initial: 72 },
  date: { min: 90, max: 260, initial: 144 },
};
const columnKey = (name: ColumnName): string => `commits.${name}`;
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (value: number): string => String(value).padStart(2, '0');

export function commitDate(time: number): string {
  const date = new Date(time);
  return `${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

export function initials(name: string): string {
  const words = name.trim().split(/[\s._-]+/).filter((word) => word !== '');
  const letters = words.length > 1 ? `${words[0]?.[0] ?? ''}${words.at(-1)?.[0] ?? ''}` : (words[0]?.slice(0, 1) ?? '?');
  return letters.toUpperCase();
}

export function nameColor(name: string): number {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return hash % laneBg.length;
}

export const laneBorder = ['border-lane-1', 'border-lane-2', 'border-lane-3', 'border-lane-4', 'border-lane-5', 'border-lane-6', 'border-lane-7', 'border-lane-8'] as const;

export function authorMarks(authors: Readonly<Record<string, number>>, author: string, color: number | null | 'next'): Record<string, number> {
  const next = { ...authors };
  delete next[author];
  if (color === 'next') {
    const used = new Set(Object.values(next));
    const free = laneBg.findIndex((_, index) => !used.has(index));
    next[author] = free === -1 ? nameColor(author) : free;
  } else if (color !== null) next[author] = color;
  return next;
}

export function shownColumns(room: number, widths: Readonly<Record<ColumnName, number>>): ColumnName[] {
  const shown: ColumnName[] = [];
  let left = room;
  for (const name of columnOrder) {
    left -= widths[name];
    if (left < subjectLeast) break;
    shown.push(name);
  }
  return shown;
}

export type SubjectPart = { text: string; kind: 'prefix' | 'text' | 'link'; url?: string };

const prefixPattern = /^[a-z][a-z0-9-]*(?:\([^)]*\))?!?:(?=\s)/;

export function subjectParts(subject: string, trackers: ReadonlyArray<z.infer<typeof Tracker>>): SubjectPart[] {
  const parts: SubjectPart[] = [];
  const prefix = prefixPattern.exec(subject)?.[0];
  if (prefix !== undefined) parts.push({ text: prefix, kind: 'prefix' });
  const rest = prefix === undefined ? subject : subject.slice(prefix.length);
  const rules = trackers.flatMap((tracker) => {
    try {
      return [{ pattern: new RegExp(tracker.pattern, 'g'), url: tracker.url }];
    } catch {
      return [];
    }
  });
  let at = 0;
  while (at < rest.length) {
    let best: { found: RegExpExecArray; url: string } | null = null;
    for (const rule of rules) {
      rule.pattern.lastIndex = at;
      const found = rule.pattern.exec(rest);
      if (found !== null && found[0] !== '' && (best === null || found.index < best.found.index)) best = { found, url: rule.url };
    }
    if (best === null) break;
    const { found, url } = best;
    if (found.index > at) parts.push({ text: rest.slice(at, found.index), kind: 'text' });
    parts.push({ text: found[0], kind: 'link', url: url.replace(/\$(\d)/g, (_, group: string) => found[Number(group)] ?? '') });
    at = found.index + found[0].length;
  }
  if (at < rest.length) parts.push({ text: rest.slice(at), kind: 'text' });
  return parts;
}

export const patternName = (pattern: string): string => pattern.replace(/^refs\/(?:heads|remotes|tags)\//, '').replace(/\/\*$/, '/');

export function isFolded(collapsed: readonly string[], sha: string): boolean {
  return collapsed.includes(sha) || (collapsed.includes('*') && !collapsed.includes(`!${sha}`));
}

export function foldList(collapsed: readonly string[], sha: string, fold: boolean): string[] {
  const all = collapsed.includes('*');
  const rest = collapsed.filter((entry) => entry !== sha && entry !== `!${sha}`);
  if (fold) return all ? rest : [...rest, sha];
  return all ? [...rest, `!${sha}`] : rest;
}

const isMerge = (row: LogRow | undefined): row is LogRow => row !== undefined && row.kind === 'commit' && row.parents.length > 1;

function labelRow(label: Label, row: LogRow, refs: z.infer<typeof Refs> | null | undefined): SidebarRow {
  if (label.kind === 'tag') {
    const ref = `refs/tags/${label.name}`;
    const tag = refs?.tags.find((item) => item.name === label.name) ?? { name: label.name, sha: row.sha, annotated: false, time: row.time, subject: null };
    return { type: 'tag', key: ref, depth: 0, tag, ref };
  }
  const remote = label.kind === 'remote';
  const ref = `${remote ? 'refs/remotes/' : 'refs/heads/'}${label.name}`;
  const branch = remote ? null : (refs?.branches.find((item) => item.name === label.name) ?? null);
  return { type: 'branch', key: ref, depth: 0, name: label.name.split('/').pop() ?? label.name, label: label.name, ref, sha: row.sha, time: row.time, branch };
}

const chip = 'inline-flex h-[18px] flex-none items-center rounded-[3px] border px-1.5 font-mono text-xs leading-none';
const bisectChips: Record<BisectMark, string> = { good: 'border-green text-green', bad: 'border-red text-red', skipped: 'border-line2 text-faint' };

const focusRequests = new Map<string, string>();

type AskedMenu = { row: LogRow; label: ChipLabel | null; shas: string[]; at: { x: number; y: number } };

type TabMemory = { commit: string; commits: string[]; top: number; filter: string };
const memoryKey = 'git-commit-places';
const tabMemory = new Map(placesBefore());

function placesBefore(): Array<[string, TabMemory]> {
  try {
    return JSON.parse(sessionStorage.getItem(memoryKey) ?? '[]') as Array<[string, TabMemory]>;
  } catch {
    return [];
  }
}

function savePlaces(): void {
  try {
    sessionStorage.setItem(memoryKey, JSON.stringify([...tabMemory]));
  } catch {
    return;
  }
}

const storesKept = 8;
const storeMemory = new Map<string, Store>();

function rememberStore(repo: string, store: Store): void {
  storeMemory.delete(repo);
  storeMemory.set(repo, store);
  if (storeMemory.size > storesKept) storeMemory.delete(storeMemory.keys().next().value ?? '');
}

export const forgetSelection = (repo: string): void => void tabMemory.delete(repo);

const headRequestMs = 5000;
const headRequests = new Map<string, number>();
const requestListeners = new Set<() => void>();

export function followHead(repo: string): void {
  headRequests.set(repo, Date.now() + headRequestMs);
  tabMemory.delete(repo);
  for (const listener of requestListeners) listener();
}

export function rememberedSelection(repo: string): { commit: string | null; commits: string[] } {
  const memory = tabMemory.get(repo);
  return { commit: memory?.commit ?? null, commits: memory?.commits ?? [] };
}

export function showCommit(region: RegionProps, sha: string): void {
  if (region.page.repo !== null) {
    focusRequests.set(region.page.repo, sha);
    headRequests.delete(region.page.repo);
  }
  region.setPage({ view: 'commits', commit: sha, commits: [] });
  for (const listener of requestListeners) listener();
}

function Labels({ row, compact, refs, here, room, found, onMenu, onOpen }: { row: LogRow; compact: boolean; refs: z.infer<typeof Refs> | null | undefined; here: string | null; room: number; found: string | null; onMenu(label: ChipLabel, event: MouseEvent): void; onOpen(label: ChipLabel): void }) {
  const stash = row.kind === 'stash' ? stashChip(row.sha, refs) : null;
  const chips = [...(stash === null ? [] : [stash]), ...withPlaces(refChips(row.refs, refs, compact), row.sha, refs, here)];
  if (chips.length === 0) return null;
  const named = chips.findIndex((chip) => chip.text !== '');
  const count = fitChips(
    chips.map((chip) => chipWidth(chip, textWidth)),
    room,
    moreWidth,
    named + 1,
  );
  const rest = chips.slice(count);
  return (
    <span style={{ maxWidth: Math.max(0, room), gap: chipGap }} className="flex min-w-0 flex-none items-center overflow-hidden">
      {chips.slice(0, count).map((chip, index) => (
        <RefChip key={`${chip.label.kind}:${chip.label.name}:${chip.text === ''}`} chip={chip} color={row.color} shrink={index === named} found={found} onMenu={(event) => onMenu(chip.label, event)} onOpen={() => onOpen(chip.label)} />
      ))}
      {rest.length > 0 && (
        <span data-testid="ref-more" title={rest.map((chip) => chip.label.name).join('\n')} className={`inline-flex h-[18px] flex-none items-center rounded-[3px] border border-line2 px-1 text-sm leading-none font-normal ${rest.some((chip) => hasFound(chip, found)) ? 'text-acc2' : 'text-muted'}`}>
          +{rest.length}
        </span>
      )}
    </span>
  );
}

export function Avatar({ name }: { name: string }) {
  return <span className={`flex size-4 flex-none items-center justify-center rounded-[3px] text-2xs leading-none font-bold text-on-grad ${lane(laneBg, nameColor(name))}`}>{initials(name)}</span>;
}

function useLatest<T>(value: T): { current: T } {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

export function LogAhead({ api, page }: RegionProps) {
  const repo = page.repo;
  const status = api.useData('status', repo);
  const log = keepLast('log', repo, api.useData('log', status == null ? null : repo));
  const snapshot = log?.done === true ? log.snapshot : null;
  const count = log?.count ?? 0;
  useEffect(() => {
    if (repo === null || snapshot === null || storeMemory.get(repo)?.snapshot === snapshot) return;
    const at = Math.floor((tabMemory.get(repo)?.top ?? 0) / rowHeights['top-bottom'] / pageSize);
    const numbers = [...new Set([0, at])];
    void Promise.all(numbers.map((number) => api.call('logRows', { repo, snapshot, from: number * pageSize, count: pageSize }))).then(
      (answers) => {
        const pages = new Map(answers.flatMap((answer, index) => ('rows' in answer ? [[numbers[index] ?? 0, { rows: answer.rows, count }] as const] : [])));
        if (pages.has(0)) rememberStore(repo, { snapshot, pages, loading: new Set() });
      },
      () => {},
    );
  }, [repo, snapshot]);
  return null;
}

export function CommitList(region: RegionProps) {
  const { api, page, setPage } = region;
  const repo = page.repo;
  const log = keepLast('log', repo, api.useData('log', repo));
  const view = keepLast('view', repo, api.useData('view', repo));
  const layoutData = api.useData('layout');
  const side = api.useSetting('layout') === 'side-by-side';
  const compact = api.useSetting('compactBranchLabels');
  const rowHeight = rowHeights[side ? 'side-by-side' : 'top-bottom'];
  const scroller = useRef<HTMLDivElement | null>(null);
  const [listElement, setListElement] = useState<HTMLDivElement | null>(null);
  const listRef = useCallback((element: HTMLDivElement | null) => {
    scroller.current = element;
    setListElement(element);
  }, []);
  const store = useRef<Store>((repo === null ? undefined : storeMemory.get(repo)) ?? { snapshot: '', pages: new Map(), loading: new Set() });
  const [, setTick] = useState(0);
  const redraw = (): void => setTick((tick) => tick + 1);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(600);
  const [listWidth, setListWidth] = useState(0);
  const [selected, setSelected] = useState<string[]>(page.commits.length > 0 ? page.commits : page.commit === null ? [] : [page.commit]);
  const marks = api.useData('marks', repo);
  const bisect = api.useData('bisectState', repo);
  const refsData = keepLast('refs', repo, api.useData('refs', repo));
  const repoData = keepLast('repo', repo, api.useData('repo', repo));
  const [hover, setHover] = useState<Hover | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [hits, setHits] = useState<ReadonlySet<string>>(new Set());
  const found = useSearchFound();
  const [drag, setDrag] = useState<Partial<Record<ColumnName, number | null>>>({});
  const anchor = useRef<number | null>(null);
  const cursor = useRef<number | null>(null);
  const placed = useRef(false);
  const retries = useRef(0);
  const [placeRound, setPlaceRound] = useState(0);
  const [requestRound, setRequestRound] = useState(0);
  useEffect(() => {
    const listener = (): void => setRequestRound((round) => round + 1);
    requestListeners.add(listener);
    return () => void requestListeners.delete(listener);
  }, []);
  const count = log?.count ?? 0;
  const snapshot = log?.snapshot ?? null;

  const order = api.useSetting('commitOrder');
  const logView = view?.log ?? { order, activeBranch: false, remotes: true, tags: true, stashes: true, reflog: false, collapsed: [] };
  const solo = view?.solo ?? [];
  const hidden = view?.hidden ?? [];
  const width = (name: ColumnName): number => drag[name] ?? layoutData?.columns[columnKey(name)] ?? columnLimits[name].initial;

  const filterKey = JSON.stringify([logView, solo, hidden]);

  const rowAt = (index: number, from: Store = store.current): LogRow | undefined => from.pages.get(Math.floor(index / pageSize))?.rows[index % pageSize];

  const fetchPage = async (target: Store, number: number): Promise<void> => {
    if (repo === null) return;
    if (target.loading.has(number)) return;
    target.loading.add(number);
    const asked = count;
    const answer = await api.call('logRows', { repo, snapshot: target.snapshot, from: number * pageSize, count: pageSize }).catch(() => null);
    if (answer === null) await new Promise((resolve) => setTimeout(resolve, askAgainMs));
    else if ('rows' in answer) target.pages.set(number, { rows: answer.rows, count: asked });
    else await new Promise((resolve) => setTimeout(resolve, askAgainMs));
    target.loading.delete(number);
    if (store.current === target) redraw();
  };

  const pagesAround = (first: number, last: number): number[] => {
    const numbers: number[] = [];
    for (let number = Math.max(0, Math.floor((first - overscan) / pageSize)); number <= Math.floor(Math.min(count - 1, last + overscan) / pageSize); number++) numbers.push(number);
    return numbers;
  };

  const firstShown = Math.floor(scrollTop / rowHeight);
  const lastShown = Math.min(count - 1, Math.ceil((scrollTop + height) / rowHeight));

  useLayoutEffect(() => {
    const element = listElement;
    if (element === null) return;
    const measure = (): void => {
      setHeight(element.clientHeight);
      setListWidth(element.clientWidth);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    const memory = repo === null ? undefined : tabMemory.get(repo);
    if (!placed.current && memory !== undefined && memory.commit === page.commit && element.scrollTop !== memory.top) {
      element.scrollTop = memory.top;
      setScrollTop(element.scrollTop);
    }
    const region = element.closest<HTMLElement>('[data-git-region]');
    const forward = (event: FocusEvent): void => {
      if (event.target === region) element.focus({ preventScroll: true });
    };
    region?.addEventListener('focus', forward);
    if (region !== null && document.activeElement === region) element.focus({ preventScroll: true });
    return () => {
      observer.disconnect();
      region?.removeEventListener('focus', forward);
    };
  }, [listElement]);

  useEffect(() => {
    if (snapshot === null || store.current.snapshot === snapshot) return;
    const old = store.current;
    let live = true;
    void (async () => {
      const fresh: Store = { snapshot, pages: new Map(), loading: new Set() };
      const element = scroller.current;
      const atTop = element === null || element.scrollTop < rowHeight;
      const offset = atTop ? 0 : element.scrollTop % rowHeight;
      let top = atTop ? 0 : firstShown;
      const anchorSha = old.snapshot === '' || atTop ? null : (rowAt(firstShown, old)?.sha ?? null);
      if (anchorSha !== null && repo !== null) {
        const found = await api.call('logFind', { repo, sha: anchorSha }).catch(() => ({ row: null }));
        if (found.row !== null) top = found.row;
      }
      await Promise.all(pagesAround(top, top + Math.ceil(height / rowHeight)).map((number) => fetchPage(fresh, number)));
      if (!live) return;
      store.current = fresh;
      if (repo !== null) rememberStore(repo, fresh);
      cursor.current = null;
      anchor.current = null;
      if (element !== null && old.snapshot !== '') {
        element.scrollTop = top * rowHeight + offset;
        setScrollTop(element.scrollTop);
      }
      redraw();
    })();
    return () => {
      live = false;
    };
  }, [snapshot]);

  useEffect(() => {
    const current = store.current;
    if (current.snapshot !== snapshot || snapshot === null || count === 0) return;
    for (const number of pagesAround(firstShown, lastShown)) {
      const got = current.pages.get(number);
      const full = Math.min(pageSize, count - number * pageSize);
      if (got === undefined || (got.rows.length < full && got.count < count)) void fetchPage(current, number);
    }
  });

  const oldestFirst = (shas: string[]): string[] => {
    const wanted = new Set(shas);
    const places = new Map<string, number>();
    for (const [number, part] of store.current.pages) part.rows.forEach((row, at) => wanted.has(row.sha) && places.set(row.sha, number * pageSize + at));
    return [...shas].sort((a, b) => (places.get(b) ?? -1) - (places.get(a) ?? -1));
  };

  const select = (shas: string[], index: number | null, focus: string | null): void => {
    setSelected(shas);
    cursor.current = index;
    if (focus === null) return;
    const commits = shas.length > 1 ? oldestFirst(shas) : [];
    if (repo !== null) tabMemory.set(repo, { commit: focus, commits, top: scroller.current?.scrollTop ?? 0, filter: filterKey });
    setPage({ commit: focus, commits });
  };

  const reveal = (index: number, center: boolean): void => {
    const element = scroller.current;
    if (element === null) return;
    const top = index * rowHeight;
    if (center) element.scrollTop = Math.max(0, top - (element.clientHeight - rowHeight) / 2);
    else if (top < element.scrollTop) element.scrollTop = top;
    else if (top + rowHeight > element.scrollTop + element.clientHeight) element.scrollTop = top + rowHeight - element.clientHeight;
    setScrollTop(element.scrollTop);
  };

  const rowsBetween = async (from: number, to: number): Promise<LogRow[]> => {
    const [low, high] = from < to ? [from, to] : [to, from];
    const current = store.current;
    const missing: number[] = [];
    for (let number = Math.floor(low / pageSize); number <= Math.floor(high / pageSize); number++) if (!current.pages.has(number)) missing.push(number);
    await Promise.all(missing.map((number) => fetchPage(current, number)));
    const rows: LogRow[] = [];
    for (let index = low; index <= high; index++) {
      const row = rowAt(index, current);
      if (row !== undefined) rows.push(row);
    }
    return rows;
  };

  const pick = async (index: number, mode: 'one' | 'range' | 'toggle'): Promise<void> => {
    const row = rowAt(index);
    if (row === undefined) return;
    if (mode === 'toggle') {
      const next = selected.includes(row.sha) ? selected.filter((sha) => sha !== row.sha) : [...selected, row.sha];
      anchor.current = index;
      if (next.length === 0) return;
      return select(next, index, next.includes(row.sha) ? row.sha : (next.at(-1) ?? null));
    }
    const from = anchor.current ?? cursorIndex();
    if (mode === 'range' && from !== null) {
      const rows = await rowsBetween(from, index);
      return select(
        rows.map((item) => item.sha),
        index,
        row.sha,
      );
    }
    anchor.current = index;
    select([row.sha], index, row.sha);
  };

  const goTo = async (index: number, center = true): Promise<boolean> => {
    if (index < 0 || index >= count) return false;
    if (rowAt(index) === undefined) await rowsBetween(index, index);
    if (rowAt(index) === undefined) return false;
    reveal(index, center);
    await pick(index, 'one');
    return true;
  };

  const cursorIndex = (): number | null => {
    if (cursor.current !== null && rowAt(cursor.current)?.sha === page.commit) return cursor.current;
    for (const [number, part] of store.current.pages) {
      const at = part.rows.findIndex((row) => row.sha === page.commit);
      if (at !== -1) return number * pageSize + at;
    }
    return null;
  };

  useEffect(() => {
    if (repo === null || snapshot === null || store.current.snapshot !== snapshot) return;
    const wanted = focusRequests.get(repo);
    focusRequests.delete(repo);
    const memory = tabMemory.get(repo);
    if (!placed.current && wanted === undefined && memory !== undefined && memory.commit === page.commit) {
      placed.current = true;
      const element = scroller.current;
      if (element !== null) {
        element.scrollTop = memory.top;
        setScrollTop(element.scrollTop);
      }
      void api.call('logFind', { repo, sha: memory.commit }).then(({ row }) => {
        if (row === null) {
          if (memory.filter === filterKey && log?.done === true && log.headRow !== null) void goTo(log.headRow);
          return;
        }
        cursor.current = row;
        anchor.current = row;
      });
      return;
    }
    const target = wanted ?? (placed.current ? page.commit : null);
    if (target !== null) {
      if (wanted === undefined && placed.current && selected.includes(target)) return;
      placed.current = true;
      void api.call('logFind', { repo, sha: target }).then(({ row, merge }) => {
        if (row === null) {
          if (wanted !== undefined && merge != null) openMerge(merge, target);
          return;
        }
        if (!selected.includes(target) || wanted !== undefined) setSelected(wanted === undefined && page.commits.length > 1 ? page.commits : [target]);
        cursor.current = row;
        anchor.current = row;
        void rowsBetween(row, row).then(() => reveal(row, true));
      });
      return;
    }
    if (!placed.current && log?.headRow != null) {
      placed.current = true;
      headRequests.set(repo, Date.now() + headRequestMs);
      void goTo(log.headRow).then((done) => {
        if (done || retries.current >= 5) return;
        retries.current++;
        placed.current = false;
        setPlaceRound((round) => round + 1);
      });
    }
  }, [repo, snapshot, page.commit, store.current.snapshot, log?.headRow, placeRound, requestRound]);

  useEffect(() => {
    const memory = repo === null ? undefined : tabMemory.get(repo);
    if (memory !== undefined && placed.current) memory.top = scrollTop;
  }, [repo, scrollTop]);

  useEffect(() => {
    window.addEventListener('pagehide', savePlaces);
    return () => window.removeEventListener('pagehide', savePlaces);
  }, []);

  const listed = useRef<{ sha: string; filter: string } | null>(null);
  useEffect(() => {
    const sha = page.commit;
    if (repo === null || snapshot === null || store.current.snapshot !== snapshot || log?.done !== true || sha === null || page.commits.length > 1 || !placed.current) return;
    if (cursorIndex() !== null) {
      listed.current = { sha, filter: filterKey };
      return;
    }
    const was = listed.current;
    if (was?.sha !== sha || was.filter !== filterKey) return;
    let live = true;
    void api.call('logFind', { repo, sha }).then(
      ({ row }) => {
        if (live && row === null && log.headRow !== null) void goTo(log.headRow);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [repo, snapshot, store.current.snapshot, log?.done, page.commit, filterKey]);

  const headNow = repoData?.head.sha ?? null;
  useEffect(() => {
    const until = repo === null ? undefined : headRequests.get(repo);
    if (repo === null || until === undefined) return;
    if (Date.now() > until) return void headRequests.delete(repo);
    if (snapshot === null || store.current.snapshot !== snapshot || log?.headRow == null) return;
    const at = log.headRow;
    void rowsBetween(at, at).then(([row]) => {
      if (headRequests.has(repo) && row?.sha === headNow && page.commit !== headNow) void goTo(at);
    });
  }, [repo, requestRound, headNow, snapshot, store.current.snapshot, log?.headRow]);
  const headKey = repoData == null ? null : (repoData.head.branch ?? `detached ${headNow ?? ''}`);
  const seenHead = useRef<string | null>(null);
  useEffect(() => {
    if (repo === null || headKey === null || headNow === null) return;
    if (seenHead.current === null || !placed.current) {
      seenHead.current = headKey;
      return;
    }
    if (seenHead.current === headKey || snapshot === null || store.current.snapshot !== snapshot || log?.headRow == null) return;
    const at = log.headRow;
    let live = true;
    void rowsBetween(at, at).then(async ([row]) => {
      if (!live || row?.sha !== headNow) return;
      if (await goTo(at)) seenHead.current = headKey;
    });
    return () => {
      live = false;
    };
  }, [repo, headKey, headNow, snapshot, store.current.snapshot, log?.headRow]);

  useLayoutEffect(() => {
    const at = cursorIndex();
    if (at !== null) reveal(at, true);
  }, [rowHeight]);

  const headAt = log?.headRow == null ? null : (rowAt(log.headRow)?.sha ?? null);
  useEffect(() => setSearchCommit(page.commits.length > 1 ? null : (page.commit ?? headAt)), [page.commit, page.commits, headAt]);

  const goToSha = async (sha: string): Promise<void> => {
    if (repo === null) return;
    headRequests.delete(repo);
    const { row, merge } = await api.call('logFind', { repo, sha }).catch(() => ({ row: null, merge: null }));
    if (row !== null) await goTo(row);
    else if (merge != null) openMerge(merge, sha);
  };

  const setView = (patch: ViewPatch): void => {
    if (repo !== null) void api.call('setView', { repo, patch });
  };

  const fold = (sha: string, on: boolean): void => setView({ log: { ...logView, collapsed: foldList(logView.collapsed, sha, on) } });

  const openMerge = (merge: string, sha: string): void => {
    if (repo === null) return;
    focusRequests.set(repo, sha);
    const now = latest.current.logView;
    setView({ log: { ...now, collapsed: foldList(now.collapsed, merge, false) } });
  };

  const focusedRow = (): LogRow | undefined => {
    const at = cursorIndex();
    return at === null ? undefined : rowAt(at);
  };

  const latest = useLatest({ selected, rowAt, goTo, log, page, count, logView, repo, view, focusedRow, fold, region });

  useEffect(() => {
    const inList = (): boolean => scroller.current?.contains(document.activeElement) === true;
    const inMain = (): boolean => scroller.current?.closest('[data-git-region]')?.contains(document.activeElement) === true;
    const rowOf = (sha: string): LogRow | undefined => {
      for (const part of store.current.pages.values()) {
        const row = part.rows.find((item) => item.sha === sha);
        if (row !== undefined) return row;
      }
      return undefined;
    };
    const info = async (sha: string): Promise<string> => {
      const { repo: current } = latest.current;
      const row = rowOf(sha);
      const details = current === null ? null : await api.call('commitDetails', { repo: current, sha }).catch(() => null);
      const author = details?.author ?? (row === undefined ? null : { name: row.author, email: row.email, time: row.time });
      const message = details === null ? (row?.subject ?? '') : [details.subject, details.body].filter((part) => part.trim() !== '').join('\n\n');
      return [`SHA: ${sha}`, author === null ? null : `Author: ${author.name} <${author.email}>`, author === null ? null : `Date: ${commitDate(author.time)}`, '', message].filter((line) => line !== null).join('\n');
    };
    const foldable = (on: boolean): LogRow | null => {
      const row = latest.current.focusedRow();
      return isMerge(row) && isFolded(latest.current.logView.collapsed, row.sha) !== on ? row : null;
    };
    const stashesPicked = (): string[] => latest.current.selected.filter((sha) => rowOf(sha)?.kind === 'stash');
    const offs = [
      registerCommand('collapse', { when: () => inList() && foldable(true) !== null, run: () => latest.current.fold(foldable(true)?.sha ?? '', true) }),
      registerCommand('expand', { when: () => inList() && foldable(false) !== null, run: () => latest.current.fold(foldable(false)?.sha ?? '', false) }),
      registerCommand('rename', { when: () => inList() && stashesPicked().length === 1, run: () => renameStash(latest.current.region, stashesPicked()[0] ?? '') }),
      registerCommand('delete', { when: () => inList() && stashesPicked().length > 0, run: () => dropStashes(latest.current.region, stashesPicked()) }),
      registerCommand('copy', { when: () => inList() && latest.current.selected.length > 0, run: () => api.copy(latest.current.selected.join('\n')) }),
      registerCommand('copy-info', {
        when: () => inList() && latest.current.selected.length > 0,
        run: async () => api.copy((await Promise.all(latest.current.selected.map(info))).join('\n\n')),
      }),
      registerCommand('all-commits', {
        when: () => latest.current.log?.headRow != null,
        run: () => {
          const head = latest.current.log?.headRow;
          if (head != null) void latest.current.goTo(head);
          scroller.current?.focus({ preventScroll: true });
        },
      }),
      registerCommand('find', { when: inMain, run: () => setSearchOpen(true) }),
      registerCommand('filter-branch', {
        when: () => latest.current.repo !== null,
        run: () => {
          const { repo: current, logView: shown } = latest.current;
          if (current !== null) void api.call('setView', { repo: current, patch: { log: { ...shown, activeBranch: !shown.activeBranch } } });
        },
      }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, []);

  const onKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const visible = Math.max(1, Math.floor(height / rowHeight) - 1);
    const steps: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, PageDown: visible, PageUp: -visible };
    const at = cursorIndex();
    let next: number | null = null;
    if (event.key in steps) next = at === null ? 0 : Math.max(0, Math.min(count - 1, at + (steps[event.key] ?? 0)));
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = count - 1;
    if (next === null || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    if (repo !== null) headRequests.delete(repo);
    const target = next;
    void (async () => {
      if (rowAt(target) === undefined) await rowsBetween(target, target);
      reveal(target, false);
      if (event.shiftKey && anchor.current === null) anchor.current = at;
      await pick(target, event.shiftKey ? 'range' : 'one');
    })();
  };

  const onRowClick = (event: MouseEvent, index: number): void => {
    scroller.current?.focus({ preventScroll: true });
    if (repo !== null) headRequests.delete(repo);
    void pick(index, event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'toggle' : 'one');
  };

  const openWorktree = async (folder: string): Promise<void> => {
    const result = await api.call('openRepo', { path: folder, activate: true });
    if ('error' in result) api.notice(result.error);
    else setPage({ repo: result.repo, name: folder.split(/[\\/]/).pop() ?? folder, view: 'commits', commit: null, commits: [] });
  };

  const openLabelMenu = (row: LogRow, label: ChipLabel, at: AskedMenu['at']): void => {
    if (repo === null) return;
    let groups: MenuEntry[][];
    const place = label.kind === 'place' ? refsData?.worktrees.find((item) => item.path === label.name) : undefined;
    if (label.kind === 'place') groups = place === undefined ? [] : worktreeMenu(region, place, false, refsData?.worktrees.find((item) => item.main && !item.missing)?.path ?? null);
    else if (label.kind === 'stash') groups = stashMenu(region, row.sha);
    else if (label.kind === 'head') groups = commitMenu(region, [row.sha], row);
    else {
      const context: MenuContext = { api, repo, path: repoData?.path ?? repo, view: view ?? defaultView, patchView: setView, openWorktree: (folder) => void openWorktree(folder), region };
      groups = rowMenu(context, labelRow(label, row, refsData));
    }
    if (groups.length > 0) api.openMenu({ label: 'Ref menu', at, groups });
  };

  const openLabel = (label: ChipLabel): void => {
    if (label.kind === 'place') void openWorktree(label.name);
    else if (label.kind === 'branch') void checkoutRef(region, `refs/heads/${label.name}`, 'local');
    else if (label.kind === 'remote') void checkoutRef(region, `refs/remotes/${label.name}`, 'remote');
    else if (label.kind === 'tag') void checkoutRef(region, `refs/tags/${label.name}`, 'tag');
  };

  const highlight = (author: string): void => {
    if (repo === null) return;
    const authors = marks?.authors ?? {};
    void api.call('setMarks', { repo, authors: authorMarks(authors, author, author in authors ? null : 'next') });
  };

  const listEntries = (row: LogRow): MenuEntry[][] => {
    const folded = isFolded(logView.collapsed, row.sha);
    return [
      [
        ...(isMerge(row) ? [{ id: 'fold', label: folded ? 'Expand This Merge' : 'Collapse This Merge', hint: folded ? 'git.expand' : 'git.collapse', run: () => fold(row.sha, !folded) }] : []),
        { id: 'collapse-all', label: 'Collapse All Merges', run: () => setView({ log: { ...logView, collapsed: ['*'] } }) },
        { id: 'expand-all', label: 'Expand All', ...(logView.collapsed.length === 0 ? { off: 'No merge is collapsed' } : {}), run: () => setView({ log: { ...logView, collapsed: [] } }) },
      ],
      [{ id: 'highlight', label: 'Highlight This Author', checked: marks?.authors[row.author] !== undefined, run: () => highlight(row.author) }],
    ];
  };

  const openAsked = ({ row, label, shas, at }: AskedMenu): void => {
    if (label === null) api.openMenu({ label: 'Commit menu', at, groups: commitMenu(region, shas, row, listEntries(row)) });
    else openLabelMenu(row, label, at);
  };
  const [asked, setAsked] = useState<AskedMenu | null>(null);
  const known = repoData !== undefined && refsData !== undefined;
  const askMenu = (menu: AskedMenu): void => (known ? openAsked(menu) : setAsked(menu));
  useEffect(() => setAsked(null), [repo]);
  useEffect(() => {
    if (asked === null || !known) return;
    setAsked(null);
    openAsked(asked);
  }, [asked, known]);

  const showFold = (sha: string, element: HTMLElement): void => {
    if (repo === null) return;
    const box = element.getBoundingClientRect();
    const place: Hover = { sha, x: box.left, y: Math.min(box.bottom + 4, window.innerHeight - 240), rows: null };
    setHover(place);
    void api
      .call('mergeGraph', { repo, sha })
      .then(({ rows }) => setHover((current) => (current?.sha === sha ? { ...current, rows } : current)))
      .catch(() => setHover(null));
  };

  if (repo === null) return null;

  const filtered = solo.length > 0 || logView.activeBranch;
  const filterText = [logView.activeBranch ? 'the current branch' : null, ...solo.map(patternName)].filter((item) => item !== null).join(', ');
  const loading = log !== undefined && log !== null && !log.done;
  const change = (patch: ViewPatch): void => {
    setView(patch);
    scroller.current?.focus({ preventScroll: true });
  };

  const filterBar =
    filtered || hidden.length > 0 ? (
      <div data-testid="commit-list-status" className="flex h-7 flex-none items-center gap-2 border-b border-line bg-raised pr-1 pl-3 text-sm">
        {filtered && (
          <>
            <span title={filterText} className="min-w-0 truncate text-muted">
              Only <span className="text-text">{filterText}</span>
            </span>
            <button type="button" onClick={() => change({ solo: [], log: { ...logView, activeBranch: false } })} className="btn btn-plain h-5 flex-none px-1.5 text-sm">
              Clear
            </button>
          </>
        )}
        {hidden.length > 0 && (
          <>
            <span title={hidden.map(patternName).join('\n')} className="min-w-0 truncate text-muted">
              Hidden: <span className="text-text">{hidden.map(patternName).join(', ')}</span>
            </span>
            <button type="button" onClick={() => change({ hidden: [] })} className="btn btn-plain h-5 flex-none px-1.5 text-sm">
              Show all
            </button>
          </>
        )}
      </div>
    ) : null;

  const status =
    (log?.error != null && count > 0) || (loading && log.count > 0) ? (
      <div className="absolute top-1 right-4 z-20 flex max-w-[70%] items-center gap-2 rounded-[3px] border border-line2 bg-raised py-0.5 pr-0.5 pl-2 text-sm shadow-[var(--shadow-float)]">
        {log?.error != null && count > 0 && <span className="min-w-0 truncate pr-1.5 text-red">{log.error}</span>}
        {loading && log.count > 0 && <api.Wait text={`Loading the commits… ${log.count.toLocaleString('en-US')}`} className="pr-1.5 text-sm" />}
      </div>
    ) : null;

  let body: ReactNode;
  if (log === undefined || (log !== null && !log.done && log.count === 0)) body = <api.Wait text={`Loading the commits… ${count.toLocaleString('en-US')}`} className="m-auto" />;
  else if (log === null) body = <p className="m-auto text-faint">No commit list for this Repo</p>;
  else if (log.error !== null && count === 0)
    body = (
      <div role="alert" className="m-auto flex max-w-[520px] flex-col items-center gap-2 p-3 text-center">
        <p className="text-red">The commits did not load: {log.error}</p>
        <api.BusyButton busyText="Reading the Repo…" onClick={() => api.call('refresh', { repo })} className="btn btn-secondary">
          Try again
        </api.BusyButton>
      </div>
    );
  else if (count === 0)
    body = (
      <div className="m-auto flex flex-col items-center gap-3 p-6 text-center">
        <h3 className="text-md font-semibold text-text">No commits yet</h3>
        {repoData?.bare !== true && (
          <button type="button" onClick={() => setPage({ view: 'changes' })} className="btn btn-primary h-7 px-3 text-base">
            Make the first commit
          </button>
        )}
      </div>
    );
  else body = null;

  const headSha = headAt;
  const selectedSet = new Set(selected);
  const bisectOf = (sha: string): BisectMark | null => {
    if (bisect == null) return null;
    if (bisect.bad.includes(sha)) return 'bad';
    if (bisect.good.includes(sha)) return 'good';
    return bisect.skipped.includes(sha) ? 'skipped' : null;
  };
  const columns = side ? [] : shownColumns(listWidth, { author: width('author'), sha: width('sha'), date: width('date') });
  const columnsWidth = columns.reduce((sum, name) => sum + width(name), 0);
  const rows: ReactNode[] = [];
  if (body === null) {
    for (let index = Math.max(0, firstShown - 5); index <= Math.min(count - 1, lastShown + 5); index++) {
      const row = rowAt(index);
      const style = { top: index * rowHeight, height: rowHeight };
      if (row === undefined) {
        rows.push(
          <div key={`wait-${index}`} role="option" aria-selected={false} aria-busy="true" style={style} className="absolute inset-x-0 flex items-center px-2">
            <span className="h-2 w-1/3 rounded-[3px] bg-hover" />
          </div>,
        );
        continue;
      }
      const isSelected = selectedSet.has(row.sha);
      const tone = row.behind || row.kind === 'lost' ? 'text-faint' : row.onHead || row.ahead ? 'text-text' : 'text-muted';
      const tint = marks?.authors[row.author];
      const framed = columns.includes('author');
      const mark = bisectOf(row.sha);
      const mergeFold = isMerge(row) && row.kind === 'commit' ? isFolded(logView.collapsed, row.sha) : undefined;
      const folded = isMerge(row) && row.folded > 0 && mergeFold === true;
      const extra = (mark === null ? 0 : textWidth(mark, false) + 20) + (row.kind === 'lost' ? textWidth('lost', false) + 20 : 0) + (row.body ? 14 : 0) + (folded ? textWidth(`+${row.folded.toLocaleString('en-US')}`, false) + 20 : 0);
      const room = listWidth - columnsWidth - 18 - graphColumns(row) * laneWidth - extra - subjectReserve - 6;
      const subject = (
        <span className={`flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden ${hits.has(row.sha) ? 'text-acc2' : tint === undefined || framed ? '' : `${lane(laneText, tint)} font-medium`}`}>
          {mark !== null && <span className={`${chip} ${bisectChips[mark]}`}>{mark}</span>}
          {row.kind === 'lost' && (
            <span title="Only the reflog reaches this commit" className={`${chip} border-dashed border-line2 text-faint`}>
              lost
            </span>
          )}
          <Labels row={row} compact={compact} refs={refsData} here={repoData?.path ?? null} room={room} found={hits.has(row.sha) ? found : null} onMenu={(label, event) => {
              event.preventDefault();
              event.stopPropagation();
              askMenu({ row, label, shas: [row.sha], at: { x: event.clientX, y: event.clientY } });
            }} onOpen={openLabel} />
          <span className="min-w-0 truncate">
            {subjectParts(row.subject, marks?.trackers ?? []).map((part, at) =>
              part.kind === 'link' ? (
                <a
                  key={at}
                  href={part.url}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    window.open(part.url, '_blank');
                  }}
                  className="underline decoration-dotted underline-offset-2 hover:text-acc"
                >
                  {part.text}
                </a>
              ) : (
                <span key={at} className={part.kind === 'prefix' ? 'text-faint' : undefined}>
                  {part.text}
                </span>
              ),
            )}
          </span>
          {row.body && <span title="The commit message has a description" className="flex-none">↩</span>}
          {folded && (
            <button
              type="button"
              aria-label={`Expand the merge: ${row.folded} hidden commits`}
              onMouseEnter={(event) => showFold(row.sha, event.currentTarget)}
              onMouseLeave={() => setHover(null)}
              onClick={(event) => {
                event.stopPropagation();
                setHover(null);
                fold(row.sha, false);
              }}
              className={`${chip} border-line2 bg-glass text-muted hover:text-text`}
            >
              +{row.folded.toLocaleString('en-US')}
            </button>
          )}
        </span>
      );
      rows.push(
        <div
          key={row.sha}
          role="option"
          aria-selected={isSelected}
          data-testid="commit-row"
          data-sha={row.sha}
          style={style}
          {...(repoData?.head.detached === true ? {} : commitDrag(region, row))}
          onMouseDown={(event) => {
            if (event.shiftKey) event.preventDefault();
          }}
          onClick={(event) => onRowClick(event, index)}
          onContextMenu={(event) => {
            event.preventDefault();
            if (!isSelected) void pick(index, 'one');
            askMenu({ row, label: null, shas: isSelected ? selected : [row.sha], at: { x: event.clientX, y: event.clientY } });
          }}
          className={`absolute inset-x-0 flex cursor-default items-stretch ${dropLook} ${tone} ${row.sha === headSha ? 'font-bold' : ''} ${isSelected ? 'bg-tint' : 'hover:bg-hover'}`}
        >
          {isSelected && page.commit === row.sha && <span className="absolute inset-y-0 left-0 w-[2px] bg-acc" />}
          {tint !== undefined && !framed && !(isSelected && page.commit === row.sha) && <span className={`absolute inset-y-0 left-0 w-[2px] ${lane(laneBg, tint)}`} />}
          <span className="flex min-w-0 flex-1 overflow-hidden">
            <span className="relative flex flex-none pl-1.5">
              <Graph row={row} height={rowHeight} {...(mergeFold === undefined ? {} : { fold: mergeFold })} />
              {mergeFold !== undefined && (
                <button
                  type="button"
                  aria-label={mergeFold ? 'Open the merge' : 'Collapse the merge'}
                  title={mergeFold ? 'Open the merge (Right)' : 'Collapse the merge (Left)'}
                  style={{ left: 6 + nodeX(row.node) - 8, top: rowHeight / 2 - 8 }}
                  onMouseEnter={(event) => mergeFold && showFold(row.sha, event.currentTarget)}
                  onMouseLeave={() => setHover(null)}
                  onDoubleClick={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    setHover(null);
                    fold(row.sha, !mergeFold);
                  }}
                  className="absolute size-4 rounded-full"
                />
              )}
            </span>
            {side ? (
              <span className="flex min-w-0 flex-1 flex-col justify-center gap-1 pr-2 pl-1">
                {subject}
                <span className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
                  <AvatarPicture api={api} email={row.email} className="size-4 flex-none rounded-[3px]">
                    <Avatar name={row.author} />
                  </AvatarPicture>
                  <span className="min-w-0 truncate">{row.author}</span>
                  <span className="flex-none text-faint">{commitDate(row.time)}</span>
                  <span className="flex-none font-mono text-faint">{row.sha.slice(0, 7)}</span>
                </span>
              </span>
            ) : (
              <span className="flex min-w-0 flex-1 items-center overflow-hidden pr-2 pl-1">
                {subject}
              </span>
            )}
          </span>
          {!side && (
            <>
              {columns.includes('author') && <span style={{ width: width('author') }} className="flex flex-none items-center overflow-hidden px-1"><span className={`flex min-w-0 items-center gap-1.5 rounded-[3px] border px-1 py-px ${tint === undefined ? 'border-transparent' : lane(laneBorder, tint)}`}>
                <AvatarPicture api={api} email={row.email} className="size-4 flex-none rounded-[3px]">
                  <Avatar name={row.author} />
                </AvatarPicture>
                <span className={`min-w-0 truncate ${tint === undefined ? '' : lane(laneText, tint)}`}>{row.author}</span>
              </span></span>}
              {columns.includes('sha') && <span style={{ width: width('sha') }} className="flex flex-none items-center overflow-hidden px-2 font-mono text-sm">
                <span className="relative top-px min-w-0 truncate">{row.sha.slice(0, 7)}</span>
              </span>}
              {columns.includes('date') && <span style={{ width: width('date') }} className="flex flex-none items-center overflow-hidden px-2 whitespace-nowrap tabular-nums">
                <span className="min-w-0 truncate">{commitDate(row.time)}</span>
              </span>}
            </>
          )}
        </div>,
      );
    }
  }

  const columnTitles: Record<ColumnName, string> = { author: 'Author', sha: 'ID', date: 'Date' };
  const columnEdges = columns.map((name, at) => ({ name, left: listWidth - columns.slice(at).reduce((sum, item) => sum + width(item), 0) }));

  return (
    <div aria-label="Commit list" className="flex min-h-0 min-w-0 flex-1 flex-col">
      {searchOpen && <SearchBar region={region} snapshot={snapshot} onGo={(sha) => void goToSha(sha)} onHits={(list) => setHits(new Set(list))} onClose={() => {
        setSearchOpen(false);
        scroller.current?.focus({ preventScroll: true });
      }} />}
      {filterBar}
      {body ?? (
        <div className="relative flex min-h-0 flex-1 flex-col">
          {status}
          {columnEdges.map(({ name, left }) => (
            <span key={name} style={{ left }} className="absolute inset-y-0 z-10 w-0">
              <api.ResizeEdge
                label={`Width of the ${columnTitles[name]} column`}
                side="left"
                size={width(name)}
                limits={columnLimits[name]}
                room={() => Math.max(0, listWidth - columnsWidth - subjectLeast)}
                onDrag={(size) => setDrag((current) => ({ ...current, [name]: size }))}
                onSize={(size) => {
                  setDrag((current) => ({ ...current, [name]: null }));
                  const next = { ...(layoutData?.columns ?? {}) };
                  if (size === null) delete next[columnKey(name)];
                  else next[columnKey(name)] = size;
                  void api.call('setLayout', { columns: next });
                }}
                className="absolute inset-y-0 -left-1 w-1.5"
              />
            </span>
          ))}
        <div
          ref={listRef}
          role="listbox"
          aria-label="Commits"
          aria-multiselectable="true"
          tabIndex={0}
          onKeyDown={onKey}
          onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
          className="relative min-h-0 flex-1 overflow-auto outline-none [scrollbar-gutter:stable]"
        >
          <div style={{ height: count * rowHeight + (log?.more === true ? 40 : 0) }} className="relative">
            {rows}
            {log?.more === true && (
              <div style={{ top: count * rowHeight }} className="absolute inset-x-0 flex h-10 items-center justify-center">
                <api.BusyButton busyText="Loading more commits…" onClick={() => api.call('logMore', { repo })} className="btn btn-secondary h-7">
                  Show more
                </api.BusyButton>
              </div>
            )}
          </div>
        </div>
        </div>
      )}
      {hover !== null && (
        <div role="tooltip" aria-label="The commits of the collapsed merge" style={{ left: hover.x, top: hover.y }} className="pointer-events-none fixed z-30 max-h-[50vh] w-[460px] overflow-hidden rounded-[3px] border border-line2 bg-raised py-1 shadow-[var(--shadow-float)]">
          {hover.rows === null ? (
            <api.Wait text="Loading the commits…" delay={0} className="px-2 text-sm" />
          ) : (
            hover.rows.map((item) => (
              <div key={item.sha} className="flex h-5 items-stretch gap-1.5 pr-2 pl-1.5 text-sm text-muted">
                <Graph row={item} height={20} />
                <span className="min-w-0 flex-1 self-center truncate text-text">{item.subject}</span>
                <span className="flex-none self-center text-faint">{item.author}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
