import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { FindHit } from '@harness/protocol/chat';
import { formSpans, parseQuery, queryTerms } from '@harness/protocol/search';
import { Icon } from '../icons.tsx';
import { useKeyPart } from '../keys.tsx';
import { usePopup } from '../popups.ts';
import { zoomOf } from '../float.ts';
import { Wait } from '../Wait.tsx';

const findMs = 160;

export type FindScope = 'all' | 'you' | 'claude';

const scopeNames: ReadonlyArray<[FindScope, string]> = [
  ['all', 'All'],
  ['you', 'You'],
  ['claude', 'Claude'],
];

const scopes = new Map<string, FindScope>();

export const inScope = (hit: FindHit, scope: FindScope): boolean => scope === 'all' || (hit.you === true) === (scope === 'you');

export function nearestHit(places: ReadonlyArray<number | null>, visible: number): number | null {
  const first = places.findIndex((place) => place !== null);
  if (first < 0) return null;
  const below = places.findIndex((place, index) => (place === null ? index > first : place >= visible));
  return below < 0 ? places.length - 1 : below;
}

export type Place = { key: string; nth: number; hit: FindHit | null; range: Range | null; exact: boolean; at: Range | null; row: string | null };

type Spot = { key: string; nth: number };

export type Finder = {
  open: boolean;
  query: string;
  scope: FindScope;
  hits: FindHit[] | null;
  spot: Spot | null;
  tally: { index: number; count: number } | null;
  reveal: { id: number; far: boolean };
  searching: boolean;
  input: RefObject<HTMLInputElement | null>;
  places(): Place[];
  counted(index: number, count: number): void;
  show(query?: string, at?: string): void;
  close(): void;
  change(query: string): void;
  choose(scope: FindScope): void;
  step(by: number): boolean;
};

type FindTerm = { text: string; stem: string | null };

const termsOf = (query: string): FindTerm[] => queryTerms(query).include.map((term) => ({ text: term.text.toLowerCase(), stem: term.stem }));

const spotIndex = (places: readonly Place[], spot: Spot | null, fallback: number): number => {
  if (places.length === 0 || spot === null) return -1;
  const exact = places.findIndex((place) => place.key === spot.key && place.nth === spot.nth);
  const near = exact >= 0 ? exact : places.findLastIndex((place) => place.key === spot.key && place.nth < spot.nth);
  return near >= 0 ? near : Math.min(Math.max(fallback, 0), places.length - 1);
};

export function useFinder(find: (query: string) => Promise<FindHit[]>, jump: (target: string) => void, onClose: () => void, scopeKey: string, placeOf: (row: string) => number | null, top: () => string | null, root: () => HTMLElement | null): Finder {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<FindScope>(() => scopes.get(scopeKey) ?? 'all');
  const [found, setFound] = useState<{ hits: FindHit[]; query: string } | null>(null);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [tally, setTally] = useState<{ index: number; count: number } | null>(null);
  const [reveal, setReveal] = useState({ id: 0, far: false });
  const input = useRef<HTMLInputElement>(null);
  const asked = useRef(0);
  const start = useRef<{ row: string | null } | null>(null);
  const given = useRef<{ at: string | undefined } | null>(null);
  const [asks, setAsks] = useState(0);
  const seen = useRef(new Map<string, number>());
  const shown = useMemo(() => found?.hits.filter((hit) => inScope(hit, scope)) ?? null, [found, scope]);
  const placeOfRow = (row: string | null): number => (row === null ? Number.POSITIVE_INFINITY : (placeOf(row) ?? Number.POSITIVE_INFINITY));
  const visible = (): number => placeOfRow(top());
  const list = (hits: readonly FindHit[], text: string, within: FindScope): Place[] => {
    const element = root();
    return element === null ? [] : placesOf(element, termsOf(text), within, hits, seen.current);
  };

  function go(place: Place | undefined): void {
    setSpot(place === undefined ? null : { key: place.key, nth: place.nth });
    if (place === undefined) return;
    if (!place.exact && place.hit !== null) jump(place.hit.target);
    setReveal((before) => ({ id: before.id + 1, far: !place.exact }));
  }

  useEffect(() => {
    if (!open) return;
    const ask = ++asked.current;
    if (parseQuery(query).include.length === 0) {
      start.current = { row: top() };
      setFound(null);
      setSpot(null);
      setTally(null);
      return;
    }
    const opened = given.current;
    given.current = null;
    const timer = setTimeout(() => {
      void find(query).then((hits) => {
        if (ask !== asked.current) return;
        seen.current = new Map();
        const places = list(hits.filter((hit) => inScope(hit, scope)), query, scope);
        const message = opened?.at;
        const named = message === undefined ? -1 : places.findIndex((item) => item.hit !== null && (item.hit.target === message || item.hit.target.startsWith(`${message}#`)));
        if (named >= 0) start.current = { row: places[named]?.row ?? null };
        const from = start.current;
        const place = from === null ? null : from.row !== null && placeOf(from.row) === null ? visible() : placeOfRow(from.row);
        const current = named >= 0 ? named : place === null ? 0 : (nearestHit(places.map((item) => (item.row === null ? null : placeOf(item.row))), place) ?? 0);
        setFound({ hits, query });
        go(places[current]);
      });
    }, opened === null ? findMs : 0);
    return () => clearTimeout(timer);
  }, [open, query, find, jump, asks]);

  function close(): void {
    setOpen(false);
    setFound(null);
    setSpot(null);
    setTally(null);
    asked.current++;
    onClose();
  }
  usePopup(open ? close : null);

  return {
    open,
    query,
    scope,
    hits: shown,
    spot,
    tally,
    reveal,
    searching: open && parseQuery(query).include.length > 0 && found?.query !== query,
    input,
    places: () => (shown === null || !open ? [] : list(shown, query, scope)),
    counted(index, count) {
      setTally((before) => (before?.index === index && before.count === count ? before : { index, count }));
    },
    show(text, at) {
      setOpen(true);
      if (text !== undefined) {
        start.current = null;
        given.current = { at };
        setQuery(text);
        setAsks((count) => count + 1);
        return;
      }
      if (!open) start.current = { row: top() };
      requestAnimationFrame(() => {
        input.current?.focus();
        input.current?.select();
      });
    },
    close,
    change: setQuery,
    choose(next) {
      if (next === scope) return;
      scopes.set(scopeKey, next);
      setScope(next);
      if (found === null) return;
      const before = shown === null ? [] : list(shown, query, scope);
      const hit = before[spotIndex(before, spot, tally?.index ?? 0)]?.hit;
      const old = hit == null ? 0 : found.hits.indexOf(hit);
      seen.current = new Map();
      const places = list(found.hits.filter((item) => inScope(item, next)), query, next);
      const after = places.findIndex((place) => place.hit !== null && found.hits.indexOf(place.hit) >= old);
      const current = nearestHit(places.map((place) => (place.row === null ? null : placeOf(place.row))), visible()) ?? (after < 0 ? Math.max(0, places.length - 1) : after);
      go(places[current]);
    },
    step(by) {
      if (!open || shown === null) return false;
      const places = list(shown, query, scope);
      if (places.length === 0) return false;
      const index = spotIndex(places, spot, tally?.index ?? 0);
      go(places[index < 0 ? (by > 0 ? 0 : places.length - 1) : (index + by + places.length) % places.length]);
      return true;
    },
  };
}

export function FindBar({ finder }: { finder: Finder }) {
  const onScope = (event: Event): boolean => (event.target as HTMLElement).closest('[data-find-scope]') !== null;
  const part = useKeyPart('Find bar', { 'find.next': (event) => !onScope(event) && finder.step(1), 'find.previous': (event) => !onScope(event) && finder.step(-1), 'find.close': () => finder.close() });
  const tally = finder.tally;
  const count = finder.hits === null ? '' : tally === null ? (finder.hits.length === 0 ? 'No hits' : '') : tally.count === 0 ? 'No hits' : `${Math.max(tally.index, 0) + 1} of ${tally.count}`;
  const button = 'flex size-[26px] items-center justify-center rounded-[3px] text-muted enabled:hover:bg-hover enabled:hover:text-text disabled:opacity-40';
  const none = finder.hits === null || tally === null || tally.count === 0;
  return (
    <div
      ref={part}
      role="search"
      aria-label="Find in this Session"
      data-testid="find-bar"
      className="edge absolute top-2 right-[18px] z-20 flex h-9 max-w-[calc(100%-36px)] items-center gap-1 rounded-[3px] pr-1 pl-2.5 shadow-(--shadow-find) [--edge-fill:var(--bubble)]"
    >
      <input
        ref={finder.input}
        value={finder.query}
        onChange={(event) => finder.change(event.target.value)}
        placeholder="Find in this Session"
        aria-label="Find in this Session"
        spellCheck={false}
        className="w-[220px] min-w-[56px] shrink bg-transparent text-base text-text outline-none placeholder:text-faint"
      />
      <div role="group" aria-label="Find in" className="flex h-[22px] flex-none overflow-hidden rounded-[3px] border border-line2">
        {scopeNames.map(([scope, label]) => (
          <button
            key={scope}
            type="button"
            data-find-scope={scope}
            aria-pressed={finder.scope === scope}
            title={scope === 'you' ? 'Only your Prompts' : scope === 'claude' ? 'Only the text of Claude' : 'Your Prompts and the text of Claude'}
            onClick={(event) => {
              finder.choose(scope);
              if (event.detail > 0) finder.input.current?.focus();
            }}
            className={`px-1.5 text-sm ${finder.scope === scope ? 'bg-raised text-text shadow-[inset_0_-2px_0_var(--acc)]' : 'text-faint hover:text-muted'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <span data-testid="find-count" className="min-w-12 flex-none text-right font-mono text-sm text-faint">
        {finder.searching ? <Wait text="Finding…" className="justify-end" /> : count}
      </span>
      <button type="button" aria-label="Previous hit" title="Previous hit (Shift+Enter)" disabled={none} onClick={() => finder.step(-1)} className={button}>
        <Icon name="down" className="size-3.5 rotate-180" />
      </button>
      <button type="button" aria-label="Next hit" title="Next hit (Enter)" disabled={none} onClick={() => finder.step(1)} className={button}>
        <Icon name="down" className="size-3.5" />
      </button>
      <button type="button" aria-label="Close the Find bar" title="Close (Esc)" onClick={finder.close} className={button}>
        <Icon name="x" className="size-3.5" />
      </button>
    </div>
  );
}

function linkOf(element: Element, terms: readonly FindTerm[]): Element | undefined {
  const wanted = terms.flatMap(({ text, stem }) => (stem == null ? [text] : [text, stem])).map((text) => text.toLowerCase());
  return [...element.querySelectorAll('a[href], [data-testid="file-link"]')].find((link) => {
    const address = `${link.getAttribute('href') ?? ''} ${link.getAttribute('title') ?? ''}`.toLowerCase();
    return wanted.some((text) => address.includes(text));
  });
}

function lineOf(element: Element, terms: readonly FindTerm[]): Range {
  const range = new Range();
  range.selectNodeContents(linkOf(element, terms) ?? element.querySelector('button') ?? element);
  return range;
}

function startOf(element: Element): Range {
  const range = new Range();
  range.setStartBefore(element);
  return range;
}

function runsOf(root: HTMLElement): Node[][] {
  const runs: Node[][] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const run = runs.at(-1);
    if (run !== undefined && node.previousSibling?.nodeName === 'WBR' && node.previousSibling.previousSibling === run.at(-1)) run.push(node);
    else runs.push([node]);
  }
  return runs;
}

function placeIn(run: readonly Node[], at: number, end: boolean): [Node, number] {
  let left = at;
  for (const node of run) {
    const length = node.nodeValue?.length ?? 0;
    if (left < length || (end && left === length)) return [node, left];
    left -= length;
  }
  const last = run.at(-1) as Node;
  return [last, last.nodeValue?.length ?? 0];
}

function rangesOf(root: HTMLElement, terms: readonly FindTerm[], scope: FindScope): Range[] {
  const ranges: Range[] = [];
  for (const run of runsOf(root)) {
    const parent = run[0]?.parentElement;
    if (scope !== 'all' && (parent?.closest('[data-testid="prompt-body"]') != null) !== (scope === 'you')) continue;
    const kept = formSpans(run.map((node) => node.nodeValue ?? '').join('').toLowerCase(), terms);
    if (kept.length > 0 && parent?.closest('.opacity-0') != null) continue;
    for (const [from, to] of kept) {
      const range = new Range();
      range.setStart(...placeIn(run, from, false));
      range.setEnd(...placeIn(run, to, true));
      ranges.push(range);
    }
  }
  return ranges;
}

export function placesOf(root: HTMLElement, terms: readonly FindTerm[], scope: FindScope, hits: readonly FindHit[], seen: Map<string, number>): Place[] {
  const marks = new Map<string, FindHit>();
  for (const hit of hits) if (!marks.has(hit.mark)) marks.set(hit.mark, hit);
  const elements = new Map<string, HTMLElement>();
  for (const element of root.querySelectorAll<HTMLElement>('[data-find], [data-row]')) {
    const id = element.dataset.find ?? element.dataset.row ?? '';
    if (!elements.has(id)) elements.set(id, element);
  }
  const owned = new Map<string, Place[]>();
  const free: Place[] = [];
  const counts = new Map<string, number>();
  for (const range of terms.length === 0 ? [] : rangesOf(root, terms, scope)) {
    let owner: string | null = null;
    let near: string | null = null;
    let row: string | null = null;
    for (let element = range.startContainer.parentElement; element !== null && element !== root; element = element.parentElement) {
      const id = element.dataset.find ?? element.dataset.row;
      if (id !== undefined) near ??= id;
      if (owner === null && id !== undefined && marks.has(id)) owner = id;
      if (element.dataset.row !== undefined) row = element.dataset.row;
    }
    const key = owner ?? `\u0000${near ?? ''}`;
    const nth = counts.get(key) ?? 0;
    counts.set(key, nth + 1);
    const place: Place = { key, nth, hit: owner === null ? null : (marks.get(owner) ?? null), range, exact: true, at: range, row };
    const mine = owner === null ? free : (owned.get(owner) ?? []);
    if (owner !== null && mine.length === 0) owned.set(owner, mine);
    mine.push(place);
  }
  const listed: Place[] = [];
  for (const [mark, hit] of marks) {
    const mine = owned.get(mark);
    if (mine !== undefined) {
      seen.set(mark, mine.length);
      listed.push(...mine);
      continue;
    }
    const element = elements.get(mark);
    const line = element === undefined ? null : lineOf(element, terms);
    const row = elements.get(hit.row);
    const at = line ?? (row === undefined ? null : startOf(row));
    for (let nth = 0; nth < (seen.get(mark) ?? 1); nth++) listed.push({ key: mark, nth, hit, range: line, exact: false, at, row: hit.row });
  }
  const places: Place[] = [];
  let next = 0;
  let after = -1;
  const before = (item: Place | undefined, place: Place): item is Place => item?.at != null && place.at !== null && item.at.compareBoundaryPoints(Range.START_TO_START, place.at) < 0;
  for (const place of listed) {
    for (let item = free[next]; before(item, place); item = free[next]) {
      places.push(item);
      next++;
    }
    places.push(place);
    if (place.at !== null) after = places.length;
  }
  places.splice(after >= 0 ? after : root.querySelector('[data-row="gap-above"]') === null ? 0 : places.length, 0, ...free.slice(next));
  return places;
}

function scrolls(box: HTMLElement, style: CSSStyleDeclaration, axis: 'x' | 'y'): boolean {
  const overflow = axis === 'y' ? style.overflowY : style.overflowX;
  return (overflow === 'auto' || overflow === 'scroll') && (axis === 'y' ? box.scrollHeight > box.clientHeight : box.scrollWidth > box.clientWidth);
}

function bring(box: HTMLElement, range: Range, part: number, cover = 0): void {
  const style = getComputedStyle(box);
  const zoom = zoomOf(box);
  const view = box.getBoundingClientRect();
  if (scrolls(box, style, 'y')) {
    const place = range.getBoundingClientRect();
    const top = view.top + (box.clientTop + cover) * zoom;
    const height = (box.clientHeight - cover) * zoom;
    if (place.top < top || place.bottom > top + height) box.scrollTop += (place.top - top - Math.max(0, height - place.height) * part) / zoom;
  }
  if (scrolls(box, style, 'x')) {
    const place = range.getBoundingClientRect();
    const left = view.left + box.clientLeft * zoom;
    const width = box.clientWidth * zoom;
    if (place.left < left || place.right > left + width) box.scrollLeft += (place.left - left - Math.max(0, width - place.width) / 2) / zoom;
  }
}

export const revealEvent = 'find-reveal';

const barGap = 4;

function barRoom(root: HTMLElement): number {
  const bar = root.closest('[data-chat-view]')?.querySelector('[data-testid="find-bar"]');
  return bar == null ? 0 : Math.max(0, bar.getBoundingClientRect().bottom - root.getBoundingClientRect().top) / zoomOf(root) + barGap;
}

function reveal(range: Range, root: HTMLElement, open: boolean): boolean {
  let opened = false;
  for (let box = range.startContainer.parentElement; box !== null && box !== root; box = box.parentElement) {
    if (open && getComputedStyle(box).overflowY === 'hidden' && box.scrollHeight > box.clientHeight) {
      const place = range.getBoundingClientRect();
      const view = box.getBoundingClientRect();
      if (place.top < view.top || place.bottom > view.bottom) opened = box.dispatchEvent(new Event(revealEvent, { cancelable: true })) === false || opened;
    }
    bring(box, range, 1 / 2);
  }
  bring(root, range, 1 / 3, barRoom(root));
  return opened;
}

const painted = new Map<HTMLElement, { hits: Range[]; current: Range | null }>();

function paint(): void {
  const marks = [...painted.values()];
  const current = marks.flatMap((mark) => (mark.current === null ? [] : [mark.current]));
  if (marks.length === 0) CSS.highlights.delete('find-hit');
  else CSS.highlights.set('find-hit', new Highlight(...marks.flatMap((mark) => mark.hits)));
  if (current.length === 0) CSS.highlights.delete('find-current');
  else {
    const highlight = new Highlight(...current);
    highlight.priority = 1;
    CSS.highlights.set('find-current', highlight);
  }
}

export function useFindMarks(scroller: RefObject<HTMLElement | null>, finder: Finder, focus: number | null, rendered: unknown, onShown: () => void, onMoved: () => void): void {
  const key = finder.open ? termsOf(finder.query).map((term) => `${term.text}\u0001${term.stem ?? ''}`).join('\u0000') : '';
  const asked = useRef<{ focus: number | null; far: boolean; shown?: true; opened?: true } | null>(null);

  useLayoutEffect(() => {
    asked.current = finder.reveal.id === 0 ? null : { focus, far: finder.reveal.far };
  }, [finder.reveal.id]);

  useLayoutEffect(() => {
    const root = scroller.current;
    if (root === null || typeof Highlight === 'undefined') return;
    if (key === '') {
      painted.delete(root);
      paint();
      return;
    }
    let frame = 0;
    const run = (): void => {
      const places = finder.places();
      const index = spotIndex(places, finder.spot, finder.tally?.index ?? 0);
      const place = places[index];
      painted.set(root, { hits: places.flatMap((item) => (item.exact && item.range !== null ? [item.range] : [])), current: place?.range ?? null });
      paint();
      finder.counted(index, places.length);
      if (places.length === 0 && finder.hits !== null) onShown();
      const ask = asked.current;
      if (place?.range == null || ask === null || (ask.far && ask.focus === focus) || (!place.exact && ask.shown === true)) return;
      const opened = reveal(place.range, root, ask.opened !== true);
      onMoved();
      if (opened) {
        asked.current = { ...ask, opened: true };
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(run);
        return;
      }
      asked.current = place.exact ? null : { ...ask, shown: true };
      onShown();
    };
    run();
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(run);
    });
    observer.observe(root, { subtree: true, childList: true, characterData: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      painted.delete(root);
      paint();
    };
  }, [scroller, key, finder.spot, finder.hits, focus, rendered, finder.scope]);
}
