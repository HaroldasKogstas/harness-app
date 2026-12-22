import { createContext, use } from 'react';
import type { SettingRowProps } from '@harness/extension-api';
import { copyItem, extensionItemId } from '@harness/protocol/settings-copy';
import { syncOn } from '@harness/protocol/settings-sync';
import { Icon } from './icons.tsx';

export const SettingsFilter = createContext('');

export const SettingOwner = createContext<string | null>(null);

export const SyncSwitches = createContext<Readonly<Record<string, boolean>> | null>(null);

function SyncMark({ setting }: { setting: string }) {
  const sync = use(SyncSwitches);
  const owner = use(SettingOwner);
  const group = copyItem(owner === null ? setting : extensionItemId(owner, setting))?.group;
  if (sync === null || group === undefined || !syncOn(sync, group)) return null;
  return (
    <span role="img" aria-label="Same on all PCs" title="Same on all PCs" data-testid="sync-mark" className="ml-1.5 inline-flex align-[-1px] text-faint">
      <Icon name="sync" className="size-3" />
    </span>
  );
}

export function matchesFilter(text: string, filter: string): boolean {
  const lower = text.toLowerCase();
  const joined = lower.replace(/[\s-]+/g, '');
  return filter
    .toLowerCase()
    .split(/\s+/)
    .every((word) => lower.includes(word) || (word.length > 4 && joined.includes(word)));
}

export function SettingRow({ name, setting, changed = false, onReset, onUndo, note, children }: SettingRowProps & { onUndo?(): void }) {
  if (!matchesFilter(name, use(SettingsFilter))) return null;
  return (
    <div role="group" aria-label={name} data-changed={String(changed)} className={`@container border-l-2 py-1 pl-3 ${changed ? 'border-acc' : 'border-transparent'}`}>
      <div className="setting-row">
        <span className="setting-label">
          {name}
          {setting !== undefined && <SyncMark setting={setting} />}
        </span>
        <span className="setting-control">{children}</span>
        {changed && onReset !== undefined && (
          <button type="button" aria-label={`Reset ${name}`} className="setting-reset btn btn-plain text-muted" onClick={onReset}>
            Reset
          </button>
        )}
        {onUndo !== undefined && (
          <button type="button" aria-label={`Undo the reset of ${name}`} className="setting-reset btn btn-plain text-acc2" onClick={onUndo}>
            Undo
          </button>
        )}
        {note !== undefined && <span className="setting-note">{note}</span>}
      </div>
    </div>
  );
}
