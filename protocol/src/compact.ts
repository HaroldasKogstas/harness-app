import { z } from 'zod';

export const compactLeast = 100_000;

export const compactMost = 1_000_000;

export const CompactWindow = z.union([z.literal('auto'), z.number().int().min(compactLeast).max(compactMost)]);

export type CompactWindow = z.infer<typeof CompactWindow>;

export const defaultCompactWindow: CompactWindow = 'auto';

export const compactChoices: readonly CompactWindow[] = ['auto', 200_000, 300_000, 400_000, 500_000, 600_000, 800_000, compactMost];

export type CompactView = { own: CompactWindow | null; point: number | null; window: number | null; engine: CompactWindow | null; held: boolean };

export const compactForm = '/autocompact auto, /autocompact 400k, /autocompact 1m, or /autocompact default. A size is 100k to 1M.';

export function parseCompactWindow(text: string): CompactWindow | null {
  const value = text.trim().toLowerCase().replace(/[,_\s]/g, '');
  if (value === 'auto') return 'auto';
  const found = /^(\d+(?:\.\d+)?)([km]?)$/.exec(value);
  if (found === null) return null;
  const count = Number(found[1]);
  const size = Math.round(count * (found[2] === 'm' ? 1_000_000 : found[2] === 'k' || count <= 1000 ? 1000 : 1));
  return size >= compactLeast && size <= compactMost ? size : null;
}

export function compactSize(size: number): string {
  const thousands = Math.round(size / 1000);
  return thousands >= 1000 ? `${Number((size / 1_000_000).toFixed(1))}M` : `${thousands}k`;
}

export const compactLabel = (value: CompactWindow): string => (value === 'auto' ? 'Auto' : compactSize(value));

export const compactWindowOf = (own: CompactWindow | null, global: CompactWindow): CompactWindow => own ?? global;
