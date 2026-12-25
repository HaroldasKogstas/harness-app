import type { SessionModel } from '@harness/extension-api';
import { formSpans, queryTerms, type SearchHit, type SearchQuery } from '@harness/protocol/search';
import { placeHits } from '../search/hits.ts';
import { linesRows } from '../search/rows.ts';

export function findInModel(model: SessionModel, query: SearchQuery): SearchHit[] {
  const { include } = queryTerms(query.main);
  const rows = [...linesRows(model.lines, false), ...model.subagents.flatMap((subagent) => linesRows(subagent.lines, true))];
  return placeHits(model, rows.flatMap(({ uuid, block, kind, text }) => (uuid !== null && query.scope.includes(kind) && include.every((term) => formSpans(text, [term]).length > 0) ? [{ uuid, block, kind }] : [])));
}
