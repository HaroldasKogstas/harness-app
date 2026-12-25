import { createClocks, type ClockGap, type SystemSample } from '@harness/extension-api';
import { createSteady } from './steady.ts';

export type Taken = { sample: SystemSample; clock: ClockGap; at: number };

const oldMs = 5000;

export function createIntake(): { take(pc: string, raw: SystemSample, at: number): Taken; last(pc: string): Taken | null } {
  const clocks = createClocks();
  const steadies = new Map<string, (sample: SystemSample) => SystemSample>();
  const taken = new Map<string, Taken>();
  return {
    take(pc, raw, at) {
      const last = taken.get(pc);
      const back = last === undefined ? oldMs : last.sample.t - raw.t;
      if (last !== undefined && (at < last.at || (back >= 0 && back < oldMs))) return last;
      const steady = steadies.get(pc) ?? createSteady();
      steadies.set(pc, steady);
      const next = { sample: steady(raw), clock: clocks(pc, raw.t, at), at };
      taken.set(pc, next);
      return next;
    },
    last: (pc) => taken.get(pc) ?? null,
  };
}
