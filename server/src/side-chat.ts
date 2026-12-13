import type { DatabaseSync } from 'node:sqlite';
import type { GuardAnswer } from '@harness/protocol/sessions';
import { sessionPick, sideHistoryMax, type SideChatEntry, type SideChatView, type SidePick } from '@harness/protocol/side-chat';
import { callEach } from './listeners.ts';

export type SidePair = { question: string; response: string };

export type SideAnswer = { response: string; synthetic: boolean; model?: string } | null;

export type SideRun = (history: readonly SidePair[], signal: AbortSignal) => Promise<SideAnswer>;

export type SideChat = {
  view(sessionId: string): SideChatView;
  ask(sessionId: string, question: string, run: SideRun, label?: SidePick): Promise<void>;
  stop(sessionId: string): void;
  clear(sessionId: string): void;
  pick(sessionId: string): SidePick;
  setPick(sessionId: string, pick: SidePick): void;
  record(sessionId: string): { entries: SideChatEntry[]; running: { question: string; since: number } | null };
  subscribe(listener: (sessionId: string, view: SideChatView) => void): () => void;
};

export class SideRefused extends Error {}

export const busyText = 'The Engine still answers another side question. Try again in a moment.';
export const lateText = 'No answer came in time. Try again, or ask in the main conversation.';
export const noAnswerText = 'No answer came for this side question. Try again, or ask in the main conversation.';
export const stoppedText = 'You stopped this side question.';

export function sideErrorText(error: unknown): string {
  if (error instanceof SideRefused) return error.message;
  const message = error instanceof Error ? error.message : String(error);
  const code = error !== null && typeof error === 'object' ? (error as { errorCode?: unknown }).errorCode : undefined;
  if (code === 'side_question_busy' || /side_question_busy|\bbusy\b/i.test(message)) return busyText;
  if (/timed out/i.test(message)) return lateText;
  const line = message.split('\n').find((item) => item.trim() !== '')?.trim() ?? '';
  return line === '' ? noAnswerText : `The Engine could not answer: ${line}`;
}

export const unknownText = 'The Harness has no Session with this ID.';

export function sideRefusal(answer: GuardAnswer, known: { engine: boolean; listed: boolean; transcript(): boolean }): string | null {
  if (!answer.on) return `No Side chat: ${answer.reason.charAt(0).toLowerCase()}${answer.reason.slice(1)}.`;
  return known.engine || known.listed || known.transcript() ? null : unknownText;
}

export function openSideChat({ db, now = Date.now }: { db: DatabaseSync; now?: () => number }): SideChat {
  const select = db.prepare('SELECT id, question, answer, error, asked_at, model, effort FROM side_chat WHERE session_id = ? AND id > ? ORDER BY id');
  const insert = db.prepare('INSERT INTO side_chat (session_id, question, answer, error, asked_at, model, effort) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const last = db.prepare('SELECT MAX(id) AS id FROM side_chat WHERE session_id = ?');
  const thread = db.prepare('SELECT model, effort, cleared_after FROM side_chat_threads WHERE session_id = ?');
  const savePick = db.prepare('INSERT INTO side_chat_threads (session_id, model, effort) VALUES (?, ?, ?) ON CONFLICT(session_id) DO UPDATE SET model = excluded.model, effort = excluded.effort');
  const saveCleared = db.prepare('INSERT INTO side_chat_threads (session_id, cleared_after) VALUES (?, ?) ON CONFLICT(session_id) DO UPDATE SET cleared_after = excluded.cleared_after');
  const running = new Map<string, { question: string; since: number; controller: AbortController }>();
  const listeners = new Set<(sessionId: string, view: SideChatView) => void>();

  const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);

  const clearedAfter = (sessionId: string): number => Number(thread.get(sessionId)?.cleared_after ?? 0);

  function pick(sessionId: string): SidePick {
    const row = thread.get(sessionId);
    return row === undefined ? sessionPick : { model: text(row.model), effort: text(row.effort) };
  }

  function entries(sessionId: string, after = clearedAfter(sessionId)): SideChatEntry[] {
    return select.all(sessionId, after).map((row) => ({ id: Number(row.id), question: String(row.question), answer: text(row.answer), error: text(row.error), at: Number(row.asked_at), model: text(row.model), effort: text(row.effort) }));
  }

  function runningOf(sessionId: string): { question: string; since: number } | null {
    const run = running.get(sessionId);
    return run === undefined ? null : { question: run.question, since: run.since };
  }

  function view(sessionId: string): SideChatView {
    return { entries: entries(sessionId), running: runningOf(sessionId), pick: pick(sessionId) };
  }

  const publish = (sessionId: string): void => callEach(listeners, [sessionId, view(sessionId)]);

  async function ask(sessionId: string, question: string, run: SideRun, label: SidePick = sessionPick): Promise<void> {
    if (running.has(sessionId)) return;
    const history = entries(sessionId)
      .flatMap((entry) => (entry.answer === null ? [] : [{ question: entry.question, response: entry.answer }]))
      .slice(-sideHistoryMax);
    const controller = new AbortController();
    const since = now();
    running.set(sessionId, { question, since, controller });
    publish(sessionId);
    let answer: string | null = null;
    let error: string | null = null;
    let model = label.model;
    try {
      const result = await run(history, controller.signal);
      if (result === null || result.synthetic || result.response.trim() === '') error = noAnswerText;
      else answer = result.response;
      model = result?.model ?? model;
    } catch (caught) {
      error = controller.signal.aborted ? stoppedText : sideErrorText(caught);
    }
    if (running.get(sessionId)?.controller !== controller) return;
    running.delete(sessionId);
    insert.run(sessionId, question, answer, error, since, model, label.effort);
    publish(sessionId);
  }

  return {
    view,
    ask,
    stop(sessionId) {
      running.get(sessionId)?.controller.abort();
    },
    clear(sessionId) {
      const run = running.get(sessionId);
      running.delete(sessionId);
      run?.controller.abort();
      if (run !== undefined) insert.run(sessionId, run.question, null, stoppedText, run.since, null, null);
      saveCleared.run(sessionId, Number(last.get(sessionId)?.id ?? 0));
      publish(sessionId);
    },
    pick,
    setPick(sessionId, next) {
      savePick.run(sessionId, next.model, next.effort);
      publish(sessionId);
    },
    record(sessionId) {
      return { entries: entries(sessionId, 0), running: runningOf(sessionId) };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
