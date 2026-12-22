import { spawn } from 'node:child_process';

export function startOutsideTree(command: { command: string; args: readonly string[]; cwd: string }, env: NodeJS.ProcessEnv): Promise<number | null> {
  const launch = `const child = require('node:child_process').spawn(${JSON.stringify(command.command)}, ${JSON.stringify(command.args)}, { cwd: ${JSON.stringify(command.cwd)}, detached: true, stdio: 'ignore', windowsHide: true }); process.stdout.write(String(child.pid ?? '')); child.unref();`;
  return new Promise((resolve) => {
    const launcher = spawn(command.command, ['-e', launch], { cwd: command.cwd, env, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    let pid = '';
    launcher.stdout.on('data', (chunk: Buffer) => (pid += chunk.toString()));
    launcher.once('error', () => resolve(null));
    launcher.once('close', () => resolve(Number(pid) || null));
  });
}

export function processRuns(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export type HostStart<S> = {
  connect(): Promise<S | null>;
  current(): { current: number; lastGood: number } | null;
  start(build: number): Promise<number | null>;
  runs(pid: number): boolean;
  fallBack(to: number, failed: number): void;
  sessionEnds?(build: number): boolean;
  waitMs?: number;
  hangMs?: number;
  stepMs?: number;
};

export type HostHung = { hung: number };

const isHung = (answer: unknown): answer is HostHung => typeof answer === 'object' && answer !== null && 'hung' in answer;

export async function connectOrStart<S>(deps: HostStart<S>): Promise<S | HostHung | null> {
  const first = await deps.connect();
  if (first !== null) return first;
  const builds = deps.current();
  if (builds === null) return null;
  const waitMs = deps.waitMs ?? 5_000;
  const hangMs = deps.hangMs ?? 60_000;
  const stepMs = deps.stepMs ?? 100;
  const start = async (build: number): Promise<S | HostHung | null> => {
    const pid = await deps.start(build);
    const runs = (): boolean => pid !== null && deps.runs(pid);
    for (let waited = 0, ended = 0; ended < waitMs && waited < Math.max(hangMs, 3 * waitMs); waited += stepMs) {
      await new Promise((resolve) => setTimeout(resolve, stepMs));
      const socket = await deps.connect();
      if (socket !== null) return socket;
      if (!runs()) ended += stepMs;
    }
    return pid !== null && runs() ? { hung: pid } : null;
  };
  for (let tries = 0; tries < 2; tries++) {
    const started = await start(builds.current);
    if (started !== null) return started;
    if (deps.sessionEnds?.(builds.current) === true) return null;
  }
  if (builds.lastGood === builds.current) return null;
  const older = await start(builds.lastGood);
  if (older !== null && !isHung(older)) deps.fallBack(builds.lastGood, builds.current);
  return older;
}
