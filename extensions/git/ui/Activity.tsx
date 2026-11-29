import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react';
import { sortRows, type GitOperationView } from '@harness/extension-api';
import { confirm, plans } from './confirm.tsx';
import type { GitUi, RegionProps } from './Page.tsx';
import { usePaneValue } from './Split.tsx';
import { dialogOpen, openDialog } from './dialog/host.tsx';
import { CommandLine, failureShown, OutputText } from './dialog/parts.tsx';
import { repoFacts } from './merge/facts.ts';

type Shown = { open: boolean; focus: string | null };

let shown: Shown = { open: false, focus: null };
const listeners = new Set<() => void>();

const setShown = (next: Shown): void => {
  shown = next;
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function openActivity(focus: string | null = null): void {
  setShown({ open: true, focus });
}

export function closeActivity(): void {
  setShown({ open: false, focus: null });
}

export const repoOf = (folder: string): string => folder.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase();

const nameOf = (folder: string): string => folder.split(/[\\/]/).filter((part) => part !== '').pop() ?? folder;

const failureNames: Record<NonNullable<GitOperationView['failure']>, string> = { locked: 'Locked', conflict: 'Conflict', auth: 'Sign-in needed', rejected: 'Rejected', moved: 'Repo changed', timeout: 'Out of time', other: 'Failed' };

const failureHints: Record<NonNullable<GitOperationView['failure']>, string> = {
  locked: 'Another git process works in this Repo. Try again.',
  conflict: 'Git stopped on a conflict. Resolve the conflicts, then continue or abort.',
  auth: 'Git could not sign in to the remote. Sign in with Git Credential Manager or load your ssh key, then try again.',
  rejected: 'The remote refused the push. Pull first, then push again.',
  moved: '',
  timeout: 'Git ran longer than its time limit, and the Harness stopped it.',
  other: '',
};

const serverOnly = 'This operation runs in the engine server. A restart of the engine server stops it. After the next Full restart, operations run in the Session host and continue over a restart.';

export function lineText(operation: GitOperationView): string {
  if (operation.state === 'waiting') return operation.waitsFor === null ? `${operation.title}: waits` : `${operation.title}: Waits for: ${operation.waitsFor}`;
  const progress = operation.progress;
  if (progress === null) return `${operation.title}...`;
  return `${operation.title}: ${progress.phase}${progress.percent === null ? '' : ` ${progress.percent}%`}`;
}

function resultText(operation: GitOperationView): string {
  if (operation.state === 'running') return operation.progress?.percent == null ? 'Runs' : `Runs, ${operation.progress.percent}%`;
  if (operation.state === 'waiting') return operation.waitsFor === null ? 'Waits' : `Waits for: ${operation.waitsFor}`;
  if (operation.state === 'failed') return failureNames[operation.failure ?? 'other'];
  return { done: 'Done', canceled: 'Canceled', unknown: 'Unknown' }[operation.state];
}

function duration(ms: number): string {
  const seconds = Math.max(0, ms) / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ${Math.floor(seconds % 60)} s`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

function startText(time: number): string {
  const date = new Date(time);
  return date.toDateString() === new Date().toDateString() ? date.toLocaleTimeString() : date.toLocaleString();
}

async function removeLock(api: GitUi, repo: string): Promise<void> {
  const { lock } = await api.call('lockPlan', { repo });
  if (lock === null) {
    api.notice('The Repo has no index.lock file now. Try the operation again.');
    return;
  }
  if (lock.age < 10_000 || lock.gitRuns) {
    api.notice('A git process may still hold the lock. Wait, then try again.');
    return;
  }
  if (!(await confirm(plans.removeLock(lock.age)))) return;
  const { error } = await api.call('removeLock', { repo });
  if (error !== null) api.notice(error);
}

const pageLoaded = Date.now();
const noticed = new Set<string>();
const failureWaitMs = 500;

const lockGone = (lock: { age: number; gitRuns: boolean } | null): boolean => lock !== null && lock.age >= 10_000 && !lock.gitRuns;

export function FailureDialog({ api, operation, onClose }: { api: GitUi; operation: GitOperationView; onClose(): void }) {
  const repo = repoOf(operation.folder);
  const [lock, setLock] = useState(false);
  useEffect(() => {
    if (operation.failure !== 'locked') return;
    let live = true;
    api.call('lockPlan', { repo }).then(
      ({ lock: found }) => live && setLock(lockGone(found)),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [api, repo, operation.failure]);
  const hint = failureHints[operation.failure ?? 'other'];
  return (
    <api.Dialog
      title={`${operation.title} failed`}
      onClose={onClose}
      wide
      footer={
        <>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              onClose();
              openActivity(operation.id);
            }}
          >
            Show in the Activity log
          </button>
          {operation.output.trim() !== '' && (
            <button type="button" className="btn btn-secondary" onClick={() => api.copy(operation.output)}>
              Copy the output
            </button>
          )}
          {lock && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                onClose();
                void removeLock(api, repo);
              }}
            >
              Remove the lock
            </button>
          )}
          <button type="button" autoFocus className="btn btn-primary" onClick={onClose}>
            Close
          </button>
        </>
      }
    >
      <p data-testid="git-failure-text" className="text-text">
        {`${operation.title} failed in ${nameOf(operation.folder)}.`}
        {hint === '' ? '' : ` ${hint}`}
      </p>
      <CommandLine command={operation.command} />
      <OutputText output={operation.output === '' ? 'git gave no output.' : operation.output} className="max-h-[50vh] min-h-24" />
    </api.Dialog>
  );
}

function useFailures(api: GitUi, operations: readonly GitOperationView[] | undefined): void {
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending) clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    for (const operation of operations ?? []) {
      if (operation.state !== 'failed' || operation.automatic || operation.endedAt === null || operation.endedAt < pageLoaded || noticed.has(operation.id)) continue;
      noticed.add(operation.id);
      if (operation.kind === 'commit') continue;
      const check = (): void => {
        if (failureShown(operation.id)) return;
        if (operation.failure === 'conflict') {
          if (repoFacts(repoOf(operation.folder))?.state == null) api.notice(`${operation.title} stopped on a conflict in ${nameOf(operation.folder)}. Resolve the conflicts in Local Changes.`);
          return;
        }
        if (dialogOpen()) {
          later();
          return;
        }
        openDialog((close) => <FailureDialog api={api} operation={operation} onClose={close} />);
      };
      const later = (): void => {
        const timer = setTimeout(() => {
          timers.current.delete(timer);
          check();
        }, failureWaitMs);
        timers.current.add(timer);
      };
      later();
    }
  }, [api, operations]);
}

const clickables = 'button, a, input, textarea, [role="button"], [role="combobox"], [role="menuitem"]';

export function OperationLine({ api, page, children }: RegionProps & { children: ReactNode }) {
  const operations = api.useData('operations');
  const mine = page.repo === null ? [] : (operations ?? []).filter((operation) => operation.endedAt === null && repoOf(operation.folder) === page.repo);
  const current = mine.find((operation) => operation.state === 'running') ?? mine[0];
  if (current === undefined) {
    const open = (event: MouseEvent<HTMLDivElement>): void => {
      if (event.target instanceof Element && event.target.closest(clickables) !== null) return;
      openActivity();
    };
    return (
      <div data-git-activity-toggle="" title="Click to open the Activity log" onClick={open} className="flex h-full min-w-0 flex-1 cursor-pointer items-center justify-center">
        {children}
      </div>
    );
  }
  return (
    <button type="button" data-git-activity-toggle="" data-testid="git-operation-line" title="Open the Activity log" onClick={() => openActivity(current.id)} className="flex h-full min-w-0 flex-1 items-center justify-center gap-2 text-text">
      <api.Spinner />
      <span className="min-w-0 truncate">{lineText(current)}</span>
      {mine.length > 1 && <span className="flex-none text-faint">{`+${mine.length - 1} more`}</span>}
    </button>
  );
}

function useNow(ticking: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);
  return ticking ? now : Date.now();
}

type Rect = { top: number; right: number; bottom: number; width: number };

function usePageRect(anchor: { current: HTMLElement | null }, open: boolean): Rect | null {
  const [rect, setRect] = useState<Rect | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const page = anchor.current?.closest<HTMLElement>('[data-testid="git-page"]');
    if (page == null) return;
    const measure = (): void => {
      const box = page.getBoundingClientRect();
      const toolbar = page.querySelector('[role="toolbar"]')?.getBoundingClientRect();
      setRect({ top: toolbar?.bottom ?? box.top, right: window.innerWidth - box.right, bottom: window.innerHeight - box.bottom, width: box.width });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(page);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [anchor, open]);
  return rect;
}

const shownOutput = 20_000;
const activityLeast = 360;

function OperationRow({ api, operation, now, open, focus, onToggle }: { api: GitUi; operation: GitOperationView; now: number; open: boolean; focus: boolean; onToggle(): void }) {
  const row = useRef<HTMLTableRowElement>(null);
  const [canceling, setCanceling] = useState(false);
  useEffect(() => {
    if (focus) row.current?.scrollIntoView({ block: 'nearest' });
  }, [focus]);
  const live = operation.endedAt === null;
  const failed = operation.state === 'failed' || operation.state === 'unknown';
  const hint = operation.state === 'failed' ? failureHints[operation.failure ?? 'other'] : '';
  const output = operation.output.length > shownOutput ? operation.output.slice(-shownOutput) : operation.output;
  return (
    <>
      <tr ref={row} data-testid="git-activity-row" className={`border-t border-line ${focus ? 'bg-active' : ''}`}>
        <td className="py-1 pr-2 pl-3">
          <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-w-0 items-center gap-1.5 text-left text-text">
            <span aria-hidden="true" className="w-3 flex-none text-faint">
              {open ? '▾' : '▸'}
            </span>
            {live && <api.Spinner />}
            <span className="truncate">{operation.title}</span>
          </button>
        </td>
        <td className="truncate py-1 pr-2 text-muted" title={operation.folder}>
          {nameOf(operation.folder)}
        </td>
        <td className="py-1 pr-2 whitespace-nowrap text-muted">{startText(operation.startedAt)}</td>
        <td className="py-1 pr-2 whitespace-nowrap text-muted tabular-nums">{duration((operation.endedAt ?? now) - operation.startedAt)}</td>
        <td className={`py-1 pr-3 whitespace-nowrap ${failed ? 'text-red' : operation.state === 'done' ? 'text-green' : 'text-muted'}`}>{resultText(operation)}</td>
      </tr>
      {open && (
        <tr data-testid="git-activity-detail">
          <td colSpan={5} className="px-3 pb-3">
            <div className="flex flex-col gap-2 rounded-[3px] border border-line bg-well p-2">
              <code className="font-mono text-[12px] break-all text-muted select-text">{operation.command}</code>
              {operation.state === 'running' && !operation.survives && <p className="text-faint">{serverOnly}</p>}
              {hint !== '' && <p className="text-text">{hint}</p>}
              <div className="flex flex-wrap gap-2">
                {live && (
                  <api.BusyButton
                    type="button"
                    busy={canceling}
                    busyText="Canceling…"
                    onClick={async () => {
                      setCanceling(true);
                      await api.call('cancelOperation', { id: operation.id }).finally(() => setCanceling(false));
                    }}
                    className="btn btn-secondary h-7"
                  >
                    Cancel
                  </api.BusyButton>
                )}
                {operation.state === 'failed' && operation.failure === 'locked' && (
                  <button type="button" onClick={() => void removeLock(api, repoOf(operation.folder))} className="btn btn-secondary h-7">
                    Remove the lock
                  </button>
                )}
                {operation.output !== '' && (
                  <button type="button" onClick={() => api.copy(operation.output)} className="btn btn-secondary h-7">
                    Copy the output
                  </button>
                )}
              </div>
              {output === '' ? (
                <p className="text-faint">{live ? 'No output yet.' : 'No output.'}</p>
              ) : (
                <pre data-testid="git-activity-output" className="max-h-64 overflow-auto font-mono text-[12px] whitespace-pre-wrap text-text select-text">
                  {output}
                </pre>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

const sortList = 'git.activity';

const sortColumns = {
  name: (operation: GitOperationView) => operation.title,
  repo: (operation: GitOperationView) => nameOf(operation.folder),
  start: (operation: GitOperationView) => operation.startedAt,
  time: (operation: GitOperationView) => (operation.endedAt ?? Date.now()) - operation.startedAt,
  result: (operation: GitOperationView) => resultText(operation),
};

function OperationTable({ api, label, rows, now, detail, focus }: { api: GitUi; label: string; rows: readonly GitOperationView[]; now: number; detail: boolean; focus: string | null }) {
  const sort = api.useListSort(sortList);
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  if (rows.length === 0) return <p className="px-3 py-2 text-faint">No operations yet.</p>;
  const sorted = sortRows(rows, sort ?? { by: 'start', direction: 'desc' }, sortColumns);
  const toggle = (id: string): void => setToggled((current) => new Set(current.has(id) ? [...current].filter((item) => item !== id) : [...current, id]));
  return (
    <table aria-label={label} className="w-full table-fixed text-left">
      <colgroup>
        <col />
        <col className="w-[18%]" />
        <col className="w-[17%]" />
        <col className="w-[13%]" />
        <col className="w-[19%]" />
      </colgroup>
      <thead className="text-muted">
        <tr>
          <api.SortHeader list={sortList} column="name" first="asc" className="py-1 pr-2 pl-3 font-normal">
            Name
          </api.SortHeader>
          <api.SortHeader list={sortList} column="repo" first="asc" className="py-1 pr-2 font-normal">
            Repo
          </api.SortHeader>
          <api.SortHeader list={sortList} column="start" className="py-1 pr-2 font-normal">
            Start
          </api.SortHeader>
          <api.SortHeader list={sortList} column="time" className="py-1 pr-2 font-normal">
            Time
          </api.SortHeader>
          <api.SortHeader list={sortList} column="result" first="asc" className="py-1 pr-3 font-normal">
            Result
          </api.SortHeader>
        </tr>
      </thead>
      <tbody>
        {sorted.map((operation) => (
          <OperationRow key={operation.id} api={api} operation={operation} now={now} open={detail !== toggled.has(operation.id) || focus === operation.id} focus={focus === operation.id} onToggle={() => toggle(operation.id)} />
        ))}
      </tbody>
    </table>
  );
}

export function ActivityLog({ api }: RegionProps) {
  const state = useSyncExternalStore(subscribe, () => shown);
  const operations = api.useData('operations');
  const detail = api.useSetting('activityDetail');
  const anchor = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [automaticOpen, setAutomaticOpen] = useState(false);
  const rect = usePageRect(anchor, state.open);
  const saved = usePaneValue(api, 'activity.width');
  const [widthDrag, setWidthDrag] = useState<number | null>(null);
  const width = rect === null ? 0 : Math.min(rect.width, Math.max(activityLeast, widthDrag ?? saved.value ?? 680));
  const all = operations ?? [];
  const now = useNow(state.open && all.some((operation) => operation.endedAt === null));
  useFailures(api, operations);
  api.usePopup(state.open ? closeActivity : null, () => [panel.current, ...document.querySelectorAll('[data-git-activity-toggle], [role="dialog"]')]);
  const manual = all.filter((operation) => !operation.automatic);
  const automatic = all.filter((operation) => operation.automatic);
  const focusAutomatic = state.focus !== null && automatic.some((operation) => operation.id === state.focus);
  return (
    <>
      <span ref={anchor} hidden />
      {state.open && rect !== null && (
        <aside
          ref={panel}
          aria-label="Activity log"
          data-testid="git-activity-log"
          style={{ top: rect.top, right: rect.right, bottom: rect.bottom, width }}
          className="fixed z-30 flex flex-col border-l border-line2 bg-raised shadow-(--shadow-float)"
        >
          <api.ResizeEdge label="Width of the Activity log" side="left" size={width} limits={{ min: Math.min(activityLeast, rect.width), max: rect.width, initial: 680 }} onDrag={setWidthDrag} onSize={saved.set} className="absolute inset-y-0 -left-1 z-10 w-1.5" testId="git-activity-edge" />
          <div className="flex h-9 flex-none items-center gap-2 border-b border-line px-3">
            <h2 className="min-w-0 flex-1 truncate font-normal text-text">Activity log</h2>
            <button type="button" aria-label="Close the Activity log" onClick={closeActivity} className="btn btn-plain h-7 px-2">
              ×
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <OperationTable api={api} label="Git operations" rows={manual} now={now} detail={detail} focus={state.focus} />
            {automatic.length > 0 && (
              <section aria-label="Automatic fetches" className="border-t border-line">
                <button type="button" aria-expanded={automaticOpen || focusAutomatic} onClick={() => setAutomaticOpen(!automaticOpen)} className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-muted">
                  <span aria-hidden="true" className="w-3 text-faint">
                    {automaticOpen || focusAutomatic ? '▾' : '▸'}
                  </span>
                  {`Automatic fetches (${automatic.length})`}
                </button>
                {(automaticOpen || focusAutomatic) && <OperationTable api={api} label="Automatic fetches" rows={automatic} now={now} detail={detail} focus={state.focus} />}
              </section>
            )}
          </div>
        </aside>
      )}
    </>
  );
}
