import { spawn } from 'node:child_process';
import { parseProcesses, type ProcessFact } from '@harness/protocol/processes';
import type { Origin } from '@harness/protocol/sessions';

export type { ProcessFact };

export type Command = { command: string; args: string[] };

export type ProcessTable = ReadonlyMap<number, ProcessFact>;

export function readProcesses(helper: Command, limitMs = 15_000): Promise<ProcessTable> {
  return new Promise((resolve, reject) => {
    const child = spawn(helper.command, helper.args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: limitMs, killSignal: 'SIGKILL' });
    let output = '';
    let errors = '';
    child.stdout.setEncoding('utf8').on('data', (text: string) => (output += text));
    child.stderr.setEncoding('utf8').on('data', (text: string) => (errors += text));
    child.once('error', reject);
    child.once('close', (code) => {
      if (code !== 0) {
        reject(new Error(`The process helper ended with code ${code}: ${errors.trim()}`));
        return;
      }
      try {
        resolve(new Map(parseProcesses(output).map((fact) => [fact.pid, fact])));
      } catch (error) {
        reject(error);
      }
    });
  });
}

export function parentOrigin(table: ProcessTable, pid: number, sessionHostPid: number): Extract<Origin, 'rider' | 'harness'> | null {
  const seen = new Set<number>();
  let child = table.get(pid);
  while (child !== undefined && child.start !== null && !seen.has(child.pid)) {
    seen.add(child.pid);
    const parent = table.get(child.parent);
    if (parent === undefined || parent.start === null || BigInt(parent.start) > BigInt(child.start)) return null;
    if (parent.pid === sessionHostPid) return 'harness';
    if (parent.name.toLowerCase() === 'rider64.exe') return 'rider';
    child = parent;
  }
  return null;
}
