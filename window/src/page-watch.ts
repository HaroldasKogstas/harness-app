import os from 'node:os';
import { setTimeout as pause } from 'node:timers/promises';
import type { WindowFacts } from '@harness/protocol';
import type { Log } from '@harness/protocol/log';

export const frozenMs = 5000;
export const offerMs = 15_000;
export const againMs = 30_000;
export const hiddenMs = 30_000;
const tickMs = 1000;
const lateMs = 3000;
const measureMs = 1000;
const workShare = 0.2;
const busyPc = 95;
const graphicsEnds = 2;
const graphicsWindowMs = 10 * 60_000;

export type PageFault = { kind: 'silent' | 'still'; ms: number };

export function pageRule(): { answer(now: number, frame: boolean): void; tick(now: number, inView: boolean): PageFault | null; leave(): void } {
  let answered: number | null = null;
  let framed = 0;
  let ticked = 0;
  return {
    answer(now, frame) {
      if (frame || answered === null || now - answered > lateMs) framed = now;
      answered = now;
    },
    tick(now, inView) {
      const late = now - ticked > lateMs;
      ticked = now;
      if (answered === null) return null;
      if (late) answered = now;
      if (late || !inView) framed = now;
      if (now - answered >= frozenMs) return { kind: 'silent', ms: now - answered };
      return now - framed >= frozenMs ? { kind: 'still', ms: now - framed } : null;
    },
    leave() {
      answered = null;
    },
  };
}

export type PageWatchOptions = {
  ask(): void;
  skip(): boolean;
  inView(): boolean;
  shown(): boolean;
  front(): boolean;
  report(fault: PageFault, view: string): void;
  offer(signal: AbortSignal): Promise<boolean>;
  reload(): void;
  back(seconds: number): void;
};

export type PageWatch = { frozen(): boolean; answer(value: unknown): void; leave(): void; stop(): void };

export function watchPage(options: PageWatchOptions): PageWatch {
  const rule = pageRule();
  let view = '';
  let since: number | null = null;
  let reportAt = 0;
  let offerAt = 0;
  let asking: AbortController | null = null;
  const end = (): void => {
    since = null;
    asking?.abort();
    asking = null;
  };
  const leave = (): void => {
    rule.leave();
    end();
  };
  const back = (now: number): void => {
    if (since === null) return;
    options.back(Math.round((now - since) / 1000));
    end();
  };
  const tick = (): void => {
    const now = Date.now();
    if (options.skip()) leave();
    const fault = rule.tick(now, options.inView());
    options.ask();
    if (fault === null) return back(now);
    if (since === null) {
      since = now - fault.ms;
      reportAt = now;
      offerAt = since + offerMs;
    }
    if (now >= reportAt) {
      reportAt = now + againMs;
      options.report(fault, view);
    }
    if (fault.kind !== 'silent' || asking !== null || now < offerAt) return;
    const shown = options.shown();
    if (shown ? !options.front() : fault.ms < hiddenMs) return;
    offerAt = now + againMs;
    if (!shown) return options.reload();
    const asked = (asking = new AbortController());
    void options.offer(asked.signal).then((reload) => {
      if (asking !== asked) return;
      asking = null;
      offerAt = Date.now() + againMs;
      if (reload) options.reload();
    });
  };
  const timer = setInterval(tick, tickMs);
  return {
    frozen: () => since !== null,
    answer(value) {
      const { frame, view: next } = (value ?? {}) as { frame?: unknown; view?: unknown };
      const now = Date.now();
      rule.answer(now, frame === true);
      if (since !== null && rule.tick(now, options.inView()) === null) back(now);
      if (typeof next === 'string') view = next.slice(0, 2000);
    },
    leave,
    stop() {
      clearInterval(timer);
      end();
    },
  };
}

type Metric = { pid: number; type: string; name?: string; serviceName?: string; cpu: { percentCPUUsage: number; cumulativeCPUUsage?: number }; memory: { workingSetSize: number } };

const gb = (bytes: number | undefined): number | null => (bytes === undefined ? null : Math.round((bytes / 2 ** 30) * 10) / 10);

const within = <T>(work: Promise<T>): Promise<T | null> => Promise.race([work.catch(() => null), pause(measureMs, null)]);

export type FrozenPage = { window: string; pid: number; stack(): Promise<string | void>; frozen(): boolean };

export function createFaultReport(options: { metrics(): Metric[]; kill(pid: number): void; facts(): Promise<WindowFacts | null>; log: Log }): (page: FrozenPage, fault: PageFault, view: string) => Promise<void> {
  const graphicsOf = (list: Metric[]): number | undefined => list.find((item) => item.type === 'GPU')?.pid;
  let ends: number[] = [];
  let ended: number | undefined;
  return async (page, fault, view) => {
    const used = (list: Metric[]): number => list.find((item) => item.pid === page.pid)?.cpu.cumulativeCPUUsage ?? 0;
    const before = options.metrics();
    const [stack, facts] = await Promise.all([within(page.stack()), options.facts(), pause(measureMs)]);
    const list = options.metrics();
    const share = ((used(list) - used(before)) * 1000) / measureMs;
    const cause = fault.kind === 'still' ? 'no-frame' : share > workShare ? 'works' : 'waits';
    const sample = facts?.system ?? null;
    options.log('page-frozen', {
      window: page.window,
      cause,
      seconds: Math.round(fault.ms / 1000),
      stack: stack ?? null,
      view,
      processes: list.map((item) => ({ type: item.type, pid: item.pid, ...(item.pid === page.pid ? { page: true } : {}), ...(item.name === undefined ? {} : { name: item.name }), cpu: Math.round(item.cpu.percentCPUUsage * 10) / 10, mb: Math.round(item.memory.workingSetSize / 1024) })),
      pc: { cpu: sample?.cpu?.use ?? null, freeGb: gb(os.freemem()), totalGb: gb(os.totalmem()) },
      gpus: (sample?.gpus ?? []).map((gpu) => ({ name: gpu.name, use: gpu.use ?? null, usedGb: gb(gpu.dedicated), totalGb: gb(gpu.dedicatedTotal) })),
      sampleSeconds: sample === null ? null : Math.round((Date.now() - sample.t) / 1000),
    });
    const pid = graphicsOf(list);
    const now = Date.now();
    ends = ends.filter((at) => now - at < graphicsWindowMs);
    if (cause === 'waits' && (sample?.cpu?.use ?? 0) >= busyPc && fault.ms < againMs) return;
    if (cause === 'works' || !page.frozen() || pid === undefined || pid !== graphicsOf(before) || pid === ended || ends.length >= graphicsEnds) return;
    ends.push(now);
    ended = pid;
    options.log('graphics-ended', { window: page.window, pid });
    options.kill(pid);
  };
}
