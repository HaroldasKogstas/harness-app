import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { createJobs, serverLimits, type Kernel } from './jobs.ts';

const fixture = path.join(import.meta.dirname, 'fixtures', 'job-child.ts');

function recordingKernel(infos: Buffer[]): Kernel {
  return {
    CreateJobObjectW: () => 1n,
    SetInformationJobObject: (_job, _kind, info) => (infos.push(Buffer.from(info)), 1),
    OpenProcess: () => 2n,
    AssignProcessToJobObject: () => 1,
    TerminateJobObject: () => 1,
    CloseHandle: () => 1,
  };
}

const fields = (info: Buffer) => ({ flags: info.readUInt32LE(16), processes: info.readUInt32LE(40), memoryBytes: info.readBigUInt64LE(120) });

describe('Jobs', () => {
  test('the Job of the engine server holds the process and memory limits, at add and at release', () => {
    const infos: Buffer[] = [];
    const jobs = createJobs(() => {}, () => recordingKernel(infos));
    const child = { pid: 10 };

    expect(jobs.add(child, serverLimits)).toBe(true);
    jobs.release(child);

    expect(fields(infos[0]!)).toEqual({ flags: 0x2000 | 0x800 | 0x8 | 0x200, processes: 200, memoryBytes: 8n * 1024n ** 3n });
    expect(fields(infos[1]!)).toEqual({ flags: 0x800 | 0x8 | 0x200, processes: 200, memoryBytes: 8n * 1024n ** 3n });
  });

  test('a Job without limits holds neither limit', () => {
    const infos: Buffer[] = [];
    const jobs = createJobs(() => {}, () => recordingKernel(infos));
    const child = { pid: 10 };

    jobs.add(child);
    jobs.release(child);

    expect(infos.map(fields)).toEqual([
      { flags: 0x2000 | 0x800, processes: 0, memoryBytes: 0n },
      { flags: 0x800, processes: 0, memoryBytes: 0n },
    ]);
  });
});

describe('Jobs with real processes', () => {
  async function run(mode: 'spawn' | 'allocate', limits: { processes: number; memoryBytes: number }): Promise<{ output: string; code: number | null }> {
    const jobs = createJobs(() => {});
    const child: ChildProcess = spawn(process.execPath, [fixture, mode], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    try {
      expect(jobs.add(child, limits)).toBe(true);
      return await new Promise((resolve) => {
        let output = '';
        child.stdout?.setEncoding('utf8').on('data', (text: string) => {
          output += text;
          if (output.endsWith('\n')) resolve({ output, code: null });
        });
        child.once('exit', (code) => resolve({ output, code }));
        child.stdin?.write('go\n');
      });
    } finally {
      jobs.stop(child);
    }
  }

  test('a Job with an active process limit of 3 lets its process start 2 children and refuses the next start', async () => {
    const { output } = await run('spawn', { processes: 3, memoryBytes: serverLimits.memoryBytes });

    const results = JSON.parse(output) as string[];
    expect(results.slice(0, 2)).toEqual(['started', 'started']);
    expect(results[2]).not.toBe('started');
  });

  test('a Job memory limit of 256 MB stops an allocation loop of its process, and the test process lives on', async () => {
    const { output, code } = await run('allocate', { processes: serverLimits.processes, memoryBytes: 256 * 1024 * 1024 });

    if (output === '') expect(code).not.toBe(0);
    else expect(JSON.parse(output)).toMatchObject({ failed: true, mb: expect.any(Number) });
    expect(output).not.toContain('"failed":false');
  });
});
