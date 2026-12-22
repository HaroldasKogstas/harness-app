import { useEffect, useState } from 'react';
import { colorPalette, cssColor, hexOf, type ColorPickerProps } from '@harness/extension-api';
import { SettingRow } from './SettingRow.tsx';

export function ColorPicker({ title, value, fallback, onChange }: ColorPickerProps) {
  const [text, setText] = useState(value.startsWith('#') ? value : '');
  useEffect(() => setText((current) => (value.startsWith('#') ? (hexOf(current) === value ? current : value) : '')), [value]);
  const type = (next: string): void => {
    setText(next);
    const hex = hexOf(next);
    if (hex !== null) onChange(hex);
  };
  return (
    <SettingRow name={title} changed={value !== fallback} onReset={() => onChange(fallback)}>
      <span role="group" aria-label={title} className="flex items-center gap-1.5">
        {colorPalette.map((each) => (
          <button key={each.value} type="button" aria-label={each.name} title={each.name} aria-pressed={each.value === value} onClick={() => onChange(each.value)} className={`size-5 rounded-full ${each.value === value ? 'outline-2 outline-offset-2 outline-text' : ''}`} style={{ background: cssColor(each.value) }} />
        ))}
      </span>
      <input type="text" aria-label={`Other color of ${title}`} placeholder="Other: hex" spellCheck={false} className="field h-7 w-28 font-mono" value={text} onChange={(event) => type(event.target.value)} />
      {value.startsWith('#') && <span aria-hidden="true" className="size-5 rounded-full outline-2 outline-offset-2 outline-text" style={{ background: value }} />}
    </SettingRow>
  );
}
