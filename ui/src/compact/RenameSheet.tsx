import { useState } from 'react';
import { Dialog } from '../Dialog.tsx';
import { BusyButton } from '../Wait.tsx';

export function RenameSheet({ title, label, name, action = 'Save', onDone }: { title: string; label: string; name: string; action?: string; onDone(name: string | null): void }) {
  const [value, setValue] = useState(name);
  const [saving, setSaving] = useState(false);
  const next = value.trim();
  const save = (): void => {
    if (next === '' || saving) return;
    setSaving(next !== name);
    onDone(next === name ? null : next);
  };
  return (
    <Dialog
      title={title}
      small
      onClose={() => onDone(null)}
      footer={
        <>
          <button type="button" onClick={() => onDone(null)} className="btn btn-secondary">
            Cancel
          </button>
          <BusyButton disabled={next === ''} busy={saving} busyText="Saving…" onClick={save} className="btn btn-primary">
            {action}
          </BusyButton>
        </>
      }
    >
      <input
        aria-label={label}
        placeholder={label}
        autoFocus
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="done"
        readOnly={saving}
        value={value}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          save();
        }}
        className="field"
      />
    </Dialog>
  );
}
