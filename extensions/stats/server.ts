import { defineServer } from '@harness/extension-api';
import { Choices, shared } from './shared.ts';

const pastMs = 10 * 60_000;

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

  function atMidnight(): void {
    setTimeout(() => {
      api.changed('summary');
      atMidnight();
    }, dayStart(new Date(), -1) - Date.now() + 1000).unref();
  }
  atMidnight();

  const daysOf = async (from: number, to: number) => (await usage.sums({ from, to, per: 'day', stackBy: 'model' })).buckets;
  let past: { until: number; readAt: number; days: Awaited<ReturnType<typeof daysOf>> } | null = null;
  const pastDays = async (until: number) => {
    const { filling } = await usage.progress();
    if (filling || past === null || past.until !== until || Date.now() - past.readAt > pastMs) past = { until, readAt: Date.now(), days: await daysOf(0, until) };
    return past.days;
  };

  return {
    data: {
      limits: () => limits.latest(),
      ranks: () => usage.ranks(),
      fill: async () => ({ ...(await usage.progress()), partialBefore: await usage.partialBefore(), version }),
      summary: async () => {
        const now = new Date();
        const day = dayStart(now);
        const days = [...(await pastDays(day)), ...(await daysOf(day, dayStart(now, -1)))];
        const since = (from: number) => days.filter((bucket) => bucket.start >= from).reduce((sum, bucket) => ({ tokens: sum.tokens + bucket.tokens, cost: sum.cost + bucket.cost }), { tokens: 0, cost: 0 });
        return {
          today: since(day),
          week: since(dayStart(now, (now.getDay() + 6) % 7)),
          month: since(new Date(now.getFullYear(), now.getMonth(), 1).getTime()),
          year: since(new Date(now.getFullYear(), 0, 1).getTime()),
          total: since(0),
          heatmap: await usage.heatmap(),
        };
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
