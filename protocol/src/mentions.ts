export type MentionItem = { kind: string; label: string; insert: string };

export const mentionPattern = /(^|\s)(@(?:"[^"\n]+"|[^\s"]+))/g;

export const mentionText = (insert: string): string => (/\s/.test(insert) ? `@"${insert}"` : `@${insert}`);
