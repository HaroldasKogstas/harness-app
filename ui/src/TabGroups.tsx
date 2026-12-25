import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { clampRatio, fitRatios, groupGap, groupOf, groupsOf, insert, isSlot, minSize, place, rects, resize, type GroupTarget, type Rect, type SplitNode, type TabGroup, type TabSplit } from '@harness/protocol/tab-groups';
import { followPointer, heldOf, narrowestChat, narrowestGroup, overlayLimits, railFit, ResizeEdge, restOf, sizeIn } from './resize.tsx';
import { keepSizeSet, sizeSetIn } from './sizeSet.ts';
import { tabDrop, useTabDrop } from './TabStrip.tsx';
import { useTabDrops } from './windowDrag.ts';
import { Zoomed } from './zoom.tsx';
import { usePopup } from './popups.ts';
import { measured, mergedTop, RailBox, RailOverlay } from './Window.tsx';

const half = groupGap / 2;

const insets = (start: number, size: number): [number, number] => [start > 0.0001 ? half : 0, start + size < 0.9999 ? half : 0];

function boxStyle(rect: Rect): CSSProperties {
  const [left, right] = insets(rect.x, rect.w);
  const [top, bottom] = insets(rect.y, rect.h);
  return { left: `calc(${rect.x * 100}% + ${left}px)`, width: `calc(${rect.w * 100}% - ${left + right}px)`, top: `calc(${rect.y * 100}% + ${top}px)`, height: `calc(${rect.h * 100}% - ${top + bottom}px)` };
}

function pixels(rect: Rect, width: number, height: number, rise: number): CSSProperties {
  const [left, right] = insets(rect.x, rect.w);
  const [top, bottom] = insets(rect.y, rect.h);
  const start = Math.max(0, rect.y * (height + rise) + top - rise);
  return { left: rect.x * width + left, width: rect.w * width - left - right, top: start, height: (rect.y + rect.h) * (height + rise) - bottom - rise - start };
}

export const groupsWish = (layout: SplitNode): number => Math.max(narrowestChat, minSize(layout, 'row', narrowestGroup));

function groupRailFit(layout: SplitNode, whole: number | null, columns: number, width: number | null, held: number) {
  const least = minSize(layout, 'row');
  const space = whole === null ? null : whole - groupGap - least;
  const set = sizeSetIn('split-rail');
  return { space, ...railFit(columns, width, space, restOf(groupsWish(layout) - least, width, space, set), Math.floor(window.innerWidth / 2), heldOf(held, width, space, set)) };
}

export function groupRailWidth(layout: SplitNode, whole: number, columns: number, width: number | null, held = 0): number {
  const fit = groupRailFit(layout, whole, columns, width, held);
  return fit.room ? fit.width : 0;
}

function Divider({ split, rect, area, onDrag, onSize }: { split: TabSplit; rect: Rect; area: RefObject<HTMLDivElement | null>; onDrag(ratio: number | null): void; onSize(ratio: number): void }) {
  const row = split.dir === 'row';
  const keyed = useRef<number | null>(null);
  useEffect(() => {
    if (keyed.current === split.ratio) keyed.current = null;
  }, [split.ratio]);
  const at = (row ? rect.x + rect.w * split.ratio : rect.y + rect.h * split.ratio) * 100;
  const [start, end] = row ? insets(rect.y, rect.h) : insets(rect.x, rect.w);
  const across = row ? { top: `calc(${rect.y * 100}% + ${start}px)`, height: `calc(${rect.h * 100}% - ${start + end}px)` } : { left: `calc(${rect.x * 100}% + ${start}px)`, width: `calc(${rect.w * 100}% - ${start + end}px)` };
  const along = row ? { left: `calc(${at}% - ${half}px)`, width: groupGap } : { top: `calc(${at}% - ${half}px)`, height: groupGap };
  const size = (): number => {
    const box = area.current?.getBoundingClientRect();
    return box === undefined ? 1 : row ? box.width * rect.w : box.height * rect.h;
  };
  const ratioAt = (event: PointerEvent): number => {
    const box = area.current?.getBoundingClientRect();
    if (box === undefined) return split.ratio;
    const fraction = row ? (event.clientX - box.left) / box.width : (event.clientY - box.top) / box.height;
    return clampRatio(split, (fraction - (row ? rect.x : rect.y)) / (row ? rect.w : rect.h), size());
  };
  const down = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    keyed.current = null;
    let last = split.ratio;
    followPointer(
      event,
      (moved) => {
        last = ratioAt(moved);
        onDrag(last);
      },
      () => (last === split.ratio ? onDrag(null) : onSize(last)),
    );
  };
  const key = (event: KeyboardEvent<HTMLDivElement>): void => {
    const steps: Record<string, number> = row ? { ArrowLeft: -0.02, ArrowRight: 0.02 } : { ArrowUp: -0.02, ArrowDown: 0.02 };
    const by = steps[event.key];
    if (by === undefined) return;
    event.preventDefault();
    const next = clampRatio(split, (keyed.current ?? split.ratio) + by, size());
    keyed.current = next;
    onSize(next);
  };
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={row ? 'vertical' : 'horizontal'}
      aria-label="Tab group size"
      aria-valuenow={Math.round(split.ratio * 100)}
      data-testid="group-divider"
      onPointerDown={down}
      onKeyDown={key}
      onBlur={() => (keyed.current = null)}
      onDoubleClick={() => {
        keyed.current = null;
        onSize(0.5);
      }}
      className={`resize-edge absolute z-20 ${row ? 'cursor-col-resize' : 'cursor-row-resize'}`}
      style={{ ...across, ...along }}
    />
  );
}

export function SplitArea({
  layout,
  focus,
  strip,
  render,
  aside,
  merges = false,
  railAfter,
  onPlace,
  onResize,
  onFocus,
}: {
  layout: SplitNode;
  focus: string | undefined;
  strip(group: TabGroup, focused: boolean, corner: { left: boolean; right: boolean }): ReactNode;
  render(group: TabGroup, focused: boolean): ReactNode;
  aside?: ReactNode;
  merges?: boolean;
  railAfter(layout: SplitNode, whole: number): number;
  onPlace(tabId: string, target: GroupTarget): void;
  onResize(splitId: string, ratio: number): void;
  onFocus(group: TabGroup): void;
}) {
  const area = useRef<HTMLDivElement>(null);
  const whole = useRef<HTMLDivElement>(null);
  const [dragged, setDragged] = useState<{ split: string; ratio: number } | null>(null);
  const hint = useTabDrops(area, layout, onPlace);
  const drop = useTabDrop();
  useEffect(() => setDragged(null), [layout]);
  const shape = JSON.stringify(groupsOf(layout).map((group) => [group.id, group.tabs]));
  useLayoutEffect(() => {
    if (tabDrop.get()?.landing === true) tabDrop.set(null);
  }, [shape]);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const element = area.current;
    if (element === null || typeof ResizeObserver === 'undefined') return;
    const measure = (): void => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(() => flushSync(measure));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const shown = dragged === null ? layout : resize(layout, dragged.split, dragged.ratio);
  const placed = rects(size === null ? shown : fitRatios(shown, size.width, size.height));
  const landing = (tab: string, target: GroupTarget): CSSProperties => {
    let count = 0;
    const next = (groupOf(layout, tab) === undefined ? insert : place)(layout, tab, target, () => `landing-${++count}`);
    const rect = rects(next).groups.find((item) => item.group.tabs.includes(tab))?.rect ?? { x: 0, y: 0, w: 1, h: 1 };
    const room = whole.current?.getBoundingClientRect().width ?? 0;
    const rail = next.kind === 'split' ? railAfter(next, room) : 0;
    const now = area.current?.getBoundingClientRect();
    const rise = merges && layout.kind !== 'split' && next.kind === 'split' ? Math.max(0, (now?.top ?? 0) - mergedTop) : 0;
    return pixels(rect, rail > 0 ? room - rail - groupGap : room, now?.height ?? 0, rise);
  };
  const target = drop?.target ?? null;
  const preview = drop === null || target === null || isSlot(target) ? null : { zone: 'side' in target ? target.side : 'center', style: landing(drop.tab, target) };
  return (
    <div ref={whole} className="relative flex min-w-0 flex-1 gap-2.5">
      <div ref={area} data-testid="tab-groups" className="relative min-w-0 flex-1">
        {placed.groups.map(({ group, rect }) => {
          const focused = group.id === focus;
          return (
            <div
              key={group.id}
              data-testid="tab-group"
              data-group={group.id}
              data-group-focus={focused}
              onPointerDownCapture={() => !focused && onFocus(group)}
              onKeyDownCapture={() => !focused && onFocus(group)}
              className="absolute flex flex-col"
              style={boxStyle(rect)}
            >
              {strip(group, focused, { left: rect.y < 0.0001 && rect.x < 0.0001, right: rect.y < 0.0001 && rect.x + rect.w > 0.9999 })}
              <div data-testid="group-content" className="relative flex min-h-0 min-w-0 flex-1">
                {render(group, focused)}
              </div>
            </div>
          );
        })}
        {placed.splits.map(({ split, rect }) => (
          <Divider key={split.id} split={split} rect={rect} area={area} onDrag={(ratio) => setDragged(ratio === null ? null : { split: split.id, ratio })} onSize={(ratio) => onResize(split.id, ratio)} />
        ))}
        {preview !== null && <div data-testid="drop-preview" data-zone={preview.zone} className="pointer-events-none absolute z-40 rounded-[3px] border border-acc bg-acc/15 motion-safe:transition-all motion-safe:duration-100" style={preview.style} />}
      </div>
      {aside}
      {hint !== null && (
        <p role="status" data-testid="drag-out-hint" className="pointer-events-none fixed bottom-3 left-1/2 z-50 -translate-x-1/2 rounded-[3px] border border-acc bg-raised px-3 py-1 text-sm text-acc2 shadow-[var(--shadow-float)]">
          {hint}
        </p>
      )}
    </div>
  );
}

export function GroupRail({
  hidden = false,
  width,
  columns,
  held = 0,
  layout,
  onWidth,
  overlay = false,
  overlayWidth = null,
  onOverlayWidth,
  onOverlayClose,
  onRoom,
  children,
}: {
  hidden?: boolean;
  width: number | null;
  columns: number;
  held?: number;
  layout: SplitNode;
  onWidth(width: number | null): void;
  overlay?: boolean;
  overlayWidth?: number | null;
  onOverlayWidth?(width: number | null): void;
  onOverlayClose?(): void;
  onRoom?(room: boolean): void;
  children: ReactNode;
}) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [whole, setWhole] = useState<number | null>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const [overlayDragged, setOverlayDragged] = useState<number | null>(null);
  useLayoutEffect(() => {
    const parent = anchor.current?.parentElement;
    if (parent == null || typeof ResizeObserver === 'undefined') return;
    const measure = (): void => setWhole(parent.clientWidth);
    measure();
    const observer = new ResizeObserver(() => flushSync(measure));
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);
  const { space, limits, width: fitWidth, room } = groupRailFit(layout, whole, columns, width, held);
  const size = dragged ?? fitWidth;
  const overlayFit = overlayLimits(whole);
  const asOverlay = overlay && !room;
  usePopup(asOverlay ? (onOverlayClose ?? null) : null);
  const roomNow = useRef(onRoom);
  roomNow.current = onRoom;
  useEffect(() => {
    roomNow.current?.(room);
  }, [room]);
  return (
    <>
      <span ref={anchor} hidden />
      {asOverlay && (
        <RailOverlay width={overlayDragged ?? sizeIn(overlayFit, overlayWidth)} limits={overlayFit} onDrag={setOverlayDragged} onWidth={(next) => onOverlayWidth?.(next)}>
          {children}
        </RailOverlay>
      )}
      {!hidden && room && measured(whole) && (
        <RailBox>
          <ResizeEdge
            label="Session rail width"
            side="left"
            size={size}
            limits={limits}
            onDrag={setDragged}
            onSize={(next) => {
              keepSizeSet('split-rail', next, space);
              onWidth(next);
            }}
            className="absolute inset-y-0 -left-2 z-10 w-1.5"
          />
          <aside data-testid="rail" className="flex min-w-0 flex-none flex-col" style={{ width: size }}>
            <Zoomed panel="rail" className="flex min-h-0 flex-1 flex-col gap-2">
              {children}
            </Zoomed>
          </aside>
        </RailBox>
      )}
    </>
  );
}
