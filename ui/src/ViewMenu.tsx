import { Fragment, useCallback, useRef, useState, type ReactNode, type RefObject } from 'react';
import { defaultSettings, flairNames, flairOn, type PageSettings } from '@harness/protocol/settings';
import { Icon } from './icons.tsx';
import { useDismiss } from './SessionMenu.tsx';
import { useInside, zoomOf } from './float.ts';
import { usePhone } from './compact/mode.ts';
import { Sheet, SheetRow } from './compact/Sheet.tsx';
import { SectionBar } from './scrollBars.tsx';
import { flairLabels, flairPart, sidebarRows, type Change } from './SettingsPage.tsx';

type ViewRows = { settings: PageSettings; change: Change; devices: boolean; onClose(): void; onNewGroup?(): void };

const orderRows: readonly string[] = ['Grouping', 'Session sort', 'Project sort', 'Sessions per Project'];

const isFlair = (row: { part?: string }): boolean => row.part === flairPart;

export function ViewSheet({ settings, change, devices, onClose, onNewGroup }: ViewRows) {
  const rows = sidebarRows(settings, change, devices);
  const line = ({ name, control }: (typeof rows)[number]): ReactNode => (
    <div key={name} className="sheet-setting">
      <span className="min-w-0 flex-1">{name}</span>
      {control}
    </div>
  );
  return (
    <Sheet label="View menu" title="Session list" onClose={onClose}>
      {rows.filter((row) => !orderRows.includes(row.name) && !isFlair(row)).reverse().map(line)}
      <p className="sheet-heading">Order</p>
      {rows.filter(({ name }) => orderRows.includes(name)).map(line)}
      <p className="sheet-heading">On each Session row</p>
      {rows.filter(isFlair).map(line)}
      {onNewGroup !== undefined && (
        <SheetRow
          icon={<Icon name="plus" />}
          label="New group…"
          onSelect={() => {
            onClose();
            onNewGroup();
          }}
        />
      )}
    </Sheet>
  );
}

const inFilter: ReadonlySet<string> = new Set(['Filter mode', 'Only active Sessions', 'Only unread Sessions']);

const inOrder: ReadonlySet<string> = new Set(['Grouping', 'Session sort', 'Project sort']);

function FlairChips({ settings, change, devices }: Pick<ViewRows, 'settings' | 'change' | 'devices'>) {
  const full = { ...defaultSettings, ...settings };
  const shown = flairNames.filter((flair) => devices || flair !== 'device' || settings.flairs.device !== undefined);
  return (
    <div role="group" aria-label="On each Session row" className="flex flex-col gap-1.5">
      <span className="text-muted">On each Session row</span>
      <span className="flex flex-wrap gap-1.5">
        {shown.map((flair) => {
          const on = flairOn(full, flair);
          return (
            <button key={flair} type="button" role="switch" aria-checked={on} onClick={() => change('flairs', { ...settings.flairs, [flair]: !on })} className="chip view-chip">
              {flairLabels[flair]}
            </button>
          );
        })}
      </span>
    </div>
  );
}

function ViewMenuPanel({ settings, change, devices, opener, onClose, onNewGroup }: { settings: PageSettings; change: Change; devices: boolean; opener: RefObject<HTMLElement | null>; onClose(): void; onNewGroup?(): void }) {
  const { box, ref } = useDismiss(onClose, { opener });
  useInside(box);
  const at = opener.current?.getBoundingClientRect();
  const zoom = opener.current === null ? 1 : zoomOf(opener.current);
  const rows = sidebarRows(settings, change, devices, true).filter((row) => !isFlair(row) && !inFilter.has(row.name));
  const part = (order: boolean): ReactNode =>
    rows
      .filter((row) => inOrder.has(row.name) === order)
      .map((row) => (
        <Fragment key={row.name}>
          <span className="whitespace-nowrap text-muted">{row.name}</span>
          <span className="view-control">{row.control}</span>
        </Fragment>
      ));
  return (
    <div ref={ref} role="dialog" aria-label="View menu" style={{ top: ((at?.bottom ?? 0) + 4) / zoom, left: (at?.right ?? 0) / zoom - 350 }} className="fixed z-50 flex w-[350px] flex-col gap-3 overflow-y-auto rounded-[3px] border border-line2 bg-raised p-3 text-base shadow-[var(--shadow-float)]">
      <div className="view-rows">{part(true)}</div>
      <div className="h-px flex-none bg-line" />
      <FlairChips settings={settings} change={change} devices={devices} />
      <div className="view-rows">{part(false)}</div>
      <div className="h-px flex-none bg-line" />
      <div className="view-rows">
        <span className="text-muted">Scroll bar</span>
        <span className="view-control">
          <SectionBar section="sidebar" />
        </span>
        {onNewGroup !== undefined && (
          <>
            <span className="text-muted">Project groups</span>
            <span className="view-control">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNewGroup();
                }}
                className="btn btn-secondary h-7"
              >
                New group…
              </button>
            </span>
          </>
        )}
      </div>
    </div>
  );
}

export function ViewMenu({ settings, change, devices, onNewGroup }: { settings: PageSettings; change: Change; devices: boolean; onNewGroup?(): void }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const phone = usePhone();
  return (
    <div className="relative">
      <button ref={opener} type="button" aria-label="View menu" data-hover={open ? '' : 'View: grouping, order, and what a row shows'} aria-expanded={open} onClick={() => setOpen((value) => !value)} className="btn btn-secondary h-7 w-7 px-0">
        <Icon name="sliders" />
      </button>
      {open && phone && <ViewSheet settings={settings} change={change} devices={devices} onClose={close} {...(onNewGroup === undefined ? {} : { onNewGroup })} />}
      {open && !phone && <ViewMenuPanel settings={settings} change={change} devices={devices} opener={opener} onClose={close} {...(onNewGroup === undefined ? {} : { onNewGroup })} />}
    </div>
  );
}
