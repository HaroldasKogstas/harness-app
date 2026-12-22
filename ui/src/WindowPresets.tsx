import { useState } from 'react';
import type { AppIcon } from '@harness/protocol/app-icons';
import type { Tab, WindowPreset } from '@harness/protocol/tabs';
import { AppIconPicker } from './AppIcons.tsx';

export function WindowPresets({ presets, labelOf, onOpen, onShortcut, onRename, onIcon, onDelete }: { presets: readonly WindowPreset[]; labelOf(tab: Tab): string; onOpen(id: string): void; onShortcut(preset: WindowPreset): void; onRename(id: string, name: string): void; onIcon(id: string, icon: AppIcon): void; onDelete(id: string): void }) {
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const taken = renaming !== null && presets.some((preset) => preset.id !== renaming.id && preset.name.trim().toLowerCase() === renaming.name.trim().toLowerCase());
  if (presets.length === 0) return <p className="pl-3.5 text-muted">No window preset. "Save window as shortcut…" in the Tab list or the Tab menu saves the window that you have.</p>;
  return (
    <div className="flex max-w-4xl flex-col gap-1">
      <p className="pb-2 pl-3.5 text-muted">A window preset is a saved window with its Tabs. Its shortcut opens the window, or brings it to the front when it is open.</p>
      {presets.map((preset) => (
        <div key={preset.id} role="group" aria-label={preset.name} data-testid="window-preset" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-2 pl-3.5">
          <div className="flex min-w-[200px] flex-[1_1_200px] flex-col">
            {renaming?.id === preset.id ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (taken) return;
                  if (renaming.name.trim() !== '') onRename(preset.id, renaming.name.trim());
                  setRenaming(null);
                }}
              >
                <input aria-label="Preset name" autoFocus value={renaming.name} spellCheck={false} onChange={(event) => setRenaming({ id: preset.id, name: event.target.value })} onKeyDown={(event) => event.key === 'Escape' && setRenaming(null)} className="field w-full max-w-72" />
                {taken && (
                  <p role="alert" className="pt-1 text-[12px] text-red">
                    Another preset has this name.
                  </p>
                )}
              </form>
            ) : (
              <span className="truncate">{preset.name}</span>
            )}
            <span className="truncate text-[12px] text-muted">{preset.state.tabs.map((tab) => labelOf({ ...tab, locked: tab.locked === true })).join(', ')}</span>
            <span className="flex items-center gap-2 pt-1.5 text-[12px] text-muted">
              Icon
              <AppIconPicker compact value={preset.icon} onChange={(icon) => onIcon(preset.id, icon)} />
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <button type="button" className="btn btn-secondary" onClick={() => onOpen(preset.id)}>
              Open
            </button>
            <button type="button" className="btn btn-plain" onClick={() => onShortcut(preset)}>
              Create shortcut…
            </button>
            <button type="button" className="btn btn-plain" onClick={() => setRenaming({ id: preset.id, name: preset.name })}>
              Rename
            </button>
            {deleting === preset.id ? (
              <button
                type="button"
                className="btn btn-plain text-red"
                onClick={() => {
                  setDeleting(null);
                  onDelete(preset.id);
                }}
                onBlur={() => setDeleting(null)}
              >
                Delete it?
              </button>
            ) : (
              <button type="button" className="btn btn-plain" onClick={() => setDeleting(preset.id)}>
                Delete
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
