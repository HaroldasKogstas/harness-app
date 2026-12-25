export function formatTokens(count: number): string {
  if (count < 1000) return String(Math.round(count));
  if (count < 999_950) return `${(count / 1000).toFixed(1)}k`;
  return `${(count / 1_000_000).toFixed(1)}M`;
}

export function formatWindow(count: number): string {
  if (count < 1000) return String(Math.round(count));
  if (count < 999_500) return `${Math.round(count / 1000)}k`;
  return `${Number((count / 1_000_000).toFixed(1))}M`;
}

export type WordCounts = { you: { words: number; chars: number }; claude: { words: number; chars: number } };

export const counts = ['mine', 'claude', 'all'] as const;

export type Count = (typeof counts)[number];

export const countNames: Record<Count, string> = { mine: 'Mine', claude: "Claude's", all: 'Total' };

export const shortCountNames: Record<Count, string> = { mine: 'Me', claude: 'Claude', all: 'All' };

export const countOption = { id: 'count', title: 'Count', multi: true, default: 'mine,all', values: counts.map((id) => ({ id, title: countNames[id] })) };

export function countsOf(value: string | undefined): Count[] {
  const on = new Set(value?.split(','));
  const shown = counts.filter((count) => on.has(count));
  return shown.length === 0 ? [...counts] : shown;
}

export function countWords(words: WordCounts, count: Count): { words: number; chars: number } {
  if (count === 'mine') return words.you;
  if (count === 'claude') return words.claude;
  return { words: words.you.words + words.claude.words, chars: words.you.chars + words.claude.chars };
}

const whole = (count: number): string => count.toLocaleString('en-US');

export function formatWords(counts: WordCounts): string {
  const row = (name: string, words: number, chars: number): string => `${name}: ${whole(words)} word${words === 1 ? '' : 's'}, ${whole(chars)} character${chars === 1 ? '' : 's'}`;
  return [
    row('You', counts.you.words, counts.you.chars),
    row('Claude', counts.claude.words, counts.claude.chars),
    row('Total', counts.you.words + counts.claude.words, counts.you.chars + counts.claude.chars),
  ].join('\n');
}

export const formatCost = (usd: number): string => `$${(Math.round(usd * 100) / 100).toFixed(2)}`;

export const formatPercent = (percent: number): string => `${Math.round(percent)}%`;

export function formatClock(ms: number): string {
  return ms < 60_000 ? `${Math.max(0, Math.floor(ms / 1000))}s` : formatDuration(ms);
}

export const shortDuration = (text: string): string => text.split(' ').slice(0, 2).join(' ');

export function formatDuration(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  const parts: Array<[number, string]> = [
    [Math.floor(minutes / 1440), 'd'],
    [Math.floor((minutes % 1440) / 60), 'h'],
    [minutes % 60, 'm'],
  ];
  const shown = parts.filter(([value]) => value > 0).map(([value, unit]) => `${value}${unit}`);
  return shown.length === 0 ? '0m' : shown.join(' ');
}
