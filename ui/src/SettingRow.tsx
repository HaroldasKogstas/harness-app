import { createContext, use, useEffect, useRef, useState, type RefObject } from 'react';
import type { SettingRowProps } from '@harness/extension-api';
import { copyItem, extensionItemId } from '@harness/protocol/settings-copy';
import { syncOn } from '@harness/protocol/settings-sync';
import { useHandheld } from './compact/mode.ts';
import { Icon } from './icons.tsx';

export type OtherWords = Readonly<Record<string, string>>;

export const SettingsFilter = createContext('');

export const SettingWords = createContext<OtherWords>({});

export type Undoable = (run: () => void) => (() => void) | null;

export const ResetUndo = createContext<Undoable>((run) => {
  run();
  return null;
});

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

export const wordsLeft = (text: string, filter: string): string =>
  filter
    .split(/\s+/)
    .filter((word) => !matchesFilter(text, word))
    .join(' ');

export function matchesFilter(text: string, filter: string): boolean {
  const lower = text.toLowerCase();
  const joined = lower.replace(/[\s-]+/g, '');
  return filter
    .toLowerCase()
    .split(/\s+/)
    .every((word) => lower.includes(word) || (word.length > 4 && joined.includes(word)));
}

const focusBackMs = 1000;

export function useFocusBack(): [RefObject<HTMLElement | null>, () => void] {
  const place = useRef<HTMLElement>(null);
  const until = useRef(0);
  useEffect(() => {
    if (Date.now() > until.current || document.activeElement !== document.body) return;
    until.current = 0;
    place.current?.querySelector<HTMLElement>('button, [role="switch"], [role="combobox"]')?.focus({ preventScroll: true });
  });
  return [place, () => (until.current = Date.now() + focusBackMs)];
}

export function SettingRow({ name, label = name, setting, desk = false, changed = false, onReset, note, below, locked = false, children }: SettingRowProps & { locked?: boolean }) {
  const handheld = useHandheld();
  const undoable = use(ResetUndo);
  const [undo, setUndo] = useState<(() => void) | null>(null);
  const [control, focusBack] = useFocusBack();
  useEffect(() => {
    if (changed) setUndo(null);
  }, [changed]);
  if ((desk && handheld) || !matchesFilter(`${name} ${use(SettingWords)[name] ?? ''}`, use(SettingsFilter))) return null;
  const Control = locked ? 'fieldset' : 'div';
  return (
    <div role="group" aria-label={name} data-changed={String(changed)} className="setting-row">
      <div className="setting-text">
        <span>
          {label}
          {setting !== undefined && <SyncMark setting={setting} />}
        </span>
        {note !== undefined && <span className="setting-note">{note}</span>}
      </div>
      <Control ref={control as RefObject<HTMLDivElement & HTMLFieldSetElement>} {...(locked ? { disabled: true } : {})} className="setting-control">
        {changed && onReset !== undefined && (
          <button type="button" aria-label={`Reset ${name}`} title="Back to the default" className="setting-reset" onClick={() => (focusBack(), setUndo(() => undoable(onReset)))}>
            <Icon name="rewind" className="size-3.5" />
          </button>
        )}
        {undo !== null && !changed && (
          <button
            type="button"
            aria-label={`Undo the reset of ${name}`}
            className="btn btn-plain h-7 text-acc2"
            onClick={() => {
              focusBack();
              setUndo(null);
              undo();
            }}
          >
            Undo
          </button>
        )}
        {children}
      </Control>
      {below !== undefined && <div className="setting-below">{below}</div>}
    </div>
  );
}
