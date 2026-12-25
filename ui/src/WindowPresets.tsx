import { useState } from 'react';
import type { AppIcon } from '@harness/protocol/app-icons';
import type { Tab, WindowPreset } from '@harness/protocol/tabs';
import { AppIconPicker } from './AppIcons.tsx';

export function WindowPresets({ presets, labelOf, onOpen, onShortcut, onRename, onIcon, onDelete }: { presets: readonly WindowPreset[]; labelOf(tab: Tab): string; onOpen(id: string): void; onShortcut(preset: WindowPreset): void; onRename(id: string, name: string): void; onIcon(id: string, icon: AppIcon): void; onDelete(id: string): void }) {
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const taken = renaming !== null && presets.some((preset) => preset.id !== renaming.id && preset.name.trim().toLowerCase() === renaming.name.trim().toLowerCase());
  const keepName = (): void => {
    if (renaming === null || taken) return;
    if (renaming.name.trim() !== '') onRename(renaming.id, renaming.name.trim());
    setRenaming(null);
  };
  if (presets.length === 0) return <p className="pl-3.5 text-muted">No window preset yet. Right-click a Tab, and pick "Save window as shortcut…".</p>;
  return (
    <div className="flex flex-col gap-1">
      <p className="pb-2 pl-3.5 text-sm text-muted">A window preset is a saved window with its Tabs. "Save window as shortcut…" in the Tab list or the Tab menu makes one. Its shortcut opens the window, or brings it to the front when it is open.</p>
      {presets.map((preset, index) => (
        <div key={preset.id} role="group" aria-label={preset.name} data-testid="window-preset" className={`ml-3.5 flex flex-wrap items-center gap-x-3 gap-y-1 py-2 ${index === 0 ? '' : 'border-t border-line'}`}>
          <div className="flex min-w-[200px] flex-[1_1_200px] flex-col">
            {renaming?.id === preset.id ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  keepName();
                }}
              >
                <input
                  aria-label="Preset name"
                  autoFocus
                  value={renaming.name}
                  spellCheck={false}
                  onFocus={(event) => event.target.select()}
                  onBlur={keepName}
                  onChange={(event) => setRenaming({ id: preset.id, name: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key !== 'Escape') return;
                    event.stopPropagation();
                    setRenaming(null);
                  }}
                  className="field w-full max-w-72"
                />
                {taken && (
                  <p role="alert" className="pt-1 text-sm text-red">
                    Another preset has this name.
                  </p>
                )}
              </form>
            ) : (
              <span className="truncate">{preset.name}</span>
            )}
            <span className="truncate text-sm text-muted">{preset.state.tabs.map((tab) => labelOf({ ...tab, locked: tab.locked === true })).join(', ')}</span>
            <span className="flex items-center gap-2 pt-1.5 text-sm text-muted">
              Icon
              <AppIconPicker compact value={preset.icon} onChange={(icon) => onIcon(preset.id, icon)} />
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <button type="button" className="btn btn-secondary h-7" onClick={() => onOpen(preset.id)}>
              Open
            </button>
            <button type="button" className="btn btn-plain h-7" onClick={() => onShortcut(preset)}>
              Create shortcut…
            </button>
            <button type="button" className="btn btn-plain h-7" onClick={() => setRenaming({ id: preset.id, name: preset.name })}>
              Rename
            </button>
            {deleting === preset.id ? (
              <button
                type="button"
                autoFocus
                className="btn btn-plain h-7 text-red"
                onClick={() => {
                  setDeleting(null);
                  onDelete(preset.id);
                }}
                onBlur={() => setDeleting(null)}
              >
                Delete it?
              </button>
            ) : (
              <button type="button" className="btn btn-plain h-7" onClick={() => setDeleting(preset.id)}>
                Delete
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
