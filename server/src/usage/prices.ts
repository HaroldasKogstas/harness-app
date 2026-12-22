export type Price = {
  input: number;
  output: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  cacheRead: number;
  webSearch: number;
  fastFactor: number | null;
  longPrompt: { over: number; factor: number } | null;
};

export type ModelFacts = { id: string; name: string; contextWindow: number; price: Price };

export type PricedReply = {
  model: string | null;
  speed: string | null;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  webSearches: number;
  longPrompt?: boolean;
};

const million = 1_000_000;
const webSearch = 0.01;
export const longPromptOver = 100_000;

function row(id: string, name: string, contextWindow: number, input: number, output: number, cacheReadFactor: number, extra: Partial<Price> = {}): ModelFacts {
  return {
    id,
    name,
    contextWindow,
    price: { input, output, cacheWrite5m: input * 1.25, cacheWrite1h: input * 2, cacheRead: input * cacheReadFactor, webSearch, fastFactor: null, longPrompt: null, ...extra },
  };
}

export const models: readonly ModelFacts[] = [
  row('claude-fable-5-2', 'Fable 5.2', million, 8, 40, 0.025, { fastFactor: 2 }),
  row('claude-fable-5-1', 'Fable 5.1', million, 10, 50, 0.025),
  row('claude-fable-5', 'Fable 5', million, 10, 50, 0.1),
  row('claude-opus-5-6', 'Opus 5.6', million, 4, 20, 0.05, { fastFactor: 2 }),
  row('claude-opus-5-5', 'Opus 5.5', million, 4, 20, 0.05, { fastFactor: 2 }),
  row('claude-opus-5', 'Opus 5', million, 5, 25, 0.1, { fastFactor: 2 }),
  row('claude-opus-4-8', 'Opus 4.8', million, 5, 25, 0.1, { fastFactor: 2 }),
  row('claude-opus-4-7', 'Opus 4.7', million, 5, 25, 0.1),
  row('claude-opus-4-6', 'Opus 4.6', million, 5, 25, 0.1),
  row('claude-opus-4-5', 'Opus 4.5', 200_000, 5, 25, 0.1),
  row('claude-sonnet-5-6', 'Sonnet 5.6', million, 2, 10, 0.05),
  row('claude-sonnet-5-5', 'Sonnet 5.5', million, 2, 10, 0.05),
  row('claude-sonnet-5', 'Sonnet 5', million, 2, 10, 0.1),
  row('claude-sonnet-4-6', 'Sonnet 4.6', million, 3, 15, 0.1),
  row('claude-sonnet-4-5', 'Sonnet 4.5', 200_000, 3, 15, 0.1),
  row('claude-haiku-5-5', 'Haiku 5.5', million, 0.1, 0.5, 0.1, { longPrompt: { over: longPromptOver, factor: 5 } }),
  row('claude-haiku-4-5', 'Haiku 4.5', 200_000, 1, 5, 0.1),
];

export function modelFacts(model: string | null): ModelFacts | null {
  if (model === null) return null;
  const id = model.replace(/-\d{8}$/, '');
  return models.find((facts) => facts.id === id) ?? null;
}

export type CostParts = { input: number; output: number; cacheReads: number; cacheWrites: number; webSearches: number };

export function costParts(reply: PricedReply): CostParts | null {
  const price = modelFacts(reply.model)?.price;
  if (price === undefined) return null;
  const isLong = reply.longPrompt ?? reply.input + reply.cacheRead + reply.cacheWrite5m + reply.cacheWrite1h > longPromptOver;
  const long = price.longPrompt !== null && isLong ? price.longPrompt.factor : 1;
  const fast = reply.speed === 'fast' && price.fastFactor !== null ? price.fastFactor : 1;
  const usd = (tokens: number): number => (tokens * long * fast) / million;
  return {
    input: usd(reply.input * price.input),
    output: usd(reply.output * price.output),
    cacheReads: usd(reply.cacheRead * price.cacheRead),
    cacheWrites: usd(reply.cacheWrite5m * price.cacheWrite5m + reply.cacheWrite1h * price.cacheWrite1h),
    webSearches: reply.webSearches * price.webSearch,
  };
}

export function costOf(reply: PricedReply): number | null {
  const parts = costParts(reply);
  return parts === null ? null : parts.input + parts.output + parts.cacheReads + parts.cacheWrites + parts.webSearches;
}
