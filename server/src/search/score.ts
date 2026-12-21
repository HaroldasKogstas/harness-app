import type { SearchKind } from '@harness/protocol/search';
import type { KindCounts, Ranked, RankedMatch, TermCounts } from './rank.ts';

export const kindWeights: Record<SearchKind, number> = { name: 8, prompt: 4, reply: 2, thinking: 1, 'tool-call': 0.8, 'tool-output': 0.5, subagent: 0.5 };

export const placeValues: Record<SearchKind, number> = { name: 1, prompt: 0.8, reply: 0.6, thinking: 0.45, 'tool-call': 0.4, 'tool-output': 0.3, subagent: 0.3 };

const blockValues: Record<SearchKind, number> = { name: 1, prompt: 0.85, reply: 0.75, thinking: 0.6, 'tool-call': 0.5, 'tool-output': 0.4, subagent: 0.4 };

const placeNames: Record<SearchKind, string> = { name: 'the name', prompt: 'your Prompts', reply: "Claude's replies", thinking: 'the thinking', 'tool-call': 'the tool calls', 'tool-output': 'the tool output', subagent: 'the Subagents' };

const talkKinds: readonly SearchKind[] = ['prompt', 'reply', 'thinking'];

const k1 = 2;
const lengthWeight = 0.5;
const otherForm = 0.6;
const typoForm = 0.5;
const wordFit = { word: 1, start: 0.93, inside: 0.85 };
export const shortTerm = 5;
const ageShare = 0.1;
const halfLifeDays = 90;
const day = 24 * 60 * 60 * 1000;

type Stats = Pick<Ranked, 'terms' | 'sessions' | 'meanRows'>;

const kindsOf = (counts: KindCounts): SearchKind[] => (Object.keys(counts) as SearchKind[]).filter((kind) => (counts[kind] ?? 0) > 0);

const weighted = (counts: KindCounts): number => kindsOf(counts).reduce((sum, kind) => sum + kindWeights[kind] * (counts[kind] ?? 0), 0);

const sum = (counts: KindCounts, kinds: readonly SearchKind[] = kindsOf(counts)): number => kinds.reduce((total, kind) => total + (counts[kind] ?? 0), 0);

const saturated = (frequency: number, norm: number): number => (frequency <= 0 ? 0 : frequency / (frequency + k1 * norm));

function bestPlace(counts: KindCounts): SearchKind | null {
  return kindsOf(counts).reduce<SearchKind | null>((best, kind) => (best === null || placeValues[kind] > placeValues[best] ? kind : best), null);
}

const fitOf = (counts: TermCounts): number => wordFit[counts.fit ?? 'start'];

const typoOnly = (counts: TermCounts, kinds: readonly SearchKind[] = kindsOf(counts.rows)): boolean => kinds.every((kind) => (counts.typo[kind] ?? 0) >= (counts.rows[kind] ?? 0));

function termPart(counts: TermCounts | null, norm: number): number {
  if (counts === null) return 0;
  const frequency = kindsOf(counts.rows).reduce((total, kind) => {
    const all = counts.rows[kind] ?? 0;
    const typo = Math.min(all, counts.typo[kind] ?? 0);
    const typed = Math.min(all - typo, counts.typed[kind] ?? 0);
    return total + kindWeights[kind] * (typed + otherForm * (all - typed - typo) + typoForm * typo);
  }, 0);
  const place = bestPlace(counts.rows);
  const typedShare = kindsOf(counts.typed).length > 0 ? 1 : typoOnly(counts) ? 0.75 : 0.85;
  return fitOf(counts) * (0.5 * saturated(frequency, norm) + 0.5 * (place === null ? 0 : placeValues[place] * typedShare));
}

const idfOf = (ranked: Stats, sessions: number): number => Math.log(1 + (ranked.sessions - sessions + 0.5) / (sessions + 0.5));

const keyTerms = (ranked: Stats): number[] => ranked.terms.flatMap((term, index) => (term.common ? [] : [index]));

const talkOf = (counts: KindCounts): boolean => sum(counts, ['name', ...talkKinds]) > 0;

const exactOf = (match: RankedMatch): number => (talkOf(match.phrase) ? 1 : 0);

function togetherBest(match: RankedMatch, named: boolean): number {
  return Math.max(
    named ? 1 : 0,
    talkOf(match.phrase) ? 1 : sum(match.phrase) > 0 ? 0.75 : 0,
    talkOf(match.close) ? 0.9 : sum(match.close) > 0 ? 0.65 : 0,
    ...kindsOf(match.blocks).map((kind) => blockValues[kind]),
    match.talk > 0 ? 0.55 : match.turns > 0 ? 0.4 : 0,
  );
}

export function relevanceOf(match: RankedMatch, ranked: Stats): number {
  if (ranked.terms.length === 0) return 0;
  const norm = 1 - lengthWeight + lengthWeight * (match.rows / Math.max(1, ranked.meanRows));
  const weights = ranked.terms.map((term) => idfOf(ranked, term.sessions));
  const total = weights.reduce((all, weight) => all + weight, 0);
  const base = total <= 0 ? 0 : match.terms.reduce((all, counts, index) => all + (weights[index] ?? 0) * termPart(counts, norm), 0) / total;
  const keys = keyTerms(ranked);
  const keyWeight = keys.reduce((all, index) => all + (weights[index] ?? 0), 0);
  const inName = (index: number): number => {
    const counts = match.terms[index];
    if (counts == null || (counts.rows.name ?? 0) === 0) return 0;
    return typoOnly(counts, ['name']) ? 0.8 : 1;
  };
  const named = keyWeight <= 0 ? 0 : keys.reduce((all, index) => all + (weights[index] ?? 0) * inName(index), 0) / keyWeight;
  const about = Math.sqrt(Math.min(1, match.spread / Math.max(1, match.prompts)));
  if (keys.length < 2) return 0.6 * base + 0.25 * named + 0.15 * about;
  const often = saturated(weighted(match.blocks) + weighted(match.close) + 2 * match.talk, norm);
  const best = togetherBest(match, keys.every((index) => inName(index) > 0));
  return 0.35 * base + 0.2 * named + 0.25 * best + 0.1 * often + 0.1 * about + 0.05 * exactOf(match);
}

export type Weakness = 'apart' | 'tools' | 'inside' | null;

export function weaknessOf(match: RankedMatch, ranked: Pick<Ranked, 'terms'>): Weakness {
  const keys = ranked.terms.flatMap((term, index) => (term.common ? [] : [index]));
  const countsOf = (index: number): TermCounts | null => match.terms[index] ?? null;
  const has = (index: number, kinds: readonly SearchKind[]): boolean => kinds.some((kind) => (countsOf(index)?.rows[kind] ?? 0) > 0);
  if (keys.some((index) => countsOf(index)?.fit === 'inside' && [...(ranked.terms[index]?.text ?? '')].length < shortTerm)) return 'inside';
  if (!keys.every((index) => has(index, ['name', ...talkKinds]))) return 'tools';
  if (keys.length < 2) return null;
  if (keys.every((index) => has(index, ['name'])) || keys.every((index) => has(index, ['name', 'prompt']))) return null;
  if (sum(match.blocks, talkKinds) + sum(match.phrase, talkKinds) + sum(match.close, talkKinds) > 0 || match.talk > 0) return null;
  return 'apart';
}

export function scoreOf(relevance: number, lastActivity: number | null, now: number): number {
  const days = lastActivity === null ? Infinity : Math.max(0, now - lastActivity) / day;
  return relevance * (1 - ageShare + ageShare * 0.5 ** (days / halfLifeDays));
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

const weakTexts: Record<Exclude<Weakness, null>, string> = {
  apart: 'A weak match: the terms are far apart, in different Turns.',
  tools: 'A weak match: a term is only in tool calls, tool output, or Subagents.',
  inside: 'A weak match: a short term is only inside longer words.',
};

export function whyOf(match: RankedMatch, ranked: Pick<Ranked, 'terms' | 'phrase'>): string {
  const all = ranked.terms.length === 2 ? 'both terms' : 'all terms';
  const lines: string[] = [];
  const weakness = weaknessOf(match, ranked);
  if (weakness !== null) lines.push(weakTexts[weakness]);
  const phrase = sum(match.phrase);
  if (ranked.phrase !== null && phrase > 0) lines.push(`The phrase "${ranked.phrase}" in ${count(phrase, 'block', 'blocks')}.`);
  const named = ranked.terms.filter((_, index) => (match.terms[index]?.rows.name ?? 0) > 0);
  if (named.length > 0) lines.push(named.length < ranked.terms.length ? `${named.map((term) => `"${term.text}"`).join(', ')} in the name.` : ranked.terms.length === 1 ? 'The term in the name.' : `${ranked.terms.length === 2 ? 'Both' : 'All'} terms in the name.`);
  if (ranked.terms.length >= 2) {
    const close = sum(match.close);
    if (close > 0) lines.push(`The terms stand close together in ${count(close, 'block', 'blocks')}.`);
    const blocks = sum(match.blocks);
    if (blocks > 0) lines.push(`${count(blocks, 'block holds', 'blocks hold')} ${all}.`);
    if (match.turns > 0) lines.push(`${count(match.turns, 'Turn holds', 'Turns hold')} ${all}.`);
    if (blocks === 0 && match.turns === 0 && match.terms.every((counts) => counts !== null)) lines.push('The terms are in different Turns.');
  }
  ranked.terms.forEach((term, index) => {
    const counts = match.terms[index];
    if (counts === null || counts === undefined) return;
    const rows = sum(counts.rows);
    const typo = kindsOf(counts.typo).reduce((total, kind) => total + Math.min(counts.rows[kind] ?? 0, counts.typo[kind] ?? 0), 0);
    const typed = kindsOf(counts.typed).reduce((total, kind) => total + Math.min(counts.rows[kind] ?? 0, counts.typed[kind] ?? 0), 0);
    const place = bestPlace(counts.rows);
    const parts = [`"${term.text}": ${count(rows, 'block', 'blocks')}`];
    if (place !== null && place !== 'name') parts.push(`the best in ${placeNames[place]}`);
    if (term.stem !== null && rows - typo > typed) parts.push(typed === 0 && typo === 0 ? 'only in other forms' : `${rows - typed - typo} in other forms`);
    if (typo > 0) parts.push(`${typo === rows ? 'only' : typo} as ${term.typos.map((word) => `"${word}"`).join(' or ')}`);
    if (counts.fit !== null) parts.push(counts.fit === 'word' ? 'as a whole word' : counts.fit === 'start' ? 'at the start of a word' : 'inside a word');
    lines.push(`${parts.join(', ')}.`);
  });
  return lines.join('\n');
}

export function bestFirst(ranked: Ranked, lastActivity: (session: string) => number | null, now: number): Array<{ session: string; score: number; weak: boolean }> {
  return ranked.matches
    .map((match) => ({ session: match.session, score: scoreOf(relevanceOf(match, ranked), lastActivity(match.session), now), weak: weaknessOf(match, ranked) !== null }))
    .sort((a, b) => Number(a.weak) - Number(b.weak) || b.score - a.score || (lastActivity(b.session) ?? 0) - (lastActivity(a.session) ?? 0));
}
