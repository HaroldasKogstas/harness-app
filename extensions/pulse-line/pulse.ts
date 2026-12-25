export const step = 250;
export const historyMs = 30_000;

const size = historyMs / step;
const seriesWindow = 2;
const firstEstimateMs = 1200;
const shortestMs = 1000;
const longestStepMs = 1500;

const waitsForYou = new Set(['AskUserQuestion', 'ExitPlanMode']);

const toolWords = (name: string): string => (waitsForYou.has(name) ? 'waiting for you' : name.replace(/^mcp__([^_].*?)__(.+)$/, (_name, server: string, tool: string) => `${server}: ${tool.replaceAll('_', ' ').trim()}`));

export const waitingLabel = 'waiting';
export const thinkingLabel = 'thinking';
export const busyLabel = 'busy';
export const compactingLabel = 'compacting';

export type PulseEvent = { at: number } & (
  | { kind: 'running' }
  | { kind: 'busy' }
  | { kind: 'message' }
  | { kind: 'chars'; chars: number }
  | { kind: 'estimate'; tokens: number }
  | { kind: 'tokens'; tokens: number; thinking?: number }
  | { kind: 'tool'; name: string | null; id?: string }
  | { kind: 'thinking'; open: boolean }
  | { kind: 'compacting'; open: boolean }
  | { kind: 'reply'; tokens: number; from: number; to: number }
  | { kind: 'end' }
);

export type Mark = { at: number; tokens: number };

export type Span = { from: number; to: number | null; label: string };

type Message = { chars: number; counted: number; hidden: boolean; estimated: number; estimatedAt: number | null; hiddenAt: number | null; hiddenFrom: number | null; hiddenEnd: number | null };

export type PulseState = {
  start: number;
  tokens: number[];
  ratio: number;
  turn: boolean;
  work: boolean;
  message: Message | null;
  thinking: { text: boolean } | null;
  tools: Array<{ id: string | null; name: string }>;
  spans: Span[];
  marks: Mark[];
  last: number;
};

export type PulseSeries = { step: number; end: number; rates: number[]; marks: Mark[]; spans: Span[]; busy: number };

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

const newMessage = (): Message => ({ chars: 0, counted: 0, hidden: false, estimated: 0, estimatedAt: null, hiddenAt: null, hiddenFrom: null, hiddenEnd: null });

export function startPulse(at: number): PulseState {
  return { start: Math.floor(at / step) * step, tokens: [0], ratio: 4, turn: false, work: false, message: null, thinking: null, tools: [], spans: [], marks: [], last: -Infinity };
}

function advance(state: PulseState, at: number): PulseState {
  const index = Math.floor((at - state.start) / step);
  const cut = Math.max(0, index + 1 - size);
  if (index < state.tokens.length && cut === 0) return state;
  const tokens = [...state.tokens, ...new Array<number>(Math.max(0, index + 1 - state.tokens.length)).fill(0)];
  const start = state.start + cut * step;
  return { ...state, start, tokens: tokens.slice(cut), spans: state.spans.filter((span) => span.to === null || span.to > start), marks: state.marks.filter((mark) => mark.at >= start) };
}

const indexOf = (state: PulseState, at: number): number => clamp(Math.floor((at - state.start) / step), 0, state.tokens.length - 1);

export const labelOf = (state: PulseState): string | null => state.spans.find((span) => span.to === null)?.label ?? null;

function withLabel(state: PulseState, at: number, label: string | null): PulseState {
  if (labelOf(state) === label) return state;
  const spans = state.spans.flatMap((span) => (span.to !== null ? [span] : span.from < at ? [{ ...span, to: at }] : []));
  return { ...state, spans: label === null ? spans : [...spans, { from: at, to: null, label }] };
}

export function ahead(state: PulseState, at: number, count: number, covers: number): PulseState {
  if (!(count > 0)) return state;
  const rate = count / Math.max(covers, step);
  const end = at + Math.min(Math.max(covers, step), longestStepMs);
  const last = Math.floor((end - state.start) / step);
  const tokens = [...state.tokens, ...new Array<number>(Math.max(0, last + 1 - state.tokens.length)).fill(0)];
  for (let index = indexOf(state, at); index <= last; index++) {
    const low = Math.max(at, state.start + index * step);
    const high = Math.min(end, state.start + (index + 1) * step);
    if (high > low) tokens[index] = (tokens[index] ?? 0) + rate * (high - low);
  }
  return { ...state, tokens };
}

export function spike(state: PulseState, at: number, count: number, covers: number): PulseState {
  if (Math.round(count) < 1) return state;
  const tokens = [...state.tokens];
  const index = indexOf(state, at);
  tokens[index] = (tokens[index] ?? 0) + (count / Math.max(covers, shortestMs)) * seriesWindow * step;
  const last = state.marks.at(-1);
  const marks = last?.at === at ? [...state.marks.slice(0, -1), { at, tokens: last.tokens + Math.round(count) }] : [...state.marks, { at, tokens: Math.round(count) }];
  return { ...state, tokens, marks };
}

function working(state: PulseState, at: number): PulseState {
  return withLabel({ ...state, work: true }, at, state.thinking !== null && !state.thinking.text ? thinkingLabel : null);
}

function measure(state: PulseState, at: number, chars: number): PulseState {
  const estimate = chars / state.ratio;
  const tokens = [...state.tokens];
  const index = indexOf(state, at);
  tokens[index] = (tokens[index] ?? 0) + estimate;
  const message = state.message ?? newMessage();
  const thinking = state.thinking === null ? null : { text: true };
  return working({ ...state, tokens, thinking, message: { ...message, chars: message.chars + chars, counted: message.counted + estimate } }, at);
}

function estimate(state: PulseState, at: number, count: number): PulseState {
  const message = state.message ?? newMessage();
  const from = message.estimatedAt ?? Math.max(message.hiddenAt ?? -Infinity, at - firstEstimateMs);
  return working(ahead({ ...state, message: { ...message, estimated: message.estimated + count, estimatedAt: at, hiddenFrom: message.hiddenFrom ?? from } }, at, count, message.estimatedAt === null ? firstEstimateMs : at - message.estimatedAt), at);
}

function exact(state: PulseState, at: number, count: number, thinking: number | undefined): PulseState {
  const message = state.message ?? newMessage();
  const hidden = message.hidden || (state.thinking !== null && !state.thinking.text);
  const hiddenTokens = hidden ? clamp(thinking ?? count - message.counted, 0, count) : 0;
  const shown = count - hiddenTokens;
  const ratio = message.chars >= 200 && shown > 0 ? (state.ratio + clamp(message.chars / shown, 2, 6)) / 2 : state.ratio;
  return spike({ ...state, ratio, message: null, thinking: null }, at, hiddenTokens - message.estimated, (message.hiddenEnd ?? at) - (message.hiddenFrom ?? message.hiddenAt ?? at));
}

function next(state: PulseState, event: PulseEvent): PulseState {
  const at = event.at;
  switch (event.kind) {
    case 'running':
      return withLabel({ ...state, turn: true, work: false }, at, labelOf(state) === null || labelOf(state) === busyLabel ? waitingLabel : labelOf(state));
    case 'busy':
      return state.turn ? state : withLabel({ ...state, turn: true }, at, labelOf(state) ?? busyLabel);
    case 'message':
      return withLabel({ ...state, turn: true, work: false, thinking: null, tools: [], message: newMessage() }, at, waitingLabel);
    case 'chars':
      return measure(state, at, event.chars);
    case 'estimate':
      return estimate(state, at, event.tokens);
    case 'tokens':
      return exact(state, at, event.tokens, event.thinking);
    case 'thinking': {
      const message = state.message ?? newMessage();
      if (event.open) return withLabel({ ...state, turn: true, thinking: { text: false }, message: { ...message, estimatedAt: null, hiddenAt: message.hiddenAt ?? at } }, at, state.work ? thinkingLabel : waitingLabel);
      if (state.thinking === null) return state;
      const hidden = !state.thinking.text;
      return withLabel({ ...state, thinking: null, message: { ...message, hidden: message.hidden || hidden, hiddenEnd: hidden ? at : message.hiddenEnd } }, at, labelOf(state) === thinkingLabel ? null : labelOf(state));
    }
    case 'tool': {
      if (event.name !== null) {
        const name = toolWords(event.name);
        return withLabel({ ...state, turn: true, tools: [...state.tools, { id: event.id ?? null, name }] }, at, name);
      }
      const tools = event.id === undefined ? [] : state.tools.filter((tool) => tool.id !== event.id);
      return withLabel({ ...state, tools, work: tools.length > 0 && state.work }, at, tools.at(-1)?.name ?? (state.turn ? waitingLabel : null));
    }
    case 'compacting':
      if (event.open) return withLabel({ ...state, turn: true }, at, compactingLabel);
      return labelOf(state) === compactingLabel ? withLabel(state, at, waitingLabel) : state;
    case 'reply':
      return spike(state, at, event.tokens, event.to - event.from);
    case 'end':
      return withLabel({ ...state, turn: false, work: false, message: null, thinking: null, tools: [] }, at, null);
  }
}

export function nextPulse(previous: PulseState, event: PulseEvent): PulseState {
  const state = next(advance(previous, event.at), event);
  return { ...state, last: Math.max(state.last, event.at) };
}

export const busyOf = (state: PulseState): boolean => state.turn || labelOf(state) !== null;

export const flowing = (state: PulseState, now: number): boolean => busyOf(state) || now - state.last <= historyMs;

function seriesOfState(state: PulseState, now: number, busy: number): PulseSeries {
  const done = state.tokens.slice(0, indexOf(state, now));
  const rateAt = (index: number): number => {
    const part = done.slice(Math.max(0, index + 1 - seriesWindow), index + 1);
    return part.reduce((sum, value) => sum + value, 0) / ((seriesWindow * step) / 1000);
  };
  return {
    step,
    end: state.start + done.length * step,
    rates: done.map((_value, index) => Math.round(rateAt(index) * 10) / 10),
    marks: state.marks,
    spans: state.spans,
    busy,
  };
}

export function seriesOf(previous: PulseState, now: number): PulseSeries {
  const state = advance(previous, now);
  return seriesOfState(state, now, busyOf(state) ? 1 : 0);
}

export function sumOf(states: Iterable<PulseState>, now: number): PulseSeries {
  const total = advance(startPulse(now - historyMs), now);
  const tokens = [...total.tokens];
  const marks: Mark[] = [];
  const spans: Span[] = [];
  let busy = 0;
  for (const each of states) {
    const state = advance(each, now);
    state.tokens.forEach((value, index) => {
      const at = Math.round((state.start - total.start) / step) + index;
      if (at >= 0 && at < tokens.length) tokens[at] = (tokens[at] ?? 0) + value;
    });
    marks.push(...state.marks.filter((mark) => mark.at >= total.start));
    spans.push(...state.spans.filter((span) => span.to === null || span.to > total.start));
    if (busyOf(state)) busy++;
  }
  return seriesOfState({ ...total, tokens, marks: marks.sort((a, b) => a.at - b.at), spans }, now, busy);
}
