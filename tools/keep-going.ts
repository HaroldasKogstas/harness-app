import fs from 'node:fs';
import http from 'node:http';
import { loadConfig, type HarnessConfig } from '@harness/protocol/config';
import { readToken } from '@harness/protocol/pipe-client';

export type KeepGoingAction = 'on' | 'off' | 'status';

const actions: readonly KeepGoingAction[] = ['on', 'off', 'status'];

export function parseKeepGoingArgs(args: readonly string[]): { action: KeepGoingAction; session?: string } | null {
  const action = actions.find((name) => name === args[0]);
  if (action === undefined) return null;
  if (args.length === 1) return { action };
  if (args.length === 3 && args[1] === '--session' && (args[2] ?? '') !== '') return { action, session: args[2] };
  return null;
}

export function enginePidOf(env: Record<string, string | undefined>): { enginePid?: number } {
  const pid = Number(env.CLAUDE_PID);
  return Number.isInteger(pid) && pid > 0 ? { enginePid: pid } : {};
}

export async function keepGoing(config: HarnessConfig, request: { action: KeepGoingAction; session?: string; pid: number; enginePid?: number }): Promise<{ ok: boolean; text: string }> {
  if (!fs.existsSync(config.tokenFile)) return { ok: false, text: 'No Harness runs: the token file is missing.' };
  const token = await readToken(config.tokenFile);
  const body = JSON.stringify(request);
  return new Promise((resolve) => {
    const call = http.request(
      { host: '127.0.0.1', port: config.port, path: '/keep-going', method: 'POST', headers: { 'x-harness-token': token, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }, timeout: 30_000 },
      (res) => {
        let text = '';
        res.setEncoding('utf8').on('data', (chunk: string) => (text += chunk));
        res.on('end', () => {
          try {
            const answer = JSON.parse(text) as { ok?: unknown; text?: unknown };
            resolve({ ok: answer.ok === true, text: String(answer.text) });
          } catch {
            resolve({ ok: false, text: `The engine server answered with status ${res.statusCode ?? 0}.` });
          }
        });
      },
    );
    call.on('timeout', () => call.destroy(new Error('The engine server did not answer within 30 s.')));
    call.on('error', (error) => resolve({ ok: false, text: `No engine server answers on port ${config.port}: ${error.message}` }));
    call.end(body);
  });
}

if (import.meta.main) {
  const parsed = parseKeepGoingArgs(process.argv.slice(2));
  if (parsed === null) {
    process.stderr.write('Usage: npm run keep-going -- <on|off|status> [--session <id>]\n');
    process.exit(1);
  }
  const answer = await keepGoing(loadConfig(process.env), { ...parsed, pid: process.pid, ...enginePidOf(process.env) });
  (answer.ok ? process.stdout : process.stderr).write(`${answer.text}\n`);
  process.exitCode = answer.ok ? 0 : 1;
}
