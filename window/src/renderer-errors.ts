import type { Log } from '@harness/protocol/log';

export const errorsPerMinute = 50;
export const messageMost = 2000;

export type ConsoleMessage = { level: string; message: string; sourceId: string; lineNumber: number };

export function rendererErrors(log: Log, now: () => number = Date.now): (details: ConsoleMessage) => void {
  const times: number[] = [];
  return (details) => {
    if (details.level !== 'error') return;
    const at = now();
    while (times.length > 0 && (times[0] ?? 0) <= at - 60_000) times.shift();
    if (times.length >= errorsPerMinute) return;
    times.push(at);
    log('renderer-error', { message: details.message.slice(0, messageMost), place: `${details.sourceId}:${details.lineNumber}` });
  };
}
