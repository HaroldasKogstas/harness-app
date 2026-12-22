import { useCallback, useRef, useState, type RefObject } from 'react';
import type { PageSettings } from '@harness/protocol/settings';
import { Icon } from './icons.tsx';
import { useDismiss } from './SessionMenu.tsx';
import { useInside, zoomOf } from './float.ts';
import { SectionBar } from './scrollBars.tsx';
import { sidebarRows, type Change } from './SettingsPage.tsx';

function ViewMenuPanel({ settings, change, devices, opener, onClose, onNewGroup }: { settings: PageSettings; change: Change; devices: boolean; opener: RefObject<HTMLElement | null>; onClose(): void; onNewGroup?(): void }) {
  const { box, ref } = useDismiss(onClose, { opener });
  useInside(box);
  const at = opener.current?.getBoundingClientRect();
  const zoom = opener.current === null ? 1 : zoomOf(opener.current);
  return (
    <div ref={ref} role="dialog" aria-label="View menu" style={{ top: ((at?.bottom ?? 0) + 4) / zoom, left: (at?.right ?? 0) / zoom - 330 }} className="fixed z-50 flex w-[330px] flex-col gap-1 overflow-y-auto rounded-[3px] border border-line2 bg-raised p-2 text-[12.5px] shadow-[var(--shadow-float)]">
      {sidebarRows(settings, change, devices).map((row) => (
        <div key={row.name} className="flex items-center justify-between gap-2">
          <span className="whitespace-nowrap text-muted">{row.name}</span>
          <span className="flex gap-1">{row.control}</span>
        </div>
      ))}
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted">Scroll bar</span>
        <SectionBar section="sidebar" />
      </div>
      {onNewGroup !== undefined && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted">Project groups</span>
          <button
            type="button"
            onClick={() => {
              onClose();
              onNewGroup();
            }}
            className="btn btn-secondary h-7"
          >
            New group...
          </button>
        </div>
      )}
    </div>
  );
}

export function ViewMenu({ settings, change, devices, onNewGroup }: { settings: PageSettings; change: Change; devices: boolean; onNewGroup?(): void }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  return (
    <div className="relative">
      <button ref={opener} type="button" aria-label="View menu" title="View menu" aria-expanded={open} onClick={() => setOpen((value) => !value)} className="btn btn-secondary w-[34px] px-0">
        <Icon name="sliders" />
      </button>
      {open && <ViewMenuPanel settings={settings} change={change} devices={devices} opener={opener} onClose={close} {...(onNewGroup === undefined ? {} : { onNewGroup })} />}
    </div>
  );
}
