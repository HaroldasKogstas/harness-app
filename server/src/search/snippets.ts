import { startsWord } from '@harness/protocol/search';

const before = 110;
const after = 190;
const measured = 200;

type Span = [number, number];

const escaped = (term: string): string => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function spansOf(text: string, terms: readonly string[], stems: readonly string[]): Span[] {
  const found: Span[] = [];
  const patterns = [...terms.filter((term) => term !== '').map((term) => ({ source: escaped(term), start: false })), ...stems.map((stem) => ({ source: `${escaped(stem)}\\p{L}*`, start: true }))];
  for (const { source, start } of patterns) {
    const pattern = new RegExp(source, 'giu');
    for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
      if (!start || startsWord(text, match.index)) found.push([match.index, match.index + match[0].length]);
      pattern.lastIndex = match.index + 1;
    }
  }
  const kept: Span[] = [];
  for (const span of found.sort((a, b) => b[1] - b[0] - (a[1] - a[0]) || a[0] - b[0])) {
    if (!kept.some(([start, end]) => span[0] < end && start < span[1])) kept.push(span);
  }
  return kept.sort((a, b) => a[0] - b[0]);
}

const lowSurrogate = (text: string, at: number): boolean => /[\uDC00-\uDFFF]/.test(text[at] ?? '');

export function snippetOf(raw: string, terms: readonly string[], stems: readonly string[] = []): { text: string; marks: Span[] } {
  const text = raw.replace(/\s+/g, ' ').trim();
  const spans = spansOf(text, terms, stems);
  const near = spans.slice(0, measured);
  const first = near.reduce<{ span: Span; terms: number }>(
    (best, span) => {
      const terms = new Set(near.filter(([from, to]) => from >= span[0] && to <= span[1] + after).map(([from, to]) => text.slice(from, to).toLowerCase())).size;
      return terms > best.terms ? { span, terms } : best;
    },
    { span: [0, 0], terms: 0 },
  ).span;
  const cutStart = Math.max(0, first[0] - before);
  const cutEnd = Math.min(text.length, first[1] + after);
  const start = cutStart > 0 && lowSurrogate(text, cutStart) ? cutStart - 1 : cutStart;
  const end = lowSurrogate(text, cutEnd) ? cutEnd + 1 : cutEnd;
  const lead = start > 0 ? '…' : '';
  const cut = `${lead}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
  const shift = lead.length - start;
  return { text: cut, marks: spans.filter(([from, to]) => from >= start && to <= end).map(([from, to]) => [from + shift, to + shift]) };
}
