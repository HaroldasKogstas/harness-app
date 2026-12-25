import type { LinesEvent, SessionModel } from './transcript.ts';

const lateMs = 30_000;

export function linesAfter(model: Pick<SessionModel, 'lines' | 'subagents'>): (event: LinesEvent) => LinesEvent {
  let read: ReadonlySet<string> | null = new Set([...model.lines, ...model.subagents.flatMap((sub) => sub.lines)].map((line) => line.uuid));
  setTimeout(() => (read = null), lateMs);
  return (event) => {
    const known = read;
    return known === null ? event : { ...event, lines: event.lines.filter((line) => !known.has(line.uuid)) };
  };
}
