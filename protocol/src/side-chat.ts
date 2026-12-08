export type SideChatEntry = { id: number; question: string; answer: string | null; error: string | null; at: number };

export type SideChatView = { entries: SideChatEntry[]; running: { question: string; since: number } | null };

export const emptySideChat: SideChatView = { entries: [], running: null };

export const sideHistoryMax = 20;

export const sideChatHint = 'The answer comes from what the Session holds. It uses no tools, and the agent does not see it.';

export const noSideQuestions = 'This Engine has no side questions.';

export function sideQuote(question: string, answer: string): string {
  return [`> **Side question:** ${question}`, '>', ...answer.split('\n').map((line) => (line === '' ? '>' : `> ${line}`))].join('\n');
}
