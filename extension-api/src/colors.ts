import { z } from 'zod';
import type { MenuEntry } from './index.ts';

export const ColorSchema = z.string().regex(/^(--[a-z0-9-]+|#[0-9a-f]{6})$/);

export const colorPalette: ReadonlyArray<{ value: string; name: string }> = [
  { value: '--acc', name: 'Orange' },
  { value: '--model-2', name: 'Amber' },
  { value: '--red', name: 'Red' },
  { value: '--model-7', name: 'Pink' },
  { value: '--model-5', name: 'Violet' },
  { value: '--chart-1', name: 'Blue' },
  { value: '--model-4', name: 'Teal' },
  { value: '--green', name: 'Green' },
  { value: '--lime', name: 'Lime' },
];

export const colorName = (value: string): string => colorPalette.find((each) => each.value === value)?.name ?? value;

export const cssColor = (value: string): string => (value.startsWith('--') ? `var(${value})` : value);

export const hexOf = (text: string): string | null => {
  const match = /^#?([0-9a-f]{6})$/i.exec(text.trim());
  return match?.[1] === undefined ? null : `#${match[1].toLowerCase()}`;
};

export type ColorEntryOptions = { id: string; label: string; value: string; fallback: string; onPick(value: string): void; onOther(): void };

export function colorEntry({ id, label, value, fallback, onPick, onOther }: ColorEntryOptions): MenuEntry {
  return {
    id,
    label: `${label}: ${colorName(value)}`,
    items: [
      ...colorPalette.map((each) => ({ id: `${id}-${each.value}`, label: each.value === fallback ? `${each.name} (default)` : each.name, checked: each.value === value, run: () => onPick(each.value) })),
      { id: `${id}-other`, label: 'Other color…', checked: !colorPalette.some((each) => each.value === value), run: onOther },
    ],
  };
}
