import { spawn } from 'node:child_process';
import type { AccountStatus } from '@harness/protocol/launch';

const timeoutMs = 30_000;

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

export function accountOf(output: string): AccountStatus {
  let parsed: unknown;
  try {
    parsed = JSON.parse(output);
  } catch {
    return { signedIn: null, email: null, organization: null, plan: null, error: `Claude Code gave an answer that the Harness cannot read: ${output.trim().slice(0, 200)}` };
  }
  const fields = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  if (typeof fields.loggedIn !== 'boolean') return { signedIn: null, email: null, organization: null, plan: null, error: 'Claude Code gave no sign-in state.' };
  return { signedIn: fields.loggedIn, email: text(fields.email), organization: text(fields.orgName), plan: text(fields.subscriptionType), error: null };
}

export function readAccount(claude: { command: string; args: string[] }, env: Record<string, string>): Promise<AccountStatus> {
  return new Promise((resolve) => {
    const child = spawn(claude.command, [...claude.args, 'auth', 'status', '--json'], { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: timeoutMs });
    let output = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (output += chunk));
    child.once('error', (error) => resolve({ signedIn: null, email: null, organization: null, plan: null, error: error.message }));
    child.once('close', () => resolve(accountOf(output)));
  });
}
