import { z } from 'zod';
import { plainName, senderName, type AgentSender } from '@harness/protocol/agent-message';
import { PeerSessionId } from '@harness/protocol/devices';
import type { AdminMode } from './admin.ts';
import type { HelperAnswer } from './admin-link.ts';
import { runText } from './admin-text.ts';
import { runLimits, type AwayRun } from './admin-tools.ts';

export const awayTimes = { wait: 5_000, again: 3_000, spare: 60_000, kept: 10 * 60_000 };

export const awayInputs = {
  run_as_admin: z.object({
    sessionId: PeerSessionId,
    id: z.uuid(),
    command: z.string().min(1).max(runLimits.command),
    shell: z.enum(['powershell', 'cmd']),
    cwd: z.string().min(1).max(1_000).optional(),
    seconds: z.number().int().min(1).max(runLimits.most),
    reason: z.string().min(1).max(2_000),
  }),
  admin_result: z.object({ id: z.uuid() }),
  admin_stop: z.object({ id: z.uuid() }),
};

export const AwayFact = z.object({ state: z.enum(['runs', 'done', 'unknown']), text: z.string().default(''), error: z.boolean().default(true) });

export type AwayFact = z.infer<typeof AwayFact>;

export type AwayJobs = {
  start(id: string, input: AwayRun & { cwd: string }, caller: AgentSender): Promise<AwayFact>;
  result(id: string, device: string): Promise<AwayFact>;
  stop(id: string, device: string): void;
};

type Job = { device: string; stop(): void; done: Promise<void>; fact: AwayFact };

export const pause = (ms: number): Promise<void> => new Promise((resolve) => void setTimeout(resolve, ms).unref());

const factOf = (answer: HelperAnswer | string, seconds: number): AwayFact => ({ state: 'done', text: typeof answer === 'string' ? answer : runText(answer, seconds), error: typeof answer === 'string' || typeof answer.error === 'string' });

export function createAwayJobs(run: AdminMode['run'], leftAway: AdminMode['leftAway'] = async () => null): AwayJobs {
  const jobs = new Map<string, Job>();

  function add(id: string, device: string, stop: () => void, seconds: number, answer: Promise<HelperAnswer | string>): void {
    const job: Job = { device, stop, done: Promise.resolve(), fact: { state: 'runs', text: '', error: false } };
    jobs.set(id, job);
    job.done = answer
      .catch((error: unknown) => String(error))
      .then((given) => {
        job.fact = factOf(given, seconds);
        setTimeout(() => jobs.delete(id), awayTimes.kept).unref();
      });
  }

  async function result(id: string, device: string): Promise<AwayFact> {
    const left = jobs.has(id) ? null : await leftAway(id);
    if (left !== null && !jobs.has(id)) add(id, left.device, left.stop, left.seconds, left.result);
    const job = jobs.get(id);
    if (job === undefined || job.device !== device) return { state: 'unknown', text: '', error: true };
    await Promise.race([job.done, pause(awayTimes.wait)]);
    return job.fact;
  }

  return {
    result,
    start(id, { sessionId, ...input }, caller) {
      if (!jobs.has(id)) {
        const stop = new AbortController();
        const reason = `${input.reason}\nAsked by the agent of the Session "${senderName(caller)}" (${caller.sessionId}) on ${plainName(caller.deviceName)}`;
        add(id, caller.device, () => stop.abort(), input.seconds, run(sessionId, { ...input, reason, away: { id, device: caller.device } }, stop.signal));
      }
      return result(id, caller.device);
    },
    stop(id, device) {
      const job = jobs.get(id);
      if (job?.device === device) job.stop();
    },
  };
}
