import { spawn } from 'node:child_process';
import { z } from 'zod';

export const ProgramRequest = z.object({
  command: z.string().min(1),
  args: z.array(z.string()),
  cwd: z.string().optional(),
  env: z.record(z.string(), z.string()),
  label: z.string(),
  checkCode: z.boolean(),
  verbatim: z.boolean().optional(),
  shown: z.boolean().optional(),
});

export type ProgramRequest = z.infer<typeof ProgramRequest>;

export const ExplorerRequest = z.object({ mode: z.enum(['select', 'folder']), path: z.string().min(1) });

export type ExplorerRequest = z.infer<typeof ExplorerRequest>;

const failWaitMs = 10_000;

export function runProgram(request: ProgramRequest): Promise<string | null> {
  return new Promise((resolve) => {
    const child = spawn(request.command, request.args, { cwd: request.cwd, env: request.env, detached: true, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: request.shown !== true, windowsVerbatimArguments: request.verbatim === true });
    let errors = '';
    let done = false;
    const finish = (result: string | null): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.stderr?.destroy();
      child.unref();
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), failWaitMs);
    child.stderr?.on('data', (chunk: Buffer) => (errors += chunk.toString()));
    child.once('error', (error) => finish(`${request.label} did not start: ${error.message}`));
    child.once('exit', (code) => finish(request.checkCode && code !== 0 ? `${request.label} ended with code ${code}: ${errors.trim()}` : null));
  });
}
