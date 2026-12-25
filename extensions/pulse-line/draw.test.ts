import { describe, expect, it, vi } from 'vitest';
import { drawChart, drawPulse, frontOf, lagMs, markRows, nearPx, onClock, orderOf, padSamples, peerLateMs, rateAt, sampleTimes, stretchesOf, timeOf, valueAt } from './draw.ts';
import { nextPulse, seriesOf, startPulse, type PulseEvent } from './pulse.ts';
import type { PulseView } from './shared.ts';
import { createClocks } from '@harness/extension-api';

const steady = (until: number) => {
  const events: PulseEvent[] = [{ kind: 'message', at: 0 }];
  for (let at = 0; at < until; at += 50) events.push({ kind: 'chars', at, chars: 8 });
  return seriesOf(events.reduce(nextPulse, startPulse(0)), until);
};

describe('the rule for the overlap of the lines of the Pulse rail part', () => {
  const apart = (count: number) => Array.from({ length: count }, () => 0);
  const lineOf = (heights: Record<number, number>, count: number) => Array.from({ length: count }, (_, index) => heights[index] ?? 100);
  const session = apart(20);
  const all = lineOf({ 8: 1, 9: 2, 10: 4 }, 20);

  it('shows each whole line with its glow where the lines do not meet', () => {
    const far = lineOf({}, 20);
    for (const front of [null, 0, 1]) expect(stretchesOf([session, far], front)).toEqual([[{ from: 0, to: 19, glow: true }], [{ from: 0, to: 19, glow: true }]]);
  });

  it('gives the whole first line with its glow, and the other line with no glow where they meet, with a margin on each side', () => {
    const from = 8 - padSamples;
    const to = 10 + padSamples;
    const under = [
      { from: 0, to: from, glow: true },
      { from, to: to + 1, glow: false },
      { from: to + 1, to: 19, glow: true },
    ];
    expect(stretchesOf([session, all], 0)).toEqual([[{ from: 0, to: 19, glow: true }], under]);
    expect(stretchesOf([session, all], 1)).toEqual([under, [{ from: 0, to: 19, glow: true }]]);
  });

  it('with both shown, draws both lines where they meet, with no glow there, and leaves no gap', () => {
    const from = 8 - padSamples;
    const to = 10 + padSamples;
    const stretches = [
      { from: 0, to: from, glow: true },
      { from, to: to + 1, glow: false },
      { from: to + 1, to: 19, glow: true },
    ];
    expect(stretchesOf([session, all], null)).toEqual([stretches, stretches]);
  });

  it('leaves no hole in a line that drops to the other line, stays there, and rises again', () => {
    const drop = lineOf({ 6: 0, 7: 0, 8: 0, 9: 0, 10: 0, 11: 0, 12: 0, 13: 0 }, 20);
    for (const front of [null, 0, 1]) {
      for (const stretches of stretchesOf([session, drop], front)) {
        expect(stretches[0]?.from).toBe(0);
        expect(stretches.at(-1)?.to).toBe(19);
        stretches.slice(1).forEach((stretch, index) => expect(stretch.from).toBeLessThanOrEqual(stretches[index]?.to ?? -1));
      }
    }
  });

  it('counts a distance of more than the near limit as apart', () => {
    const near = lineOf({ 5: nearPx }, 12);
    const beyond = lineOf({ 5: nearPx + 0.5 }, 12);
    expect(stretchesOf([apart(12), near], 0)[1]).toHaveLength(3);
    expect(stretchesOf([apart(12), beyond], 0)[1]).toEqual([{ from: 0, to: 11, glow: true }]);
  });

  it('draws the second line with no glow when the lines lie on top of each other, as when both are idle', () => {
    expect(stretchesOf([apart(10), apart(10)], 0)).toEqual([[{ from: 0, to: 9, glow: true }], [{ from: 0, to: 9, glow: false }]]);
  });

  it('with a line for each PC, compares each line with each other line, and draws the Session or the PCs on top, this PC above the other PCs', () => {
    const whole = [{ from: 0, to: 19, glow: true }];
    const tower = Array.from({ length: 20 }, (_, index) => (index < 8 ? 100 : 60));
    const parting = [
      { from: 0, to: 8 + padSamples, glow: false },
      { from: 8 + padSamples, to: 19, glow: true },
    ];
    expect(stretchesOf([session, lineOf({}, 20), tower], 0)).toEqual([whole, parting, parting]);
    expect(stretchesOf([session], null)).toEqual([whole]);
    expect(orderOf(4, frontOf('session', true))).toEqual([3, 2, 1, 0]);
    expect(orderOf(4, frontOf('all', true))).toEqual([0, 3, 2, 1]);
    expect(orderOf(4, frontOf('both', true))).toEqual([3, 2, 1, 0]);
    expect(orderOf(3, frontOf('all', false))).toEqual([2, 1, 0]);
  });
});

describe('the Pulse of another PC, whose clock differs and whose updates come one time a second', () => {
  it('is drawn on the time of this window, and never runs out of samples between two updates', () => {
    const theirs = -3_600_000;
    const events: PulseEvent[] = [{ kind: 'message', at: theirs }];
    for (let at = 0; at < 20_000; at += 50) events.push({ kind: 'chars', at: theirs + at, chars: at < 10_000 ? 8 : 40 });
    const state = events.reduce(nextPulse, startPulse(theirs));
    const clocks = createClocks();
    for (let sent = 11_100; sent < 18_000; sent += 1010) {
      const series = seriesOf(state, theirs + sent);
      const { gap, late } = clocks('laptop', series.end, sent + 30);
      const line = { ...onClock(series, { gap, late: late + peerLateMs }), color: '--acc' };
      if (sent < 13_000) continue;
      const next = timeOf([line], sent + 1040);
      expect(next).toBe(sent + 1040 - lagMs - peerLateMs - late);
      expect(next).toBeLessThan(line.series?.end ?? 0);
      expect(valueAt(line.series, 9500).rate).toBe(40);
      expect(valueAt(line.series, 11_500).rate).toBe(200);
    }
  });
});

describe('the shape of a peak while it moves to the left', () => {
  it('keeps the same height in each frame of the Pulse rail part and of the Module', () => {
    const events: PulseEvent[] = [{ kind: 'message', at: 0 }, { kind: 'chars', at: 10_100, chars: 400 }, { kind: 'chars', at: 10_350, chars: 400 }];
    const series = seriesOf(events.reduce(nextPulse, startPulse(0)), 20_000);
    for (const perPx of [100, 75, 30]) {
      const heights = Array.from({ length: 24 }, (_, frame) => {
        const time = 15_000 + frame * 37;
        return Math.max(...sampleTimes(time - 30_000, time, perPx).map((at) => rateAt(series, at)));
      });
      expect(new Set(heights).size).toBe(1);
    }
  });
});

type Call = { name: string; args: number[] };

function fakeCanvas(width: number, height: number): { canvas: HTMLCanvasElement; calls: Call[] } {
  const calls: Call[] = [];
  const context = new Proxy({} as Record<string | symbol, unknown>, {
    get: (target, name) =>
      name in target
        ? target[name]
        : (...args: number[]) => {
            calls.push({ name: String(name), args });
            return { width: 10, addColorStop: () => undefined };
          },
    set: (target, name, value) => Reflect.set(target, name, value),
  });
  return { canvas: { clientWidth: width, clientHeight: height, width: 0, height: 0, getContext: () => context } as unknown as HTMLCanvasElement, calls };
}

function drawn<T>(draw: () => T): T {
  vi.stubGlobal('window', { devicePixelRatio: 1 });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));
  try {
    return draw();
  } finally {
    vi.unstubAllGlobals();
  }
}

describe('the Pulse line of a Session that runs a tool call and writes nothing', () => {
  it('stays flat at 0 and does not move, as the line of all Sessions', () => {
    const { canvas, calls } = fakeCanvas(300, 30);
    const events: PulseEvent[] = [{ kind: 'tool', at: 1000, name: 'Bash' }];
    const series = seriesOf(events.reduce(nextPulse, startPulse(0)), 20_000);
    const moving = drawn(() => drawPulse(canvas, [{ series, color: '--acc', late: 0 }], 19_500));
    expect(series.spans).toEqual([{ from: 1000, to: null, label: 'Bash' }]);
    expect(moving).toBe(false);
    expect(new Set(calls.filter((call) => call.name === 'lineTo' || call.name === 'moveTo').map((call) => call.args[1]))).toEqual(new Set([28]));
  });
});

describe('the dot at the right end of the Pulse line', () => {
  const burst = (rise: boolean): PulseView => {
    const events: PulseEvent[] = [{ kind: 'message', at: 0 }];
    for (let at = 0; at < 20_000; at += 50) if (rise === at >= 19_000) events.push({ kind: 'chars', at, chars: 40 });
    return seriesOf(events.reduce(nextPulse, startPulse(0)), 20_000);
  };

  it('is the newest point of the line in each frame of a steep rise and a steep fall, so the line follows the dot', () => {
    for (const rise of [true, false]) {
      const series = burst(rise);
      for (const time of [19_100, 19_350, 19_600, 19_850]) {
        for (const chart of [false, true]) {
          const { canvas, calls } = fakeCanvas(300, chart ? 200 : 30);
          const lines = [{ series, color: '--acc', late: 0 }];
          drawn(() => (chart ? drawChart(canvas, lines, null, time) : drawPulse(canvas, lines, time)));
          const dot = calls.findIndex((call) => call.name === 'arc');
          const end = calls.slice(0, dot).findLast((call) => call.name === 'lineTo');
          expect(end?.args[0]).toBeCloseTo(calls[dot]?.args[0] ?? Number.NaN, 6);
          expect(end?.args[1]).toBeCloseTo(calls[dot]?.args[1] ?? Number.NaN, 6);
        }
      }
    }
  });
});

describe('the scale of a Pulse Module', () => {
  it('has a round top, as the Pulse rail part, so its label changes in calm steps', () => {
    const events: PulseEvent[] = [{ kind: 'message', at: 0 }];
    for (let at = 0; at < 20_000; at += 50) events.push({ kind: 'chars', at, chars: 74 });
    const series = seriesOf(events.reduce(nextPulse, startPulse(0)), 20_000);
    const { canvas, calls } = fakeCanvas(300, 30);
    drawn(() => drawPulse(canvas, [{ series, color: '--acc', late: 0 }], 19_500));
    expect(calls.filter((call) => call.name === 'fillText').map((call) => call.args[0])).toEqual(['400 tok/s']);
  });
});

describe('the rows of the counts of the Pulse marks', () => {
  it('places each count from the oldest mark, so a new mark never moves an older count, and a count never covers an older tick', () => {
    const marks = [
      { x: 100, wide: 30 },
      { x: 110, wide: 30 },
      { x: 112, wide: 30 },
      { x: 113, wide: 30 },
      { x: 140, wide: 30 },
      { x: 200, wide: 30 },
    ];
    const rows = markRows(marks);
    expect(rows).toEqual([0, 1, 2, -1, -1, 0]);
    expect(markRows([...marks, { x: 205, wide: 30 }]).slice(0, marks.length)).toEqual(rows);
  });
});

describe('the left end of the Pulse line', () => {
  it('keeps the height at the left end of a full history, so the line does not drop to 0', () => {
    const series = steady(40_000);
    expect(rateAt(series, series.end - 30_500)).toBe(40);
    expect(rateAt(series, series.end - 31_000)).toBe(40);
  });

  it('starts from 0 before the first step of a Session that is younger than the history', () => {
    const series = steady(5000);
    expect(rateAt(series, series.end - 10_000)).toBe(0);
  });
});
