import { defineServer } from '@harness/extension-api';
import { Choices, shared } from './shared.ts';

const dayStart = (date: Date, back = 0): number => new Date(date.getFullYear(), date.getMonth(), date.getDate() - back).getTime();
const refreshMs = 5000;

export default defineServer(shared, (api) => {
  const { usage, limits, pageStates, sessions } = api.core;
  const page = `${api.name}.main`;
  let version = 0;
  let refreshed = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function refresh(): void {
    timer = undefined;
    refreshed = Date.now();
    version++;
    api.changed('fill');
    api.changed('summary');
    api.changed('ranks');
  }
  usage.subscribe(() => {
    if (timer !== undefined) return;
    const wait = refreshed + refreshMs - Date.now();
    if (wait <= 0) refresh();
    else timer = setTimeout(refresh, wait);
  });
  limits.subscribe(() => api.changed('limits'));

  return {
    data: {
      limits: () => limits.latest(),
      ranks: () => usage.ranks(),
      fill: async () => ({ ...(await usage.progress()), partialBefore: await usage.partialBefore(), version }),
      summary: async () => {
        const now = new Date();
        const tomorrow = dayStart(now, -1);
        const amount = async (from: number) => {
          const { buckets } = await usage.sums({ from, to: tomorrow, per: 'day', stackBy: 'model' });
          return buckets.reduce((sum, bucket) => ({ tokens: sum.tokens + bucket.tokens, cost: sum.cost + bucket.cost }), { tokens: 0, cost: 0 });
        };
        const today = await amount(dayStart(now));
        const week = await amount(dayStart(now, (now.getDay() + 6) % 7));
        return { today, week, heatmap: await usage.heatmap() };
      },
      lastChoices: async () => {
        const parsed = Choices.safeParse(await pageStates.get(page));
        return parsed.success ? parsed.data : null;
      },
    },
    actions: {
      sums: async (query) => {
        const result = await usage.sums(query);
        const listed = new Set(sessions.list().map((session) => session.sessionId));
        return { ...result, sessions: result.sessions.map((session) => ({ ...session, deleted: !listed.has(session.sessionId) })) };
      },
      wordSums: (query) => usage.wordSums(query),
      stats: (range) => usage.stats(range),
      session: async ({ sessionId }) => ({ ...(await usage.totals(sessionId)), limits: await limits.latest() }),
      remember: async (choices) => {
        await pageStates.set(page, choices);
        return {};
      },
    },
  };
});
