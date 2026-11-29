import type { SystemHistory } from '@harness/protocol/system';

export type HistoryRequest = { keys: readonly string[]; range: number; points: number };

export type History = {
  add(time: number, values: Readonly<Record<string, number>>): void;
  buckets(request: HistoryRequest, now: number, interval: number): SystemHistory;
};

const lead = 2;

export function bucketsOf(request: HistoryRequest, now: number, interval: number): { start: number; step: number; count: number } {
  const room = Math.max(1, Math.floor(request.points));
  const step = Math.max(1, Math.ceil(request.range / room / interval)) * interval;
  const count = Math.max(1, Math.ceil(request.range / step)) + lead;
  return { start: (Math.floor(now / step) - count + 1) * step, step, count };
}

export function createHistory(capacity: number): History {
  const times = new Float64Array(capacity);
  const series = new Map<string, Float32Array>();
  let head = 0;
  let count = 0;
  return {
    add(time, values) {
      for (const key of Object.keys(values)) if (!series.has(key)) series.set(key, new Float32Array(capacity).fill(Number.NaN));
      for (const [key, list] of series) list[head] = values[key] ?? Number.NaN;
      times[head] = time;
      head = (head + 1) % capacity;
      count = Math.min(count + 1, capacity);
    },
    buckets(request, now, interval) {
      const { start, step, count: size } = bucketsOf(request, now, interval);
      const values: Record<string, Array<number | null>> = {};
      const counts: Record<string, number[]> = {};
      for (const key of request.keys) {
        const list = series.get(key);
        const sums = new Array<number>(size).fill(0);
        const tally = new Array<number>(size).fill(0);
        for (let back = 0; back < count && list !== undefined; back++) {
          const at = (head - 1 - back + capacity) % capacity;
          const time = times[at] ?? 0;
          if (time < start) break;
          const value = list[at] ?? Number.NaN;
          const index = Math.floor((time - start) / step);
          if (Number.isNaN(value) || index >= size) continue;
          sums[index] = (sums[index] ?? 0) + value;
          tally[index] = (tally[index] ?? 0) + 1;
        }
        values[key] = sums.map((sum, index) => ((tally[index] ?? 0) === 0 ? null : sum / (tally[index] ?? 1)));
        counts[key] = tally;
      }
      return { start, step, values, counts };
    },
  };
}
