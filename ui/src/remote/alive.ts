const quietMs = 5_000;

export const answerMs = 5_000;

const wakeMs = 2_500;

const sleepMs = 10_000;

const mostPatience = 8;

export type Alive = {
  opened(): void;
  heard(): void;
  answered(): void;
  asks(): void;
  wakes(): void;
  silence(): number;
  tick(): 'ask' | 'lost' | null;
};

export function createAlive(now: () => number = Date.now): Alive {
  let last = now();
  let ticked = now();
  let asked: { at: number; until: number } | null = null;
  let patience = 1;
  let trip = 0;
  const ask = (limit: number): void => {
    const at = now();
    const until = at + limit * patience;
    asked = asked === null ? { at, until } : { at: asked.at, until: Math.min(asked.until, until) };
  };
  return {
    opened() {
      last = ticked = now();
      asked = null;
    },
    heard() {
      last = now();
    },
    answered() {
      if (asked !== null) trip = now() - asked.at;
      if (asked !== null && trip < answerMs) patience = 1;
      asked = null;
    },
    asks: () => ask(answerMs),
    wakes() {
      asked = null;
      ask(wakeMs);
    },
    silence: () => (asked === null || last > asked.at ? 0 : Math.max(0, now() - asked.at - trip)),
    tick() {
      const at = now();
      const back = at < ticked;
      const slept = back || at - ticked > sleepMs;
      ticked = at;
      if (back) last = at;
      if (slept) {
        asked = null;
        ask(wakeMs);
        return 'ask';
      }
      if (asked !== null && last > asked.at) asked = { at: asked.at, until: Math.max(asked.until, last + answerMs * patience) };
      if (asked !== null && at >= asked.until) {
        asked = null;
        patience = Math.min(patience * 2, mostPatience);
        return 'lost';
      }
      if (asked !== null || at - last < quietMs) return null;
      ask(answerMs);
      return 'ask';
    },
  };
}
