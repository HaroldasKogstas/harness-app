import fs from 'node:fs';
import path from 'node:path';

export type Log = (event: string, data?: Record<string, unknown>) => void;

export function createLog(logsDir: string, part: string): Log {
  fs.mkdirSync(logsDir, { recursive: true });
  return (event, data = {}) => {
    const t = new Date().toISOString();
    try {
      fs.appendFileSync(path.join(logsDir, `${part}-${t.slice(0, 10)}.log`), `${JSON.stringify({ t, event, ...data })}\n`);
    } catch {}
  };
}

const stackOf = (error: unknown): string => (error instanceof Error ? (error.stack ?? error.message) : String(error));

export function keepRunning(log: Log): void {
  process.on('uncaughtException', (error) => log('uncaught-exception', { error: stackOf(error) }));
  process.on('unhandledRejection', (reason) => log('unhandled-rejection', { error: stackOf(reason) }));
}
