import path from 'node:path';
import type { GitOperationView, GitRead, GitReadResult, Repos } from '@harness/extension-api';
import { oneRunAtATime } from './one-run.ts';
import { blobUrl } from './blob.ts';
import { createPace } from './pace.ts';
import { watchRepo } from './repo-watch.ts';
import { limitsMs, outputLimits, readArgs, readLane, type Lane, type RunResult } from './runner.ts';

const bytesMost = 512 * 1024 * 1024;

const plain = (result: RunResult): GitReadResult => (result.ok ? { ok: true, stdout: result.stdout, cut: result.cut } : result);

export function createRepos(lane: Lane = readLane): Repos {
  const shared = oneRunAtATime<GitReadResult>();
  const start = (request: GitRead, onText?: (text: string) => void) =>
    lane.run({
      folder: request.folder,
      args: readArgs(request.kind, request.args),
      limitMs: limitsMs[request.kind],
      cutAt: request.cutAt ?? outputLimits[request.kind],
      ...(request.input === undefined ? {} : { input: request.input }),
      ...(request.wait === undefined ? {} : { wait: request.wait }),
      ...(onText === undefined ? {} : { onText }),
    });
  const readBytes: Repos['readBytes'] = async (request) => {
    const result = await lane.run({
      folder: request.folder,
      args: readArgs(request.kind, request.args),
      limitMs: limitsMs[request.kind],
      failAt: request.cutAt ?? bytesMost,
      bytes: true,
      ...(request.input === undefined ? {} : { input: request.input }),
      ...(request.wait === undefined ? {} : { wait: request.wait }),
    }).done;
    return result.ok ? { ok: true, bytes: result.bytes ?? Buffer.alloc(0) } : result;
  };
  const read = async (request: GitRead): Promise<GitReadResult> => plain(await start(request).done);
  return {
    read: (request) => (request.key === undefined ? read(request) : shared(`${path.resolve(request.folder).toLowerCase()}|${request.key}`, () => read(request))),
    readBytes,
    stream(request, onText) {
      const running = start(request, onText);
      return { done: running.done.then((result) => plain(result.ok ? { ...result, stdout: '' } : result)), cancel: running.cancel };
    },
    watch(folder, refresh) {
      const pace = createPace(refresh);
      const stopWatch = watchRepo(folder, (flags) => pace.event(flags));
      return {
        stop() {
          stopWatch();
          pace.stop();
        },
        now: pace.now,
        show: pace.show,
      };
    },
    run: async (start): Promise<GitOperationView> => ({
      id: `${Date.now()}`,
      folder: start.folder,
      kind: start.kind,
      title: start.title,
      command: start.steps.map((step) => ['git', ...step.args].join(' ')).join(' && '),
      state: 'failed',
      waitsFor: null,
      failure: 'other',
      startedAt: Date.now(),
      endedAt: Date.now(),
      code: null,
      progress: null,
      output: 'Git operations come with slice 2 of the Git page.',
      automatic: start.automatic === true,
      survives: false,
    }),
    cancel: async () => {},
    operations: () => [],
    subscribeOperations: () => () => {},
    prompts: () => [],
    subscribePrompts: () => () => {},
    answer: async () => {},
    blobUrl,
  };
}
