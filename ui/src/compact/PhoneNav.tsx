import { use, type ReactNode } from 'react';
import { AdminList, AdminRightsContext, shieldFace } from '../AdminRights.tsx';
import { Boundary } from '../boundary.tsx';
import { DeviceIcon } from '../devices/icons.tsx';
import { devicesPage } from '../devices/state.ts';
import { noExtensions, settingsPage, type Extensions } from '../extensions.tsx';
import { Icon } from '../icons.tsx';
import { muteMenu } from '../MuteButton.tsx';
import { muteLeft } from '../mute.ts';
import { PageIcon, pageOrder } from '../pageIcons.tsx';
import { showsExtension, showsKind } from '../remote/access.ts';
import { MenuRows } from './MenuRows.tsx';
import { lineWords } from './frameBar.ts';
import { formView, PhoneGoContext, type Screen } from './nav.ts';
import type { PhonePages } from './PhoneFrame.tsx';
import { Sheet, SheetRow } from './Sheet.tsx';

const inboxPage = 'inbox.main';

const gitPage = 'git.main';

const importPage = 'export-import.import';

const firstPages: readonly string[] = [inboxPage, gitPage];

const usagePart = 'status-line.usage';

type Page = Extensions['pages'][number];

export const isFirstLevel = (page: string | null): boolean => page !== null && firstPages.includes(page);

const allowed = (id: string): boolean => showsExtension(id.split('.')[0] ?? '');

const shownPages = (extensions: Extensions): Page[] => extensions.pages.filter((page) => allowed(page.id));

function Count({ useCount }: { useCount(): unknown }) {
  const count = useCount();
  return typeof count === 'number' && count > 0 ? <span className="count">{count > 99 ? '99+' : count}</span> : null;
}

const PageCount = ({ page }: { page: Page | undefined }): ReactNode =>
  page?.useCount === undefined ? null : (
    <Boundary fallback={() => null}>
      <Count useCount={page.useCount} />
    </Boundary>
  );

function NavButton({ label, current = false, accent = false, onClick, children, count, popup }: { label: string; current?: boolean; accent?: boolean; onClick(): void; children: ReactNode; count?: ReactNode; popup?: boolean }) {
  return (
    <button type="button" aria-label={label} aria-current={current ? 'page' : undefined} aria-haspopup={popup === undefined ? undefined : 'dialog'} aria-expanded={popup} data-accent={accent || undefined} onClick={onClick} className="phone-nav-button">
      <span className="phone-nav-icon">
        {children}
        {count}
      </span>
      <span aria-hidden="true" className="phone-nav-name">
        {label}
      </span>
    </button>
  );
}

const toTop = (areas: Iterable<HTMLElement>): void => {
  for (const area of areas) if (area.scrollTop > 0) area.scrollTo({ top: 0, behavior: 'smooth' });
};

const short = (title: string): string => title.replace(/ Sessions?$/, '');

function MorePc({ pages, onOpen }: { pages: PhonePages; onOpen(): void }) {
  const self = pages.pcs?.self;
  const words = lineWords.use();
  if (self === undefined) return null;
  const others = pages.pcs?.others ?? [];
  const on = others.filter((device) => device.online).length;
  return (
    <button type="button" onClick={onOpen} className="more-pc">
      <DeviceIcon icon={self.icon} color={self.color} kind={self.kind} seed={self.id} size={36} tile />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-semibold">{self.name}</span>
        <span className={`truncate text-sm ${pages.reconnecting ? 'text-acc2' : 'text-faint'}`}>{pages.reconnecting ? (words ?? 'Connecting…') : others.length === 0 ? 'Online' : `Online · ${on} of ${others.length} other ${others.length === 1 ? 'PC' : 'PCs'} online`}</span>
      </span>
      {others.map((device) => (
        <DeviceIcon key={device.id} icon={device.icon} color={device.color} kind={device.kind} seed={device.id} size={18} offline={!device.online} label={`${device.name}, ${device.online ? 'online' : 'offline'}`} />
      ))}
      <Icon name="right" className="size-4 flex-none text-faint" />
    </button>
  );
}

function useOpenPage(pages: PhonePages): (id: string, title: string) => void {
  const go = use(PhoneGoContext);
  return (id, title) => {
    go?.open({ title, to: id, nav: true });
    pages.onPage(id);
  };
}

export function MoreSheet({ pages, current, onClose }: { pages: PhonePages; current: string | null; onClose(): void }) {
  const { extensions, mutedUntil } = pages;
  const openPage = useOpenPage(pages);
  const onOpen = (id: string, title: string): void => {
    onClose();
    openPage(id, title);
  };
  const rank = (id: string): number => (pageOrder.includes(id) ? pageOrder.indexOf(id) : pageOrder.length);
  const cells = [
    ...shownPages(extensions)
      .filter((page) => !firstPages.includes(page.id) && (page.button || pageOrder.includes(page.id)))
      .sort((one, two) => rank(one.id) - rank(two.id)),
    ...(showsKind('devices-refresh') ? [{ id: devicesPage, title: 'Devices' }] : []),
    ...shownPages(extensions).filter((page) => page.id === importPage),
    ...(showsKind('settings-change') ? [{ id: settingsPage, title: 'Settings' }] : []),
  ];
  const usage = extensions.railParts.find((part) => part.id === usagePart);
  const left = typeof mutedUntil === 'number' ? muteLeft(mutedUntil, Date.now()) : null;
  const rights = shieldFace(use(AdminRightsContext).rows);
  return (
    <Sheet label="More" onClose={onClose}>
      <MorePc pages={pages} onOpen={() => onOpen(devicesPage, 'Devices')} />
      <div role="group" aria-label="Pages" className="more-pages">
        {cells.map((cell) => (
          <button key={cell.id} type="button" aria-current={cell.id === current ? 'page' : undefined} onClick={() => onOpen(cell.id, cell.title)} className="more-page">
            <span className="phone-nav-icon">
              {cell.id === importPage ? <Icon name="arrowDown" className="size-6" /> : <PageIcon id={cell.id} title={cell.title} className="size-6" />}
              {'useCount' in cell && <PageCount page={cell} />}
            </span>
            <span className="truncate">{short(cell.title)}</span>
          </button>
        ))}
      </div>
      {usage !== undefined && (
        <div role="group" aria-label="Limits" onClick={(event) => event.target instanceof Element && event.target.closest('button') !== null && onClose()} className="more-limits">
          <Boundary fallback={() => null}>
            <usage.component sessionId={null} />
          </Boundary>
        </div>
      )}
      {(rights !== null || mutedUntil !== undefined) && (
        <div className="sheet-part">
          {rights !== null && (
            <SheetRow icon={<Icon name="shield" className={rights.ended ? 'text-red' : 'text-acc2'} />} label="Admin rights" value={`${rights.count} ${rights.ended ? 'ended' : 'on'}`}>
              <div className="px-4 pb-4">
                <AdminList place="page" empty={<p className="text-muted">No Session has administrator rights.</p>} onDone={onClose} />
              </div>
            </SheetRow>
          )}
          {mutedUntil !== undefined && (
            <SheetRow icon={<Icon name={mutedUntil === null ? 'speaker' : 'speakerOff'} />} label="Mute sounds" value={mutedUntil === null ? 'Off' : (left ?? 'On')}>
              <MenuRows groups={muteMenu(mutedUntil, onClose)} onDone={onClose} label="Mute sounds" />
            </SheetRow>
          )}
        </div>
      )}
    </Sheet>
  );
}

export function PhoneNavBar({ pages, pair, screen, current, more, onMore }: { pages: PhonePages; pair: boolean; screen: Screen; current: string | null; more: boolean; onMore(): void }) {
  const go = use(PhoneGoContext);
  const open = useOpenPage(pages);
  const shown = shownPages(pages.extensions);
  const onList = pair ? current === null : screen === 'list';
  const holds = (id: string): boolean => shown.some((page) => page.id === id) || (pages.extensions === noExtensions && allowed(id));
  const toList = (): void => {
    if (onList) toTop(document.querySelectorAll('[data-testid="sidebar-modules"]'));
    else if (pair) pages.onSession();
    else go?.list();
  };
  const tap = (id: string, title: string): void => {
    if (!onList && current === id) toTop(document.querySelectorAll('[data-testid="main-area"] *'));
    else open(id, title);
  };
  return (
    <nav data-testid="phone-nav" aria-label="Main" className="phone-nav">
      <NavButton label="Sessions" current={onList} onClick={toList}>
        <PageIcon id="session" title="Sessions" className="size-5.5" />
      </NavButton>
      {holds(inboxPage) && (
        <NavButton label="Inbox" current={!onList && current === inboxPage} onClick={() => tap(inboxPage, 'Inbox')} count={<PageCount page={shown.find((page) => page.id === inboxPage)} />}>
          <PageIcon id={inboxPage} title="Inbox" className="size-5.5" />
        </NavButton>
      )}
      <NavButton
        label="New"
        accent
        onClick={() => {
          go?.open({ title: 'New Session', to: formView });
          pages.onNew();
        }}
      >
        <Icon name="plus" className="size-5.5" />
      </NavButton>
      {holds(gitPage) && (
        <NavButton label="Git" current={!onList && current === gitPage} onClick={() => tap(gitPage, 'Git')}>
          <PageIcon id={gitPage} title="Git" className="size-5.5" />
        </NavButton>
      )}
      <NavButton label="More" popup={more} current={!onList && current !== null && !firstPages.includes(current)} onClick={onMore}>
        <Icon name="dots" className="size-5.5" />
      </NavButton>
    </nav>
  );
}
