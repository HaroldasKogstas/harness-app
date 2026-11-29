import { spawn } from 'node:child_process';
import type { Command } from './processes.ts';

export type AgentRow = { pid: number; sessionId: string | null; kind: string | null; status: string | null; waitingFor: string | null };

const timeoutMs = 30_000;

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

function rowOf(value: unknown): AgentRow | null {
  if (typeof value !== 'object' || value === null) return null;
  const fields = value as Record<string, unknown>;
  if (typeof fields.pid !== 'number' || !Number.isInteger(fields.pid) || fields.pid <= 0) return null;
  return { pid: fields.pid, sessionId: text(fields.sessionId), kind: text(fields.kind), status: text(fields.status), waitingFor: text(fields.waitingFor) };
}

export function runAgents(claude: Command, env: Record<string, string>): Promise<AgentRow[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(claude.command, [...claude.args, 'agents', '--json'], { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: timeoutMs });
    let output = '';
    let errors = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (output += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (errors += chunk));
    child.once('error', reject);
    child.once('close', (code) => {
      if (code !== 0) {
        reject(new Error(`claude agents --json ended with code ${code}: ${errors.trim()}`));
        return;
      }
      let rows: unknown;
      try {
        rows = JSON.parse(output);
      } catch {
        reject(new Error(`claude agents --json gave no JSON: ${output.slice(0, 200)}`));
        return;
      }
      if (!Array.isArray(rows)) {
        reject(new Error(`claude agents --json gave no list: ${output.slice(0, 200)}`));
        return;
      }
      resolve(rows.flatMap((value) => rowOf(value) ?? []));
    });
  });
}
