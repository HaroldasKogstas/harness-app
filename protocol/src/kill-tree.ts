import { execFile, type ChildProcess } from 'node:child_process';
import { systemTool } from './config.ts';
import type { Ffi, Handle } from './jobs.ts';

type Calls = {
  NtQuerySystemInformation(kind: number, list: Buffer, size: number, needed: Buffer): number;
  OpenProcess(access: number, inherit: number, pid: number): Handle;
  GetProcessTimes(process: Handle, created: Buffer, ended: Buffer, inKernel: Buffer, inUser: Buffer): number;
  TerminateProcess(process: Handle, code: number): number;
  WaitForSingleObject(process: Handle, ms: number): number;
  CloseHandle(handle: Handle): number;
};

const shortList = { kind: 252, pidAt: 8, parentAt: 16 };
const fullList = { kind: 5, pidAt: 80, parentAt: 88 };
const tooSmall = 0xc0000004 | 0;
const spare = 256 * 1024;
const queryTerminateAndWait = 0x101001;
const mostRounds = 5;
const firstWaitMs = 10;
const mostWaitMs = 2000;

let calls: Calls | undefined;
let form = shortList;
let bytes = Buffer.alloc(spare);

function loadCalls(ffi: Ffi): Calls {
  const [nt, kernel] = [new ffi.DynamicLibrary('ntdll.dll'), new ffi.DynamicLibrary('kernel32.dll')];
  const signatures: Record<Exclude<keyof Calls, 'NtQuerySystemInformation'>, [string[], string]> = {
    OpenProcess: [['uint32', 'int32', 'uint32'], 'pointer'],
    GetProcessTimes: [['pointer', 'buffer', 'buffer', 'buffer', 'buffer'], 'int32'],
    TerminateProcess: [['pointer', 'uint32'], 'int32'],
    WaitForSingleObject: [['pointer', 'uint32'], 'uint32'],
    CloseHandle: [['pointer'], 'int32'],
  };
  return {
    NtQuerySystemInformation: nt.getFunction('NtQuerySystemInformation', { arguments: ['uint32', 'buffer', 'uint32', 'buffer'], return: 'int32' }),
    ...Object.fromEntries(Object.entries(signatures).map(([name, [args, result]]) => [name, kernel.getFunction(name, { arguments: args, return: result })])),
  } as unknown as Calls;
}

function parents(kernel: Calls): Map<number, number> {
  const list = new Map<number, number>();
  const needed = Buffer.alloc(4);
  for (let status = -1; status !== 0; ) {
    status = kernel.NtQuerySystemInformation(form.kind, bytes, bytes.length, needed);
    if (status === tooSmall) bytes = Buffer.alloc(Math.max(bytes.length, needed.readUInt32LE()) + spare);
    else if (status !== 0 && form === fullList) return list;
    else if (status !== 0) form = fullList;
  }
  for (let at = 0, step = 1; step !== 0; at += step) {
    step = bytes.readUInt32LE(at);
    list.set(bytes.readUInt32LE(at + form.pidAt), bytes.readUInt32LE(at + form.parentAt));
  }
  return list;
}

export function killChild(child: Pick<ChildProcess, 'pid' | 'exitCode' | 'signalCode'>): void {
  if (child.exitCode === null && child.signalCode === null) killTree(child.pid);
}

export function killTree(pid: number | undefined): void {
  if (pid === undefined) return;
  const ffi = process.getBuiltinModule('node:ffi') as Ffi | undefined;
  if (ffi === undefined) return void execFile(systemTool('taskkill.exe'), ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {});
  const kernel = (calls ??= loadCalls(ffi));
  const tree = new Map<number, { handle: Handle; start: bigint }>();
  const end = (id: number, parentStart: bigint): boolean => {
    const handle = kernel.OpenProcess(queryTerminateAndWait, 0, id);
    if (handle === 0n) return false;
    const [created, rest] = [Buffer.alloc(8), Buffer.alloc(8)];
    const start = kernel.GetProcessTimes(handle, created, rest, rest, rest) === 0 ? -1n : created.readBigUInt64LE();
    if (start < parentStart) {
      kernel.CloseHandle(handle);
      return false;
    }
    tree.set(id, { handle, start });
    kernel.TerminateProcess(handle, 1);
    return true;
  };
  const endChildren = (): boolean => {
    const list = parents(kernel);
    let found = false;
    for (let grew = true; grew; ) {
      grew = false;
      for (const [id, parent] of list) {
        const above = tree.get(parent);
        if (above !== undefined && !tree.has(id) && end(id, above.start)) grew = found = true;
      }
    }
    return found;
  };
  const lookAgain = (waitMs: number): void => {
    const last = waitMs > mostWaitMs;
    const runs = !last && [...tree.values()].some(({ handle }) => kernel.WaitForSingleObject(handle, 0) !== 0);
    if ((runs || endChildren()) && !last) return void setTimeout(lookAgain, waitMs, waitMs * 2);
    for (const { handle } of tree.values()) kernel.CloseHandle(handle);
  };
  if (!end(pid, 0n)) return;
  for (let round = 0; round < mostRounds && endChildren(); round += 1);
  setTimeout(lookAgain, firstWaitMs, firstWaitMs * 2);
}
