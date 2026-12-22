import type { DatabaseSync } from 'node:sqlite';
import type { SumsQuery, UsageRanks, UsageStats, UsageSums, WordSums, WordsQuery } from '@harness/protocol/usage';
import { longPromptOver } from './prices.ts';
import { createHeatmap, createRanks, createStats } from './stats.ts';
import { sumRows, sumWords, type SumRow, type WordRow } from './sums.ts';

export type UsageReads = {
  sums(query: SumsQuery): UsageSums;
  wordSums(query: WordsQuery): WordSums;
  stats(range: { from: number; to: number }, now: number): UsageStats;
  heatmap(now: number): UsageStats['heatmap'];
  ranks(): UsageRanks;
};

const quarterHour = 15 * 60 * 1000;
const textOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);

export function createUsageReads(db: DatabaseSync, version: () => number): UsageReads {
  const selectSumRows = db.prepare(
    'SELECT t.*, s.name, s.project, s.origin FROM (SELECT session_id, agent_id IS NOT NULL AS subagent, ' +
      `time - (time % ${quarterHour}) AS at, MAX(time) AS last, model, effort, speed, ` +
      `input_tokens + cache_read_tokens + cache_write_5m_tokens + cache_write_1h_tokens > ${longPromptOver} AS long_prompt, ` +
      'SUM(input_tokens) AS input, SUM(output_tokens) AS output, SUM(cache_read_tokens) AS reads, SUM(cache_write_5m_tokens) AS writes_5m, SUM(cache_write_1h_tokens) AS writes_1h, SUM(web_searches) AS searches ' +
      'FROM usage_replies WHERE time >= ? AND time < ? GROUP BY 1, 2, 3, 5, 6, 7, 8) t LEFT JOIN usage_sessions s ON s.session_id = t.session_id',
  );
  const selectWordRows = db.prepare(
    "SELECT 'you' AS who, time, words, chars FROM usage_prompts WHERE time >= ? AND time < ? UNION ALL SELECT 'claude', MIN(time), SUM(words), SUM(chars) FROM usage_reply_texts WHERE time >= ? AND time < ? GROUP BY message_id",
  );
  const heatmap = createHeatmap(db, version);
  const stats = createStats(db, heatmap, version);
  const ranks = createRanks(db, version);
  return {
    sums(query) {
      const rows: SumRow[] = selectSumRows.all(query.from, query.to).map((row) => ({
        time: Number(row.at),
        last: Number(row.last),
        sessionId: String(row.session_id),
        name: textOrNull(row.name),
        project: textOrNull(row.project),
        origin: textOrNull(row.origin),
        subagent: row.subagent === 1,
        model: textOrNull(row.model),
        effort: textOrNull(row.effort),
        speed: textOrNull(row.speed),
        input: Number(row.input),
        output: Number(row.output),
        cacheRead: Number(row.reads),
        cacheWrite5m: Number(row.writes_5m),
        cacheWrite1h: Number(row.writes_1h),
        webSearches: Number(row.searches),
        longPrompt: row.long_prompt === 1,
      }));
      return sumRows(rows, query);
    },
    wordSums(query) {
      const rows: WordRow[] = selectWordRows.all(query.from, query.to, query.from, query.to).map((row) => ({ who: row.who === 'you' ? 'you' : 'claude', time: Number(row.time), words: Number(row.words), chars: Number(row.chars) }));
      return sumWords(rows, query.per);
    },
    stats,
    heatmap,
    ranks,
  };
}
