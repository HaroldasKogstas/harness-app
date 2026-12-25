import { useState } from 'react';
import type { GitUi } from '../Page.tsx';
import { refMatches, type RefOption } from '../dialog/parts.tsx';
import { SidebarIcon } from '../sidebar/icons.tsx';
import { Glyph } from './parts.tsx';

export type RefComboProps = { api: GitUi; id?: string; label: string; value: string; options: readonly RefOption[]; onChange(value: string): void; free?: boolean; disabled?: boolean; placeholder?: string; className?: string };

const shownMost = 200;

export function RefPick({ api, id, label, value, options, onChange, free = false, disabled = false, placeholder = 'Pick one', className = '' }: RefComboProps) {
  const [typed, setTyped] = useState<string | null>(null);
  const text = options.find((option) => option.value === value)?.label ?? value;
  const matches = refMatches(options, typed);
  const own = (typed ?? '').trim();
  const pick = (next: string): void => {
    setTyped(null);
    if (next !== value) onChange(next);
  };
  return (
    <span className={`flex min-w-0 ${className}`}>
      <button type="button" id={id} aria-label={label} aria-haspopup="dialog" disabled={disabled} onClick={() => setTyped('')} className="field flex min-w-0 flex-1 items-center gap-2 text-left">
        <span className={`min-w-0 flex-1 truncate ${text === '' ? 'text-faint' : ''}`}>{text === '' ? placeholder : text}</span>
        <Glyph name="down" className="size-4 text-faint" />
      </button>
      {typed !== null && (
        <api.Sheet label={label} title={label} onClose={() => setTyped(null)}>
          <div className="sheet-search">
            <label className="sheet-find">
              <SidebarIcon name="search" className="text-faint" />
              <input aria-label={`Find in ${label}`} placeholder={free ? 'Find, or type a new name' : 'Find'} autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="done" value={typed} onChange={(event) => setTyped(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && (free && own !== '' ? pick(own) : matches[0] !== undefined && pick(matches[0].value))} />
            </label>
          </div>
          <div role="listbox" aria-label={label} className="sheet-part">
            {free && own !== '' && !options.some((option) => option.value === own) && <api.SheetRow role="option" checked={false} label={`Use '${own}'`} onSelect={() => pick(own)} />}
            {matches.slice(0, shownMost).map((option) => (
              <api.SheetRow key={option.value} role="option" checked={option.value === value} label={option.label} onSelect={() => pick(option.value)} />
            ))}
            {matches.length > shownMost && <p className="sheet-heading">{`${matches.length - shownMost} more. Type to find one.`}</p>}
            {matches.length === 0 && !free && <p className="sheet-heading">No match</p>}
          </div>
        </api.Sheet>
      )}
    </span>
  );
}
