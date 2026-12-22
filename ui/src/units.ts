import type { DraftPart } from '@harness/protocol/draft';

export const chipUnit = '\uFFFC';

export const unitText = (parts: readonly DraftPart[]): string => parts.map((part) => (part.kind === 'text' ? part.text : part.kind === 'paste' ? chipUnit : '')).join('');

export function spliced(parts: readonly DraftPart[], from: number, to: number, insert: string): DraftPart[] {
  const out: DraftPart[] = [];
  const push = (part: DraftPart): void => {
    const last = out.at(-1);
    if (part.kind === 'text' && last?.kind === 'text') out[out.length - 1] = { kind: 'text', text: last.text + part.text };
    else if (part.kind !== 'text' || part.text !== '') out.push(part);
  };
  let at = 0;
  let placed = false;
  const place = (): void => {
    if (!placed) push({ kind: 'text', text: insert });
    placed = true;
  };
  for (const part of parts) {
    if (part.kind === 'text') {
      push({ kind: 'text', text: part.text.slice(0, Math.max(0, from - at)) });
      if (from <= at + part.text.length) place();
      push({ kind: 'text', text: part.text.slice(Math.max(0, to - at)) });
      at += part.text.length;
    } else {
      if (from <= at) place();
      push(part);
      at += part.kind === 'paste' ? 1 : 0;
    }
  }
  place();
  return out;
}

export function filled(parts: readonly DraftPart[], from: number, to: number, insert: string): { parts: DraftPart[]; cursor: number } {
  const spaced = /^[^\S\n]/.test(unitText(parts).slice(to));
  return { parts: spliced(parts, from, to, spaced ? insert : `${insert} `), cursor: from + insert.length + 1 };
}
