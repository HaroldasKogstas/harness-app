import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { GitOperationStart, GitOperationView, RepoLock, RepoLocks, Repos } from '@harness/extension-api';
import type { ProcessTable } from '../registry/processes.ts';
import { createGitHelper, type GitHelper } from './helper.ts';
import { attachOperation, operationDir, operationEnv, readArgs, readLane, startOperation, writeSteps, type OperationHandlers, type OperationHost, type OperationProcess } from './runner.ts';

export type Operations = Pick<Repos, 'run' | 'cancel' | 'operations' | 'subscribeOperations' | 'prompts' | 'subscribePrompts' | 'answer'> & { locks: RepoLocks };

export type OperationLimits = { all: number; localMs: number; networkMs: number; quietMs: number; lockTries: number; lockGapMs: number; publishMs: number; lockAgeMs: number };

export type OperationsOptions = {
  db?: DatabaseSync;
  host?: OperationHost | null;
  helper?: GitHelper;
  processes?: () => Promise<ProcessTable>;
  limits?: Partial<OperationLimits>;
};

const startMs = (fileTime: string): number => Number(BigInt(fileTime) / 10_000n) - 11_644_473_600_000;

const defaultLimits: OperationLimits = { all: 4, localMs: 600_000, networkMs: 6 * 3_600_000, quietMs: 300_000, lockTries: 3, lockGapMs: 500, publishMs: 200, lockAgeMs: 10_000 };

const keptOutput = 200 * 1024;
const cancelGraceMs = 2000;
const keptViews = 200;
const keptDays = 30;
const dayMs = 86_400_000;

export const shortIndexKinds: ReadonlySet<string> = new Set(['stage', 'unstage', 'discard', 'applyLines']);

export const quietPhase = 'No output for 5 minutes';

const short = (sha: string | null | undefined): string => (sha == null ? 'nothing' : sha.slice(0, 7));

const keyOf = (folder: string): string => path.resolve(folder).toLowerCase();

const stopped = /^CONFLICT \(|Automatic merge failed|could not apply [0-9a-f]+|after resolving the conflicts|Resolve all conflicts manually/im;

const unresolved = /needs merge|resolve your current index first|you have unmerged files|is unmerged/i;

const failureRules: ReadonlyArray<[NonNullable<GitOperationView['failure']>, RegExp]> = [
  ['locked', /\.lock'?: File exists|Unable to create '[^']*\.lock'|cannot lock ref|could not lock config file|could not write index|Another git process seems to be running/i],
  ['conflict', stopped],
  ['rejected', /\[(?:remote )?rejected\]|failed to push some refs|Updates were rejected|pre-receive hook declined|protected branch hook declined/i],
  ['auth', /Authentication failed|could not read (?:Username|Password)|terminal prompts disabled|Permission denied \((?:publickey|password|keyboard-interactive)|HTTP Basic: Access denied|Invalid username or password|Host key verification failed|The requested URL returned error: 40[13]|Repository not found|fatal: unable to access '[^']*': The requested URL returned error: 403/i],
];

export function failureOf(output: string): NonNullable<GitOperationView['failure']> {
  if (unresolved.test(output) && !stopped.test(output)) return 'other';
  return failureRules.find(([, rule]) => rule.test(output))?.[0] ?? 'other';
}

const progressRule = /^(?:remote: )?([A-Z][A-Za-z ]*?(?: LFS objects| objects| deltas| files| content| changes)?):\s+(?:(\d{1,3})%|(\d+)(?:, done)?)/;

export function progressOf(output: string): GitOperationView['progress'] {
  const lines = output.slice(-4096).split(/[\r\n]+/);
  for (let index = lines.length - 1; index >= 0; index--) {
    const match = progressRule.exec(lines[index]?.trim() ?? '');
    if (match?.[1] !== undefined) return { phase: match[1], percent: match[2] === undefined ? null : Number(match[2]) };
  }
  return null;
}

export function collapseOutput(text: string): string {
  return text.replace(/[^\n]*\r(?=[^\n])/g, '').slice(-keptOutput);
}

function movedText(expect: NonNullable<GitOperationStart['expect']>, now: { head: string | null; branch: string | null }): string | null {
  if (expect.head !== undefined && expect.head !== now.head) return `HEAD moved from ${short(expect.head)} to ${short(now.head)}. Check and run it again.`;
  if (expect.branch !== undefined && expect.branch !== now.branch) return `The current branch changed from ${expect.branch ?? 'a detached HEAD'} to ${now.branch ?? 'a detached HEAD'}. Check and run it again.`;
  return null;
}

async function meta(folder: string, args: string[]): Promise<string | null> {
  const result = await readLane.run({ folder, args: readArgs('meta', args), limitMs: 10_000 }).done;
  return result.ok ? result.stdout.trim() || null : null;
}

async function headOf(folder: string): Promise<{ head: string | null; branch: string | null }> {
  const [head, ref] = await Promise.all([meta(folder, ['rev-parse', '--verify', '-q', 'HEAD']), meta(folder, ['symbolic-ref', '-q', 'HEAD'])]);
  return { head, branch: ref?.replace(/^refs\/heads\//, '') ?? null };
}

type Item = {
  view: GitOperationView;
  start: GitOperationStart | null;
  worktree: string;
  common: string | null;
  ready: boolean;
  process: OperationProcess | null;
  canceled: boolean;
  timedOut: boolean;
  tries: number;
  timers: NodeJS.Timeout[];
  lastOutput: number;
  publishTimer: NodeJS.Timeout | null;
  done(view: GitOperationView): void;
};

type Row = { id: string; folder: string; kind: string; title: string; command: string; automatic: number; started: number; ended: number | null; state: string; failure: string | null; code: number | null; output: string };

const states = new Set<GitOperationView['state']>(['waiting', 'running', 'done', 'failed', 'canceled', 'unknown']);
const failures = new Set(['locked', 'conflict', 'auth', 'rejected', 'moved', 'timeout', 'other']);

function viewOf(row: Row): GitOperationView {
  return {
    id: row.id,
    folder: row.folder,
    kind: row.kind,
    title: row.title,
    command: row.command,
    state: states.has(row.state as GitOperationView['state']) ? (row.state as GitOperationView['state']) : 'unknown',
    waitsFor: null,
    failure: row.failure !== null && failures.has(row.failure) ? (row.failure as GitOperationView['failure']) : null,
    startedAt: Number(row.started),
    endedAt: row.ended === null ? null : Number(row.ended),
    code: row.code === null ? null : Number(row.code),
    progress: null,
    output: row.output,
    automatic: Number(row.automatic) === 1,
    survives: false,
  };
}

export function createOperations(options: OperationsOptions = {}): Operations {
  const limits = { ...defaultLimits, ...options.limits };
  const host = options.host ?? null;
  const helper = options.helper ?? createGitHelper();
  const db = options.db;
  const listeners = new Set<(operations: readonly GitOperationView[]) => void>();
  const items = new Map<string, Item>();
  const queue: Item[] = [];
  const active = new Map<string, Item>();
  let views: GitOperationView[] = [];

  const save = db?.prepare(
    'INSERT INTO git_operations (id, folder, kind, title, command, automatic, started, ended, state, failure, code, output) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET ended = excluded.ended, state = excluded.state, failure = excluded.failure, code = excluded.code, output = excluded.output',
  );
  const record = (view: GitOperationView): void => {
    try {
      save?.run(view.id, view.folder, view.kind, view.title, view.command, view.automatic ? 1 : 0, view.startedAt, view.endedAt, view.state, view.failure, view.code, view.output);
    } catch {}
  };

  const list = (): GitOperationView[] => [...views.filter((view) => view.endedAt === null), ...views.filter((view) => view.endedAt !== null)];
  const emit = (): void => {
    const current = list();
    for (const listener of listeners) listener(current);
  };
  const show = (view: GitOperationView): void => {
    const index = views.findIndex((item) => item.id === view.id);
    if (index === -1) views = [view, ...views].slice(0, keptViews);
    else views = views.map((item) => (item.id === view.id ? view : item));
  };
  const publish = (item: Item, patch: Partial<GitOperationView>, store = true): void => {
    item.view = { ...item.view, ...patch };
    if (item.publishTimer !== null) {
      clearTimeout(item.publishTimer);
      item.publishTimer = null;
    }
    show(item.view);
    if (store) record(item.view);
    emit();
  };
  const publishSoon = (item: Item): void => {
    if (item.publishTimer !== null) return;
    item.publishTimer = setTimeout(() => {
      item.publishTimer = null;
      show(item.view);
      emit();
    }, limits.publishMs);
  };

  const finish = (item: Item, patch: Partial<GitOperationView>): void => {
    for (const timer of item.timers) clearTimeout(timer);
    item.timers = [];
    item.process = null;
    fs.rmSync(operationDir(item.view.id), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    helper.end(item.view.id);
    publish(item, { waitsFor: null, endedAt: Date.now(), ...patch });
    active.delete(item.view.id);
    items.delete(item.view.id);
    item.done(item.view);
    pump();
  };

  const handlers = (item: Item): OperationHandlers => ({
    output(text) {
      const output = collapseOutput(item.view.output + text);
      const progress = progressOf(output) ?? (item.view.progress?.phase === quietPhase ? null : item.view.progress);
      item.lastOutput = Date.now();
      item.view = { ...item.view, output, progress };
      publishSoon(item);
    },
    exit(code, lost) {
      if (!items.has(item.view.id)) return;
      const output = item.view.output;
      if (item.canceled) return finish(item, { state: 'canceled', code });
      if (item.timedOut) return finish(item, { state: 'failed', failure: 'timeout', code, output: collapseOutput(`${output}\nGit ran longer than its time limit, and the Harness stopped it.\n`) });
      if (lost) return finish(item, { state: 'unknown', code: null, output: collapseOutput(`${output}\nThe Harness lost this operation, so its result is not known.\n`) });
      if (code === 0) return finish(item, { state: 'done', code, progress: null });
      const failure = failureOf(output);
      if (failure === 'locked' && item.start !== null && shortIndexKinds.has(item.view.kind) && item.tries < limits.lockTries) {
        item.process = null;
        item.timers.push(setTimeout(() => (item.canceled ? finish(item, { state: 'canceled' }) : launch(item, item.view.survives)), limits.lockGapMs));
        return;
      }
      finish(item, { state: 'failed', failure, code });
    },
  });

  const arm = (item: Item, network: boolean): void => {
    const left = (network ? limits.networkMs : limits.localMs) - (Date.now() - item.view.startedAt);
    item.timers.push(
      setTimeout(
        () => {
          item.timedOut = true;
          item.process?.kill();
        },
        Math.max(0, left),
      ),
    );
    if (!network) return;
    const check = setInterval(() => {
      if (item.process === null || Date.now() - item.lastOutput < limits.quietMs || item.view.progress?.phase === quietPhase) return;
      publish(item, { progress: { phase: quietPhase, percent: null } }, false);
    }, Math.max(50, limits.quietMs / 10));
    item.timers.push(check);
  };

  function launch(item: Item, survives: boolean): void {
    const start = item.start;
    if (start === null) return;
    item.tries++;
    try {
      writeSteps(operationDir(item.view.id), start.steps);
    } catch (error) {
      finish(item, { state: 'failed', failure: 'other', output: `The steps of the operation could not be written: ${(error as Error).message}\n` });
      return;
    }
    if (item.tries > 1) publish(item, { output: collapseOutput(`${item.view.output}Another git process holds the lock. Try ${item.tries} of ${limits.lockTries}.\n`) }, false);
    item.lastOutput = Date.now();
    item.process = startOperation({ id: item.view.id, folder: start.folder, label: start.title, dir: operationDir(item.view.id), env: operationEnv(start.automatic === true, helper.env(item.view.id, start.automatic === true, start.plan)) }, survives ? host : null, handlers(item));
  }

  async function begin(item: Item): Promise<void> {
    const start = item.start;
    if (start === null) return;
    publish(item, { state: 'running', waitsFor: null, startedAt: Date.now() });
    if (!fs.existsSync(start.folder)) return finish(item, { state: 'failed', failure: 'other', output: `The folder ${start.folder} is not there.\n` });
    if (start.expect !== undefined) {
      const moved = movedText(start.expect, await headOf(start.folder));
      if (moved !== null) return finish(item, { state: 'failed', failure: 'moved', output: moved });
    }
    if (item.canceled) return finish(item, { state: 'canceled' });
    const survives = host !== null && (await host.commandEnv().catch(() => false));
    if (item.canceled) return finish(item, { state: 'canceled' });
    publish(item, { survives }, false);
    arm(item, start.network);
    launch(item, survives);
  }

  function pump(): void {
    const ahead = new Map<string, string>();
    const networks = new Map<string, string>();
    for (const item of active.values()) {
      ahead.set(item.worktree, item.view.title);
      if (item.start?.network === true && item.common !== null) networks.set(item.common, item.view.title);
    }
    let room = limits.all - active.size;
    for (const item of [...queue]) {
      const before = ahead.get(item.worktree) ?? (item.start?.network === true && item.common !== null ? networks.get(item.common) : undefined) ?? null;
      const waitsFor = before ?? (item.ready && room <= 0 ? 'other operations' : null);
      if (!item.ready || waitsFor !== null) {
        if (item.view.waitsFor !== waitsFor) publish(item, { waitsFor }, false);
        ahead.set(item.worktree, item.view.title);
        continue;
      }
      queue.splice(queue.indexOf(item), 1);
      active.set(item.view.id, item);
      ahead.set(item.worktree, item.view.title);
      if (item.start?.network === true && item.common !== null) networks.set(item.common, item.view.title);
      room--;
      void begin(item).catch((error: unknown) => finish(item, { state: 'failed', failure: 'other', output: `${error instanceof Error ? error.message : String(error)}\n` }));
    }
  }

  const newItem = (view: GitOperationView, start: GitOperationStart | null, done: (view: GitOperationView) => void): Item => ({
    view,
    start,
    worktree: keyOf(view.folder),
    common: null,
    ready: start?.network !== true,
    process: null,
    canceled: false,
    timedOut: false,
    tries: 0,
    timers: [],
    lastOutput: Date.now(),
    publishTimer: null,
    done,
  });

  function load(): Item[] {
    if (db === undefined) return [];
    try {
      db.prepare('DELETE FROM git_operations WHERE started < ?').run(Date.now() - keptDays * dayMs);
      const rows = db.prepare('SELECT id, folder, kind, title, command, automatic, started, ended, state, failure, code, output FROM git_operations ORDER BY started DESC LIMIT ?').all(keptViews) as unknown as Row[];
      const open: Item[] = [];
      views = rows.map((row) => {
        const view = viewOf(row);
        if (view.endedAt !== null) return view;
        if (view.state === 'waiting') {
          const ended = { ...view, state: 'canceled' as const, endedAt: Date.now(), output: 'The Harness restarted before the operation started.\n' };
          record(ended);
          return ended;
        }
        const item = newItem({ ...view, state: 'running', survives: true }, null, () => {});
        items.set(item.view.id, item);
        active.set(item.view.id, item);
        open.push(item);
        return item.view;
      });
      return open;
    } catch {
      return [];
    }
  }

  async function attach(open: Item[]): Promise<void> {
    const running = host === null ? [] : await host.list(true).catch(() => []);
    for (const item of open) {
      if (host === null || !running.some((command) => command.id === item.view.id)) {
        finish(item, { state: 'unknown', output: collapseOutput(`${item.view.output}The Harness restarted while the operation ran, so its result is not known.\n`) });
        continue;
      }
      arm(item, true);
      item.process = attachOperation(item.view.id, host, handlers(item));
    }
    if (open.length > 0) emit();
  }

  const open = load();
  if (open.length > 0) void attach(open);

  async function checkLock(folder: string): Promise<RepoLock | null> {
    const gitDir = await meta(folder, ['rev-parse', '--absolute-git-dir']);
    if (gitDir === null) return null;
    const lock = path.join(gitDir, 'index.lock');
    const stat = fs.statSync(lock, { throwIfNoEntry: false });
    if (stat === undefined) return null;
    return { path: lock, age: Math.max(0, Date.now() - stat.mtimeMs), ...(await gitWork(folder, stat.mtimeMs)) };
  }

  return {
    run(start) {
      const id = randomUUID();
      const command = start.steps.map((step) => [step.program ?? 'git', ...step.args].join(' ')).join(' && ').replaceAll('{input}', '<file>').replace(/\{(?:old-)?stash:([0-9a-f]{7})[0-9a-f]*\}/g, '$1');
      return new Promise((resolve) => {
        const item = newItem(
          { id, folder: start.folder, kind: start.kind, title: start.title, command, state: 'waiting', waitsFor: null, failure: null, startedAt: Date.now(), endedAt: null, code: null, progress: null, output: '', automatic: start.automatic === true, survives: false },
          start,
          resolve,
        );
        items.set(id, item);
        queue.push(item);
        publish(item, {});
        if (!item.ready) {
          void meta(start.folder, ['rev-parse', '--path-format=absolute', '--git-common-dir']).then((common) => {
            item.common = keyOf(common ?? start.folder);
            item.ready = true;
            pump();
          });
        }
        pump();
      });
    },
    async cancel(id) {
      const item = items.get(id);
      if (item === undefined) return;
      item.canceled = true;
      const waiting = queue.indexOf(item);
      if (waiting !== -1) {
        queue.splice(waiting, 1);
        items.delete(id);
        finish(item, { state: 'canceled' });
        return;
      }
      item.process?.kill();
      item.timers.push(setTimeout(() => items.has(id) && finish(item, { state: 'canceled' }), cancelGraceMs));
    },
    operations: list,
    prompts: helper.prompts,
    subscribePrompts: helper.subscribePrompts,
    answer: helper.answer,
    subscribeOperations(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    locks: {
      check: checkLock,
      async remove(folder, sure = false) {
        const lock = await checkLock(folder);
        if (lock === null) return { error: 'The Repo has no index.lock file.' };
        if (lock.age < limits.lockAgeMs) return { error: 'The lock is newer than 10 s. Another git process may still work. Try again.' };
        if (lock.gitRuns || (lock.older.length > 0 && !sure)) return { error: 'A git process runs. Wait until it ends, then try again.' };
        try {
          fs.rmSync(lock.path);
          return { error: null };
        } catch (error) {
          return { error: `The lock could not be removed: ${(error as Error).message}` };
        }
      },
    },
  };

  async function gitWork(folder: string, written: number): Promise<{ gitRuns: boolean; older: number[] }> {
    if (options.processes === undefined || [...active.values()].some((item) => item.worktree === keyOf(folder))) return { gitRuns: true, older: [] };
    try {
      const running = [...(await options.processes()).values()].filter((fact) => /^git(?:-[\w.-]+)?\.exe$/i.test(fact.name));
      const later = running.some((fact) => fact.start === null) ? await options.processes() : null;
      const starts = running.flatMap((fact) => (fact.start !== null ? [startMs(fact.start)] : later?.get(fact.pid)?.name === fact.name ? [0] : []));
      return { gitRuns: false, older: starts.filter((start) => start <= written + 1000).sort((a, b) => a - b) };
    } catch {
      return { gitRuns: true, older: [] };
    }
  }
}
