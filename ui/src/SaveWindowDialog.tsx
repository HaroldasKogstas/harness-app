import { useEffect, useState } from 'react';
import type { AppIcon } from '@harness/protocol/app-icons';
import type { WindowPreset } from '@harness/protocol/tabs';
import { AppIconPicker } from './AppIcons.tsx';
import { Dialog } from './Dialog.tsx';
import { BusyButton } from './Wait.tsx';

export type ShortcutResult = { file: string } | { error: string };

const namedTabs = 5;

export function SaveWindowDialog({
  title = 'Save window as shortcut',
  fixedName = false,
  name: firstName,
  icon: firstIcon = 'harness',
  tabs,
  presets,
  folder: firstFolder,
  onPickFolder,
  onSave,
  onShow,
  onClose,
}: {
  title?: string;
  fixedName?: boolean;
  name: string;
  icon?: AppIcon;
  tabs: readonly string[];
  presets: readonly WindowPreset[];
  folder: Promise<string | null>;
  onPickFolder?(start?: string | null): Promise<string | null>;
  onSave(name: string, folder: string, replace: string | undefined, icon: AppIcon): Promise<ShortcutResult>;
  onShow(file: string): void;
  onClose(): void;
}) {
  const [name, setName] = useState(firstName);
  const [folder, setFolder] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [picked, setPicked] = useState<AppIcon | null>(null);
  useEffect(() => {
    let live = true;
    void firstFolder.then((found) => live && setFolder((current) => current ?? found));
    return () => {
      live = false;
    };
  }, [firstFolder]);
  const same = fixedName ? undefined : presets.find((preset) => preset.name.trim().toLowerCase() === name.trim().toLowerCase());
  const icon = picked ?? same?.icon ?? firstIcon;
  const others = tabs.length > namedTabs + 1 ? tabs.length - namedTabs : 0;
  const save = async (): Promise<void> => {
    if (folder === null || name.trim() === '') return;
    setBusy(true);
    setProblem(null);
    const result = await onSave(name.trim(), folder, same?.id, icon);
    setBusy(false);
    if ('error' in result) setProblem(result.error);
    else setDone(result.file);
  };
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        done !== null ? (
          <>
            <button type="button" onClick={() => onShow(done)} className="btn btn-secondary">
              Show in Explorer
            </button>
            <button type="button" onClick={onClose} className="btn btn-primary">
              Done
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={onClose} className="btn btn-secondary">
              Cancel
            </button>
            <BusyButton busy={busy} busyText="Saving…" disabled={folder === null || name.trim() === ''} onClick={() => void save()} className="btn btn-primary">
              {fixedName ? 'Create' : same === undefined ? 'Save' : 'Replace'}
            </BusyButton>
          </>
        )
      }
    >
      {done !== null ? (
        <p data-testid="shortcut-done">
          The shortcut is at <span className="font-mono text-sm text-text">{done}</span>. It opens a window with these Tabs.
        </p>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="flex items-center gap-2">
            <label htmlFor="window-preset-name" className="w-[96px] flex-none text-muted">
              Name
            </label>
            {fixedName ? (
              <span className="min-w-0 flex-1 truncate">{name}</span>
            ) : (
              <input id="window-preset-name" aria-label="Name" value={name} autoFocus spellCheck={false} onFocus={(event) => event.target.select()} onChange={(event) => setName(event.target.value)} disabled={busy} className="field min-w-0 flex-1" />
            )}
          </div>
          {same !== undefined && (
            <p role="status" className="text-acc2">
              A window preset with this name exists. Replace saves this window in its place.
            </p>
          )}
          <p className="text-muted">
            {fixedName ? 'It opens' : 'It saves'} {tabs.length === 1 ? '1 Tab' : `${tabs.length} Tabs`}:{' '}
            <span title={others === 0 ? undefined : tabs.join('\n')}>
              <span className="text-text">{(others === 0 ? tabs : tabs.slice(0, namedTabs)).join(', ')}</span>
              {others === 0 ? '' : ` and ${others} more`}
            </span>
            , with the Tab groups and the panels that show.
          </p>
          <div className="flex items-center gap-2">
            <span className="w-[96px] flex-none text-muted">Icon</span>
            <AppIconPicker value={icon} onChange={setPicked} disabled={busy} />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-[96px] flex-none text-muted">Place</span>
            <span data-testid="shortcut-folder" className="min-w-0 flex-1 truncate font-mono text-sm" title={folder ?? ''}>
              {folder ?? '…'}
            </span>
            {onPickFolder !== undefined && (
              <button type="button" disabled={busy} onClick={() => void onPickFolder(folder).then((picked) => picked !== null && setFolder(picked))} className="btn btn-secondary">
                Browse
              </button>
            )}
          </div>
        </form>
      )}
      {problem !== null && (
        <p role="alert" className="text-red">
          {problem}
        </p>
      )}
    </Dialog>
  );
}
