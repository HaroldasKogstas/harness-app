import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import type { DiffLine, DiffViewProps } from '@harness/extension-api';
import { flatLines, floatTop, linesOfRows, longLine, partners, piecesOf, rowKeys, rowsOfLines, shownMost, sideBySide, startsChange, wordMarks, type Range, type Span } from './model.ts';
import { languageOf, plainText, syntaxJobs, type Token } from './syntax.ts';
import { useLineSelect } from './select.ts';
import { zoomOf } from '../float.ts';

export { flatLines } from './model.ts';

const windowFrom = 1500;
const windowText = 300_000;
const syntaxMax = 20_000;
const syncSyntax = 3000;
const syncText = 300_000;
const overscan = 600;
const sliceMs = 12;

type Row = { kind: 'hunk'; hunk: number } | { kind: 'line'; left: number | null; right: number | null };

type Layer = { ranges: ReadonlyArray<{ start: number; end: number; className: string }> };

type Block = { start: number; end: number; removed: boolean; added: boolean };

type Float = { top: number; right: number; boxTop: number; boxBottom: number };

const floatHeight = 22;

const sign = { '+': '+', '-': '−', ' ': ' ' } as const;

const eolClass = { crlf: "after:text-faint after:content-['␍␊']", lf: "after:text-faint after:content-['␊']", crlfWord: "after:pl-3 after:text-faint after:italic after:content-['CRLF_line_end']", lfWord: "after:pl-3 after:text-faint after:italic after:content-['LF_line_end']", none: "after:pl-3 after:text-faint after:italic after:content-['No_newline_at_the_end_of_the_file']" } as const;

const spaceClass = 'bg-[radial-gradient(circle,var(--faint)_0.09em,transparent_0.11em)] bg-[length:1ch_100%]';

const tabClass = "relative before:absolute before:left-0 before:text-faint before:content-['→']";

const markClass = { '-': 'rounded-[2px] bg-red/25', '+': 'rounded-[2px] bg-green/25', ' ': '' } as const;

const hitClass = 'rounded-[2px] bg-acc2/40';

const gapClass = 'bg-[repeating-linear-gradient(135deg,var(--line2)_0_1px,transparent_1px_7px)]';

const fillClass = (kind: DiffLine['kind'], selected: boolean): string => (selected ? 'bg-acc2/20' : kind === '+' ? 'bg-green/10' : kind === '-' ? 'bg-red/7' : '');

function kindClass(kind: DiffLine['kind'], colored: boolean, selected: boolean): string {
  const text = colored ? 'text-text' : kind === '+' ? 'text-green' : kind === '-' ? 'text-red' : 'text-muted';
  return `${fillClass(kind, selected)} ${text}`;
}

const ground = 'bg-[var(--diff-ground,var(--glass))]';

const follow = (from: HTMLElement | null, to: HTMLElement | null): void => {
  if (from !== null && to !== null && Math.abs(from.scrollLeft - to.scrollLeft) >= 1) to.scrollLeft = from.scrollLeft;
};

function rowsOf(lines: readonly DiffLine[], layout: DiffViewProps['layout']): Row[] {
  const rows: Row[] = [];
  let hunk = -1;
  const header = (index: number): void => {
    const at = lines[index]?.hunk ?? hunk;
    if (at !== hunk) rows.push({ kind: 'hunk', hunk: at });
    hunk = at;
  };
  if (layout === 'unified') {
    lines.forEach((_, index) => {
      header(index);
      rows.push({ kind: 'line', left: index, right: index });
    });
  } else {
    for (const pair of sideBySide(lines)) {
      header((pair.left ?? pair.right) as number);
      rows.push({ kind: 'line', ...pair });
    }
  }
  return rows;
}

function widthOf(text: string, tab: number): number {
  let width = 0;
  for (const char of text) width += char === '\t' ? tab - (width % tab) : 1;
  return width;
}

function hitsIn(text: string, query: string): Array<{ start: number; end: number; className: string }> {
  const found: Array<{ start: number; end: number; className: string }> = [];
  if (query === '') return found;
  const lower = text.toLowerCase();
  for (let at = lower.indexOf(query); at !== -1 && (text.length <= longLine || found.length < shownMost); at = lower.indexOf(query, at + query.length)) found.push({ start: at, end: at + query.length, className: hitClass });
  return found;
}

const hiddenText = (count: number, last: boolean): string => (last ? `${count.toLocaleString('en-US')} characters not shown` : `⋯ ${count.toLocaleString('en-US')}`);

function spaced(text: string, key: number): ReactNode {
  return text.split(/( +|\t)/u).map((part, index) =>
    part === '' ? null : part === '\t' ? (
      <span key={`${key}.${index}`} className={tabClass}>
        {part}
      </span>
    ) : part.trim() === '' ? (
      <span key={`${key}.${index}`} className={spaceClass}>
        {part}
      </span>
    ) : (
      part
    ),
  );
}

function decorated(text: string, layers: readonly Layer[], whitespace: boolean): ReactNode {
  const points = new Set([0, text.length]);
  for (const layer of layers) for (const range of layer.ranges) points.add(Math.max(0, Math.min(text.length, range.start))).add(Math.max(0, Math.min(text.length, range.end)));
  const cuts = [...points].sort((a, b) => a - b);
  const next = layers.map(() => 0);
  const parts: ReactNode[] = [];
  for (let at = 0; at + 1 < cuts.length; at++) {
    const start = cuts[at] as number;
    const end = cuts[at + 1] as number;
    const className = layers
      .map(({ ranges }, layer) => {
        let from = next[layer] as number;
        while ((ranges[from]?.end ?? text.length) <= start && from < ranges.length) from++;
        next[layer] = from;
        const range = ranges[from];
        return range !== undefined && range.start <= start && range.end >= end ? range.className : '';
      })
      .filter((name) => name !== '')
      .join(' ');
    const piece = text.slice(start, end);
    const inner = whitespace ? spaced(piece, at) : piece;
    if (className === '' && !whitespace && cuts.length === 2) return piece;
    parts.push(
      className === '' ? (
        whitespace ? (
          <span key={at}>{inner}</span>
        ) : (
          piece
        )
      ) : (
        <span key={at} className={className}>
          {inner}
        </span>
      ),
    );
  }
  return parts;
}

const layersIn = (layers: readonly Layer[], start: number, end: number): Layer[] => layers.map(({ ranges }) => ({ ranges: ranges.flatMap((range) => (range.end <= start || range.start >= end ? [] : [{ ...range, start: range.start - start, end: range.end - start }])) }));

function Hidden({ count, last = false }: { count: number; last?: boolean }) {
  if (count <= 0) return null;
  return (
    <span title={`${hiddenText(count, true)}. This line is too long to show all of it.`} className={`${last ? 'ml-[1ch] px-[1ch]' : 'mr-[1ch] pr-[1ch]'} rounded-[2px] bg-raised text-faint select-none`}>
      {hiddenText(count, last)}
    </span>
  );
}

function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node !== null; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if ((overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight) return node;
  }
  return document.scrollingElement instanceof HTMLElement ? document.scrollingElement : null;
}

function lastAtMost(offsets: Float64Array, value: number, count: number): number {
  let low = 0;
  let high = count;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((offsets[middle] as number) <= value) low = middle;
    else high = middle - 1;
  }
  return low;
}

function useSyntax(lines: readonly DiffLine[], size: number, language: string | null): ReadonlyArray<Token[] | undefined> | null {
  const atOnce = lines.length <= syncSyntax && size <= syncText;
  const now = useMemo(() => {
    if (language === null || !atOnce) return null;
    const into: Array<Token[] | undefined> = [];
    for (const job of syntaxJobs(lines, language, into)) job();
    return into;
  }, [lines, atOnce, language]);
  const [later, setLater] = useState<{ lines: readonly DiffLine[]; tokens: ReadonlyArray<Token[] | undefined> } | null>(null);
  useEffect(() => {
    if (language === null || atOnce) return;
    const into: Array<Token[] | undefined> = [];
    const jobs = syntaxJobs(lines, language, into);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = (): void => {
      const until = performance.now() + sliceMs;
      while (jobs.length > 0 && performance.now() < until) jobs.shift()?.();
      setLater({ lines, tokens: [...into] });
      if (jobs.length > 0) timer = setTimeout(run, 0);
    };
    timer = setTimeout(run, 0);
    return () => clearTimeout(timer);
  }, [lines, atOnce, language]);
  return now ?? (later?.lines === lines ? later.tokens : null);
}

export function DiffView(props: DiffViewProps) {
  const {
    file,
    layout,
    wrap = false,
    showWhitespace = false,
    changeMarks = false,
    wordMarks: wordMarksOn = true,
    syntax = false,
    fontSize = 12,
    tabWidth,
    controls,
    query,
    selection,
    hunkActions,
    hunkHead,
    oneNumber = false,
    lineSlot,
    gutter,
    onLineMenu,
  } = props;
  const lines = useMemo(() => flatLines(file), [file]);
  const plain = file.hunks.length === 1 && lines.every((line) => line.kind === ' ');
  const rows = useMemo(() => rowsOf(lines, layout).filter((row) => !plain || row.kind !== 'hunk'), [lines, layout, plain]);
  const pairs = useMemo(() => partners(sideBySide(lines)), [lines]);
  const language = syntax && lines.length <= syntaxMax ? languageOf(file.path, file.language) : null;
  const size = useMemo(() => lines.reduce((sum, line) => sum + Math.min(line.text.length, longLine), 0), [lines]);
  const long = useMemo(() => lines.some((line) => line.text.length > longLine), [lines]);
  const tokens = useSyntax(lines, size, language);
  const picker = useLineSelect(lines, selection);
  const words = useMemo(() => new Map<number, Range[] | null>(), [lines]);
  const tab = tabWidth ?? 8;
  const digits = String(lines.reduce((most, line) => Math.max(most, line.old ?? 0, line.now ?? 0), 0)).length;
  const number = oneNumber ? `${digits + 1}ch` : `max(40px,${digits + 1}ch)`;
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState('');
  const [hitAt, setHitAt] = useState(0);
  const [current, setCurrent] = useState<number | null>(null);
  const [own, setOwn] = useState(false);
  const [over, setOver] = useState(0);
  const findBox = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const block = useRef<HTMLDivElement>(null);
  const windowed = rows.length > windowFrom || size > windowText;
  const estimate = fontSize * 1.55;
  const heights = useMemo(() => new Float64Array(rows.length).fill(estimate), [rows, estimate]);
  const [measured, setMeasured] = useState(0);
  const offsets = useMemo(() => {
    const out = new Float64Array(rows.length + 1);
    for (let at = 0; at < rows.length; at++) out[at + 1] = (out[at] as number) + (heights[at] as number);
    return out;
  }, [heights, measured]);
  const [range, setRange] = useState<readonly [number, number]>([0, 80]);
  const total = offsets[rows.length] as number;
  const [hover, setHover] = useState<number | null>(null);
  const [float, setFloat] = useState<Float | null>(null);
  const actionsOn = hunkActions !== undefined && hunkActions.length > 0;

  const searched = (findOpen ? findText : (query ?? '')).toLowerCase();
  const lineOf = (index: number | null): DiffLine | undefined => (index === null ? undefined : lines[index]);
  const changesOf = (index: number): Range[] | null => {
    const partner = pairs.get(index);
    if (partner === undefined) return null;
    if (!words.has(index)) {
      const removed = Math.min(index, partner);
      const added = Math.max(index, partner);
      const found = wordMarks(plainText(lines[removed]?.text ?? ''), plainText(lines[added]?.text ?? ''));
      words.set(removed, found?.before ?? null);
      words.set(added, found?.after ?? null);
    }
    return words.get(index) ?? null;
  };
  const shownOf = (index: number, text: string): readonly Range[] | null => {
    if (text.length <= longLine) return null;
    const found = hitsIn(text, searched);
    return piecesOf(text.length, found.length > 0 ? found.map(({ start, end }) => [start, end] as const) : (changesOf(index) ?? []));
  };
  const widest = useMemo(() => {
    let left = 0;
    let right = 0;
    lines.forEach((line, index) => {
      const text = plainText(line.text);
      const pieces = shownOf(index, text);
      const width = pieces === null ? widthOf(text, tab) : pieces.reduce((sum, [start, end]) => sum + widthOf(text.slice(start, end), tab), (pieces.length + 1) * (hiddenText(text.length, true).length + 3));
      if (line.kind !== '+') left = Math.max(left, width);
      if (line.kind !== '-') right = Math.max(right, width);
    });
    return { left, right, all: Math.max(left, right) };
  }, [lines, tab, long ? searched : '']);
  const matches = (row: Row): boolean => searched !== '' && row.kind === 'line' && [lineOf(row.left), lineOf(row.right)].some((line) => line !== undefined && line.text.toLowerCase().includes(searched));
  const hits = useMemo(() => (searched === '' ? [] : rows.flatMap((row, at) => (matches(row) ? [at] : []))), [rows, searched]);
  const isChange = (row: Row): boolean => row.kind === 'line' && !(row.left === row.right && lineOf(row.left)?.kind === ' ');
  const changeRows = useMemo(() => rows.flatMap((row, at) => (row.kind === 'line' && (startsChange(lines, row.left ?? -1) || startsChange(lines, row.right ?? -1)) ? [at] : [])), [rows, lines]);
  const blocks = useMemo(() => {
    const found: Block[] = [];
    rows.forEach((row, at) => {
      if (!isChange(row) || row.kind !== 'line') return;
      const last = found.at(-1);
      const piece = { removed: lineOf(row.left)?.kind === '-', added: lineOf(row.right)?.kind === '+' };
      if (last !== undefined && last.end === at) {
        last.end = at + 1;
        last.removed ||= piece.removed;
        last.added ||= piece.added;
      } else found.push({ start: at, end: at + 1, ...piece });
    });
    return found;
  }, [rows, lines]);
  const marked = useMemo(() => (windowed ? [...new Set([...changeRows, ...hits])].sort((a, b) => a - b) : []), [windowed, changeRows, hits]);
  const lineRows = useMemo(() => rows.map((row) => (row.kind === 'line' ? row : null)), [rows]);
  const keys = useMemo(() => rowKeys(lineRows, lines), [lineRows, lines]);
  const blockAt = useMemo(() => {
    const found = new Map<number, number>();
    blocks.forEach((item, at) => {
      for (let row = item.start; row < item.end; row++) found.set(row, at);
    });
    return found;
  }, [blocks]);
  const picked = selection !== undefined && selection.lines.size > 0 ? selection.lines : null;
  const target = useMemo((): { span: Span; lines: number[] } | null => {
    if (!actionsOn) return null;
    if (picked !== null) {
      const span = rowsOfLines(lineRows, picked);
      return span === null ? null : { span, lines: [...picked].sort((a, b) => a - b) };
    }
    const block = hover === null ? undefined : blocks[hover];
    return block === undefined ? null : { span: block, lines: linesOfRows(lineRows, lines, block) };
  }, [actionsOn, picked, hover, blocks, lineRows, lines]);

  const placeFloat = (): void => {
    const box = root.current;
    const area = content.current;
    if (target === null || box === null || area === null) return setFloat((before) => (before === null ? before : null));
    const rootRect = box.getBoundingClientRect();
    const scale = box.offsetHeight > 0 ? rootRect.height / box.offsetHeight : 1;
    const outer = scrollerOf(area)?.getBoundingClientRect();
    const viewTop = Math.max(rootRect.top, outer?.top ?? rootRect.top, scroller.current?.getBoundingClientRect().top ?? rootRect.top);
    const viewBottom = Math.min(rootRect.bottom, outer?.bottom ?? rootRect.bottom, scroller.current?.getBoundingClientRect().bottom ?? rootRect.bottom);
    const viewRight = Math.min(rootRect.right, outer?.right ?? rootRect.right);
    const first = area.querySelector<HTMLElement>(`[data-row="${target.span.start}"]`);
    const last = area.querySelector<HTMLElement>(`[data-row="${target.span.end - 1}"]`);
    const areaTop = area.getBoundingClientRect().top;
    const top = first?.getBoundingClientRect().top ?? areaTop + (offsets[target.span.start] as number) * scale;
    const bottom = last?.getBoundingClientRect().bottom ?? areaTop + (offsets[target.span.end] as number) * scale;
    const at = floatTop({ top, bottom }, { top: viewTop, bottom: viewBottom }, floatHeight * scale);
    if (at === null) return setFloat((before) => (before === null ? before : null));
    const next = {
      top: Math.round((at - rootRect.top) / scale),
      right: Math.round((rootRect.right - viewRight) / scale) + (own ? 14 : 6),
      boxTop: Math.round((Math.max(top, viewTop) - rootRect.top) / scale),
      boxBottom: Math.round((Math.min(bottom, viewBottom) - rootRect.top) / scale),
    };
    setFloat((before) => (before !== null && before.top === next.top && before.right === next.right && before.boxTop === next.boxTop && before.boxBottom === next.boxBottom ? before : next));
  };
  const placeRef = useRef(placeFloat);
  placeRef.current = placeFloat;
  useLayoutEffect(() => placeRef.current());
  useEffect(() => {
    if (!actionsOn) return;
    const run = (): void => placeRef.current();
    window.addEventListener('scroll', run, { capture: true, passive: true });
    window.addEventListener('resize', run);
    return () => {
      window.removeEventListener('scroll', run, { capture: true });
      window.removeEventListener('resize', run);
    };
  }, [actionsOn]);
  useEffect(() => setHover(null), [lines, layout]);

  const update = (): void => {
    const box = scroller.current;
    const scrolls = box !== null && box.clientHeight > 0 && box.scrollHeight > box.clientHeight + 1;
    setOwn(scrolls);
    setOver(box === null || wrap || scrolls || box.scrollWidth <= box.clientWidth + 1 ? 0 : box.scrollWidth);
    const area = content.current;
    if (!windowed || area === null) return;
    const rect = area.getBoundingClientRect();
    const zoom = zoomOf(area);
    const start = lastAtMost(offsets, Math.max(0, -rect.top / zoom - overscan), rows.length);
    const end = Math.min(rows.length, lastAtMost(offsets, Math.max(0, (window.innerHeight - rect.top) / zoom + overscan), rows.length) + 1);
    setRange((before) => (before[0] === start && before[1] === end ? before : [start, end]));
  };
  const updateRef = useRef(update);
  updateRef.current = update;
  useLayoutEffect(() => updateRef.current(), [offsets, windowed, wrap]);
  useLayoutEffect(() => follow(scroller.current, bar.current), [over]);
  useEffect(() => {
    const run = (): void => updateRef.current();
    window.addEventListener('scroll', run, { capture: true, passive: true });
    window.addEventListener('resize', run);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(run);
    if (root.current !== null) observer?.observe(root.current);
    if (content.current !== null) observer?.observe(content.current);
    return () => {
      window.removeEventListener('scroll', run, { capture: true });
      window.removeEventListener('resize', run);
      observer?.disconnect();
    };
  }, [file.binary, windowed]);
  useLayoutEffect(() => {
    if (!windowed || block.current === null) return;
    let changed = false;
    for (const child of block.current.children) {
      if (!(child instanceof HTMLElement)) continue;
      const at = Number(child.dataset.row);
      const height = child.offsetHeight;
      if (height > 0 && Math.abs(height - (heights[at] ?? 0)) > 0.5) {
        heights[at] = height;
        changed = true;
      }
    }
    if (changed) setMeasured((count) => count + 1);
  });
  useEffect(() => {
    setCurrent(null);
    setHitAt(0);
  }, [lines, layout]);

  const scrollToRow = (at: number): void => {
    const area = content.current;
    if (area === null) return;
    const shown = area.querySelector<HTMLElement>(`[data-row="${at}"]`);
    if (shown !== null) {
      shown.scrollIntoView?.({ block: 'center' });
      return;
    }
    const box = scrollerOf(area);
    if (box === null) return;
    box.scrollTop += (area.getBoundingClientRect().top - box.getBoundingClientRect().top) / zoomOf(box) + (offsets[at] as number) - box.clientHeight / 2;
  };
  const topRow = (): number => {
    const area = content.current;
    const box = area === null ? null : scrollerOf(area);
    if (area === null || box === null) return 0;
    const top = box.getBoundingClientRect().top;
    if (windowed) return lastAtMost(offsets, (top - area.getBoundingClientRect().top) / zoomOf(area), rows.length);
    for (const child of area.children) if (child instanceof HTMLElement && child.getBoundingClientRect().bottom > top) return Number(child.dataset.row);
    return 0;
  };
  const step = (by: 1 | -1): boolean => {
    const from = current ?? topRow() - (by === 1 ? 1 : 0);
    let next: number | undefined;
    for (const at of by === 1 ? changeRows : [...changeRows].reverse()) {
      if (by === 1 ? at > from : at < from) {
        next = at;
        break;
      }
    }
    if (next === undefined) return false;
    setCurrent(next);
    scrollToRow(next);
    return true;
  };
  const openFind = (): void => {
    setFindOpen(true);
    setTimeout(() => {
      findBox.current?.focus();
      findBox.current?.select();
    }, 0);
  };
  const stepHit = (by: 1 | -1): void => {
    if (hits.length === 0) return;
    const next = (((hitAt + by) % hits.length) + hits.length) % hits.length;
    setHitAt(next);
    scrollToRow(hits[next] as number);
  };
  const live = useRef({ step, openFind });
  live.current = { step, openFind };
  useEffect(() => {
    if (controls === undefined) return;
    controls({ step: (by) => live.current.step(by), find: () => live.current.openFind() });
    return () => controls(null);
  }, [controls]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const plain = !event.altKey && !event.metaKey;
    if (plain && ((event.key === 'F7' && !event.ctrlKey && !event.shiftKey) || (event.ctrlKey && !event.shiftKey && event.key === 'ArrowDown'))) step(1);
    else if (plain && ((event.key === 'F7' && !event.ctrlKey && event.shiftKey) || (event.ctrlKey && !event.shiftKey && event.key === 'ArrowUp'))) step(-1);
    else if (plain && event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'f') openFind();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  const onFindKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter' || event.key === 'F3') stepHit(event.shiftKey ? -1 : 1);
    else if (event.key === 'Escape') {
      setFindOpen(false);
      root.current?.focus();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const colored = tokens !== null;
  const textColumn = (widest: number): string => (wrap ? 'minmax(0,1fr)' : `minmax(${widest}ch,1fr)`);
  const gap = changeMarks ? '' : ' pl-2';
  const textClass = `${wrap ? 'whitespace-pre-wrap [overflow-wrap:anywhere]' : 'whitespace-pre'}${gap}`;
  const unifiedColumns = `auto ${textColumn(widest.all)}`;
  const sideColumns = (side: 'left' | 'right'): string => `${gutter === undefined ? '' : 'auto '}${number} ${changeMarks ? '14px ' : ''}${textColumn(side === 'left' ? widest.left : widest.right)}`;

  const textOf = (line: DiffLine, index: number): ReactNode => {
    const text = plainText(line.text);
    const layers: Layer[] = [];
    const syntaxTokens = tokens?.[index];
    if (syntaxTokens !== undefined) layers.push({ ranges: syntaxTokens });
    const marks = wordMarksOn ? changesOf(index) : null;
    if (marks !== null) layers.push({ ranges: marks.map(([start, end]) => ({ start, end, className: markClass[line.kind] })) });
    if (searched !== '') layers.push({ ranges: hitsIn(text, searched) });
    const pieces = shownOf(index, text);
    if (pieces === null) return decorated(text, layers, showWhitespace);
    return (
      <>
        {pieces.map(([start, end], at) => (
          <Fragment key={at}>
            <Hidden count={start - (pieces[at - 1]?.[1] ?? 0)} />
            {decorated(text.slice(start, end), layersIn(layers, start, end), showWhitespace)}
          </Fragment>
        ))}
        <Hidden count={text.length - (pieces.at(-1)?.[1] ?? 0)} last />
      </>
    );
  };
  const onlyEndDiffers = (line: DiffLine, index: number): boolean => {
    const partner = lineOf(pairs.get(index) ?? null);
    return partner !== undefined && partner.text !== line.text && plainText(partner.text) === plainText(line.text);
  };
  const eol = (line: DiffLine, index: number): string => {
    const returns = line.text.endsWith('\r');
    if (line.noEnd === true) return ` ${eolClass.none}`;
    if (onlyEndDiffers(line, index)) return ` ${eolClass[returns ? 'crlfWord' : 'lfWord']}`;
    return showWhitespace ? ` ${eolClass[returns ? 'crlf' : 'lf']}` : '';
  };
  const menu = (line: DiffLine) =>
    onLineMenu === undefined
      ? undefined
      : (event: MouseEvent) => {
          event.preventDefault();
          onLineMenu(line, { x: event.clientX, y: event.clientY });
        };
  const selected = (index: number): boolean => selection?.lines.has(index) ?? false;
  const pick = (index: number) => (picker === null ? {} : { onMouseDown: (event: MouseEvent) => picker.down(index, event), onMouseEnter: (event: MouseEvent) => picker.enter(index, event) });
  const rowState = (row: Row, at: number): Record<string, string> => ({
    ...(row.kind === 'line' && (startsChange(lines, row.left ?? -1) || startsChange(lines, row.right ?? -1)) ? { 'data-change': '' } : {}),
    ...(matches(row) ? { 'data-match': '' } : {}),
    ...(current === at || (findOpen && hits[hitAt] === at) ? { 'data-at': '' } : {}),
  });
  const rowLook = (row: Row, at: number): string => `${matches(row) ? 'data-current:outline data-current:-outline-offset-1 data-current:outline-acc2' : ''} data-current:shadow-[inset_3px_0_0_var(--acc2)] ${current === at || (findOpen && hits[hitAt] === at) ? 'shadow-[inset_3px_0_0_var(--acc2)]' : ''}`;

  const hunkRow = (hunk: number): ReactNode => {
    if (hunkHead !== undefined) return hunkHead(hunk);
    const part = file.hunks[hunk];
    return (
      <p className={`${hunk === 0 ? '' : 'border-t border-line'} bg-raised px-2 text-faint select-none`}>
        <span className="sticky left-2 inline-block">{`@@ −${part?.oldStart},${part?.oldLines} +${part?.newStart},${part?.newLines} @@`}</span>
      </p>
    );
  };

  const runAction = (action: NonNullable<typeof hunkActions>[number]): void => {
    if (target === null) return;
    const first = target.lines[0];
    const hunk = first === undefined ? 0 : (lines[first]?.hunk ?? 0);
    const whole = picked === null && target.lines.length > 0 && target.lines.length === lines.filter((line) => line.hunk === hunk && line.kind !== ' ').length && target.lines.every((index) => lines[index]?.hunk === hunk);
    action.run(hunk, whole ? null : target.lines);
  };

  const unifiedRow = (row: Extract<Row, { kind: 'line' }>, at: number): ReactNode => {
    const index = row.left as number;
    const line = lines[index] as DiffLine;
    return (
      <>
        <div data-kind={line.kind} {...rowState(row, at)} {...pick(index)} onContextMenu={menu(line)} className={`group grid pr-2 ${kindClass(line.kind, colored, selected(index))} ${rowLook(row, at)}`} style={{ gridTemplateColumns: unifiedColumns }}>
          <span className={wrap ? '' : `sticky left-0 z-[1] ${ground}`}>
            <span className={`flex h-full ${wrap ? '' : `${changeMarks ? '' : 'pr-2'} ${fillClass(line.kind, selected(index))}`}`}>
              {gutter !== undefined && <span className="flex">{gutter(line, index)}</span>}
              {!plain && !oneNumber && (
                <span className="flex-none text-right text-faint select-none" style={{ width: number }}>
                  {line.old ?? ''}
                </span>
              )}
              <span className="flex-none text-right text-faint select-none" style={{ width: number }}>
                {line.now ?? (oneNumber ? line.old : null) ?? ''}
              </span>
              {changeMarks && <span className="w-3.5 flex-none pl-1 select-none">{sign[line.kind]}</span>}
            </span>
          </span>
          <span className={`${wrap ? textClass : 'whitespace-pre'}${eol(line, index)}`}>{textOf(line, index)}</span>
        </div>
        {lineSlot?.(line, index)}
      </>
    );
  };

  const sideCell = (index: number | null, side: 'left' | 'right'): ReactNode => {
    const edge = side === 'left' ? 'border-r border-line' : '';
    const line = lineOf(index);
    if (index === null || line === undefined) return <div data-gap="" className={`${gapClass} ${edge}`} />;
    return (
      <div data-kind={line.kind} {...pick(index)} onContextMenu={menu(line)} onMouseDownCapture={() => root.current?.setAttribute('data-pick', side)} className={`group grid min-w-0 pr-2 ${side === 'left' ? '[[data-pick=right]_&]:select-none' : '[[data-pick=left]_&]:select-none'} ${edge} ${kindClass(line.kind, colored, selected(index))}`} style={{ gridTemplateColumns: sideColumns(side) }}>
        {gutter !== undefined && <span className="flex">{gutter(line, index)}</span>}
        <span className="text-right text-faint select-none">{(side === 'left' ? line.old : line.now) ?? ''}</span>
        {changeMarks && <span className="pl-1 select-none">{sign[line.kind]}</span>}
        <span className={`${textClass}${eol(line, index)}`}>{textOf(line, index)}</span>
      </div>
    );
  };

  const sideRow = (row: Extract<Row, { kind: 'line' }>, at: number): ReactNode => {
    const left = lineOf(row.left);
    const right = lineOf(row.right);
    return (
      <>
        <div {...rowState(row, at)} className={`grid ${rowLook(row, at)}`} style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)' }}>
          {sideCell(row.left, 'left')}
          {sideCell(row.right, 'right')}
        </div>
        {left !== undefined && lineSlot?.(left, row.left as number)}
        {right !== undefined && row.right !== row.left && lineSlot?.(right, row.right as number)}
      </>
    );
  };

  const rowOf = (row: Row, at: number): ReactNode => (
    <div key={keys[at]} data-row={at} {...(actionsOn ? { onMouseEnter: () => setHover(blockAt.get(at) ?? null), onMouseMove: () => setHover(blockAt.get(at) ?? null) } : {})}>
      {row.kind === 'hunk' ? hunkRow(row.hunk) : layout === 'unified' ? unifiedRow(row, at) : sideRow(row, at)}
    </div>
  );

  const markOf = (at: number): ReactNode => <span key={at} aria-hidden data-far="" {...rowState(rows[at] as Row, at)} className="absolute w-0" style={{ top: offsets[at] as number, height: heights[at] as number }} />;
  const [start, end] = windowed ? [Math.min(range[0], rows.length), Math.min(range[1], rows.length)] : [0, rows.length];
  const shown = useMemo(() => rows.slice(start, end).map((row, at) => rowOf(row, start + at)), [props, rows, start, end, tokens, searched, current, findOpen, hits, hitAt]);

  if (file.binary) return <p className="p-3 text-muted">Binary file</p>;
  const style: CSSProperties = { fontSize, lineHeight: 1.55, ...(tabWidth === undefined ? {} : { tabSize: tabWidth }) };
  const sized = wrap ? '' : 'w-max min-w-full';
  return (
    <div ref={root} data-testid="diff-view" tabIndex={-1} onKeyDown={onKeyDown} {...(actionsOn ? { onMouseLeave: () => setHover(null) } : {})} className="group/diff relative flex min-h-0 min-w-0 flex-col font-mono outline-none" style={style}>
      {findOpen && (
        <div className="flex flex-none items-center gap-1 border-b border-line bg-raised px-2 py-1 font-sans text-base">
          <input
            ref={findBox}
            data-own-keys=""
            data-keeps-esc=""
            aria-label="Find in this diff"
            value={findText}
            onChange={(event) => {
              setFindText(event.target.value);
              setHitAt(0);
              const first = event.target.value === '' ? undefined : rows.findIndex((row) => row.kind === 'line' && [lineOf(row.left), lineOf(row.right)].some((line) => line?.text.toLowerCase().includes(event.target.value.toLowerCase())));
              if (first !== undefined && first !== -1) scrollToRow(first);
            }}
            onKeyDown={onFindKey}
            className="field h-6 min-w-0 flex-1 px-2"
          />
          <span className="min-w-16 text-right text-faint">{hits.length > 0 ? `${hitAt + 1} of ${hits.length}` : findText === '' ? '' : 'No hits'}</span>
          <button type="button" aria-label="Previous hit" disabled={hits.length === 0} onClick={() => stepHit(-1)} className="px-1.5 text-muted enabled:hover:text-text disabled:opacity-50">
            ↑
          </button>
          <button type="button" aria-label="Next hit" disabled={hits.length === 0} onClick={() => stepHit(1)} className="px-1.5 text-muted enabled:hover:text-text disabled:opacity-50">
            ↓
          </button>
          <button
            type="button"
            aria-label="Close the find bar"
            onClick={() => {
              setFindOpen(false);
              root.current?.focus();
            }}
            className="px-1.5 text-muted hover:text-text"
          >
            ×
          </button>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <div ref={scroller} onScroll={() => follow(scroller.current, bar.current)} className={`min-h-0 min-w-0 flex-1 overflow-auto ${over > 0 ? 'no-scrollbar' : ''}`}>
          {windowed ? (
            <div ref={content} className={`relative ${sized}`} style={{ height: total }}>
              {marked.filter((at) => at < start).map(markOf)}
              <div ref={block} style={{ transform: `translateY(${offsets[start] as number}px)` }}>
                {shown}
              </div>
              {marked.filter((at) => at >= end).map(markOf)}
            </div>
          ) : (
            <div ref={content} className={sized}>
              {shown}
            </div>
          )}
        </div>
        {own && total > 0 && (
          <div aria-hidden className="relative w-2 flex-none bg-well">
            {blocks.map((item) => (
              <span
                key={item.start}
                onClick={() => {
                  setCurrent(item.start);
                  scrollToRow(item.start);
                }}
                className={`absolute inset-x-0 min-h-[2px] cursor-pointer ${item.removed && item.added ? 'bg-acc2' : item.added ? 'bg-green' : 'bg-red'}`}
                style={{ top: `${((offsets[item.start] as number) / total) * 100}%`, height: `${(((offsets[item.end] as number) - (offsets[item.start] as number)) / total) * 100}%` }}
              />
            ))}
          </div>
        )}
      </div>
      {over > 0 && (
        <div ref={bar} aria-hidden data-testid="diff-bar" onScroll={() => follow(bar.current, scroller.current)} className={`sticky bottom-0 z-[2] h-[var(--bar-room,10px)] flex-none overflow-x-auto overflow-y-hidden pointer-coarse:hidden group-hover/diff:[--thumb:var(--scroll-thumb)] ${ground}`}>
          <div className="h-px" style={{ width: over }} />
        </div>
      )}
      {float !== null && target !== null && hunkActions !== undefined && (
        <>
          <div aria-hidden="true" data-testid="hunk-box" className={`pointer-events-none absolute left-0 z-[2] rounded-[2px] border border-acc2/70 ${hunkActions.every((action) => action.off !== undefined) ? 'bg-raised/60' : ''}`} style={{ top: float.boxTop, height: Math.max(0, float.boxBottom - float.boxTop), right: float.right - 6 }} />
          <div role="toolbar" aria-label={picked === null ? 'Actions of this change' : 'Actions of the selected lines'} className="absolute z-[3] flex items-center gap-1 font-sans" style={{ top: float.top, right: float.right }}>
            {hunkActions.map((action) => (
              <button
                key={action.id}
                type="button"
                disabled={action.off !== undefined}
                title={action.off}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => runAction(action)}
                className="h-[22px] rounded-[3px] border border-line2 bg-raised px-2 text-sm text-text shadow-sm enabled:hover:bg-hover disabled:opacity-50"
              >
                {action.label(picked !== null)}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

