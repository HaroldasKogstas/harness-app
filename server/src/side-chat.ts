import type { DatabaseSync } from 'node:sqlite';
import type { GuardAnswer } from '@harness/protocol/sessions';
import { sideHistoryMax, type SideChatEntry, type SideChatView } from '@harness/protocol/side-chat';
import { callEach } from './listeners.ts';

export type SidePair = { question: string; response: string };

export type SideAnswer = { response: string; synthetic: boolean } | null;

export type SideRun = (history: readonly SidePair[], signal: AbortSignal) => Promise<SideAnswer>;

export type SideChat = {
  view(sessionId: string): SideChatView;
  ask(sessionId: string, question: string, run: SideRun): Promise<void>;
  stop(sessionId: string): void;
  clear(sessionId: string): void;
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
  const select = db.prepare('SELECT id, question, answer, error, asked_at FROM side_chat WHERE session_id = ? ORDER BY id');
  const insert = db.prepare('INSERT INTO side_chat (session_id, question, answer, error, asked_at) VALUES (?, ?, ?, ?, ?)');
  const remove = db.prepare('DELETE FROM side_chat WHERE session_id = ?');
  const running = new Map<string, { question: string; since: number; controller: AbortController }>();
  const listeners = new Set<(sessionId: string, view: SideChatView) => void>();

  const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);

  function entries(sessionId: string): SideChatEntry[] {
    return select.all(sessionId).map((row) => ({ id: Number(row.id), question: String(row.question), answer: text(row.answer), error: text(row.error), at: Number(row.asked_at) }));
  }

  function view(sessionId: string): SideChatView {
    const run = running.get(sessionId);
    return { entries: entries(sessionId), running: run === undefined ? null : { question: run.question, since: run.since } };
  }

  const publish = (sessionId: string): void => callEach(listeners, [sessionId, view(sessionId)]);

  async function ask(sessionId: string, question: string, run: SideRun): Promise<void> {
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
    try {
      const result = await run(history, controller.signal);
      if (result === null || result.synthetic || result.response.trim() === '') error = noAnswerText;
      else answer = result.response;
    } catch (caught) {
      error = controller.signal.aborted ? stoppedText : sideErrorText(caught);
    }
    if (running.get(sessionId)?.controller !== controller) return;
    running.delete(sessionId);
    insert.run(sessionId, question, answer, error, since);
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
      remove.run(sessionId);
      publish(sessionId);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
