import { useEffect, useState } from 'react';
import { colorName, colorPalette, cssColor, hexOf, type ColorPickerProps } from '@harness/extension-api';
import { usePhone } from './compact/mode.ts';
import { Sheet } from './compact/Sheet.tsx';
import { Icon } from './icons.tsx';
import { SettingRow } from './SettingRow.tsx';

export function ColorPicker({ title, value, fallback, onChange }: ColorPickerProps) {
  const [text, setText] = useState(value.startsWith('#') ? value : '');
  useEffect(() => setText((current) => (value.startsWith('#') ? (hexOf(current) === value ? current : value) : '')), [value]);
  const type = (next: string): void => {
    setText(next);
    const hex = hexOf(next);
    if (hex !== null) onChange(hex);
  };
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const swatches = (
    <span role="group" aria-label={title} className={phone ? 'sheet-swatches' : 'flex items-center gap-1.5'}>
      {colorPalette.map((each) => (
        <button key={each.value} type="button" aria-label={each.name} title={each.name} aria-pressed={each.value === value} onClick={() => onChange(each.value)} className={`${phone ? 'size-11' : 'size-5'} rounded-full ${each.value === value ? 'outline-2 outline-offset-2 outline-text' : ''}`} style={{ background: cssColor(each.value) }} />
      ))}
    </span>
  );
  const other = <input type="text" aria-label={`Other color of ${title}`} placeholder="Other: hex" spellCheck={false} className={`field font-mono ${phone ? 'h-11 w-full' : 'h-7 w-28'}`} value={text} onChange={(event) => type(event.target.value)} />;
  if (phone)
    return (
      <SettingRow name={title} changed={value !== fallback} onReset={() => onChange(fallback)}>
        <button type="button" aria-label={title} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className="field flex h-11 items-center gap-2 px-3">
          <span aria-hidden="true" className="size-5 flex-none rounded-full" style={{ background: cssColor(value) }} />
          <span className="min-w-0 flex-1 truncate text-left">{colorName(value)}</span>
          <Icon name="down" className="size-4 flex-none text-faint" />
        </button>
        {open && (
          <Sheet label={title} title={title} onClose={() => setOpen(false)}>
            <div className="sheet-content">
              {swatches}
              {other}
            </div>
          </Sheet>
        )}
      </SettingRow>
    );
  return (
    <SettingRow name={title} changed={value !== fallback} onReset={() => onChange(fallback)}>
      {swatches}
      {other}
      {value.startsWith('#') && <span aria-hidden="true" className="size-5 rounded-full outline-2 outline-offset-2 outline-text" style={{ background: value }} />}
    </SettingRow>
  );
}
