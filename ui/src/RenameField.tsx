import { useEffect, useState } from 'react';
import { focusBack, focusBefore } from './float.ts';
import { Spinner } from './Spinner.tsx';
import { useLate } from './Wait.tsx';

export function RenameField({ name, onDone, label = 'Session name' }: { name: string; onDone(name: string | null): void; label?: string }) {
  const [value, setValue] = useState(name);
  const [saving, setSaving] = useState(false);
  const late = useLate(saving ? 'saving' : null);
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
        data-holds-load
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
          if (document.activeElement !== event.target) finish(true);
        }}
        className="h-[22px] min-w-0 flex-1 rounded-[2px] border border-acc-line bg-field px-1.5 text-base text-text outline-none"
      />
      {late && <Spinner />}
    </>
  );
}
