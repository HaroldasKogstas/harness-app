import fs from 'node:fs';
import { startMs } from './child-list.ts';

type Handle = bigint;

type Library = { getFunction(name: string, signature: { arguments: string[]; return: string }): (...args: unknown[]) => unknown };

type Ffi = { DynamicLibrary: new (path: string) => Library };

export type ConsoleClient = { pid: number; startedAt: number; windowed: boolean; joined: boolean; cycles: bigint };

export type ConsoleHost = { end(): void; release(): void; runs(): boolean; clients(): ConsoleClient[] };

export type ConsoleHosts = { of(pid: number): ConsoleHost | null; startedAt(pid: number): number | null };

const basicInformation = 0;
const consoleHostProcess = 49;
const queryLimited = 0x1000;
const terminate = 0x0001;
const synchronize = 0x100000;
const stillRuns = 258;
const mostProcesses = 16_384;
const flagBits = 4;
const notJoined = 2;

const pidIn = (value: number): number => value - (value % flagBits);
const consoleSubsystem = 3;

export function isConsoleExe(file: string): boolean {
  try {
    const handle = fs.openSync(file, 'r');
    try {
      const at = Buffer.alloc(4);
      fs.readSync(handle, at, 0, 4, 0x3c);
      const subsystem = Buffer.alloc(2);
      fs.readSync(handle, subsystem, 0, 2, at.readUInt32LE() + 24 + 68);
      return subsystem.readUInt16LE() === consoleSubsystem;
    } finally {
      fs.closeSync(handle);
    }
  } catch {
    return false;
  }
}

export function createConsoleHosts(log: (event: string, fields: Record<string, unknown>) => void): ConsoleHosts {
  let calls: { open(access: number, pid: number): Handle; hostOf(process: Handle): number; cyclesOf(process: Handle): bigint; parentOf(process: Handle): number; exeOf(process: Handle): string; startOf(process: Handle): number | null; runs(process: Handle): boolean; processes(): number[]; terminate(process: Handle): void; close(handle: Handle): void } | null = null;
  try {
    const ffi = process.getBuiltinModule('node:ffi') as Ffi | undefined;
    if (ffi !== undefined) {
      const kernel = new ffi.DynamicLibrary('kernel32.dll');
      const nt = new ffi.DynamicLibrary('ntdll.dll');
      const openProcess = kernel.getFunction('OpenProcess', { arguments: ['uint32', 'int32', 'uint32'], return: 'pointer' });
      const terminateProcess = kernel.getFunction('TerminateProcess', { arguments: ['pointer', 'uint32'], return: 'int32' });
      const closeHandle = kernel.getFunction('CloseHandle', { arguments: ['pointer'], return: 'int32' });
      const imageName = kernel.getFunction('QueryFullProcessImageNameW', { arguments: ['pointer', 'uint32', 'buffer', 'buffer'], return: 'int32' });
      const processTimes = kernel.getFunction('GetProcessTimes', { arguments: ['pointer', 'buffer', 'buffer', 'buffer', 'buffer'], return: 'int32' });
      const cycleTime = kernel.getFunction('QueryProcessCycleTime', { arguments: ['pointer', 'buffer'], return: 'int32' });
      const waitFor = kernel.getFunction('WaitForSingleObject', { arguments: ['pointer', 'uint32'], return: 'uint32' });
      const listProcesses = kernel.getFunction('K32EnumProcesses', { arguments: ['buffer', 'uint32', 'buffer'], return: 'int32' });
      const query = nt.getFunction('NtQueryInformationProcess', { arguments: ['pointer', 'int32', 'buffer', 'uint32', 'pointer'], return: 'int32' });
      calls = {
        open: (access, pid) => openProcess(access, 0, pid) as Handle,
        hostOf(handle) {
          const info = Buffer.alloc(8);
          return query(handle, consoleHostProcess, info, info.length, 0n) === 0 ? Number(info.readBigUInt64LE()) : 0;
        },
        cyclesOf(handle) {
          const cycles = Buffer.alloc(8);
          return cycleTime(handle, cycles) === 0 ? 0n : cycles.readBigUInt64LE();
        },
        parentOf(handle) {
          const info = Buffer.alloc(48);
          return query(handle, basicInformation, info, info.length, 0n) === 0 ? Number(info.readBigUInt64LE(40)) : 0;
        },
        exeOf(handle) {
          const name = Buffer.alloc(65_536);
          const size = Buffer.alloc(4);
          size.writeUInt32LE(name.length / 2);
          return imageName(handle, 0, name, size) === 0 ? '' : name.toString('utf16le', 0, size.readUInt32LE() * 2);
        },
        startOf(handle) {
          const created = Buffer.alloc(8);
          const [ended, inKernel, inUser] = [Buffer.alloc(8), Buffer.alloc(8), Buffer.alloc(8)];
          return processTimes(handle, created, ended, inKernel, inUser) === 0 ? null : startMs(String(created.readBigUInt64LE()));
        },
        runs: (handle) => waitFor(handle, 0) === stillRuns,
        processes() {
          const list = Buffer.alloc(mostProcesses * 4);
          const size = Buffer.alloc(4);
          if (listProcesses(list, list.length, size) === 0) return [];
          return Array.from({ length: size.readUInt32LE() / 4 }, (_, index) => list.readUInt32LE(index * 4));
        },
        terminate: (handle) => void terminateProcess(handle, 0),
        close: (handle) => void closeHandle(handle),
      };
    }
  } catch (error) {
    log('consoles-off', { error: (error as Error).message });
  }
  const kernel = calls;
  if (kernel === null) return { of: () => null, startedAt: () => null };
  const { open, hostOf, cyclesOf, parentOf, exeOf, startOf, runs, processes, terminate: stop, close } = kernel;
  const ask = <T>(of: number, read: (handle: Handle) => T, none: T): T => {
    const handle = open(queryLimited, of);
    if (handle === 0n) return none;
    const answer = read(handle);
    close(handle);
    return answer;
  };
  const of = (pid: number): ConsoleHost | null => {
    try {
      const hostPid = pidIn(ask(pid, hostOf, 0));
      if (hostPid === 0 || hostPid === process.pid || hostPid === pidIn(ask(process.pid, hostOf, 0)) || ask(hostPid, parentOf, 0) !== process.pid) return null;
      let host = open(terminate | synchronize, hostPid);
      if (host === 0n) return null;
      const finish = (ends: boolean): void => {
        if (host === 0n) return;
        if (ends) stop(host);
        close(host);
        host = 0n;
      };
      const seen = new Set<number>();
      const clientOf = (client: number, all: ReadonlySet<number>): ConsoleClient[] =>
        ask<ConsoleClient[]>(
          client,
          (handle) => {
            const value = hostOf(handle);
            const joined = pidIn(value) === hostPid;
            if (!joined && (value % flagBits !== notJoined || !seen.has(pidIn(value)) || all.has(pidIn(value)))) return [];
            if (joined) seen.add(client);
            const startedAt = startOf(handle);
            return startedAt === null ? [] : [{ pid: client, startedAt, windowed: !isConsoleExe(exeOf(handle)), joined, cycles: cyclesOf(handle) }];
          },
          [],
        );
      const clients = (): ConsoleClient[] => {
        const all = new Set(processes());
        return [...all].flatMap((client) => (client === process.pid || client === hostPid ? [] : clientOf(client, all)));
      };
      return { end: () => finish(true), release: () => finish(false), runs: () => host !== 0n && runs(host), clients };
    } catch (error) {
      log('console-host-failed', { pid, error: (error as Error).message });
      return null;
    }
  };
  return { of, startedAt: (pid) => ask(pid, startOf, null) };
}
