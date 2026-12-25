import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { remote } from '../bridge.ts';
import { useThisPc } from '../devices/DeviceMark.tsx';
import { Icon } from '../icons.tsx';
import { frameLink } from '../remote/frameLink.ts';
import type { ShownItem } from '../SessionMenu.tsx';
import { MenuRows } from './MenuRows.tsx';
import { withIcons } from './menuIcons.tsx';
import { lineWords, outerBar, useBarPresses, type FrameBar } from './frameBar.ts';
import { barSub } from './nav.ts';
import { PhoneMenuPlace, useScreenParts, type PhoneScreen } from './screen.tsx';
import { Sheet } from './Sheet.tsx';

export type PhoneMenuGroups = ReadonlyArray<readonly ShownItem[]>;

export function PhoneBar({ screen, at, lead, title, sub, marks, onBack, menu, menuComes = false, end, framed = null }: { screen: PhoneScreen; at: 'list' | 'view'; lead?: ReactNode; title: string; sub?: string | null | undefined; marks?: ReactNode; onBack?: (() => void) | undefined; menu?: (() => PhoneMenuGroups) | undefined; menuComes?: boolean; end?: ReactNode; framed?: FrameBar }) {
  const [open, setOpen] = useState(false);
  const bar = useRef<HTMLElement>(null);
  useBarPresses(bar, framed !== null);
  const parts = useScreenParts(screen);
  const inner = parts.title;
  const outer = outerBar.use()?.lead ?? null;
  const here = useThisPc();
  useLayoutEffect(() => {
    if (outer !== null) frameLink?.phone('shown');
  }, [outer !== null]);
  const leave = (): void => frameLink?.phone('lead');
  const back = inner?.back?.current === undefined ? (onBack ?? (outer === 'back' ? leave : undefined)) : () => inner.back?.current?.();
  const under = inner !== null && remote?.view === 'page' ? barSub(here, inner.sub) : (inner === null ? sub : inner.sub) || (outer === null ? null : here);
  const press = inner?.press ?? null;
  const words = lineWords.use();
  const noSub = under == null || under === '';
  const line = words === null ? null : (
    <span role="status" data-testid="reconnecting" className={`min-w-0 truncate text-acc2 ${noSub ? 'text-md font-semibold' : ''}`}>
      {words}
    </span>
  );
  const head = (
    <>
      <span className="flex min-w-0 items-center gap-2">
        {noSub && line !== null ? (
          line
        ) : (
          <span data-testid="phone-title" className="min-w-0 truncate text-md font-semibold">
            {inner?.title ?? title}
          </span>
        )}
        {inner === null && marks}
      </span>
      {!noSub && (
        <span className="flex min-w-0 items-center gap-1 text-xs text-faint">
          {line ?? (
            <span data-testid="phone-sub" className="min-w-0 truncate">
              {under}
            </span>
          )}
          {press !== null && <Icon name="down" className="size-3 flex-none" />}
        </span>
      )}
    </>
  );
  return (
    <header ref={bar} data-testid="phone-bar" data-screen={at} data-framed={framed ?? undefined} className="phone-bar">
      {back !== undefined ? (
        <button type="button" aria-label="Back" data-bar-part="lead" onClick={back} className="phone-button">
          <Icon name="right" className="size-5 -scale-x-100" />
        </button>
      ) : outer === 'list' ? (
        <button type="button" aria-label="Hide the Session list" data-bar-part="lead" onClick={leave} className="phone-button">
          <Icon name="sidebar" className="size-5" />
        </button>
      ) : (
        lead
      )}
      {press === null ? (
        <div className="phone-head">{head}</div>
      ) : (
        <button type="button" aria-haspopup="dialog" onClick={() => press.current?.()} className="phone-head">
          {head}
        </button>
      )}
      <div ref={screen.setSlot} data-testid="phone-actions" className="phone-actions" />
      {end}
      {((menu !== undefined && inner === null) || parts.menus > 0 || menuComes) && (
        <button type="button" aria-label="More actions" aria-haspopup="dialog" aria-expanded={open} aria-disabled={menuComes || undefined} onClick={() => !menuComes && setOpen(true)} className="phone-button">
          <Icon name="dots" className="size-5" />
        </button>
      )}
      {open && (
        <Sheet label="Actions" onClose={() => setOpen(false)}>
          <PhoneMenuPlace screen={screen} />
          {menu !== undefined && inner === null && <MenuRows groups={withIcons(menu())} onDone={() => setOpen(false)} label="Session menu" />}
        </Sheet>
      )}
    </header>
  );
}
