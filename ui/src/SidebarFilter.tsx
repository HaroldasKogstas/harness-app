import { useState } from 'react';
import type { FilterMode } from '@harness/protocol/settings';
import { Icon } from './icons.tsx';
import { useKeyPart } from './keys.tsx';
import { SessionMenu } from './SessionMenu.tsx';

const filterModes: Array<[FilterMode, string]> = [
  ['both', 'Projects and Sessions'],
  ['projects', 'Only Projects'],
  ['sessions', 'Only Sessions'],
];

type Props = { text: string; mode: FilterMode; active: boolean; unread: boolean; onText(text: string): void; onMode(mode: FilterMode): void; onActive(on: boolean): void; onUnread(on: boolean): void };

export function SidebarFilter({ text, mode, active, unread, onText, onMode, onActive, onUnread }: Props) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const part = useKeyPart('Sidebar filter', {
    'filter.clear': () => (text === '' ? false : onText('')),
    'filter.list': () => document.querySelector<HTMLElement>('[data-testid="sidebar-list"]')?.focus(),
    'filter.open': () => (text.trim() === '' ? false : document.querySelector<HTMLElement>('[data-testid="sidebar-list"] [data-session]')?.click()),
  });
  const modeName = filterModes.find(([value]) => value === mode)?.[1] ?? '';
  const states = [active ? 'only active Sessions' : null, unread ? 'only unread Sessions' : null].filter((item) => item !== null);
  return (
    <div className="flex gap-1.5">
      <label ref={part} className="flex h-[30px] min-w-0 flex-1 items-center gap-1.5 rounded-[3px] border border-line bg-field pr-1 pl-2.5">
        <input type="text" aria-label="Filter" placeholder="Filter" value={text} onChange={(event) => onText(event.target.value)} className="min-w-0 flex-1 bg-transparent text-text outline-none placeholder:text-faint" />
        {text !== '' && (
          <button type="button" aria-label="Clear the filter" title="Clear the filter" onClick={() => onText('')} className="grid size-[22px] flex-none place-items-center rounded-[3px] text-faint hover:bg-hover hover:text-text">
            <Icon name="x" className="size-3" />
          </button>
        )}
      </label>
      <button
        type="button"
        aria-label="Filter mode"
        title={`Filter mode: ${[modeName, ...states].join(', ')}`}
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        onMouseDown={(event) => {
          if (menu !== null) event.stopPropagation();
        }}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          setMenu(menu === null ? { x: rect.right - 260, y: rect.bottom + 4 } : null);
        }}
        className={`btn btn-secondary h-[30px] w-[34px] flex-none px-0 ${mode === 'both' && !active && !unread ? '' : 'text-acc'}`}
      >
        <Icon name="funnel" />
      </button>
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
