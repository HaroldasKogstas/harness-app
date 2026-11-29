import { useCallback, useRef, useState, type RefObject } from 'react';
import type { PageSettings } from '@harness/protocol/settings';
import { Icon } from './icons.tsx';
import { useDismiss } from './SessionMenu.tsx';
import { useInside, zoomOf } from './float.ts';
import { sidebarRows, type Change } from './SettingsPage.tsx';

function ViewMenuPanel({ settings, change, opener, onClose }: { settings: PageSettings; change: Change; opener: RefObject<HTMLElement | null>; onClose(): void }) {
  const { box, ref } = useDismiss(onClose, { opener });
  useInside(box);
  const at = opener.current?.getBoundingClientRect();
  const zoom = opener.current === null ? 1 : zoomOf(opener.current);
  return (
    <div ref={ref} role="dialog" aria-label="View menu" style={{ top: ((at?.bottom ?? 0) + 4) / zoom, left: (at?.right ?? 0) / zoom - 300 }} className="fixed z-50 flex w-[300px] flex-col gap-1 overflow-y-auto rounded-[3px] border border-line2 bg-raised p-2 text-[12.5px] shadow-[var(--shadow-float)]">
      {sidebarRows(settings, change).map((row) => (
        <div key={row.name} className="flex items-center justify-between gap-2">
          <span className="text-muted">{row.name}</span>
          <span className="flex gap-1">{row.control}</span>
        </div>
      ))}
    </div>
  );
}

export function ViewMenu({ settings, change }: { settings: PageSettings; change: Change }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  return (
    <div className="relative">
      <button ref={opener} type="button" aria-label="View menu" title="View menu" aria-expanded={open} onClick={() => setOpen((value) => !value)} className="btn btn-secondary w-[34px] px-0">
        <Icon name="sliders" />
      </button>
      {open && <ViewMenuPanel settings={settings} change={change} opener={opener} onClose={close} />}
    </div>
  );
}
