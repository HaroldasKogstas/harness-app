import { expect, test } from 'vitest';
import type { KindCounts, Ranked, RankedMatch, TermCounts, WordFit } from './rank.ts';
import { bestFirst, relevanceOf, scoreOf, weaknessOf, whyOf } from './score.ts';

const day = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 1);

const term = (rows: KindCounts, fit: WordFit = 'word', typed: KindCounts = rows, typo: KindCounts = {}): TermCounts => ({ rows, typed, typo, fit });

const match = (session: string, terms: Array<TermCounts | null>, more: Partial<RankedMatch> = {}): RankedMatch => ({ session, hits: 0, rows: 100, prompts: 0, terms, phrase: {}, close: {}, blocks: {}, turns: 0, talk: 0, spread: 0, ...more });

const two: Pick<Ranked, 'terms' | 'sessions' | 'meanRows' | 'phrase'> = {
  terms: [
    { text: 'boat', stem: null, box: 'main', optional: true, sessions: 50, typos: [], common: false },
    { text: 'anchor', stem: null, box: 'main', optional: true, sessions: 50, typos: [], common: false },
  ],
  phrase: 'boat anchor',
  sessions: 1000,
  meanRows: 100,
};

const one: Pick<Ranked, 'terms' | 'sessions' | 'meanRows' | 'phrase'> = { terms: [{ text: 'renaming', stem: 'renam', box: 'main', optional: true, sessions: 40, typos: [], common: false }], phrase: null, sessions: 1000, meanRows: 100 };

const order = (ranked: typeof two, matches: RankedMatch[]): string[] => [...matches].sort((a, b) => relevanceOf(b, ranked) - relevanceOf(a, ranked)).map((item) => item.session);

test('the name counts most, then the Prompts, the replies, the thinking, and last the tool calls, the tool output, and the Subagents', () => {
  const at = (kind: keyof KindCounts) => match(kind, [term({ [kind]: 2 }), term({ [kind]: 2 })]);
  expect(order(two, [at('subagent'), at('reply'), at('tool-output'), at('name'), at('thinking'), at('prompt'), at('tool-call')])).toEqual(['name', 'prompt', 'reply', 'thinking', 'tool-call', 'subagent', 'tool-output']);
});

test('the whole phrase beats the terms close together, which beats both terms in one block, which beats both terms in one Turn, which beats terms far apart', () => {
  const both = (): Array<TermCounts | null> => [term({ reply: 3 }), term({ reply: 3 })];
  const matches = [match('apart', both()), match('turn', both(), { turns: 1 }), match('phrase', both(), { phrase: { reply: 1 }, blocks: { reply: 1 }, turns: 1 }), match('block', both(), { blocks: { reply: 1 }, turns: 1 }), match('close', both(), { close: { reply: 1 }, blocks: { reply: 1 }, turns: 1 })];
  expect(order(two, matches)).toEqual(['phrase', 'close', 'block', 'turn', 'apart']);
});

test('a match is weak when its terms are only far apart, when a term is only in the tools, or when a short term is only inside longer words', () => {
  const weak = (terms: Array<TermCounts | null>, more: Partial<RankedMatch> = {}, ranked = two) => weaknessOf(match('s', terms, more), ranked);
  expect(weak([term({ reply: 3 }), term({ prompt: 2 })])).toBe('apart');
  expect(weak([term({ reply: 3 }), term({ prompt: 2 })], { turns: 1, talk: 1 })).toBeNull();
  expect(weak([term({ reply: 3 }), term({ prompt: 2 })], { close: { reply: 1 } })).toBeNull();
  expect(weak([term({ prompt: 1 }), term({ name: 1 })])).toBeNull();
  expect(weak([term({ reply: 3 }), term({ 'tool-output': 9 })], { blocks: { 'tool-output': 1 } })).toBe('tools');
  expect(weak([term({ reply: 3 }, 'inside'), term({ reply: 2 })], { talk: 1 })).toBe('inside');
  expect(weak([term({ reply: 3 }), term({ reply: 2 }, 'inside')], { talk: 1 })).toBeNull();
  expect(weak([term({ reply: 3 }), term({ 'tool-output': 9 })], {}, { ...two, terms: [two.terms[0]!, { ...two.terms[1]!, common: true }] })).toBeNull();
});

test('the exact phrase in the name beats both terms apart in the name', () => {
  const named = (): Array<TermCounts | null> => [term({ name: 1, prompt: 1 }), term({ name: 1, prompt: 1 })];
  const together = { blocks: { name: 1, prompt: 1 }, turns: 1, talk: 1 };
  expect(order(two, [match('apart', named(), together), match('phrase', named(), { ...together, phrase: { name: 1 } })])).toEqual(['phrase', 'apart']);
});

test('a Session about the terms beats a Session that names them in passing', () => {
  expect(order(one, [match('passing', [term({ reply: 3 })], { spread: 1, prompts: 40 }), match('about', [term({ reply: 3 })], { spread: 5, prompts: 6 })])).toEqual(['about', 'passing']);
});

test('a whole word beats the start of a word, which beats the inside of a word, but "houseboat" in a Prompt still beats "boat" in tool output', () => {
  const fitted = (session: string, fit: WordFit, kind: keyof KindCounts = 'prompt') => match(session, [term({ [kind]: 2 }, fit), term({ [kind]: 2 })]);
  expect(order(two, [fitted('inside', 'inside'), fitted('word', 'word'), fitted('start', 'start'), fitted('output', 'word', 'tool-output')])).toEqual(['word', 'start', 'inside', 'output']);
});

test('more hits rank higher, but a very long Session does not win by its size alone', () => {
  const hits = (session: string, count: number, rows: number) => match(session, [term({ reply: count }), term({ reply: count })], { rows });
  expect(order(two, [hits('few', 1, 100), hits('many', 6, 100)])).toEqual(['many', 'few']);
  expect(order(two, [hits('long', 6, 5000), hits('short', 6, 100)])).toEqual(['short', 'long']);
  expect(order(two, [hits('huge', 40, 20000), hits('named', 1, 100)].map((item) => (item.session === 'named' ? { ...item, terms: [term({ name: 1 }), term({ name: 1 })] } : item)))).toEqual(['named', 'huge']);
});

test('a match of the typed form counts more than a match of another form only, and that more than a match with a typo only', () => {
  expect(order(one, [match('typo', [term({ prompt: 2 }, 'word', {}, { prompt: 2 })]), match('other', [term({ prompt: 2 }, 'word', {})]), match('typed', [term({ prompt: 2 })])])).toEqual(['typed', 'other', 'typo']);
});

test('a rare term counts more than a frequent one', () => {
  const rare = { ...two, terms: [{ ...two.terms[0]!, sessions: 900 }, { ...two.terms[1]!, sessions: 5 }] };
  expect(order(rare, [match('frequent-in-name', [term({ name: 1 }), term({ reply: 1 })]), match('rare-in-name', [term({ reply: 1 }), term({ name: 1 })])])).toEqual(['rare-in-name', 'frequent-in-name']);
});

test('the age is a small part and the tie-break', () => {
  expect(scoreOf(0.8, now - day, now)).toBeGreaterThan(scoreOf(0.8, now - 300 * day, now));
  expect(scoreOf(0.8, now - 300 * day, now)).toBeGreaterThan(scoreOf(0.7, now, now));
  const ranked = { ...two, matches: [match('old', [term({ reply: 1 }), term({ reply: 1 })]), match('new', [term({ reply: 1 }), term({ reply: 1 })])], near: [] };
  expect(bestFirst(ranked, (session) => (session === 'new' ? now - day : now - 200 * day), now).map((item) => item.session)).toEqual(['new', 'old']);
});

test('the hover text names the main parts in plain words', () => {
  const why = whyOf(match('s', [term({ name: 1, prompt: 2 }), term({ name: 1, reply: 5 }, 'start')], { phrase: { name: 1 }, blocks: { name: 1 }, turns: 14 }), two);
  expect(why.split('\n')).toEqual(['The phrase "boat anchor" in 1 block.', 'Both terms in the name.', '1 block holds both terms.', '14 Turns hold both terms.', '"boat": 3 blocks, as a whole word.', '"anchor": 6 blocks, at the start of a word.']);
  const typo = { ...one, terms: [{ ...one.terms[0]!, text: 'recieve', stem: null, typos: ['receive'] }] };
  expect(whyOf(match('s', [term({ prompt: 2 }, 'word', {}, { prompt: 2 })]), typo)).toBe('"recieve": 2 blocks, the best in your Prompts, only as "receive", as a whole word.');
  expect(whyOf(match('s', [term({ reply: 1 }), term({ prompt: 1 })]), two).split('\n')[0]).toBe('A weak match: the terms are far apart, in different Turns.');
});
