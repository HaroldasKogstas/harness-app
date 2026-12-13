export type SideChatEntry = { id: number; question: string; answer: string | null; error: string | null; at: number; model: string | null; effort: string | null };

export type SidePick = { model: string | null; effort: string | null };

export const sessionPick: SidePick = { model: null, effort: null };

export const followsSession = (pick: SidePick): boolean => pick.model === null && pick.effort === null;

export type SideChatView = { entries: SideChatEntry[]; running: { question: string; since: number } | null; pick: SidePick };

export const emptySideChat: SideChatView = { entries: [], running: null, pick: sessionPick };

export const sideHistoryMax = 20;

export const sideChatHint = 'The answer comes from what the Session holds. It uses no tools, and the agent does not see it.';

export const noSideQuestions = 'This Engine has no side questions.';

export function sideQuote(question: string, answer: string): string {
  return [`> **Side question:** ${question}`, '>', ...answer.split('\n').map((line) => (line === '' ? '>' : `> ${line}`))].join('\n');
}

export function sideRunPrompt(question: string, history: ReadonlyArray<{ question: string; response: string }>): string {
  return [
    'This is a side question of the user about the conversation above. Answer it only from what the conversation holds. Do not use tools, and do not go on with the work of the conversation. Keep the answer short.',
    ...history.flatMap((pair) => [`Earlier side question: ${pair.question}`, `Earlier answer: ${pair.response}`]),
    `Side question: ${question}`,
  ].join('\n\n');
}
