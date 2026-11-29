import { spawn } from 'node:child_process';
import { buildFolder, readBuildInfo, readCurrent } from '@harness/protocol/builds';
import { readUpdate, updateAvailable, writeUpdate, type UpdateState } from '@harness/protocol/update';

export type UpdateCommand = (checkout: string) => { command: string; args: string[] };

export type Updates = { state(): UpdateState; check(): Promise<void>; run(): void };

const npmUpdate: UpdateCommand = () => ({ command: process.env.ComSpec ?? 'cmd.exe', args: ['/d', '/s', '/c', 'npm run update'] });

export function createUpdates(options: { dataDir: string; env: Record<string, string | undefined>; command?: UpdateCommand; log(event: string, fields?: Record<string, unknown>): void; send(state: UpdateState): void }): Updates {
  let state: UpdateState = { ...readUpdate(options.dataDir), running: false };
  let checking = false;
  const change = (next: Partial<UpdateState>): void => {
    state = { ...state, ...next };
    writeUpdate(options.dataDir, state);
    options.send(state);
  };
  const source = (): { checkout: string; commit: string } | null => {
    try {
      const current = readCurrent(options.dataDir);
      const info = current === null ? null : readBuildInfo(buildFolder(options.dataDir, current.current));
      return info?.source === undefined ? null : { checkout: info.source, commit: info.commit };
    } catch {
      return null;
    }
  };
  const finish = (ok: boolean, text: string): void => {
    options.log('update-done', { ok });
    change({ running: false, available: ok ? false : state.available, last: { ok, text, time: new Date().toISOString() } });
  };
  return {
    state: () => state,
    async check() {
      if (checking) return;
      checking = true;
      try {
        const from = source();
        const available = from !== null && (await updateAvailable(from.checkout, from.commit));
        change({ available, checkedAt: new Date().toISOString() });
      } finally {
        checking = false;
      }
    },
    run() {
      if (state.running) return;
      const from = source();
      if (from === null) return finish(false, 'The current build does not name its source checkout. Run npm run build in the checkout one time.');
      change({ running: true });
      options.log('update-started', { checkout: from.checkout });
      const env = Object.fromEntries(Object.entries(options.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_')));
      const { command, args } = (options.command ?? npmUpdate)(from.checkout);
      const child = spawn(command, args, { cwd: from.checkout, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      let output = '';
      const keep = (chunk: Buffer): void => {
        output = `${output}${chunk.toString('utf8')}`.slice(-20_000);
      };
      child.stdout.on('data', keep);
      child.stderr.on('data', keep);
      child.once('error', (error) => (output = `${output}The update did not start: ${error.message}`));
      child.once('close', (code) => {
        if (code === 0) finish(true, `Updated to build ${readCurrent(options.dataDir)?.current ?? '?'}.`);
        else finish(false, output.trim().split(/\r?\n/).slice(-20).join('\n'));
      });
    },
  };
}
