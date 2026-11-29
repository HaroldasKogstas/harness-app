import { describe, expect, it } from 'vitest';
import { flowing, historyMs, nextPulse, seriesOf, startPulse, step, sumOf, type PulseEvent, type PulseSeries, type PulseState } from './pulse.ts';
import { replyOf } from './replies.ts';

const run = (events: PulseEvent[], at = 0): PulseState => events.reduce(nextPulse, startPulse(at));
const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);
const pointsOf = (series: PulseSeries): Map<number, number> => new Map(series.rates.map((rate, index) => [series.end - (series.rates.length - 1 - index) * series.step, rate]));
const tokensOf = (series: PulseSeries): number => (sum(series.rates) * series.step) / 1000;

describe('the rate rule of the Pulse line', () => {
  it('measures tokens from the streamed characters', () => {
    const events: PulseEvent[] = [{ kind: 'message', at: 0 }];
    for (let at = 0; at < 2000; at += 50) events.push({ kind: 'chars', at, chars: 8 });
    const series = seriesOf(run(events), 2000);
    expect(series.rates.at(-1)).toBe(40);
    expect(series.end).toBe(2000);
  });

  it('counts only complete buckets, so a new bucket does not pull the line down', () => {
    const state = run([{ kind: 'message', at: 0 }, { kind: 'chars', at: 100, chars: 40 }]);
    expect(seriesOf(state, 200).rates).toEqual([]);
    expect(seriesOf(state, 260).rates).toEqual([20]);
  });

  it('says waiting, with the line at 0, for 60 s after the message starts with an empty thinking block, and thinking from the first estimate', () => {
    const state = run([{ kind: 'running', at: 0 }, { kind: 'message', at: 1000 }, { kind: 'thinking', at: 1000, open: true }]);
    const series = seriesOf(state, 61_000);
    expect(sum(series.rates)).toBe(0);
    expect(series.spans).toEqual([{ from: 0, to: null, label: 'waiting' }]);
    const thinks = nextPulse(state, { kind: 'estimate', at: 61_000, tokens: 50 });
    expect(seriesOf(thinks, 62_000).spans).toEqual([
      { from: 0, to: 61_000, label: 'waiting' },
      { from: 61_000, to: null, label: 'thinking' },
    ]);
  });

  it('draws each thinking estimate over the time since the estimate before, from the time when it comes', () => {
    const state = run([{ kind: 'message', at: 0 }, { kind: 'thinking', at: 0, open: true }, { kind: 'estimate', at: 400, tokens: 50 }, { kind: 'estimate', at: 1600, tokens: 150 }]);
    const series = seriesOf(state, 4000);
    expect(tokensOf(series)).toBeCloseTo(200, 0);
    expect(series.rates[0]).toBe(0);
    expect(series.rates[8]).toBeCloseTo(125, 0);
  });

  it('draws a reply line of a subagent from the time when it lands, over the time that it covers, with a falling shape, and changes no drawn step', () => {
    const before = run([{ kind: 'tool', at: 0, name: 'Agent', id: 'a' }]);
    const shown = seriesOf(before, 10_000);
    const after = nextPulse(before, { kind: 'reply', at: 10_000, tokens: 600, covers: 6000 });
    expect(seriesOf(after, 10_000).rates).toEqual(shown.rates);
    const later = seriesOf(after, 17_000);
    expect(later.rates.slice(0, shown.rates.length)).toEqual(shown.rates);
    expect(tokensOf(later)).toBeCloseTo(600, 0);
    const at = (time: number): number => pointsOf(later).get(time) ?? Number.NaN;
    expect(at(11_000)).toBeGreaterThan(at(13_000));
    expect(at(13_000)).toBeGreaterThan(at(15_500));
    expect(at(15_500)).toBeGreaterThan(0);
  });

  it('never changes a value that it has shown: estimates, an exact count, a reply line, and the end only add to the time after them', () => {
    const events: PulseEvent[] = [{ kind: 'running', at: 0 }, { kind: 'message', at: 400 }, { kind: 'thinking', at: 500, open: true }];
    for (let at = 900; at < 3000; at += 1150) events.push({ kind: 'estimate', at, tokens: 120 });
    events.push({ kind: 'thinking', at: 3000, open: false });
    for (let at = 3100; at < 6000; at += 70) events.push({ kind: 'chars', at, chars: 11 });
    events.push({ kind: 'tool', at: 6100, name: 'Bash' }, { kind: 'tokens', at: 6200, tokens: 2000, thinking: 1300 }, { kind: 'reply', at: 7000, tokens: 450, covers: 9000 }, { kind: 'tool', at: 9000, name: null });
    events.push({ kind: 'message', at: 9500 });
    for (let at = 9600; at < 12_000; at += 40) events.push({ kind: 'chars', at, chars: 30 });
    events.push({ kind: 'tokens', at: 12_100, tokens: 300 }, { kind: 'reply', at: 12_300, tokens: 90, covers: 400 }, { kind: 'reply', at: 12_310, tokens: 900, covers: 60_000 }, { kind: 'end', at: 12_500 });
    const checks = [2000, 4000, 6150, 6600, 7001, 8000, 10_500, 12_200, 12_305, 12_400, 14_000, 20_000, 40_000, 50_000];
    let state = startPulse(0);
    let index = 0;
    const shown: PulseSeries[] = [];
    for (const check of checks) {
      while (index < events.length && (events[index]?.at ?? Infinity) <= check) state = nextPulse(state, events[index++] as PulseEvent);
      shown.push(seriesOf(state, check));
    }
    shown.forEach((earlier, at) => {
      for (const later of shown.slice(at + 1)) {
        const points = pointsOf(later);
        const first = later.end - (later.rates.length - 1) * later.step;
        for (const [time, rate] of pointsOf(earlier)) if (points.has(time) && time > first) expect(points.get(time)).toBe(rate);
        for (const span of earlier.spans) {
          const same = later.spans.find((each) => each.from === span.from && each.label === span.label);
          if (same === undefined && later.end - historyMs > span.from) continue;
          expect(same).toBeDefined();
          if (span.to !== null) expect(same?.to).toBe(span.to);
          else expect(same?.to ?? Infinity).toBeGreaterThanOrEqual(earlier.end);
        }
      }
    });
  });

  it('names what the Session does while it gives no output: waiting until the model shows work, thinking, the tool that runs, and nothing at the end', () => {
    const state = run([
      { kind: 'running', at: 0 },
      { kind: 'message', at: 2000 },
      { kind: 'thinking', at: 2100, open: true },
      { kind: 'estimate', at: 2500, tokens: 50 },
      { kind: 'thinking', at: 5000, open: false },
      { kind: 'chars', at: 5100, chars: 40 },
      { kind: 'tool', at: 6000, name: 'Bash' },
      { kind: 'tool', at: 9000, name: null },
      { kind: 'message', at: 9500 },
      { kind: 'chars', at: 9800, chars: 40 },
      { kind: 'end', at: 10_000 },
    ]);
    expect(seriesOf(state, 11_000).spans).toEqual([
      { from: 0, to: 2500, label: 'waiting' },
      { from: 2500, to: 5000, label: 'thinking' },
      { from: 6000, to: 9000, label: 'Bash' },
      { from: 9000, to: 9800, label: 'waiting' },
    ]);
    expect(seriesOf(run([{ kind: 'busy', at: 0 }]), 1000).spans).toEqual([{ from: 0, to: null, label: 'busy' }]);
  });

  it('keeps the name of a tool while another call of the same message still runs, and says waiting only when the last call returns', () => {
    const state = run([
      { kind: 'running', at: 0 },
      { kind: 'tool', at: 1000, name: 'Agent', id: 'a' },
      { kind: 'tool', at: 1000, name: 'Bash', id: 'b' },
      { kind: 'tool', at: 1200, name: null, id: 'b' },
      { kind: 'tool', at: 9000, name: null, id: 'a' },
    ]);
    expect(seriesOf(state, 10_000).spans).toEqual([
      { from: 0, to: 1000, label: 'waiting' },
      { from: 1000, to: 1200, label: 'Bash' },
      { from: 1200, to: 9000, label: 'Agent' },
      { from: 9000, to: null, label: 'waiting' },
    ]);
  });

  it('learns the characters per token from the exact count of the shown part, for the next message', () => {
    const state = run([{ kind: 'message', at: 0 }, { kind: 'thinking', at: 0, open: true }, { kind: 'thinking', at: 50, open: false }, { kind: 'chars', at: 100, chars: 600 }, { kind: 'tokens', at: 200, tokens: 1300, thinking: 1000 }]);
    expect(state.ratio).toBe(3);
    const next = nextPulse(nextPulse(state, { kind: 'message', at: 1300 }), { kind: 'chars', at: 1400, chars: 30 });
    expect(next.tokens[5]).toBeCloseTo(10);
  });

  it('draws the hidden thinking that the estimates did not give from the exact count on, and nothing when all output streamed', () => {
    const after = (events: PulseEvent[]): number => tokensOf(seriesOf(run(events), 20_000)) - tokensOf(seriesOf(run(events.slice(0, -1)), 20_000));
    expect(after([{ kind: 'message', at: 0 }, { kind: 'chars', at: 100, chars: 40 }, { kind: 'tokens', at: 200, tokens: 60 }])).toBeCloseTo(0);
    expect(after([{ kind: 'message', at: 0 }, { kind: 'thinking', at: 0, open: true }, { kind: 'thinking', at: 50, open: false }, { kind: 'chars', at: 100, chars: 40 }, { kind: 'tokens', at: 200, tokens: 60 }])).toBeCloseTo(50, 0);
    expect(after([{ kind: 'message', at: 0 }, { kind: 'thinking', at: 0, open: true }, { kind: 'estimate', at: 500, tokens: 300 }, { kind: 'thinking', at: 900, open: false }, { kind: 'tokens', at: 1000, tokens: 420, thinking: 400 }])).toBeCloseTo(100, 0);
    expect(after([{ kind: 'message', at: 0 }, { kind: 'thinking', at: 0, open: true }, { kind: 'estimate', at: 500, tokens: 600 }, { kind: 'thinking', at: 900, open: false }, { kind: 'tokens', at: 1000, tokens: 420, thinking: 400 }])).toBeCloseTo(0);
  });

  it('keeps 30 s of history and drops the older buckets and spans', () => {
    const state = run([{ kind: 'tool', at: 0, name: 'Bash' }, { kind: 'tool', at: 100, name: null }, { kind: 'chars', at: 0, chars: 40 }, { kind: 'end', at: 200 }, { kind: 'chars', at: historyMs + 5000, chars: 4 }]);
    expect(state.tokens).toHaveLength(historyMs / step);
    expect(sum(state.tokens)).toBeCloseTo(1);
    expect(state.spans).toEqual([]);
  });

  it('adds the lines of all Sessions, and counts the busy ones', () => {
    const one = run([{ kind: 'running', at: 0 }, { kind: 'message', at: 0 }, { kind: 'chars', at: 100, chars: 40 }]);
    const two = run([{ kind: 'reply', at: 600, tokens: 20, covers: 0 }, { kind: 'chars', at: 700, chars: 20 }], 500);
    const all = sumOf([one, two], 2000);
    expect(sum(all.rates)).toBeCloseTo(sum(seriesOf(one, 2000).rates) + sum(seriesOf(two, 2000).rates));
    expect(all.busy).toBe(1);
    expect(sumOf([], 1000).rates.every((rate) => rate === 0)).toBe(true);
  });

  it('stays flowing while the Session is busy, and for the history after its last event or the end of its last stretch', () => {
    const ended = run([{ kind: 'tool', at: 0, name: 'Bash' }, { kind: 'end', at: 2000 }]);
    expect(flowing(run([{ kind: 'tool', at: 0, name: 'Bash' }]), 120_000)).toBe(true);
    expect(flowing(ended, 2000 + historyMs)).toBe(true);
    expect(flowing(ended, 2001 + historyMs)).toBe(false);
    expect(flowing(run([{ kind: 'reply', at: 0, tokens: 100, covers: 10_000 }]), 10_000 + historyMs)).toBe(true);
  });

  it('reads the exact count of each reply line of a transcript once, as the increase of its message, with the time since the line before', () => {
    const file = { message: null, counted: 0, last: null };
    const line = (type: string, second: number, messageId?: string, tokens?: number) => ({ type, timestamp: new Date(second * 1000).toISOString(), ...(messageId === undefined ? {} : { messageId, usage: { output_tokens: tokens } }) });
    expect(replyOf(file, [line('user', 10)], 0)).toBeNull();
    expect(replyOf(file, [line('attachment', 14), line('assistant', 14, 'm1', 200), line('assistant', 15, 'm1', 200)], 0)).toEqual({ tokens: 200, covers: 5000 });
    expect(replyOf(file, [line('assistant', 16, 'm1', 250), line('user', 17), line('assistant', 20, 'm2', 0)], 0)).toEqual({ tokens: 50, covers: 5000 });
    expect(replyOf({ message: null, counted: 0, last: null }, [line('assistant', 1, 'm1', 300), line('assistant', 50, 'm2', 40)], 30_000)).toEqual({ tokens: 40, covers: 49_000 });
  });
});
