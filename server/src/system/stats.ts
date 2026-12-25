import { spawn, type ChildProcess } from 'node:child_process';
import type { SystemStats } from '@harness/extension-api';
import { createLineSplitter } from '@harness/protocol/lines';
import { parseSample, seriesOf, type SystemSample } from '@harness/protocol/system';
import { callEach } from '../listeners.ts';
import type { Command } from '../registry/processes.ts';
import { createHistory } from './history.ts';

export const sampleMs = 1000;
export const historyMs = 60 * 60_000;
export const idleMs = 10_000;
export const restartPauses = [1000, 5000, 15_000, 60_000];
export const restartLimit = 5;
export const restartWindowMs = 10 * 60_000;

export type SystemStatsOptions = { helper: Command | null; spawn?: typeof spawn; now?: () => number };

export function createSystemStats(options: SystemStatsOptions): SystemStats & { close(): void } {
  const start = options.spawn ?? spawn;
  const now = options.now ?? Date.now;
  const listeners = new Set<() => void>();
  const history = createHistory(Math.ceil(historyMs / sampleMs) + 10);
  let child: ChildProcess | null = null;
  let sample: SystemSample | null = null;
  let error: string | null = null;
  let ends: number[] = [];
  let gaveUp = false;
  let restart: NodeJS.Timeout | undefined;
  let idle: NodeJS.Timeout | undefined;

  const notify = (): void => callEach(listeners, []);

  function run(): void {
    restart = undefined;
    if (child !== null || gaveUp || listeners.size === 0) return;
    if (options.helper === null) {
      error = 'This version cannot read the numbers of the PC.';
      notify();
      return;
    }
    let stderr = '';
    let done = false;
    let warm = false;
    let own: ChildProcess;
    try {
      own = start(options.helper.command, [...options.helper.args, '--interval', String(sampleMs)], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    } catch (failure) {
      gaveUp = true;
      error = `Windows did not start the program that reads these numbers: ${failure instanceof Error ? failure.message : String(failure)}`;
      notify();
      return;
    }
    child = own;
    own.stdin?.on('error', () => {});
    own.stderr?.setEncoding('utf8').on('data', (text: string) => (stderr = (stderr + text).slice(-2000)));
    own.stdout?.on(
      'data',
      createLineSplitter((line) => {
        const next = parseSample(line);
        if (next === null) return;
        const first = !warm;
        warm = true;
        if (first && next.cpu !== undefined && next.cpu.use === undefined) return;
        sample = next;
        error = null;
        history.add(next.t, seriesOf(next));
        notify();
      }),
    );
    const ended = (reason: string): void => {
      if (done) return;
      done = true;
      if (child !== own) return;
      child = null;
      if (listeners.size === 0) return;
      const at = now();
      ends = [...ends.filter((time) => time > at - restartWindowMs), at];
      if (ends.length >= restartLimit) {
        gaveUp = true;
        error = `The program that reads these numbers stopped ${ends.length} times in 10 minutes. Last: ${reason}${stderr.trim() === '' ? '' : ` ${stderr.trim()}`}`;
        notify();
        return;
      }
      restart = setTimeout(run, restartPauses[Math.min(ends.length, restartPauses.length) - 1] ?? 1000);
      restart.unref();
    };
    own.once('error', (failure) => ended(failure.message));
    own.once('exit', (code) => ended(`it ended with code ${code}.`));
  }

  function stop(): void {
    idle = undefined;
    clearTimeout(restart);
    restart = undefined;
    const own = child;
    child = null;
    if (own === null) return;
    own.stdin?.end();
    setTimeout(() => {
      if (own.exitCode === null) own.kill();
    }, 3000).unref();
  }

  return {
    state: () => ({ sample, error }),
    history: async (request) => history.buckets(request, now(), sample?.interval ?? sampleMs),
    subscribe(listener) {
      listeners.add(listener);
      clearTimeout(idle);
      idle = undefined;
      if (listeners.size === 1 && child === null && restart === undefined) {
        gaveUp = false;
        ends = [];
        run();
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && idle === undefined) {
          idle = setTimeout(stop, idleMs);
          idle.unref();
        }
      };
    },
    close: stop,
  };
}
