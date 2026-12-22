import { clock, day, weekday } from './when.ts';

export type Per = 'day' | 'week' | 'month' | 'year';

export type WordCount = { words: number; chars: number };

export type WordCounts = { you: WordCount; claude: WordCount };

export const noWords: WordCounts = { you: { words: 0, chars: 0 }, claude: { words: 0, chars: 0 } };

export type StackBy = 'model' | 'model-effort' | 'project' | 'origin' | 'token-type' | 'subagent';

export type SumsQuery = { from: number; to: number; per: Per; stackBy: StackBy };

export type WordsQuery = { from: number; to: number; per: Per };

export type WordTally = { words: number; chars: number; messages: number };

export type WordSums = { buckets: Array<{ start: number; you: WordTally; claude: WordTally }> };

export type UsageSums = {
  buckets: Array<{ start: number; stack: string; tokens: number; cost: number }>;
  projects: Array<{ project: string | null; tokens: number; cost: number; last: number }>;
  sessions: Array<{ sessionId: string; name: string | null; project: string | null; tokens: number; cost: number; last: number }>;
  noPrice: string[];
};

export type SessionTotals = {
  input: number;
  output: number;
  cached: number;
  total: number;
  cost: number;
  noPrice: string[];
  workMs: number;
  linesAdded: number;
  linesRemoved: number;
  words: WordCounts;
};

export type FillProgress = { filling: boolean; done: number; total: number };

export type UsageRanks = { models: string[]; projects: string[] };

export type UsageStats = {
  heatmap: Array<{ day: number; tokens: number; cost: number }>;
  streaks: { current: number; longest: number; activeDays: number };
  sessionsByOrigin: Record<string, number>;
  promptsByOrigin: Record<string, number>;
  workMs: number;
  peakHour: number | null;
  linesByProject: Array<{ project: string | null; added: number; removed: number }>;
  models: Array<{ model: string; tokens: number; share: number }>;
  favoriteModel: string | null;
  efforts: Array<{ effort: string; share: number }>;
  fastShare: number;
  cacheShare: number;
  averageContext: number;
  tools: Array<{ name: string; calls: number }>;
  subagents: number;
  webSearches: number;
  webFetches: number;
  compactions: { manual: number; auto: number };
  apiErrors: Array<{ error: string; count: number }>;
  limitHits: number;
  records: {
    biggestDay: { day: number; tokens: number } | null;
    longestSession: { sessionId: string; name: string | null; workMs: number } | null;
    costliestSession: { sessionId: string; name: string | null; cost: number } | null;
  };
  limitHistory: Array<{ limit: string; name: string; end: number; percent: number }>;
  weights?: { context: number; replies: number; hours: number[] };
};

const limitNames: Record<string, string> = {
  five_hour: '5-hour limit',
  seven_day: 'Weekly limit',
  seven_day_opus: 'Weekly limit, Opus',
  seven_day_sonnet: 'Weekly limit, Sonnet',
  overage: 'Usage credits',
};

export const limitKind = (limit: string): string => (limit === 'seven_day_overage_included' ? 'seven_day_fable' : limit);

export function limitName(kind: string): string {
  const limit = limitKind(kind);
  const scoped = /^seven_day_([a-z0-9]+)$/.exec(limit)?.[1];
  return limitNames[limit] ?? (scoped === undefined ? limit : `Weekly limit, ${scoped.charAt(0).toUpperCase()}${scoped.slice(1)}`);
}

const newModel = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/;
const oldModel = /^claude-(\d+)(?:-(\d{1,2}))?-([a-z]+)(?:-\d{8})?$/;

export function modelLabel(model: string): string {
  const id = model.replace(/\[[^\]]*\]$/, '');
  const [, family, major, minor] = newModel.exec(id) ?? [];
  const [, oldMajor, oldMinor, oldFamily] = oldModel.exec(id) ?? [];
  const name = family ?? oldFamily;
  if (name === undefined) return id;
  const version = [major ?? oldMajor, minor ?? oldMinor].filter((part) => part !== undefined).join('.');
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${version}`;
}

const dayStart = (at: number): number => new Date(at).setHours(0, 0, 0, 0);

export const wholeMinute = (at: number): number => Math.round(at / 60_000) * 60_000;

export function resetTime(reset: number, now: number): string {
  const at = wholeMinute(reset);
  const time = clock(at);
  const days = Math.round((dayStart(at) - dayStart(now)) / 86_400_000);
  if (days === 0) return `today ${time}`;
  if (days === 1) return `tomorrow ${time}`;
  if (days > 1 && days < 7) return `${weekday(at)} ${time}`;
  return `${day(at, now)} ${time}`;
}
