import { spawn } from 'node:child_process';
import { buildFolder, readBuildInfo, readCurrent } from '@harness/protocol/builds';
import { clearWhatsNewRecord, readWhatsNewRecord, writeWhatsNewRecord } from '@harness/protocol/changelog';
import { checkUpdate, readUpdate, stepOf, writeUpdate, type UpdateState } from '@harness/protocol/update';

export type UpdateCommand = (checkout: string) => { command: string; args: string[] };

export type Updates = { state(): UpdateState; check(): Promise<void>; run(): void; switching(): void; restarting(): void; fresh(): boolean };

const restartMs = 10 * 60_000;

export const failureText = (output: string): string =>
  output
    .split(/\r?\n/)
    .filter((line) => stepOf(line) === null && !line.startsWith('> '))
    .join('\n')
    .trim()
    .split('\n')
    .slice(-20)
    .join('\n');

const npmUpdate: UpdateCommand = () => ({ command: process.env.ComSpec ?? 'cmd.exe', args: ['/d', '/s', '/c', 'npm run update'] });

export function createUpdates(options: { dataDir: string; env: Record<string, string | undefined>; command?: UpdateCommand; log(event: string, fields?: Record<string, unknown>): void; send(state: UpdateState): void }): Updates {
  let state: UpdateState = { ...readUpdate(options.dataDir), running: false, checking: false, step: null };
  let checking = false;
  const change = (next: Partial<UpdateState>): void => {
    state = { ...state, ...next };
    writeUpdate(options.dataDir, state);
    options.send(state);
  };
  const source = (): { checkout: string; commit: string; number: string | undefined } | null => {
    try {
      const current = readCurrent(options.dataDir);
      const info = current === null ? null : readBuildInfo(buildFolder(options.dataDir, current.current));
      return info?.source === undefined ? null : { checkout: info.source, commit: info.commit, number: info.version ?? (state.version?.commit === info.commit ? state.version.number : undefined) };
    } catch {
      return null;
    }
  };
  const check = async (): Promise<void> => {
    if (checking || state.running) return;
    checking = true;
    change({ checking: true });
    try {
      const from = source();
      const found = from === null ? { available: false, error: 'The current build does not name its source checkout, so the Harness cannot look for updates.' } : await checkUpdate(from.checkout, from.commit);
      change({ ...found, checking: false, checkedAt: new Date().toISOString() });
    } finally {
      checking = false;
      if (state.checking === true) change({ checking: false });
    }
  };
  const finish = (ok: boolean, text: string): void => {
    options.log('update-done', { ok });
    const record = readWhatsNewRecord(options.dataDir);
    const build = ok ? readCurrent(options.dataDir)?.current : undefined;
    if (record !== null && build !== undefined) writeWhatsNewRecord(options.dataDir, { ...record, build });
    else clearWhatsNewRecord(options.dataDir);
    const installed = ok && state.newer ? { version: { commit: state.newer.commit, date: state.newer.date } } : {};
    change({ ...installed, running: false, step: null, available: ok ? false : state.available, newer: ok ? null : state.newer, last: { ok, text, time: new Date().toISOString() } });
  };
  return {
    state: () => state,
    check,
    switching() {
      if (state.running) change({ step: 'switch' });
    },
    restarting() {
      change({ restartAt: new Date().toISOString() });
    },
    fresh() {
      if (state.restartAt == null) return true;
      const recent = Date.now() - Date.parse(state.restartAt) < restartMs;
      change({ restartAt: null });
      return !recent;
    },
    run() {
      if (state.running) return;
      const from = source();
      if (from === null) return finish(false, 'The current build does not name its source checkout. Run npm run build in the checkout one time.');
      writeWhatsNewRecord(options.dataDir, { from: from.number === undefined ? { commit: from.commit } : { commit: from.commit, number: from.number } });
      change({ running: true, step: 'fetch' });
      options.log('update-started', { checkout: from.checkout });
      const env = Object.fromEntries(Object.entries(options.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_')));
      const { command, args } = (options.command ?? npmUpdate)(from.checkout);
      const child = spawn(command, args, { cwd: from.checkout, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      let output = '';
      const keep = (chunk: Buffer): void => {
        const text = chunk.toString('utf8');
        output = `${output}${text}`.slice(-20_000);
        const step = stepOf(text);
        if (step !== null && step !== state.step && state.step !== 'switch') change({ step });
      };
      child.stdout.on('data', keep);
      child.stderr.on('data', keep);
      child.once('error', (error) => (output = `${output}The update did not start: ${error.message}`));
      child.once('close', (code) => {
        if (code === 0) finish(true, `Updated to build ${readCurrent(options.dataDir)?.current ?? '?'}.`);
        else finish(false, failureText(output));
      });
    },
  };
}
