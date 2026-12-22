import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type Ref, type RefObject } from 'react';
import { Region } from './boundary.tsx';
import { Icon } from './icons.tsx';
import { narrowestChat, narrowestMain, overlayLimits, railFit, railLimits, ResizeEdge, sidebarLimits, sidebarRoom, sizeIn, upTo, useInnerWidth, type Limits } from './resize.tsx';
import type { PanelZooms, TaskbarLook } from '@harness/protocol/settings';
import { LogoDot } from './StateDot.tsx';
import { LogoMark } from './AppIcons.tsx';
import { UpdateLogoButton, UpToDateNote, useLogoUpdate } from './UpdateLogo.tsx';
import type { AppIcon } from '@harness/protocol/app-icons';
import { NoPanelZoom, PanelZoomsContext, Zoomed } from './zoom.tsx';
import { usePopup } from './popups.ts';
import { RailTopContext, useRailWidth } from './railHead.tsx';
import { bridge } from './bridge.ts';
import { useLayoutMode } from './compact/mode.ts';
import { opensView, usePhoneNav } from './compact/nav.ts';
import { PhoneBar, type PhoneParts } from './compact/PhoneBar.tsx';
import { useLongPress } from './compact/press.ts';
import { useScrollBar } from './scrollBars.tsx';
import { Covered } from './shown.tsx';
import { keepFocus } from './TabStrip.tsx';
import type { ScrollSection } from '@harness/protocol/scroll-bars';

const gap = 10;

export function TitleLead({ sidebarHidden = false, onSidebarToggle, drag = false, logoDot = null, logoIcon = 'harness' }: { sidebarHidden?: boolean; onSidebarToggle?(): void; drag?: boolean; logoDot?: TaskbarLook | null; logoIcon?: AppIcon }) {
  const update = useLogoUpdate();
  const marks = (
    <>
      {logoDot !== null && <LogoDot look={logoDot} />}
      {update?.upToDate === true && <UpToDateNote />}
    </>
  );
  return (
    <span data-testid="title-lead" className={drag ? 'title-bar flex flex-none items-center self-stretch pr-5' : 'contents'}>
      {update !== null && (update.ready || update.running) ? (
        <UpdateLogoButton update={update}>{marks}</UpdateLogoButton>
      ) : (
        <span data-testid="logo" data-icon={logoIcon} className={`logo flex-none${update?.searching === true ? ' logo-search' : ''}`}>
          <LogoMark icon={logoIcon} />
          {marks}
        </span>
      )}
      {onSidebarToggle !== undefined && (
        <button type="button" aria-label={sidebarHidden ? 'Show the Sidebar' : 'Hide the Sidebar'} title={sidebarHidden ? 'Show the Sidebar (Ctrl+Shift+[)' : 'Hide the Sidebar (Ctrl+Shift+[)'} aria-pressed={!sidebarHidden} onMouseDown={keepFocus} onClick={onSidebarToggle} className="btn btn-plain no-drag w-[34px] flex-none px-0">
          <Icon name="sidebar" />
        </button>
      )}
    </span>
  );
}

function RailButton({ railHidden, onRailToggle }: { railHidden: boolean; onRailToggle(): void }) {
  return (
    <button type="button" aria-label={railHidden ? 'Show the Session rail' : 'Hide the Session rail'} title={railHidden ? 'Show the Session rail (Ctrl+Shift+])' : 'Hide the Session rail (Ctrl+Shift+])'} aria-pressed={!railHidden} onMouseDown={keepFocus} onClick={onRailToggle} className="btn btn-plain no-drag w-[34px] flex-none px-0">
      <Icon name="sidebar" className="size-3.5 -scale-x-100" />
    </button>
  );
}

function StatusButton({ statusHidden, onStatusToggle }: { statusHidden: boolean; onStatusToggle(): void }) {
  return (
    <button type="button" aria-label={statusHidden ? 'Show the status line' : 'Hide the status line'} title={statusHidden ? 'Show the status line (Ctrl+Shift+\\)' : 'Hide the status line (Ctrl+Shift+\\)'} aria-pressed={!statusHidden} onMouseDown={keepFocus} onClick={onStatusToggle} className="btn btn-plain no-drag w-[34px] flex-none px-0">
      <Icon name="panelBottom" />
    </button>
  );
}

function PanelButtons({ statusHidden, onStatusToggle, railHidden, onRailToggle, mute, settings }: { statusHidden: boolean; onStatusToggle?(): void; railHidden: boolean; onRailToggle?(): void; mute?: ReactNode; settings?: ReactNode }) {
  return (
    <>
      {mute}
      {onStatusToggle !== undefined && <StatusButton statusHidden={statusHidden} onStatusToggle={onStatusToggle} />}
      {onRailToggle !== undefined && <RailButton railHidden={railHidden} onRailToggle={onRailToggle} />}
      {settings}
      <div data-testid="window-buttons" className={`window-buttons ${onRailToggle === undefined && onStatusToggle === undefined && settings === undefined ? '' : 'ml-0'}`} />
    </>
  );
}

function useMergeRight(merged: boolean): [RefObject<HTMLDivElement | null>, RefObject<HTMLElement | null>] {
  const root = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = end.current;
    const box = root.current;
    if (!merged || element === null || box === null) return;
    const measure = (): void => box.style.setProperty('--merge-right', `${element.offsetWidth}px`);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [merged]);
  return [root, end];
}

export function Window({
  logoDot = null,
  logoIcon = 'harness',
  tabStrip,
  bars,
  sidebarTop,
  sidebar,
  statusLine,
  children,
  sidebarWidth = null,
  sidebarHidden = false,
  panelZooms = {},
  onSidebarWidth,
  onSidebarToggle,
  railHidden = false,
  onRailToggle,
  statusHidden = false,
  statusElsewhere = false,
  statusRows = 2,
  onStatusToggle,
  mute,
  settings,
  sidebarOverlay = false,
  onSidebarOverlayClose,
  mainLeast = narrowestMain,
  merged = false,
  phone,
  bare = false,
}: {
  phone?: PhoneParts;
  logoDot?: TaskbarLook | null;
  logoIcon?: AppIcon;
  merged?: boolean;
  tabStrip?: ReactNode;
  bars?: ReactNode;
  sidebarTop?: ReactNode;
  sidebar?: ReactNode;
  statusLine?: ReactNode;
  children: ReactNode;
  sidebarWidth?: number | null;
  sidebarHidden?: boolean;
  panelZooms?: PanelZooms;
  onSidebarWidth?(width: number | null): void;
  onSidebarToggle?(): void;
  railHidden?: boolean;
  onRailToggle?(): void;
  statusHidden?: boolean;
  statusElsewhere?: boolean;
  statusRows?: number;
  onStatusToggle?(): void;
  mute?: ReactNode;
  settings?: ReactNode;
  sidebarOverlay?: boolean;
  onSidebarOverlayClose?(): void;
  mainLeast?: number;
  bare?: boolean;
}) {
  const [dragged, setDragged] = useState<number | null>(null);
  const windowWidth = useInnerWidth();
  const small = useLayoutMode() === 'one';
  const one = small && phone !== undefined && !bare;
  const [screen, setScreen] = usePhoneNav(one, phone?.viewKey ?? null, phone !== undefined && bridge() === undefined);
  useLongPress();
  const room = sidebarRoom(windowWidth, mainLeast);
  const fits = room >= sidebarLimits.min;
  const limits = upTo(sidebarLimits, room);
  const width = dragged ?? sizeIn(limits, sidebarWidth);
  const inPlace = !bare && !one && !sidebarHidden && fits;
  const overlaid = !bare && (one ? screen === 'list' : sidebarOverlay && !fits);
  const overlayWidth = Math.max(sidebarLimits.min, Math.min(sizeIn(sidebarLimits, sidebarWidth), windowWidth - 16 - gap - 200));
  usePopup(overlaid && !one ? (onSidebarOverlayClose ?? null) : null);
  const scrolled = useRef(0);
  const keepScroll = useCallback((element: HTMLDivElement | null) => {
    if (element !== null) element.scrollTop = scrolled.current;
  }, []);
  const [root, end] = useMergeRight(merged);
  const [railWidth, setRailWidth] = useState<number | null>(null);
  const railTop = useMemo(() => ({ width: setRailWidth }), []);
  const sidebarBar = useScrollBar('sidebar');
  const sidebarBody = (
    <Zoomed panel="sidebar" className="flex min-h-0 flex-1 flex-col gap-2">
      <Region name="Sidebar">
        {sidebarTop}
        <div
          ref={keepScroll}
          data-testid="sidebar-modules"
          data-bar={sidebarBar}
          onScroll={(event) => {
            scrolled.current = event.currentTarget.scrollTop;
          }}
          className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto"
        >
          {one && phone?.tabs}
          {sidebar}
        </div>
      </Region>
    </Zoomed>
  );
  const panelButtons = <PanelButtons statusHidden={statusHidden} onStatusToggle={onStatusToggle} railHidden={railHidden} onRailToggle={onRailToggle} mute={mute} settings={settings} />;
  const barRow = (
    <div data-testid="bars" className="flex flex-none flex-col gap-2 empty:hidden">
      {bars}
    </div>
  );
  return (
    <PanelZoomsContext value={panelZooms}>
      <RailTopContext value={railTop}>
      <div ref={root} data-testid="window" data-merged={merged || undefined} data-screen={one ? screen : undefined} className={`dot-grid relative flex h-dvh flex-col gap-2 overflow-hidden px-2 pb-2 ${merged ? 'pt-1.5' : bare ? 'pt-2' : ''}`} style={{ '--rail-room': `${railWidth === null ? 0 : railWidth + gap}px` } as CSSProperties}>
        <div data-testid="drag-band" className="title-bar absolute inset-x-0 top-0 -z-10 h-[52px]" />
        {one && phone !== undefined ? (
          <PhoneBar
            screen={screen}
            parts={phone}
            lead={<TitleLead logoDot={logoDot} logoIcon={logoIcon} />}
            end={
              screen === 'list' ? (
                <>
                  {mute}
                  {settings}
                </>
              ) : (
                onRailToggle !== undefined && <RailButton railHidden={railHidden} onRailToggle={onRailToggle} />
              )
            }
            onBack={() => setScreen('list')}
          />
        ) : bare ? null : merged ? (
          <header ref={end} data-testid="tab-strip" className="title-bar absolute top-0 right-2 z-30 flex h-[50px] items-center pl-5 select-none">
            {panelButtons}
          </header>
        ) : (
          <header data-testid="tab-strip" className="flex h-[50px] flex-none items-center select-none">
            <TitleLead sidebarHidden={!inPlace && !overlaid} onSidebarToggle={onSidebarToggle} logoDot={logoDot} logoIcon={logoIcon} />
            <Region name="Tab strip" className="items-center px-3 py-1">
              {tabStrip}
            </Region>
            <div className="ml-auto flex flex-none items-center self-stretch pl-5">{panelButtons}</div>
          </header>
        )}
        {!merged && barRow}
        <div className="relative flex min-h-0 flex-1 gap-2.5">
          {inPlace && (
            <aside data-testid="sidebar" onPointerDown={phone === undefined ? undefined : () => setScreen('list')} className="relative flex flex-none flex-col gap-2 select-none" style={{ width }}>
              {sidebarBody}
              <ResizeEdge label="Sidebar width" side="right" size={width} limits={limits} onDrag={setDragged} onSize={(next) => onSidebarWidth?.(next)} className="absolute inset-y-0 -right-2 w-1.5" />
            </aside>
          )}
          {overlaid && (
            <div
              data-testid="sidebar-overlay"
              onClick={(event) => {
                if (one && !(event.target instanceof HTMLInputElement) && opensView(event.target)) setScreen('view');
              }}
              onInput={(event) => {
                if (one && event.target instanceof Element && event.target.closest('[data-opens-view]') !== null) setScreen('view');
              }}
              className={`panel-overlay dot-grid left-0 z-30 flex ${one ? 'right-0' : 'pr-2.5 shadow-[var(--shadow-float)]'}`}
            >
              <aside data-testid="sidebar" className={`flex min-w-0 flex-col gap-2 select-none ${one ? 'flex-1' : ''}`} style={one ? undefined : { width: overlayWidth }}>
                {sidebarBody}
              </aside>
            </div>
          )}
          <div data-testid="main-area" onPointerDown={phone === undefined ? undefined : () => setScreen('view')} className="flex min-w-0 flex-1">
            <Region name="main area">
              <Covered covered={one && screen === 'list'}>{children}</Covered>
            </Region>
          </div>
        </div>
        {merged && barRow}
        {!statusHidden && !statusElsewhere && !one && !(bare && small) && (
          <footer data-testid="status-line" className="max-h-[40vh] flex-none overflow-y-auto select-none" style={{ '--status-rows': statusRows } as CSSProperties}>
            <Zoomed panel="statusLine" className="grid auto-rows-[46px] grid-cols-8 grid-rows-[repeat(var(--status-rows),46px)] gap-1.5">
              <Region name="status line" className="col-span-8 row-span-2 items-center px-3">
                {statusLine}
              </Region>
            </Zoomed>
          </footer>
        )}
      </div>
      </RailTopContext>
    </PanelZoomsContext>
  );
}

export function SessionLayout({
  chat,
  main,
  terminal,
  terminalFill = false,
  chatCompact = false,
  pane,
  paneFill = false,
  rail,
  railShown = true,
  railWidth: keptWidth = null,
  railColumns = 1,
  onRailWidth,
  overlay = false,
  overlayWidth: keptOverlay = null,
  onOverlayWidth,
  onOverlayClose,
  onRoom,
}: {
  chat?: ReactNode;
  main?: ReactNode;
  terminal?: ReactNode;
  terminalFill?: boolean;
  chatCompact?: boolean;
  pane?: ReactNode;
  paneFill?: boolean;
  rail?: ReactNode;
  railShown?: boolean;
  railWidth?: number | null;
  railColumns?: number;
  onRailWidth?(width: number | null): void;
  overlay?: boolean;
  overlayWidth?: number | null;
  onOverlayWidth?(width: number | null): void;
  onOverlayClose?(): void;
  onRoom?(room: boolean): void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const chatBar = useScrollBar('chat');
  const [space, setSpace] = useState<number | null>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const [whole, setWhole] = useState<number | null>(null);
  const [overlayDragged, setOverlayDragged] = useState<number | null>(null);
  const overlayFit = overlayLimits(whole);
  const overlayShown = overlayDragged ?? sizeIn(overlayFit, keptOverlay);
  const { limits, width: fitWidth } = railFit(railColumns, keptWidth, space);
  const railWidth = dragged ?? fitWidth;
  const room = space === null || space + narrowestMain - railLimits.min >= narrowestChat;
  const asOverlay = !room && overlay && !paneFill;
  usePopup(asOverlay ? (onOverlayClose ?? null) : null);
  const roomNow = useRef(onRoom);
  roomNow.current = onRoom;
  useEffect(() => {
    roomNow.current?.(room);
  }, [room]);
  const shown = main !== undefined;
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null || typeof ResizeObserver === 'undefined') return;
    const pane = element.querySelector<HTMLElement>('[data-testid="pane-place"]');
    const measure = (): void => {
      setWhole(element.clientWidth);
      setSpace(element.clientWidth - (pane !== null && pane.offsetWidth > 0 ? pane.offsetWidth + gap : 0) - gap - narrowestMain);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (pane !== null) observer.observe(pane);
    return () => observer.disconnect();
  }, [shown]);
  return (
    <div ref={box} className="relative flex min-w-0 flex-1 gap-2.5">
      {main ?? (
        <>
          <section data-testid="chat-column" className={`pane overflow-clip min-w-0 flex-1 flex-col ${paneFill ? 'hidden' : 'flex'}`}>
            <Zoomed panel="main" bar={chatBar} className={`flex min-h-0 flex-col ${chatCompact ? 'flex-none' : 'flex-1'} ${terminalFill && !chatCompact && terminal != null ? 'hidden' : ''}`}>
              {chat}
            </Zoomed>
            <TerminalPlace fill={terminalFill}>{terminal}</TerminalPlace>
          </section>
          <div data-testid="pane-place" className={`flex empty:hidden ${paneFill ? 'min-w-0 flex-1' : 'flex-none'}`}>
            {pane}
          </div>
        </>
      )}
      {asOverlay && !paneFill && (
        <RailOverlay width={overlayShown} limits={overlayFit} onDrag={setOverlayDragged} onWidth={(next) => onOverlayWidth?.(next)}>
          {rail}
        </RailOverlay>
      )}
      {railShown && room && !asOverlay && !paneFill && (
        <RailBox>
          <ResizeEdge label="Session rail width" side="left" size={railWidth} limits={limits} onDrag={setDragged} onSize={(next) => onRailWidth?.(next)} className="absolute inset-y-0 -left-2 z-10 w-1.5" />
          <aside data-testid="rail" className="flex min-w-0 flex-none flex-col overflow-y-auto" style={{ width: railWidth }}>
            <Zoomed panel="rail" className="flex min-h-0 flex-1 flex-col gap-2">
              {rail}
            </Zoomed>
          </aside>
        </RailBox>
      )}
    </div>
  );
}

export function RailOverlay({ width, limits, onDrag, onWidth, children }: { width: number; limits: Limits; onDrag(width: number | null): void; onWidth(width: number | null): void; children: ReactNode }) {
  return (
    <div data-testid="rail-overlay" className="panel-overlay dot-grid right-0 z-30 flex max-w-full pl-2.5 shadow-[var(--shadow-float)]">
      <ResizeEdge label="Session rail width" side="left" size={width} limits={limits} onDrag={onDrag} onSize={onWidth} className="absolute inset-y-0 left-0 z-10 w-1.5" />
      <aside data-testid="rail" className="flex min-w-0 shrink flex-col overflow-y-auto" style={{ width }}>
        <Zoomed panel="rail" className="flex min-h-0 flex-1 flex-col gap-2">
          {children}
        </Zoomed>
      </aside>
    </div>
  );
}

export function RailBox({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useRailWidth(box);
  return (
    <div ref={box} className="relative flex flex-none">
      {children}
    </div>
  );
}

export function Page({ children, ref, tabIndex, section }: { children: ReactNode; ref?: Ref<HTMLElement>; tabIndex?: number; section?: ScrollSection | undefined }) {
  const bar = useScrollBar(section);
  return (
    <section ref={ref} tabIndex={tabIndex} data-testid="page" className="pane flex min-w-0 flex-1 flex-col outline-none">
      <Zoomed panel="main" bar={bar} className="flex min-h-0 min-w-0 flex-1 flex-col">
        {children}
      </Zoomed>
    </section>
  );
}

export function TerminalPlace({ children, fill = false }: { children: ReactNode; fill?: boolean }) {
  const bar = useScrollBar('terminal');
  return (
    <div data-testid="terminal-place" data-bar={bar} className={`unzoom flex flex-col empty:hidden ${fill ? 'min-h-0 flex-1' : 'flex-none'}`}>
      <NoPanelZoom>{children}</NoPanelZoom>
    </div>
  );
}
