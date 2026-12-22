const askedMs = 120_000;

export type SessionEnd = { asked(): void; cancelled(): void; active(): boolean; settled(): Promise<void> };

export function createSessionEnd(options: { graceMs?: number; limitMs?: number; now?: () => number } = {}): SessionEnd {
  const now = options.now ?? Date.now;
  const waiting = new Set<() => void>();
  let at = -Infinity;
  const active = (): boolean => now() - at < askedMs;
  return {
    asked() {
      at = now();
    },
    cancelled() {
      at = -Infinity;
      for (const done of [...waiting]) done();
    },
    active,
    async settled() {
      await new Promise((resolve) => setTimeout(resolve, options.graceMs ?? 500));
      if (!active()) return;
      await new Promise<void>((resolve) => {
        const done = (): void => {
          clearTimeout(timer);
          waiting.delete(done);
          resolve();
        };
        const timer = setTimeout(done, options.limitMs ?? 15_000);
        waiting.add(done);
      });
    },
  };
}

export function holdSessionEnd(running: number, window: { isVisible(): boolean; showInactive(): void }, event: { preventDefault(): void }): void {
  if (running === 0) return;
  if (!window.isVisible()) window.showInactive();
  event.preventDefault();
}
