import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const claudeDir = process.env.CLAUDE_CONFIG_DIR ?? '';
const cliArgs = process.argv.slice(2);
if (cliArgs[0] === 'auth' && cliArgs[1] === 'status') {
  const file = path.join(claudeDir, 'fake-auth-status.json');
  const status = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email: 'someone@example.test', orgName: 'Made-up Org', subscriptionType: 'max' });
  process.stdout.write(`${status}\n`, () => process.exit((JSON.parse(status) as { loggedIn?: boolean }).loggedIn === true ? 0 : 1));
  await new Promise(() => {});
}
fs.appendFileSync(path.join(claudeDir, 'fake-cli-calls.jsonl'), `${JSON.stringify({ args: cliArgs, cwd: process.cwd(), noUpdates: process.env.DISABLE_AUTOUPDATER === '1' })}\n`);
const exitFile = path.join(claudeDir, 'fake-cli-exit.txt');
const code = fs.existsSync(exitFile) ? Number(fs.readFileSync(exitFile, 'utf8').trim()) : 0;
if (cliArgs[0] === '--resume') {
  const id = cliArgs[1] ?? '';
  const out = execFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-Command', `(Get-Process -Id ${process.pid}).StartTime.ToFileTimeUtc()`], { encoding: 'utf8', windowsHide: true });
  const sessions = path.join(claudeDir, 'sessions');
  const file = path.join(sessions, `${process.pid}.json`);
  fs.mkdirSync(sessions, { recursive: true });
  const write = (status: string): void => fs.writeFileSync(file, JSON.stringify({ pid: process.pid, sessionId: id, procStart: out.trim(), kind: 'interactive', entrypoint: 'cli', status, statusUpdatedAt: Date.now() }));
  write('idle');
  process.stdout.write(`fake cli resumed ${id}\r\n`);
  let typed = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (data: string) => {
    typed += data;
    if (typed.includes('busy')) {
      typed = '';
      write('busy');
    } else if (typed.includes('idle')) {
      typed = '';
      write('idle');
    } else if (typed.includes('/exit')) {
      fs.rmSync(file, { force: true });
      process.exit(0);
    }
  });
} else if (cliArgs[0] === 'auth' && cliArgs[1] === 'login' && fs.existsSync(path.join(claudeDir, 'fake-login-code.txt'))) {
  const expected = fs.readFileSync(path.join(claudeDir, 'fake-login-code.txt'), 'utf8').trim();
  const url = 'https://claude.example.test/cai/oauth/authorize?code=true&client_id=fake-client&response_type=code&state=fake-state';
  process.stdout.write(`Opening browser to sign in…\r\nIf the browser didn't open, visit: \x1b]8;id=1;${url}\x1b\\${url}\x1b]8;;\x1b\\\r\nPaste code here if prompted > `);
  let typed = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (data: string) => {
    typed += data;
    process.stdout.write(data.replace(/\r/g, '\r\n'));
    if (!/[\r\n]/.test(typed)) return;
    const ok = code === 0 && typed.trim() === expected;
    process.stdout.write(ok ? 'Login successful.\r\n' : 'Login failed: the code is not valid.\r\n');
    setTimeout(() => process.exit(ok ? 0 : 1), 300);
  });
} else if (cliArgs[0] !== '--session-id') {
  process.stdout.write(`fake claude ${cliArgs.join(' ')} ends with code ${code}\r\n`);
  setTimeout(() => process.exit(code), 500);
} else {
  const id = cliArgs[1] ?? randomUUID();
  const file = path.join(claudeDir, 'projects', process.cwd().replace(/[^a-zA-Z0-9]/g, '-'), `${id}.jsonl`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const line = { type: 'user', uuid: randomUUID(), parentUuid: null, sessionId: id, cwd: process.cwd(), entrypoint: 'cli', timestamp: new Date().toISOString(), message: { role: 'user', content: `<command-name>${cliArgs[2] ?? ''}</command-name>` } };
  fs.writeFileSync(file, `${JSON.stringify(line)}\n`);
  process.stdout.write(`fake dialog ${cliArgs[2] ?? ''}\r\n`);
  let typed = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (data: string) => {
    typed += data;
    if (typed.includes('/exit')) process.exit(0);
  });
}
