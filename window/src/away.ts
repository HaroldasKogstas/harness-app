type IdleState = 'active' | 'idle' | 'locked' | 'unknown';

type Monitor = {
  getSystemIdleState(seconds: number): IdleState;
  on(event: 'lock-screen' | 'unlock-screen', handler: () => void): unknown;
  off(event: 'lock-screen' | 'unlock-screen', handler: () => void): unknown;
};

export const awaySeconds = 5 * 60;

const checkMs = 10_000;

export const isAway = (state: IdleState): boolean => state === 'idle' || state === 'locked';

export function watchAway(monitor: Monitor, onChange: (away: boolean) => void, env: NodeJS.ProcessEnv = process.env): { away(): boolean; stop(): void } {
  if (env.HARNESS_TEST_NO_AWAY === '1') return { away: () => false, stop: () => {} };
  let locked = false;
  let away = false;
  const check = (): void => {
    const next = locked || isAway(monitor.getSystemIdleState(awaySeconds));
    if (next === away) return;
    away = next;
    onChange(away);
  };
  const lock = (): void => {
    locked = true;
    check();
  };
  const unlock = (): void => {
    locked = false;
    check();
  };
  monitor.on('lock-screen', lock);
  monitor.on('unlock-screen', unlock);
  const timer = setInterval(check, checkMs);
  check();
  return {
    away: () => away,
    stop() {
      clearInterval(timer);
      monitor.off('lock-screen', lock);
      monitor.off('unlock-screen', unlock);
    },
  };
}
