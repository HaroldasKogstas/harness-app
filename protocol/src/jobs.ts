export type Child = { readonly pid?: number | undefined };

export type Limits = { processes: number; memoryBytes: number };

export const serverLimits: Limits = { processes: 200, memoryBytes: 8 * 1024 ** 3 };

export type Jobs = {
  add(child: Child, limits?: Limits, whole?: boolean): boolean;
  stop(child: Child): boolean;
  release(child: Child): void;
};

export type Handle = bigint;

export type Kernel = {
  CreateJobObjectW(attributes: Handle, name: Handle): Handle;
  SetInformationJobObject(job: Handle, kind: number, info: Buffer, size: number): number;
  OpenProcess(access: number, inherit: number, pid: number): Handle;
  AssignProcessToJobObject(job: Handle, process: Handle): number;
  TerminateJobObject(job: Handle, code: number): number;
  CloseHandle(handle: Handle): number;
};

export type Ffi = { DynamicLibrary: new (path: string) => { getFunction(name: string, signature: { arguments: string[]; return: string }): (...args: unknown[]) => unknown } };

const extendedLimits = 9;
const limitsSize = 144;
const limitFlagsAt = 16;
const activeProcessLimitAt = 40;
const jobMemoryLimitAt = 120;
const activeProcessFlag = 0x8;
const jobMemoryFlag = 0x200;
const killOnClose = 0x2000;
const breakawayAllowed = 0x800;
const setQuota = 0x0100;
const terminate = 0x0001;

function loadKernel(): Kernel | null {
  const ffi = process.getBuiltinModule('node:ffi') as Ffi | undefined;
  if (ffi === undefined) return null;
  const kernel = new ffi.DynamicLibrary('kernel32.dll');
  const signatures: Record<keyof Kernel, [string[], string]> = {
    CreateJobObjectW: [['pointer', 'pointer'], 'pointer'],
    SetInformationJobObject: [['pointer', 'int32', 'buffer', 'uint32'], 'int32'],
    OpenProcess: [['uint32', 'int32', 'uint32'], 'pointer'],
    AssignProcessToJobObject: [['pointer', 'pointer'], 'int32'],
    TerminateJobObject: [['pointer', 'uint32'], 'int32'],
    CloseHandle: [['pointer'], 'int32'],
  };
  return Object.fromEntries(Object.entries(signatures).map(([name, [args, result]]) => [name, kernel.getFunction(name, { arguments: args, return: result })])) as unknown as Kernel;
}

function limitsInfo(flags: number, limits?: Limits): Buffer {
  const info = Buffer.alloc(limitsSize);
  info.writeUInt32LE(limits === undefined ? flags : flags | activeProcessFlag | jobMemoryFlag, limitFlagsAt);
  if (limits !== undefined) {
    info.writeUInt32LE(limits.processes, activeProcessLimitAt);
    info.writeBigUInt64LE(BigInt(limits.memoryBytes), jobMemoryLimitAt);
  }
  return info;
}

export function createJobs(log: (event: string, fields: Record<string, unknown>) => void, load: () => Kernel | null = loadKernel): Jobs {
  let kernel: Kernel | null;
  try {
    kernel = load();
    if (kernel === null) log('jobs-off', { error: 'node:ffi is missing' });
  } catch (error) {
    kernel = null;
    log('jobs-off', { error: (error as Error).message });
  }
  const jobs = new Map<Child, { job: Handle; limits: Limits | undefined }>();
  const attempt = (step: string, child: Child, call: (kernel: Kernel) => void): void => {
    if (kernel === null) return;
    try {
      call(kernel);
    } catch (error) {
      log('job-failed', { pid: child.pid, step, error: (error as Error).message });
    }
  };
  const close = (step: string, child: Child, end: (kernel: Kernel, job: Handle, limits: Limits | undefined) => number): boolean => {
    const entry = jobs.get(child);
    if (entry === undefined) return false;
    let ended = false;
    jobs.delete(child);
    attempt(step, child, (kernel) => {
      ended = end(kernel, entry.job, entry.limits) !== 0;
      kernel.CloseHandle(entry.job);
    });
    return ended;
  };
  return {
    add(child, limits, whole = false) {
      const pid = child.pid;
      if (pid === undefined) return false;
      attempt('assign', child, (kernel) => {
        const job = kernel.CreateJobObjectW(0n, 0n);
        if (job === 0n) return log('job-failed', { pid, step: 'create' });
        const process = kernel.OpenProcess(setQuota | terminate, 0, pid);
        const added = kernel.SetInformationJobObject(job, extendedLimits, limitsInfo(whole ? killOnClose : killOnClose | breakawayAllowed, limits), limitsSize) !== 0 && process !== 0n && kernel.AssignProcessToJobObject(job, process) !== 0;
        if (process !== 0n) kernel.CloseHandle(process);
        if (!added) {
          kernel.CloseHandle(job);
          return log('job-failed', { pid, step: 'assign' });
        }
        jobs.set(child, { job, limits });
      });
      return jobs.has(child);
    },
    stop(child) {
      return close('stop', child, (kernel, job) => kernel.TerminateJobObject(job, 1));
    },
    release(child) {
      close('release', child, (kernel, job, limits) => kernel.SetInformationJobObject(job, extendedLimits, limitsInfo(breakawayAllowed, limits), limitsSize));
    },
  };
}
