import { useEffect, useState } from 'react';
import { colorPalette, cssColor, hexOf, type ColorPickerProps } from '@harness/extension-api';

export function ColorPicker({ title, value, fallback, onChange }: ColorPickerProps) {
  const [text, setText] = useState(value.startsWith('#') ? value : '');
  useEffect(() => setText((current) => (value.startsWith('#') ? (hexOf(current) === value ? current : value) : '')), [value]);
  const type = (next: string): void => {
    setText(next);
    const hex = hexOf(next);
    if (hex !== null) onChange(hex);
  };
  return (
    <div className="flex flex-wrap items-center gap-3 py-1.5">
      <span className="min-w-48">{title}</span>
      <span role="group" aria-label={title} className="flex items-center gap-1.5">
        {colorPalette.map((each) => (
          <button key={each.value} type="button" aria-label={each.name} title={each.name} aria-pressed={each.value === value} onClick={() => onChange(each.value)} className={`size-5 rounded-full ${each.value === value ? 'outline-2 outline-offset-2 outline-text' : ''}`} style={{ background: cssColor(each.value) }} />
        ))}
      </span>
      <input type="text" aria-label={`Other color of ${title}`} placeholder="Other: hex" spellCheck={false} className="field h-7 w-28 font-mono" value={text} onChange={(event) => type(event.target.value)} />
      {value.startsWith('#') && <span aria-hidden="true" className="size-5 rounded-full outline-2 outline-offset-2 outline-text" style={{ background: value }} />}
      {value !== fallback && (
        <button type="button" aria-label={`Reset ${title}`} className="btn btn-plain text-muted" onClick={() => onChange(fallback)}>
          Reset
        </button>
      )}
    </div>
  );
}
