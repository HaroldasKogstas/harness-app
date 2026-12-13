import type { ChatRow, ChatSideQuestion } from '@harness/protocol/chat';
import type { SideChatEntry } from '@harness/protocol/side-chat';
import { timeOf } from './warm-switches.ts';

export type SideRecord = { entries: readonly SideChatEntry[]; running: { question: string; since: number } | null };

function turnAt(rows: readonly ChatRow[], at: number): number {
  const last = rows.findLastIndex((row) => row.kind === 'turn');
  return rows.findLastIndex((row, index) => {
    if (row.kind !== 'turn') return false;
    const started = timeOf(row);
    if (started === null || started > at) return false;
    if (row.finished === null) return index === last && row.end === null;
    const finished = Date.parse(row.finished);
    return !Number.isNaN(finished) && at <= finished;
  });
}

export function withSideQuestions(rows: readonly ChatRow[], record: SideRecord): ChatRow[] {
  const items: Array<Omit<ChatSideQuestion, 'turn'>> = [
    ...record.entries.map((entry) => ({ kind: 'side-question' as const, id: `side-question-${entry.id}`, question: entry.question, answer: entry.answer, error: entry.error, running: false, at: entry.at, model: entry.model, effort: entry.effort })),
    ...(record.running === null ? [] : [{ kind: 'side-question' as const, id: 'side-question-running', question: record.running.question, answer: null, error: null, running: true, at: record.running.since, model: null, effort: null }]),
  ];
  if (items.length === 0) return [...rows];
  const times = rows.map(timeOf);
  const after = new Map<number, ChatSideQuestion[]>();
  for (const item of items.toSorted((a, b) => a.at - b.at)) {
    const turn = turnAt(rows, item.at);
    const place = turn === -1 ? times.findLastIndex((time) => time !== null && time <= item.at) : turn;
    after.set(place, [...(after.get(place) ?? []), { ...item, turn: turn === -1 ? null : (rows[turn]?.id ?? null) }]);
  }
  return [...(after.get(-1) ?? []), ...rows.flatMap((row, index) => [row, ...(after.get(index) ?? [])])];
}
