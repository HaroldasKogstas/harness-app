import { clockGap } from '@harness/protocol/devices';

const own = Date;

let gap = 0;

let asked: number | null = null;

const now = (): number => own.now() + gap;

const ofPc = new Proxy(own, {
  construct: (target, given: unknown[]) => Reflect.construct(target, given.length === 0 ? [now()] : given) as Date,
  get: (target, key) => (key === 'now' ? now : (Reflect.get(target, key) as unknown)),
});

export function asksClock(anew = false): void {
  if (anew || asked === null) asked = performance.now();
}

export function hearsClock(pcNow: number | undefined): void {
  const from = asked;
  asked = null;
  if (pcNow === undefined || from === null) return;
  gap = clockGap(pcNow, own.now(), performance.now() - from, gap);
  globalThis.Date = gap === 0 ? own : ofPc;
}
