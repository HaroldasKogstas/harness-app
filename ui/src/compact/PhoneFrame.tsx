import { use, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { SidebarDevices } from '../devices/sidebar.ts';
import type { Extensions } from '../extensions.tsx';
import { Icon } from '../icons.tsx';
import { frameLink } from '../remote/frameLink.ts';
import { Spinner } from '../Spinner.tsx';
import { hostBar } from './frameBar.ts';
import { opensChat, PhoneGoContext, type Pending } from './nav.ts';
import { PhoneBar, type PhoneMenuGroups } from './PhoneBar.tsx';
import type { PhoneScreen } from './screen.tsx';
import { Sheet } from './Sheet.tsx';

export type PhoneTabsPart = { count: number; rows(close: () => void): ReactNode; onNew(): void; onReopen?: (() => void) | undefined };

export type PhonePages = { extensions: Extensions; onPage(id: string): void; onSession(): void; onNew(): void; pcs: SidebarDevices | undefined; reconnecting: boolean; mutedUntil: number | null | undefined };

export type PhoneParts = {
  viewKey: string | null;
  chat?: boolean;
  page: string | null;
  title: string;
  sub?: string | null;
  marks?: ReactNode;
  menu?: (() => PhoneMenuGroups) | undefined;
  tabs?: PhoneTabsPart | undefined;
  filter?: ReactNode;
  sift?: string;
  onSiftClear?: (() => void) | null;
  always?: ReactNode;
  off?: boolean;
  pages?: PhonePages;
  above?: (() => void) | undefined;
  onBack?(tab: string): boolean;
};

const boneRows = [0, 1, 2, 3, 4];

export function PhoneWait({ screen, pending, status, off = false }: { screen: PhoneScreen; pending: Pending | null; status: boolean; off?: boolean }) {
  const waits = useSyncExternalStore(screen.subscribe, () => screen.get().waits);
  const now = pending === null ? (waits > 0 ? 'chat' : null) : opensChat(pending) ? 'chat' : 'page';
  const [before, setBefore] = useState(now);
  useLayoutEffect(() => setBefore(now), [now]);
  const shown = now ?? before;
  if (shown === null) return null;
  return (
    <div role="status" aria-label="Opening" data-testid="phone-wait" data-chat={shown === 'chat' || undefined} className="phone-wait">
      {off && <p className="phone-wait-note">Opens when the connection is back</p>}
      {shown === 'page' ? (
        !off && <Spinner />
      ) : (
        <>
          <div aria-hidden="true" className="chat-bones">
            {boneRows.map((row) => (
              <div key={row}>
                <i />
                <i />
                <i />
                <i />
                <i />
              </div>
            ))}
          </div>
          <div aria-hidden="true" inert className="chat-foot">
            {status && (
              <div className="status-low phone-status">
                <i />
                <i />
                <i />
              </div>
            )}
            <div className="phone-box prompt-frame flex flex-col">
              <div data-hint="Write a Prompt" className="phone-field type-prose" />
              <div className="prompt-line">
                <span className="line-button">
                  <Icon name="plus" className="size-5" />
                </span>
                <i />
                <span className="line-space" />
                <button type="button" disabled className="btn btn-primary line-end">
                  <Icon name="arrowUp" className="size-4" />
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function TabCount({ count, open = false, onOpen }: { count: number; open?: boolean; onOpen(): void }) {
  return (
    <button type="button" aria-label={count === 1 ? '1 Tab' : `${count} Tabs`} aria-haspopup="dialog" aria-expanded={open} data-bar-part="tabs" onClick={onOpen} className="phone-button">
      <span aria-hidden="true" className="tab-count">
        {count}
      </span>
    </button>
  );
}

export function ListButton({ hidden, onToggle }: { hidden: boolean; onToggle(): void }) {
  return (
    <button type="button" aria-label={hidden ? 'Show the Session list' : 'Hide the Session list'} aria-pressed={!hidden} data-bar-part="lead" onClick={onToggle} className="phone-button">
      <Icon name="sidebar" className="size-5" />
    </button>
  );
}

export function FramedBar({ screen, title, sub, marks, menu }: Pick<PhoneParts, 'title' | 'sub' | 'marks' | 'menu'> & { screen: PhoneScreen }) {
  const host = hostBar.use();
  useLayoutEffect(() => frameLink?.phone('shown'), []);
  const lead = (): void => frameLink?.phone('lead');
  return (
    <PhoneBar
      screen={screen}
      at="view"
      title={title}
      sub={sub}
      marks={marks}
      menu={menu}
      lead={host?.lead === 'list' && <ListButton hidden={false} onToggle={lead} />}
      onBack={host?.lead === 'back' ? lead : undefined}
      end={host !== null && host.tabs > 0 && <TabCount count={host.tabs} onOpen={() => frameLink?.phone('tabs')} />}
    />
  );
}

export function TabsSheet({ rows, onNew, onReopen, onClose }: PhoneTabsPart & { onClose(): void }) {
  const go = use(PhoneGoContext);
  return (
    <Sheet
      label="Tabs"
      title="Tabs"
      onClose={onClose}
      footer={
        <>
          {onReopen !== undefined && (
            <button
              type="button"
              onClick={() => {
                go?.stay();
                onReopen();
              }}
              className="btn btn-secondary"
            >
              Reopen closed Tab
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onClose();
              onNew();
            }}
            className="btn btn-secondary"
          >
            New Tab
          </button>
        </>
      }
    >
      {rows(onClose)}
    </Sheet>
  );
}

export function PhoneFilter({ text, active, unread, onText, onActive, onUnread, onSearch, children }: { text: string; active: boolean; unread: boolean; onText(text: string): void; onActive(on: boolean): void; onUnread(on: boolean): void; onSearch?: ((text: string) => void) | undefined; children?: ReactNode }) {
  const chips = [...(active ? [{ label: 'Active', off: () => onActive(false) }] : []), ...(unread ? [{ label: 'Unread', off: () => onUnread(false) }] : [])];
  return (
    <div data-testid="phone-filter" className="phone-filter">
      <label className="phone-find">
        <Icon name="search" className="size-4 flex-none text-faint" />
        {chips.map(({ label, off }) => (
          <button key={label} type="button" aria-label={`${label}: show all Sessions`} onClick={off} className="phone-chip">
            {label}
            <Icon name="x" className="size-3" />
          </button>
        ))}
        <input
          type="text"
          enterKeyHint="search"
          autoComplete="off"
          aria-label="Filter Sessions"
          placeholder="Filter Sessions"
          value={text}
          onChange={(event) => onText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || text.trim() === '') return;
            event.currentTarget.blur();
            if (onSearch !== undefined && document.querySelector('[data-testid="sidebar-list"] [data-session]') === null) onSearch(text.trim());
          }}
        />
        {text !== '' && (
          <button type="button" aria-label="Clear the filter" onClick={() => onText('')} className="phone-find-clear">
            <Icon name="x" className="size-4" />
          </button>
        )}
      </label>
      {children}
    </div>
  );
}
