import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { FindHit } from '@harness/protocol/chat';
import { parseQuery } from '@harness/protocol/search';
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

export type Finder = {
  open: boolean;
  query: string;
  scope: FindScope;
  hits: FindHit[] | null;
  searching: boolean;
  current: number;
  input: RefObject<HTMLInputElement | null>;
  show(query?: string): void;
  close(): void;
  change(query: string): void;
  choose(scope: FindScope): void;
  step(by: number): boolean;
};

export function useFinder(find: (query: string) => Promise<FindHit[]>, jump: (target: string) => void, onClose: () => void, scopeKey: string, placeOf: (row: string) => number | null, top: () => string | null): Finder {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<FindScope>(() => scopes.get(scopeKey) ?? 'all');
  const [found, setFound] = useState<{ hits: FindHit[]; current: number; query: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const asked = useRef(0);
  const start = useRef<{ row: string | null } | null>(null);
  const shown = found?.hits.filter((hit) => inScope(hit, scope)) ?? null;
  const placeOfRow = (row: string | null): number => (row === null ? Number.POSITIVE_INFINITY : (placeOf(row) ?? Number.POSITIVE_INFINITY));
  const visible = (): number => placeOfRow(top());

  useEffect(() => {
    if (!open) return;
    const ask = ++asked.current;
    if (parseQuery(query).include.length === 0) {
      start.current = { row: top() };
      setFound(null);
      return;
    }
    const timer = setTimeout(() => {
      void find(query).then((hits) => {
        if (ask !== asked.current) return;
        const inside = hits.filter((hit) => inScope(hit, scope));
        const from = start.current;
        const place = from === null ? null : from.row !== null && placeOf(from.row) === null ? visible() : placeOfRow(from.row);
        const current = place === null ? 0 : (nearestHit(inside.map((hit) => placeOf(hit.row)), place) ?? 0);
        setFound({ hits, current, query });
        const hit = inside[current];
        if (hit !== undefined) jump(hit.target);
      });
    }, findMs);
    return () => clearTimeout(timer);
  }, [open, query, find, jump]);

  function close(): void {
    setOpen(false);
    setFound(null);
    asked.current++;
    onClose();
  }
  usePopup(open ? close : null);

  return {
    open,
    query,
    scope,
    hits: shown,
    searching: open && parseQuery(query).include.length > 0 && found?.query !== query,
    current: found?.current ?? 0,
    input,
    show(text) {
      setOpen(true);
      if (text !== undefined) {
        start.current = null;
        setQuery(text);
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
      const hits = found.hits.filter((hit) => inScope(hit, next));
      const before = shown?.[found.current];
      const old = before === undefined ? 0 : found.hits.indexOf(before);
      const after = hits.findIndex((hit) => found.hits.indexOf(hit) >= old);
      const current = nearestHit(hits.map((hit) => placeOf(hit.row)), visible()) ?? (after < 0 ? Math.max(0, hits.length - 1) : after);
      setFound({ ...found, current });
      const hit = hits[current];
      if (hit !== undefined) jump(hit.target);
    },
    step(by) {
      if (!open || found === null || shown === null || shown.length === 0) return false;
      const current = (found.current + by + shown.length) % shown.length;
      setFound({ ...found, current });
      const hit = shown[current];
      if (hit !== undefined) jump(hit.target);
      return true;
    },
  };
}

export function FindBar({ finder }: { finder: Finder }) {
  const onScope = (event: Event): boolean => (event.target as HTMLElement).closest('[data-find-scope]') !== null;
  const part = useKeyPart('Find bar', { 'find.next': (event) => !onScope(event) && finder.step(1), 'find.previous': (event) => !onScope(event) && finder.step(-1), 'find.close': () => finder.close() });
  const count = finder.hits === null ? '' : finder.hits.length === 0 ? 'No hits' : `${finder.current + 1} of ${finder.hits.length}`;
  const button = 'flex size-[26px] items-center justify-center rounded-[3px] text-muted enabled:hover:bg-hover enabled:hover:text-text disabled:opacity-40';
  const none = finder.hits === null || finder.hits.length === 0;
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
        className="w-[220px] min-w-[56px] shrink bg-transparent text-[13px] text-text outline-none placeholder:text-faint"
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
            className={`px-1.5 text-[11.5px] ${finder.scope === scope ? 'bg-raised text-text shadow-[inset_0_-2px_0_var(--acc)]' : 'text-faint hover:text-muted'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <span data-testid="find-count" className="min-w-12 flex-none text-right font-mono text-[11.5px] text-faint">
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

function lineOf(element: Element): Range {
  const range = new Range();
  range.selectNodeContents(element.querySelector('button') ?? element);
  return range;
}

function paint(root: HTMLElement, terms: readonly string[], mark: string | null, nth: number, scope: FindScope): { range: Range; exact: boolean } | null {
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (scope !== 'all' && (node.parentElement?.closest('[data-testid="prompt-body"]') != null) !== (scope === 'you')) continue;
    const text = node.nodeValue?.toLowerCase() ?? '';
    for (const term of terms) {
      for (let at = text.indexOf(term); at >= 0; at = text.indexOf(term, at + term.length)) {
        const range = new Range();
        range.setStart(node, at);
        range.setEnd(node, at + term.length);
        ranges.push(range);
      }
    }
  }
  CSS.highlights.set('find-hit', new Highlight(...ranges));
  const element = mark === null ? null : root.querySelector(`[data-find="${CSS.escape(mark)}"], [data-row="${CSS.escape(mark)}"]`);
  const inside = element === null ? [] : ranges.filter((range) => element.contains(range.startContainer)).sort((a, b) => a.compareBoundaryPoints(Range.START_TO_START, b));
  const exact = inside[Math.min(nth, inside.length - 1)] ?? null;
  const range = exact ?? (element === null ? null : lineOf(element));
  if (range === null) CSS.highlights.delete('find-current');
  else {
    const current = new Highlight(range);
    current.priority = 1;
    CSS.highlights.set('find-current', current);
  }
  return range === null ? null : { range, exact: exact !== null };
}

export function useFindMarks(scroller: RefObject<HTMLElement | null>, finder: Finder, focus: number | null, rendered: unknown): void {
  const terms = finder.open ? parseQuery(finder.query).include.map((term) => term.toLowerCase()) : [];
  const key = terms.join('\u0000');
  const hit = finder.hits?.[finder.current] ?? null;
  const mark = hit?.mark ?? null;
  const nth = hit === null ? 0 : (finder.hits?.slice(0, finder.current).filter((item) => item.mark === hit.mark).length ?? 0);
  const asked = useRef<{ focus: number | null; shown?: true } | null>(null);

  useLayoutEffect(() => {
    asked.current = { focus };
  }, [hit]);

  useLayoutEffect(() => {
    const root = scroller.current;
    if (root === null || typeof Highlight === 'undefined') return;
    if (key === '') {
      CSS.highlights.delete('find-hit');
      CSS.highlights.delete('find-current');
      return;
    }
    const words = key.split('\u0000');
    let frame = 0;
    const run = (): void => {
      const found = paint(root, words, mark, nth, finder.scope);
      if (found === null || asked.current === null || asked.current.focus === focus || (!found.exact && asked.current.shown === true)) return;
      asked.current = found.exact ? null : { ...asked.current, shown: true };
      const box = found.range.getBoundingClientRect();
      const view = root.getBoundingClientRect();
      if (box.top < view.top || box.bottom > view.bottom) root.scrollTop += (box.top - view.top - view.height / 3) / zoomOf(root);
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
      CSS.highlights.delete('find-hit');
      CSS.highlights.delete('find-current');
    };
  }, [scroller, key, mark, nth, focus, rendered, finder.scope]);
}
