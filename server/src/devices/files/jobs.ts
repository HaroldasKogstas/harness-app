import { randomBytes } from 'node:crypto';
import type { Readable } from 'node:stream';
import { phoneFaultText, phoneJobAnswers, PhoneJobFault, type PhoneFault, type PhoneJob, type PhoneJobAnswer, type PhoneJobRequest, type PhoneOp } from '@harness/protocol/phone-files';

export class PhoneError extends Error {
  readonly fault: PhoneFault;
  readonly lost: boolean;
  constructor(fault: PhoneFault, text?: string, lost = false) {
    super(text ?? (fault === 'failed' ? 'The phone gave an error.' : phoneFaultText[fault]));
    this.fault = fault;
    this.lost = lost;
  }
}

export const stoppedText = 'Stopped.';

export type Receive = (body: Readable, size: number, progress: (bytes: number) => void) => Promise<void>;

export type Give = () => Promise<{ size: number; body: Readable }>;

export type JobOptions = { signal?: AbortSignal; receive?: Receive; give?: Give; progress?: (bytes: number) => void };

export type JobLimits = { waitMs: number; quickMs: number; deleteMs: number; idleMs: number; cutMs: number; open: number; quick: number; streams: number };

export const jobLimits: JobLimits = { waitMs: 25_000, quickMs: 45_000, deleteMs: 5 * 60_000, idleMs: 60_000, cutMs: 3_000, open: 100, quick: 4, streams: 2 };

export const cutText = 'The phone stopped in the middle of the file.';

export type OpenJob = {
  id: string;
  device: string;
  request: PhoneJobRequest;
  options: JobOptions;
  state: 'waiting' | 'taken' | 'streaming';
  end: ((error: Error) => void) | null;
  touch(): void;
  cut(): void;
  settle(answer: unknown): void;
  fail(error: Error): void;
};

export type Claim = { ok: true; job: OpenJob } | { ok: false; status: 403 | 404 | 409; error: string };

export type PhoneJobs = {
  run<Op extends PhoneOp>(device: string, request: Extract<PhoneJobRequest, { op: Op }>, options?: JobOptions): Promise<PhoneJobAnswer<Op>>;
  waiting(device: string): boolean;
  next(device: string): PhoneJob[];
  find(device: string, id: string): Claim;
  stream(device: string, id: string, op: 'read' | 'write'): Claim;
  finish(job: OpenJob, answer: unknown): boolean;
  onWaiting(listener: (device: string) => void): () => void;
  endAll(device?: string): void;
};

const isStream = (op: PhoneOp): boolean => op === 'read' || op === 'write';

export function createPhoneJobs(given: Partial<JobLimits> = {}): PhoneJobs {
  const limits = { ...jobLimits, ...given };
  const jobs = new Map<string, OpenJob>();
  const listeners = new Set<(device: string) => void>();
  const of = (device: string): OpenJob[] => [...jobs.values()].filter((job) => job.device === device);
  const ready = (device: string): OpenJob[] => {
    const own = of(device);
    const active = (stream: boolean): number => own.filter((job) => job.state !== 'waiting' && isStream(job.request.op) === stream).length;
    let quick = limits.quick - active(false);
    let streams = limits.streams - active(true);
    return own.filter((job) => job.state === 'waiting' && (isStream(job.request.op) ? streams-- > 0 : quick-- > 0));
  };
  const find = (device: string, id: string): Claim => {
    const job = jobs.get(id);
    if (job === undefined || job.state === 'waiting') return { ok: false, status: 404, error: 'This job is unknown, done, or stopped.' };
    if (job.device !== device) return { ok: false, status: 403, error: 'This job is for another Device.' };
    return { ok: true, job };
  };
  return {
    run<Op extends PhoneOp>(device: string, request: Extract<PhoneJobRequest, { op: Op }>, options: JobOptions = {}) {
      return new Promise<PhoneJobAnswer<Op>>((resolve, reject) => {
        if (options.signal?.aborted === true) return reject(new Error(stoppedText));
        if (of(device).length >= limits.open) return reject(new PhoneError('failed', 'Too many file jobs wait for this phone. Try again in a moment.'));
        const id = randomBytes(16).toString('hex');
        let timer: NodeJS.Timeout | null = null;
        const over = (): boolean => {
          const before = ready(device);
          if (!jobs.delete(id)) return false;
          for (const freed of ready(device)) if (!before.includes(freed)) freed.touch();
          if (timer !== null) clearTimeout(timer);
          options.signal?.removeEventListener('abort', stop);
          return true;
        };
        const job: OpenJob = {
          id,
          device,
          request,
          options,
          state: 'waiting',
          end: null,
          touch() {
            if (timer !== null) clearTimeout(timer);
            if (!jobs.has(id)) return;
            timer = setTimeout(late, job.state === 'waiting' ? limits.waitMs : isStream(request.op) ? limits.idleMs : request.op === 'delete' ? limits.deleteMs : limits.quickMs);
          },
          cut() {
            job.end = null;
            if (timer !== null) clearTimeout(timer);
            if (jobs.has(id)) timer = setTimeout(() => end(new PhoneError('failed', cutText, true)), limits.cutMs);
          },
          settle(answer) {
            if (over()) resolve(answer as PhoneJobAnswer<Op>);
          },
          fail(error) {
            if (!over()) return;
            job.end?.(error);
            reject(error);
          },
        };
        const call = (): void => {
          for (const listener of [...listeners]) listener(device);
        };
        const end = (error: Error): void => {
          job.fail(error);
          if (ready(device).length > 0) call();
        };
        const late = (): void => {
          if (job.state === 'waiting' && !ready(device).includes(job)) return job.touch();
          end(new PhoneError('silent', undefined, job.state !== 'waiting'));
        };
        const stop = (): void => end(new Error(stoppedText));
        jobs.set(id, job);
        options.signal?.addEventListener('abort', stop, { once: true });
        job.touch();
        if (ready(device).includes(job)) call();
      });
    },
    waiting: (device) => ready(device).length > 0,
    next(device) {
      return ready(device).map((job) => {
        job.state = 'taken';
        job.touch();
        return { ...job.request, id: job.id };
      });
    },
    find,
    stream(device, id, op) {
      const found = find(device, id);
      if (!found.ok) return found;
      if (found.job.request.op !== op || found.job.state !== 'taken') return { ok: false, status: 409, error: 'This job takes no content now.' };
      found.job.state = 'streaming';
      found.job.touch();
      return found;
    },
    finish(job, answer) {
      const fault = PhoneJobFault.safeParse(answer);
      if (fault.success) {
        const { code, error } = fault.data;
        job.fail(code === 'off' ? new PhoneError('off') : code === 'permission' ? new PhoneError('no-permission') : new PhoneError('failed', error));
        return true;
      }
      const parsed = phoneJobAnswers[job.request.op].safeParse(answer);
      if (!parsed.success || job.request.op === 'read') {
        job.fail(new PhoneError('failed', 'The phone gave an answer that this PC cannot read.'));
        return false;
      }
      job.settle(parsed.data);
      return true;
    },
    onWaiting(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    endAll(device) {
      for (const job of [...jobs.values()]) if (device === undefined || job.device === device) job.fail(device === undefined ? new Error('The Harness stops.') : new PhoneError('failed', 'This phone is not paired now.'));
    },
  };
}
