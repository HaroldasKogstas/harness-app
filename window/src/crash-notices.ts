import type { PipeMessage } from '@harness/protocol/pipe';

export function createCrashNotices(send: (message: PipeMessage) => void): { hostGone(): void; hostBack(): void; uiGone(reason: string): void } {
  let hostGone = false;
  return {
    hostGone() {
      hostGone = true;
    },
    hostBack() {
      if (!hostGone) return;
      hostGone = false;
      send({ __host: 'part-crashed', part: 'Session host', detail: 'The Session host ended, and the window shell started a new one.' });
    },
    uiGone(reason) {
      send({ __host: 'part-crashed', part: 'UI page', detail: `The UI page ended (${reason}), and the window shell reloaded it.` });
    },
  };
}
