import type { DraftPart } from './draft.ts';

export type HistoryEntry = { parts: DraftPart[]; sessionId: string | null; time: number; unsent: boolean; device?: string };

export type HistoryScope = 'session' | 'project' | 'all';

export type SearchEntry = HistoryEntry & { scope: HistoryScope };
