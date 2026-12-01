import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

export type ListApps = (pid: number) => string;

const listApps: ListApps = (pid) =>
  spawnSync('tasklist', ['/apps', '/fi', `PID eq ${pid}`, '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true }).stdout ?? '';

export function packageOf(output: string, pid: number): string | null {
  for (const line of output.split(/\r?\n/)) {
    const fields = [...line.matchAll(/"([^"]*)"/g)].map((match) => match[1] ?? '');
    if (fields[1] === String(pid) && (fields[3] ?? '') !== '') return fields[3] ?? null;
  }
  return null;
}

const quoted = (text: string): string => `'${text.replaceAll("'", "''")}'`;

export function packageStop(script: string, env: NodeJS.ProcessEnv, pid: number, cwd: string, list: ListApps = listApps): string | null {
  if (env.HARNESS_DATA_DIR !== undefined) return null;
  const name = packageOf(list(pid), pid);
  if (name === null) return null;
  const log = path.join(os.tmpdir(), `harness-${script}.log`);
  const startup = 'New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }';
  return [
    `This shell runs inside the app package ${name}, so Windows would put the data folder of the Harness into the folder of that package. Nothing changed.`,
    'Run the command in a normal terminal: PowerShell or Windows Terminal from the Start menu.',
    'An agent in this shell can start the command outside the package through WMI, with no window. Run this in PowerShell, then read the log when the command ends:',
    `Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = ${quoted(`cmd /c npm run ${script} > "${log}" 2>&1`)}; CurrentDirectory = ${quoted(cwd)}; ProcessStartupInformation = (${startup}) }`,
  ].join('\n');
}

export function stopInsidePackage(script: string): void {
  const text = packageStop(script, process.env, process.pid, process.cwd());
  if (text === null) return;
  process.stderr.write(`${text}\n`);
  process.exit(1);
}
