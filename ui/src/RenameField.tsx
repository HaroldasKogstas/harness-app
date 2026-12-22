import { useEffect, useState } from 'react';
import { focusBack, focusBefore } from './float.ts';
import { Spinner } from './Spinner.tsx';

export function RenameField({ name, onDone, label = 'Session name', inDialog = false }: { name: string; onDone(name: string | null): void; label?: string; inDialog?: boolean }) {
  const [value, setValue] = useState(name);
  const [saving, setSaving] = useState(false);
  const [before] = useState(focusBefore);
  useEffect(() => () => focusBack(before), [before]);
  const finish = (kept: boolean): void => {
    if (saving) return;
    const clean = value.trim();
    const next = kept && clean !== '' && clean !== name ? clean : null;
    if (next !== null) setSaving(true);
    onDone(next);
  };
  return (
    <>
      <input
        aria-label={label}
        aria-busy={saving || undefined}
        data-own-keys
        autoFocus
        readOnly={saving}
        value={value}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setValue(event.target.value)}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Enter') finish(true);
          if (event.key === 'Escape') finish(false);
        }}
        onBlur={(event) => {
          if (!inDialog && document.activeElement !== event.target) finish(true);
        }}
        className="h-[22px] min-w-0 flex-1 rounded-[2px] border border-acc-line bg-field px-1.5 text-[12.5px] text-text outline-none"
      />
      {saving && <Spinner />}
    </>
  );
}
