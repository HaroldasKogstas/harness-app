import type { ChildProcess } from 'node:child_process';
import { createJobs } from '@harness/protocol/jobs';
import { killChild } from '@harness/protocol/kill-tree';

export type ProcessTree = { end(): void; release(): void };

const jobs = createJobs(() => {});

export function holdTree(child: ChildProcess): ProcessTree {
  jobs.add(child, undefined, true);
  return {
    end() {
      jobs.stop(child);
      killChild(child);
    },
    release() {
      jobs.release(child);
    },
  };
}
