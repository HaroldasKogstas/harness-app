import { use, useLayoutEffect, useRef } from 'react';
import { remoteTabOf, showsSession, type Tab, type TabsState } from '@harness/protocol/tabs';
import { Icon } from '../icons.tsx';
import type { TabLabel, TabMarks } from '../TabStrip.tsx';
import { PhoneGoContext } from './nav.ts';

export function PhoneTabs({ state, labelOf, stateOf, onActivate, onClose, onMenu }: { state: TabsState; labelOf(tab: Tab): TabLabel; stateOf(tab: Tab): TabMarks; onActivate(id: string): void; onClose(id: string): void; onMenu(id: string, at: { x: number; y: number }): void }) {
  const go = use(PhoneGoContext);
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = list.current?.querySelector<HTMLElement>('[data-active]');
    const scroller = row?.closest<HTMLElement>('.sheet-scroll');
    if (row == null || scroller == null) return;
    const place = row.getBoundingClientRect();
    const room = scroller.getBoundingClientRect();
    if (place.top < room.top || place.bottom > room.bottom) scroller.scrollTop += place.top + place.height / 2 - room.top - room.height / 2;
  }, [state.active]);
  return (
    <div ref={list} data-testid="phone-tabs" className="sheet-part">
      {state.tabs.map((tab) => {
        const label = labelOf(tab);
        const marks = stateOf(tab);
        const active = tab.id === state.active;
        return (
          <div
            key={tab.id}
            data-active={active || undefined}
            onContextMenu={(event) => {
              event.preventDefault();
              onMenu(tab.id, { x: event.clientX, y: event.clientY });
            }}
            className="phone-tab"
          >
            <button type="button" aria-current={active ? 'page' : undefined} onClick={() => {
                if (active) go?.show();
                else go?.open({ title: label.name, sub: label.project, to: tab.id, nav: !showsSession(tab) && remoteTabOf(tab.page) === null, bare: remoteTabOf(tab.page)?.view === 'page' });
                onActivate(tab.id);
              }} className="phone-tab-name">
              <span className="flex w-3 flex-none justify-center">{marks.dot}</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-w-0 items-center gap-1.5">
                  {marks.from}
                  <span className="truncate">{label.name}</span>
                </span>
                {label.project !== null && <span className="truncate text-sm text-faint">{label.project}</span>}
              </span>
              <span className="flex flex-none items-center gap-1.5">{marks.icons}</span>
            </button>
            {tab.locked === true ? (
              <span title="Locked" className="phone-button text-faint">
                <Icon name="lock" className="size-4" />
              </span>
            ) : (
              state.tabs.length > 1 && (
                <button type="button" aria-label={`Close ${label.name}`} onClick={() => {
                    if (active) go?.stay();
                    onClose(tab.id);
                  }} className="phone-button">
                  <Icon name="x" className="size-4.5" />
                </button>
              )
            )}
          </div>
        );
      })}
    </div>
  );
}
