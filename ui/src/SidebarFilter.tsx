import { useState, type ReactNode } from 'react';
import type { FilterMode } from '@harness/protocol/settings';
import { Icon } from './icons.tsx';
import { useKeyPart } from './keys.tsx';
import { SessionMenu } from './SessionMenu.tsx';

const filterModes: Array<[FilterMode, string]> = [
  ['both', 'Projects and Sessions'],
  ['projects', 'Only Projects'],
  ['sessions', 'Only Sessions'],
];

type Props = { text: string; mode: FilterMode; active: boolean; unread: boolean; onText(text: string): void; onMode(mode: FilterMode): void; onActive(on: boolean): void; onUnread(on: boolean): void; onSearch?: ((text: string) => void) | undefined; onLeave?(): void; children?: ReactNode };

export function SidebarFilter({ text, mode, active, unread, onText, onMode, onActive, onUnread, onSearch, onLeave, children }: Props) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const part = useKeyPart('Sidebar filter', {
    'filter.clear': () => (text !== '' ? onText('') : onLeave === undefined ? false : onLeave()),
    'filter.list': () => document.querySelector<HTMLElement>('[data-testid="sidebar-list"]')?.focus(),
    'filter.open': () => {
      if (text.trim() === '') return false;
      const first = document.querySelector<HTMLElement>('[data-testid="sidebar-list"] [data-session]');
      if (first === null) onSearch?.(text.trim());
      else first.click();
    },
    'filter.search': () => (text.trim() === '' || onSearch === undefined ? false : onSearch(text.trim())),
  });
  const modeName = filterModes.find(([value]) => value === mode)?.[1] ?? '';
  const chips = [...(active ? [{ label: 'Active', off: () => onActive(false) }] : []), ...(unread ? [{ label: 'Unread', off: () => onUnread(false) }] : [])];
  return (
    <div className="flex gap-1.5">
      <div ref={part} className="@container flex h-7 min-w-0 flex-1 items-center gap-1 rounded-[3px] border border-line bg-field pr-px pl-2 focus-within:border-acc-line">
        {chips.map(({ label, off }) => (
          <button key={label} type="button" data-testid="filter-chip" data-hover={`Only ${label.toLowerCase()} Sessions show. Click to show all.`} onClick={off} className="hidden h-5 flex-none items-center gap-1 rounded-[2px] bg-tint px-1.5 text-xs text-acc2 hover:text-text @min-[170px]:flex">
            {label}
            <Icon name="x" className="size-2.5" />
          </button>
        ))}
        <input type="text" aria-label="Filter Sessions" placeholder="Filter Sessions" value={text} onChange={(event) => onText(event.target.value)} className="min-w-0 flex-1 bg-transparent text-ellipsis text-text outline-none placeholder:text-faint" />
        {text !== '' && (
          <button type="button" aria-label="Clear the filter" data-hover="Clear the filter" onClick={() => onText('')} className="grid size-6 flex-none place-items-center rounded-[3px] text-faint hover:bg-hover hover:text-text">
            <Icon name="x" className="size-3" />
          </button>
        )}
        <button
          type="button"
          aria-label="Filter mode"
          data-hover={menu !== null ? '' : ['What the filter compares', modeName, ...chips.map(({ label }) => `only ${label.toLowerCase()}`)].join(' · ')}
          aria-haspopup="menu"
          aria-expanded={menu !== null}
          onMouseDown={(event) => {
            if (menu !== null) event.stopPropagation();
          }}
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            setMenu(menu === null ? { x: rect.right - 260, y: rect.bottom + 4 } : null);
          }}
          className={`grid size-6 flex-none place-items-center rounded-[3px] hover:bg-hover aria-expanded:bg-hover ${mode === 'both' && chips.length === 0 ? 'text-faint hover:text-text' : 'text-acc'}`}
        >
          <Icon name="funnel" className="size-3" />
        </button>
      </div>
      {children}
      {menu !== null && (
        <SessionMenu
          label="Filter mode"
          at={menu}
          onClose={() => setMenu(null)}
          groups={[
            filterModes.map(([value, label]) => ({
              id: value,
              label,
              checked: value === mode,
              run: () => {
                onMode(value);
                return null;
              },
            })),
            [
              {
                id: 'active',
                label: 'Only active Sessions',
                checked: active,
                run: () => {
                  onActive(!active);
                  return null;
                },
              },
              {
                id: 'unread',
                label: 'Only unread Sessions',
                checked: unread,
                run: () => {
                  onUnread(!unread);
                  return null;
                },
              },
            ],
          ]}
        />
      )}
    </div>
  );
}
