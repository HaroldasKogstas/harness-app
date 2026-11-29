export const crashLimit = 3;

export const crashWindowMs = 5 * 60_000;

export function crashLoop(): { crash(now: number): boolean; reset(): void } {
  let crashes: number[] = [];
  return {
    crash(now) {
      crashes = [...crashes.filter((at) => now - at < crashWindowMs), now];
      return crashes.length >= crashLimit;
    },
    reset() {
      crashes = [];
    },
  };
}
