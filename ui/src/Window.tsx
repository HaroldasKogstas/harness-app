import { Activity, startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type Ref, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { Region } from './boundary.tsx';
import { Icon } from './icons.tsx';
import { heldOf, narrowestChat, narrowestMain, overlayLimits, paneAlone, PaneAloneContext, PaneLimitsContext, paneLimitsIn, railFit, ResizeEdge, restOf, sidebarFit, sidebarLimits, sidebarRoom, sizeIn, useInnerWidth, type Limits } from './resize.tsx';
import { keepSizeSet, sizeSetIn } from './sizeSet.ts';
import { pageIdOf } from '@harness/protocol/remote-frame';
import type { PanelZooms, TaskbarLook } from '@harness/protocol/settings';
import { LogoDot } from './StateDot.tsx';
import { LogoMark } from './AppIcons.tsx';
import { UpdateLogoButton, UpToDateNote, useLogoUpdate } from './UpdateLogo.tsx';
import type { AppIcon } from '@harness/protocol/app-icons';
import { NoPanelZoom, PanelZoomsContext, Zoomed } from './zoom.tsx';
import { usePopup } from './popups.ts';
import { RailTopContext, useRailWidth } from './railHead.tsx';
import { bridge, remote, useShownInApp } from './bridge.ts';
import { touchFirst, useLayoutMode, usePhone } from './compact/mode.ts';
import { opensChat, PhoneGoContext, usePhoneNav } from './compact/nav.ts';
import { PhoneBar } from './compact/PhoneBar.tsx';
import { createPhoneScreen, PhoneScreenPart } from './compact/screen.tsx';
import { FramedBar, ListButton, PhoneWait, TabCount, TabsSheet, type PhoneParts } from './compact/PhoneFrame.tsx';
import { frameBar, hostBar } from './compact/frameBar.ts';
import { isFirstLevel, MoreSheet, PhoneNavBar } from './compact/PhoneNav.tsx';
import { LinkSheet } from './compact/LinkSheet.tsx';
import { useEnterKey } from './compact/enterKey.ts';
import { useGlideTap, useLongPress, useSecondTap } from './compact/press.ts';
import { useScrollBar } from './scrollBars.tsx';
import { Covered } from './shown.tsx';
import { keepFocus } from './TabStrip.tsx';
import type { ScrollSection } from '@harness/protocol/scroll-bars';

const gap = 10;

const chatBehindListMs = 1000;

const underPane = 'invisible absolute inset-0 -translate-x-[200vw]';

export const mergedTop = 6;

const noZooms: PanelZooms = {};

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
    <button type="button" aria-label={railHidden ? 'Show the Session rail' : 'Hide the Session rail'} title={railHidden ? 'Show the Session rail (Ctrl+Shift+])' : 'Hide the Session rail (Ctrl+Shift+])'} aria-pressed={!railHidden} onMouseDown={keepFocus} onClick={onRailToggle} className="btn btn-plain no-drag w-[var(--panel-button)] flex-none px-0">
      <Icon name="sidebar" className="size-3.5 -scale-x-100" />
    </button>
  );
}

function StatusButton({ statusHidden, onStatusToggle }: { statusHidden: boolean; onStatusToggle(): void }) {
  return (
    <button type="button" aria-label={statusHidden ? 'Show the status line' : 'Hide the status line'} title={statusHidden ? 'Show the status line (Ctrl+Shift+\\)' : 'Hide the status line (Ctrl+Shift+\\)'} aria-pressed={!statusHidden} onMouseDown={keepFocus} onClick={onStatusToggle} className="btn btn-plain no-drag w-[var(--panel-button)] flex-none px-0">
      <Icon name="panelBottom" />
    </button>
  );
}

function PanelButtons({ statusHidden, onStatusToggle, railHidden, onRailToggle, mute, tabFilter, settings }: { statusHidden: boolean; onStatusToggle?(): void; railHidden: boolean; onRailToggle?(): void; mute?: ReactNode; tabFilter?: ReactNode; settings?: ReactNode }) {
  return (
    <>
      {mute}
      {onStatusToggle !== undefined && <StatusButton statusHidden={statusHidden} onStatusToggle={onStatusToggle} />}
      {onRailToggle !== undefined && <RailButton railHidden={railHidden} onRailToggle={onRailToggle} />}
      {tabFilter}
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

export function sidebarIn(kept: number | null, windowWidth: number, mainLeast: number, mainWish: number): { width: number; limits: Limits; room: number } {
  const room = sidebarRoom(windowWidth, mainLeast);
  return { room, ...sidebarFit(kept, room, restOf(mainWish - mainLeast, kept, room, sizeSetIn('sidebar'))) };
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
  statusLow,
  statusOpen = false,
  onStatusClose,
  onStatusToggle,
  mute,
  tabFilter,
  settings,
  sidebarOverlay = false,
  onSidebarOverlayClose,
  mainLeast = narrowestMain,
  mainWish = narrowestChat,
  merged = false,
  phone,
  bare = false,
  flush = false,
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
  statusLow?: ReactNode;
  statusOpen?: boolean;
  onStatusClose?(): void;
  onStatusToggle?(): void;
  mute?: ReactNode;
  tabFilter?: ReactNode;
  settings?: ReactNode;
  sidebarOverlay?: boolean;
  onSidebarOverlayClose?(): void;
  mainLeast?: number;
  mainWish?: number;
  bare?: boolean;
  flush?: boolean;
}) {
  const [dragged, setDragged] = useState<number | null>(null);
  const windowWidth = useInnerWidth();
  const mode = useLayoutMode();
  const small = mode === 'one';
  const one = small && phone !== undefined && !bare;
  const pair = mode === 'pair' && phone !== undefined && !bare;
  const onPhone = one || pair;
  const inFrame = bare && phone !== undefined && (small || mode === 'pair');
  const [listScreen] = useState(createPhoneScreen);
  const [viewScreen] = useState(createPhoneScreen);
  const [waitScreen] = useState(createPhoneScreen);
  const shownInApp = useShownInApp();
  const nav = usePhoneNav({ one, pair, viewKey: phone?.viewKey ?? null, chat: phone?.chat, first: remote?.view !== 'window' ? null : (remote.session ?? (remote.page === undefined ? null : pageIdOf(remote.page))), off: phone?.off === true, trap: phone !== undefined && bridge() === undefined && shownInApp, above: phone?.above, onBack: (tab) => phone?.onBack?.(tab) === true, clear: phone?.onSiftClear ?? null });
  const { screen, pending } = nav;
  const [sheet, setSheet] = useState<'tabs' | 'more' | null>(null);
  const closeSheet = useCallback(() => setSheet(null), []);
  useEffect(() => setSheet(null), [nav.turn]);
  const listOnly = one && screen === 'list';
  const [viewDrawn, setViewDrawn] = useState(!listOnly);
  if (!listOnly && !viewDrawn) setViewDrawn(true);
  useEffect(() => {
    if (viewDrawn) return;
    const timer = setTimeout(() => startTransition(() => setViewDrawn(true)), chatBehindListMs);
    return () => clearTimeout(timer);
  }, [viewDrawn]);
  const pageNow = nav.waits === null ? (phone?.page ?? null) : nav.waits.nav ? nav.waits.to : null;
  const goesBack = onPhone && (one ? nav.deep || !isFirstLevel(pageNow) : nav.deep && !isFirstLevel(pageNow));
  const lead = goesBack ? 'back' : pair ? 'list' : 'none';
  const tabCount = phone?.tabs?.count ?? 0;
  useLayoutEffect(() => {
    if (!bare) hostBar.set(onPhone ? { tabs: tabCount, lead, list: listOnly } : null);
  }, [bare, onPhone, tabCount, lead, listOnly]);
  const framed = frameBar.use();
  const host = hostBar.use();
  useLongPress();
  useEnterKey();
  useGlideTap();
  useSecondTap();
  const { room, limits, width: fitWidth } = sidebarIn(sidebarWidth, windowWidth, mainLeast, mainWish);
  const fits = room >= sidebarLimits.min;
  const width = dragged ?? fitWidth;
  const inPlace = !bare && !onPhone && !sidebarHidden && fits;
  const overlaid = !bare && !onPhone && sidebarOverlay && !fits;
  const pairLimits: Limits = { min: 220, max: Math.floor(windowWidth * 0.45), initial: 280 };
  const pairWidth = dragged ?? sizeIn(pairLimits, sidebarWidth);
  const overlayWidth = Math.max(sidebarLimits.min, Math.min(sizeIn(sidebarLimits, sidebarWidth), windowWidth - 16 - gap - 200));
  const overlayBox = useRef<HTMLDivElement>(null);
  const closeOverlay = overlaid ? (onSidebarOverlayClose ?? null) : null;
  usePopup(closeOverlay, undefined, closeOverlay, () => overlayBox.current);
  useEffect(() => {
    if (closeOverlay === null) return;
    const away = (event: PointerEvent): void => {
      if (event.target instanceof Element && event.target.closest('[data-testid="sidebar-overlay"], [aria-label="Hide the Sidebar"], [role="menu"], [role="dialog"], [data-testid="sheet"]') === null) closeOverlay();
    };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  });
  const low = statusLow !== undefined;
  const footer = useRef<HTMLElement>(null);
  usePopup(low && statusOpen ? (onStatusClose ?? null) : null, () => [footer.current, ...document.querySelectorAll('[role="menu"], [role="dialog"]')]);
  const scrolled = useRef(0);
  const rows = useRef<HTMLDivElement | null>(null);
  const keepScroll = useCallback((element: HTMLDivElement | null) => {
    rows.current = element;
    if (element !== null) element.scrollTop = scrolled.current;
  }, []);
  const sift = phone?.sift ?? '';
  const sifted = useRef({ by: sift, before: 0 });
  useLayoutEffect(() => {
    const { by, before } = sifted.current;
    if (by === sift) return;
    sifted.current = { by: sift, before: by === '' ? scrolled.current : before };
    scrolled.current = sift === '' ? before : 0;
    if (rows.current !== null) rows.current.scrollTop = scrolled.current;
  }, [sift]);
  const [root, end] = useMergeRight(merged);
  const [railWidth, setRailWidth] = useState<number | null>(null);
  const railTop = useMemo(() => ({ width: setRailWidth }), []);
  const sidebarBar = useScrollBar('sidebar');
  const sidebarBody = (
    <Zoomed panel="sidebar" bar={sidebarBar} section="sidebar" className="flex min-h-0 flex-1 flex-col gap-2">
      <Region name="Sidebar">
        {sidebarTop}
        <div
          ref={keepScroll}
          data-testid="sidebar-modules"
          onScroll={(event) => {
            scrolled.current = event.currentTarget.scrollTop;
          }}
          className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto"
        >
          {sidebar}
        </div>
      </Region>
    </Zoomed>
  );
  const panelButtons = <PanelButtons statusHidden={statusHidden} onStatusToggle={onStatusToggle} railHidden={railHidden} onRailToggle={onRailToggle} mute={mute} tabFilter={tabFilter} settings={settings} />;
  const barRow = (
    <div data-testid="bars" className="flex flex-none flex-col gap-2 empty:hidden">
      {bars}
    </div>
  );
  const logo = <TitleLead logoDot={logoDot} />;
  const tabsButton = phone?.tabs === undefined ? undefined : <TabCount count={phone.tabs.count} open={sheet === 'tabs'} onOpen={() => setSheet('tabs')} />;
  const navBar = phone?.pages !== undefined && <PhoneNavBar pages={phone.pages} pair={pair} screen={screen} current={pageNow} more={sheet === 'more'} onMore={() => setSheet('more')} />;
  const navShown = one && (screen === 'list' || (pending === null ? phone.page !== null : pending.nav));
  const phoneList = onPhone && (
    <Activity mode={(one ? screen === 'list' : !sidebarHidden) ? 'visible' : 'hidden'}>
      <aside data-testid="sidebar" onPointerDown={pair ? () => nav.touch('list') : undefined} className={one ? 'phone-list' : 'phone-pane'} style={pair ? { width: pairWidth } : undefined}>
        <PhoneScreenPart screen={listScreen}>
          <PhoneBar screen={listScreen} at="list" lead={logo} title="Sessions" end={one ? tabsButton : undefined} />
          <Zoomed panel="sidebar" className="flex min-h-0 flex-1 flex-col">
            <Region name="Sidebar">
              {phone.filter}
              <div
                ref={keepScroll}
                data-testid="sidebar-modules"
                onScroll={(event) => {
                  scrolled.current = event.currentTarget.scrollTop;
                }}
                className="phone-rows"
              >
                {sidebar}
              </div>
            </Region>
          </Zoomed>
          {pair && navBar}
        </PhoneScreenPart>
        {pair && <ResizeEdge label="Sidebar width" side="right" size={pairWidth} limits={pairLimits} onDrag={setDragged} onSize={(next) => onSidebarWidth?.(next)} className="absolute inset-y-0 -right-[3px] z-20 w-1.5" />}
      </aside>
    </Activity>
  );
  return (
    <PanelZoomsContext value={(small || mode === 'pair') && touchFirst() ? noZooms : panelZooms}>
      <RailTopContext value={railTop}>
      <PhoneGoContext value={onPhone ? nav.go : null}>
      <div ref={root} data-testid="window" data-merged={(merged && !onPhone) || undefined} data-flush={flush || undefined} data-screen={one ? screen : pair ? 'pair' : undefined} data-page={(onPhone && phone.page !== null) || undefined} className={onPhone || inFrame ? 'phone-window' : `dot-grid relative flex h-dvh flex-col gap-2 overflow-hidden ${flush ? '' : 'px-2 pb-2'} ${merged ? 'pt-1.5' : bare && !flush ? 'pt-2' : ''}`} style={{ '--rail-room': `${railWidth === null ? 0 : railWidth + gap}px` } as CSSProperties}>
        <div data-testid="drag-band" className="title-bar absolute inset-x-0 top-0 -z-10 h-[52px]" />
        {(onPhone || inFrame) && <LinkSheet />}
        {onPhone || bare ? null : merged ? (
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
        {(onPhone || !merged) && barRow}
        <div className={`relative flex min-h-0 flex-1 ${onPhone ? '' : 'gap-2.5'}`}>
          {inPlace && (
            <aside data-testid="sidebar" className="relative flex flex-none flex-col gap-2 select-none" style={{ width }}>
              {sidebarBody}
              <ResizeEdge
                label="Sidebar width"
                side="right"
                size={width}
                limits={limits}
                onDrag={setDragged}
                onSize={(next) => {
                  keepSizeSet('sidebar', next, room);
                  onSidebarWidth?.(next);
                }}
                className="absolute inset-y-0 -right-2 w-1.5"
              />
            </aside>
          )}
          {phoneList}
          {overlaid && (
            <div ref={overlayBox} data-testid="sidebar-overlay" className="panel-overlay dot-grid left-0 z-30 flex pr-2.5 shadow-[var(--shadow-float)]">
              <aside data-testid="sidebar" className="flex min-w-0 flex-col gap-2 select-none" style={{ width: overlayWidth }}>
                {sidebarBody}
              </aside>
            </div>
          )}
          <div data-testid="main-area" onPointerDown={phone === undefined || one ? undefined : () => nav.touch('view')} className={`flex min-w-0 flex-1 ${onPhone || inFrame ? 'flex-col' : ''}`}>
            {inFrame && <FramedBar screen={viewScreen} title={phone.title} sub={phone.sub} marks={phone.marks} menu={phone.menu} />}
            {onPhone && (
              <PhoneBar
                screen={pending === null ? viewScreen : waitScreen}
                at="view"
                title={pending?.title ?? phone.title}
                sub={pending === null ? phone.sub : pending.sub}
                marks={pending === null ? phone.marks : pending.marks}
                lead={pair ? <ListButton hidden={sidebarHidden} onToggle={() => onSidebarToggle?.()} /> : logo}
                onBack={goesBack ? nav.back : undefined}
                menu={pending === null ? phone.menu : undefined}
                menuComes={pending !== null && opensChat(pending)}
                end={tabsButton}
                framed={pending === null ? framed : null}
              />
            )}
            <PhoneScreenPart screen={viewScreen} shown={!one || screen === 'view'} deep={onPhone ? nav.deep : inFrame && host?.lead === 'back'}>
              <div className={onPhone || inFrame ? 'phone-screen' : 'contents'} data-waits={pending !== null || undefined}>
                <Region name="main area">
                  <Covered covered={listOnly}>{viewDrawn && children}</Covered>
                </Region>
                {(onPhone || inFrame) && <PhoneWait screen={viewScreen} pending={pending} status={!statusHidden} off={phone?.off === true} />}
              </div>
            </PhoneScreenPart>
          </div>
        </div>
        {merged && !onPhone && barRow}
        {!statusHidden && !statusElsewhere && !onPhone && !(bare && small) && (
          <footer ref={footer} data-testid="status-line" data-low={low || undefined} className={low ? 'relative flex-none select-none' : 'max-h-[40vh] flex-none overflow-y-auto select-none'} style={{ '--status-rows': statusRows } as CSSProperties}>
            {(!low || statusOpen) && (
              <div data-testid={low ? 'status-line-all' : undefined} className={low ? 'status-all dot-grid' : 'contents'}>
                <Zoomed panel="statusLine" className="grid auto-rows-[46px] grid-cols-8 grid-rows-[repeat(var(--status-rows),46px)] gap-1.5">
                  <Region name="status line" className="col-span-8 row-span-2 items-center px-3">
                    {statusLine}
                  </Region>
                </Zoomed>
              </div>
            )}
            {low && (
              <Zoomed panel="statusLine" className="status-low">
                <Region name="status line" className="items-center px-3">
                  {statusLow}
                </Region>
              </Zoomed>
            )}
          </footer>
        )}
        {navShown && navBar}
        {onPhone && sheet === 'tabs' && phone.tabs !== undefined && <TabsSheet {...phone.tabs} onClose={closeSheet} />}
        {onPhone && sheet === 'more' && phone.pages !== undefined && <MoreSheet pages={phone.pages} current={listOnly ? null : pageNow} onClose={closeSheet} />}
        {onPhone && phone.always}
        {(onPhone || inFrame) && <div className="phone-end" />}
      </div>
      </PhoneGoContext>
      </RailTopContext>
    </PanelZoomsContext>
  );
}

export const measured = (width: number | null): boolean => width !== null || typeof ResizeObserver === 'undefined';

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
  railHeld = 0,
  onRailWidth,
  overlay = false,
  overlayWidth: keptOverlay = null,
  onOverlayWidth,
  onOverlayClose,
  onRoom,
  note,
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
  railHeld?: number;
  onRailWidth?(width: number | null): void;
  overlay?: boolean;
  overlayWidth?: number | null;
  onOverlayWidth?(width: number | null): void;
  onOverlayClose?(): void;
  onRoom?(room: boolean): void;
  note?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const chatBar = useScrollBar('chat');
  const phone = usePhone();
  const [ownSpace, setOwnSpace] = useState<number | null>(null);
  const space = phone ? 0 : ownSpace;
  const [dragged, setDragged] = useState<number | null>(null);
  const [whole, setWhole] = useState<number | null>(null);
  const [overlayDragged, setOverlayDragged] = useState<number | null>(null);
  const paneFit = useMemo(() => paneLimitsIn(whole), [whole]);
  const alone = Boolean(pane) && !phone && paneAlone(whole);
  const paneFills = paneFill || alone;
  const overlayFit = overlayLimits(whole);
  const overlayShown = overlayDragged ?? sizeIn(overlayFit, keptOverlay);
  const set = sizeSetIn('rail');
  const { limits, width: fitWidth, room } = railFit(railColumns, keptWidth, space, restOf(narrowestChat - narrowestMain, keptWidth, space, set), Infinity, heldOf(railHeld, keptWidth, space, set));
  const railWidth = dragged ?? fitWidth;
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
      setOwnSpace(element.clientWidth - (pane !== null && pane.offsetWidth > 0 ? pane.offsetWidth + gap : 0) - gap - narrowestMain);
    };
    measure();
    const observer = new ResizeObserver(() => flushSync(measure));
    observer.observe(element);
    if (pane !== null) observer.observe(pane);
    return () => observer.disconnect();
  }, [shown]);
  return (
    <div ref={box} className="relative flex min-w-0 flex-1 gap-2.5">
      {main ?? (
        <>
          <section data-testid="chat-column" className={`pane flex overflow-clip flex-col ${paneFills ? underPane : 'relative min-w-0 flex-1'}`}>
            <Zoomed panel="main" bar={chatBar} section="chat" className={`flex min-h-0 flex-col ${chatCompact ? 'flex-none' : 'flex-1'} ${terminal == null || phone ? '' : terminalFill && !chatCompact ? underPane : 'overflow-clip'}`}>
              {chat}
            </Zoomed>
            <TerminalPlace fill={terminalFill}>{terminal}</TerminalPlace>
          </section>
          <div data-testid="pane-place" className={`flex empty:hidden ${paneFills ? 'min-w-0 flex-1' : 'flex-none'}`}>
            <PaneAloneContext value={alone}>
              <PaneLimitsContext value={paneFit}>{pane}</PaneLimitsContext>
            </PaneAloneContext>
          </div>
        </>
      )}
      {asOverlay && !paneFill && (
        <RailOverlay width={overlayShown} limits={overlayFit} onDrag={setOverlayDragged} onWidth={(next) => onOverlayWidth?.(next)}>
          {rail}
        </RailOverlay>
      )}
      {railShown && room && measured(space) && !asOverlay && !paneFill && (
        <RailBox>
          <ResizeEdge
            label="Session rail width"
            side="left"
            size={railWidth}
            limits={limits}
            onDrag={setDragged}
            onSize={(next) => {
              keepSizeSet('rail', next, space);
              onRailWidth?.(next);
            }}
            className="absolute inset-y-0 -left-2 z-10 w-1.5"
          />
          <aside data-testid="rail" className="flex min-w-0 flex-none flex-col" style={{ width: railWidth }}>
            <Zoomed panel="rail" className="flex min-h-0 flex-1 flex-col gap-2">
              {rail}
            </Zoomed>
          </aside>
        </RailBox>
      )}
      {phone && (paneFill || asOverlay) && note !== undefined && <div className="phone-note-top">{note}</div>}
    </div>
  );
}

export function RailOverlay({ width, limits, onDrag, onWidth, children }: { width: number; limits: Limits; onDrag(width: number | null): void; onWidth(width: number | null): void; children: ReactNode }) {
  if (usePhone())
    return (
      <aside data-testid="rail" className="phone-layer phone-panel">
        <Zoomed panel="rail" className="flex min-h-0 flex-1 flex-col">
          {children}
        </Zoomed>
      </aside>
    );
  return (
    <div data-testid="rail-overlay" className="panel-overlay dot-grid right-0 z-30 flex max-w-full pl-2.5 shadow-[var(--shadow-float)]">
      <ResizeEdge label="Session rail width" side="left" size={width} limits={limits} onDrag={onDrag} onSize={onWidth} className="absolute inset-y-0 left-0 z-10 w-1.5" />
      <aside data-testid="rail" className="flex min-w-0 shrink flex-col" style={{ width }}>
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

export function Page({ children, ref, tabIndex, section, plain = false }: { children: ReactNode; ref?: Ref<HTMLElement>; tabIndex?: number; section?: ScrollSection | undefined; plain?: boolean }) {
  const bar = useScrollBar(section);
  return (
    <section ref={ref} tabIndex={tabIndex} data-testid="page" className={`${plain ? '' : 'pane '}flex min-w-0 flex-1 flex-col outline-none`}>
      <Zoomed panel="main" bar={bar} section={section} className="flex min-h-0 min-w-0 flex-1 flex-col">
        {children}
      </Zoomed>
    </section>
  );
}

export function TerminalPlace({ children, fill = false }: { children: ReactNode; fill?: boolean }) {
  const bar = useScrollBar('terminal');
  return (
    <div data-testid="terminal-place" data-bar={bar} data-section="terminal" className={`unzoom flex flex-col empty:hidden ${fill ? 'min-h-0 flex-1' : 'max-h-[max(120px,calc(100%_-_260px))] flex-none'}`}>
      <NoPanelZoom>{children}</NoPanelZoom>
    </div>
  );
}
