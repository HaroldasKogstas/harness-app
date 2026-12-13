import type { ChatAnswer, ChatAsked, ChatQuestion } from '@harness/protocol/chat';

type Raw = Readonly<Record<string, unknown>>;

export type AskResult = { text: string; error: boolean; meta: Raw | null };

const record = (value: unknown): Raw => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {});
const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const unanswered = new Set(['skipped', 'replied_in_chat', 'dismissed']);
const noPreference = '[No preference]';

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function textAnswers(text: string, questions: readonly string[]): Raw {
  return Object.fromEntries(
    questions.flatMap((question) => {
      const found = new RegExp(`"${escaped(question)}"="([\\s\\S]*?)"(?=, "|\\.\\s|\\s+selected preview|$)`).exec(text);
      return found?.[1] === undefined ? [] : [[question, found[1]]];
    }),
  );
}

function split(value: string, labels: ReadonlySet<string>): string[] {
  const tokens = value.split(', ');
  const parts: string[] = [];
  for (let at = 0; at < tokens.length; ) {
    const end = tokens.findLastIndex((_, index) => index >= at && labels.has(tokens.slice(at, index + 1).join(', ')));
    parts.push(end === -1 ? (tokens[at] ?? '') : tokens.slice(at, end + 1).join(', '));
    at = end === -1 ? at + 1 : end + 1;
  }
  return parts;
}

function answerOf(asked: Omit<ChatAsked, 'answer'>, value: unknown, annotation: Raw): ChatAnswer | null {
  if (unanswered.has(str(annotation.unanswered))) return null;
  const labels = new Set(asked.options.map((option) => option.label));
  const values = Array.isArray(value) ? value.filter((part): part is string => typeof part === 'string') : typeof value === 'string' ? [value] : [];
  const parts = values.flatMap((part) => (labels.has(part) || !asked.multiSelect ? [part] : split(part, labels)));
  const picked = parts.filter((part) => labels.has(part));
  const free = parts
    .filter((part) => !labels.has(part))
    .join(', ')
    .trim();
  const text = free === '' || free === noPreference ? null : free;
  const note = str(annotation.notes).trim() || null;
  return picked.length === 0 && text === null && note === null ? null : { picked, text, note };
}

export function questionOf(id: string, time: string | null, input: unknown, result: AskResult | undefined, waits: boolean): ChatQuestion {
  const asked = list(record(input).questions).map((item) => {
    const question = record(item);
    return {
      header: str(question.header),
      question: str(question.question),
      multiSelect: question.multiSelect === true,
      options: list(question.options).map((option) => ({ label: str(record(option).label), description: str(record(option).description) })),
    };
  });
  const meta = record(result?.meta);
  const none = result === undefined || result.error || typeof meta.afkTimeoutMs === 'number';
  const answers = 'answers' in meta ? record(meta.answers) : textAnswers(result?.text ?? '', asked.map((item) => item.question));
  const annotations = record(meta.annotations);
  const questions = asked.map((item) => ({ ...item, answer: none ? null : answerOf(item, answers[item.question], record(annotations[item.question])) }));
  const note = none ? null : str(meta.response).trim() || null;
  const state = result === undefined && waits ? 'waits' : questions.some((item) => item.answer !== null) || note !== null ? 'answered' : 'not-answered';
  return { kind: 'question', id, time, state, questions, note };
}
