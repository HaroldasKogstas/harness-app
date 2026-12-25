import type { ChatRow, FindHit, WorkItem } from '@harness/protocol/chat';
import { formSpans, queryTerms, searchKinds, type QueryTerm, type SearchHit, type SearchQuery } from '@harness/protocol/search';
import type { ChatTargets } from './model.ts';

export type FindSearch = { searchSession(session: string, query: SearchQuery): Promise<SearchHit[]> };

type Seen = { mark: string; target: string; row: string; text: string | null; you: boolean; shown?: string };

function skippedText(item: ChatRow | WorkItem): string | null {
  switch (item.kind) {
    case 'command':
      return `${item.command}\n${item.output}`;
    case 'shell':
      return item.output;
    case 'compaction':
      return item.summary;
    case 'report':
      return `${item.title}\n${item.text}`;
    case 'notice':
    case 'message':
      return item.text;
    case 'question':
      return [
        ...item.questions.flatMap((asked) => [asked.header, asked.question, ...asked.options.flatMap((option) => [option.label, option.description]), asked.answer?.text ?? '', asked.answer?.note ?? '']),
        item.note ?? '',
      ].join('\n');
    default:
      return null;
  }
}

function walk(rows: readonly ChatRow[], targets: ChatTargets, top: string | null, seen: Seen[]): void {
  for (const row of rows) {
    const at = top ?? row.id;
    const item = `item:${row.id}`;
    seen.push({ mark: row.id, row: at, target: targets.has(item) ? item : row.id, text: skippedText(row), you: row.kind === 'prompt', ...(row.kind === 'prompt' ? { shown: [row.text, ...row.pastes].join('\n') } : {}) });
    if (row.kind === 'side-path') walk(row.rows, targets, at, seen);
    if (row.kind !== 'turn') continue;
    for (const work of row.work) seen.push({ mark: work.id, row: at, target: `item:${work.id}`, text: skippedText(work), you: false });
    seen.push({ mark: `reply-${row.id}`, row: at, target: row.id, text: null, you: false });
  }
}

const termQuery = (term: string): string => (/\s/.test(term) || term.startsWith('-') ? `"${term}"` : term);

export async function findInChat(search: FindSearch, sessionId: string, rows: readonly ChatRow[], targets: ChatTargets, query: string): Promise<FindHit[]> {
  const parsed = queryTerms(query);
  const terms = { include: parsed.include, exclude: parsed.exclude.map((text): QueryTerm => ({ text, stem: null, quoted: true })) };
  if (terms.include.length === 0) return [];
  const seen: Seen[] = [];
  walk(rows, targets, null, seen);
  const has = (text: string | null, term: QueryTerm | undefined): boolean => text !== null && term !== undefined && formSpans(text, [term]).length > 0;
  const indexed = async (term: QueryTerm): Promise<SearchHit[]> => search.searchSession(sessionId, { main: term.quoted ? `"${term.text}"` : termQuery(term.text), name: '', scope: [...searchKinds], forms: true });
  const [included, excluded] = await Promise.all([Promise.all(terms.include.map(indexed)), Promise.all(terms.exclude.map(indexed))]);
  if (excluded.some((hits, at) => hits.length > 0 || seen.some((spot) => has(spot.text, terms.exclude[at])))) return [];
  if (included.some((hits, at) => hits.length === 0 && !seen.some((spot) => has(spot.text, terms.include[at])))) return [];
  const order = new Map(seen.map((spot, at) => [spot.mark, at]));
  const placed = new Map<string, { hit: FindHit; at: number }>();
  for (const hit of included.flat()) {
    const key = targets.has(`${hit.uuid}#${hit.block}`) ? `${hit.uuid}#${hit.block}` : hit.uuid;
    const target = targets.get(key);
    const mark = target?.mark ?? target?.row;
    const at = mark === undefined ? undefined : order.get(mark);
    const spot = at === undefined ? undefined : seen[at];
    if (target === undefined || mark === undefined || at === undefined || spot === undefined) continue;
    if (spot.shown !== undefined && !terms.include.some((term) => has(spot.shown ?? null, term))) continue;
    placed.set(`${hit.uuid}#${hit.block}#${hit.kind}`, { hit: { target: key, row: spot.row, mark, ...(spot.you ? { you: true as const } : {}) }, at });
  }
  const marked = new Set([...placed.values()].map(({ hit }) => hit.mark));
  seen.forEach((spot, at) => {
    if (!marked.has(spot.mark) && terms.include.some((term) => has(spot.text, term))) placed.set(spot.mark, { hit: { target: spot.target, row: spot.row, mark: spot.mark, ...(spot.you ? { you: true as const } : {}) }, at });
  });
  return [...placed.values()].sort((a, b) => a.at - b.at).map(({ hit }) => hit);
}
