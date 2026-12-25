import type { Draft, DraftPart } from '@harness/protocol/draft';
import type { PathMove } from '@harness/protocol/network-paths';

type Span = { at: number; end: number; to: string };

const blockMax = 20_000;

const pathBlock = (part: DraftPart): part is Extract<DraftPart, { kind: 'paste' }> => part.kind === 'paste' && part.text.length <= blockMax;

export const unitText = (draft: Pick<Draft, 'parts'>): string => draft.parts.map((part) => (part.kind === 'text' ? part.text : '\n')).join('');

export const wholeText = (draft: Pick<Draft, 'parts'>): string => [unitText(draft), ...draft.parts.filter(pathBlock).map((part) => part.text)].join('\n');

function spansOf(text: string, moves: readonly PathMove[]): Span[] {
  const spans: Span[] = [];
  let from = 0;
  for (const { index, path, to } of [...moves].sort((a, b) => a.index - b.index)) {
    const at = index >= from && text.startsWith(path, index) ? index : text.indexOf(path, from);
    if (at < 0) continue;
    from = at + path.length;
    spans.push({ at, end: from, to });
  }
  return spans;
}

export function movedDraft(draft: Draft, moves: readonly PathMove[]): Draft {
  const spans = spansOf(wholeText(draft), moves);
  if (spans.length === 0) return draft;
  const moved = (text: string, from: number): string => {
    let next = '';
    let at = from;
    for (const span of spans.filter((item) => item.at >= from && item.end <= from + text.length)) {
      next += text.slice(at - from, span.at - from) + span.to;
      at = span.end;
    }
    return next + text.slice(at - from);
  };
  let start = 0;
  let block = unitText(draft).length + 1;
  const parts = draft.parts.map((part) => {
    const from = start;
    start += part.kind === 'text' ? part.text.length : 1;
    if (part.kind === 'text') return { ...part, text: moved(part.text, from) };
    if (!pathBlock(part)) return part;
    const text = moved(part.text, block);
    block += part.text.length + 1;
    return { ...part, text };
  });
  const cursor = spans.reduce((sum, { at, end, to }) => (draft.cursor >= end ? sum + to.length - (end - at) : draft.cursor > at ? sum + at + to.length - draft.cursor : sum), draft.cursor);
  return { parts, cursor };
}
