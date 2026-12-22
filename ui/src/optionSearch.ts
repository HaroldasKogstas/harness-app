export type Span = [from: number, to: number];

export type FoundOption = { index: number; label: Span[]; detail: Span[] };

type Option = { label: string; detail?: string | undefined; title?: string | undefined };

const folded = (text: string): string => text.replace(/[^\0-\x7f]/g, (char) => char.normalize('NFD')[0] ?? char).toLowerCase();

function placeOf(label: string, plain: string, word: string): { rank: number; at: number } | null {
  let best: { rank: number; at: number } | null = null;
  for (let at = plain.indexOf(word); at >= 0; at = plain.indexOf(word, at + 1)) {
    const starts = at === 0 || !/[\p{L}\p{N}]/u.test(label[at - 1] ?? '') || (/\p{Ll}/u.test(label[at - 1] ?? '') && /\p{Lu}/u.test(label[at] ?? ''));
    const rank = at === 0 ? 0 : starts ? 1 : 2;
    if (best === null || rank < best.rank) best = { rank, at };
  }
  return best;
}

function joined(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const [from, to] of spans.sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last !== undefined && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

export function findOptions(options: readonly Option[], text: string): FoundOption[] {
  const query = folded(text.trim());
  const words = query.split(/\s+/).filter((word) => word !== '');
  if (words.length === 0) return options.map((_, index) => ({ index, label: [], detail: [] }));
  const found: Array<FoundOption & { rank: number; sum: number }> = [];
  for (const [index, option] of options.entries()) {
    const label = folded(option.label);
    const detail = folded(option.detail ?? '');
    const title = folded(option.title ?? '');
    const whole = placeOf(option.label, label, query);
    const spans: { label: Span[]; detail: Span[] } = { label: [], detail: [] };
    let rank = 0;
    let sum = 0;
    for (const word of whole === null ? words : [query]) {
      const place = placeOf(option.label, label, word);
      const at = detail.lastIndexOf(word);
      if (place !== null) spans.label.push([place.at, place.at + word.length]);
      else if (at >= 0) spans.detail.push([at, at + word.length]);
      else if (!title.includes(word)) rank = Infinity;
      rank = Math.max(rank, place?.rank ?? 3);
      sum += place?.rank ?? 3;
    }
    if (rank !== Infinity) found.push({ index, rank, sum, label: joined(spans.label), detail: joined(spans.detail) });
  }
  return found.sort((a, b) => a.rank - b.rank || a.sum - b.sum).map(({ index, label, detail }) => ({ index, label, detail }));
}
