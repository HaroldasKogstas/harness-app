import { useState } from 'react';
import type { GitUi, RegionProps } from '../Page.tsx';
import { confirm, plans } from '../confirm.tsx';
import { openDialog } from '../dialog/host.tsx';
import { errorText, type Changed } from '../FileList.tsx';
import { ignorePattern } from './ignore.ts';
import { moving } from './moves.ts';

export type Side = 'unstaged' | 'staged' | 'conflicted';

const usable = (files: readonly Changed[]): Changed[] => files.filter((file) => file.status !== '!');

export const pathsOf = (files: readonly Changed[]): string[] => [...new Set(usable(files).flatMap((file) => (file.oldPath === null ? [file.path] : [file.path, file.oldPath])))];

const tracked = (files: readonly Changed[]): string[] => usable(files).flatMap((file) => (file.status === '?' || file.status === 'A' ? [] : [file.path]));

async function guarded(api: GitUi, work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (error) {
    api.notice(errorText(error));
  }
}

function refusedNotice(api: GitUi, refused: ReadonlyArray<{ path: string; reason: string }>): void {
  if (refused.length === 0) return;
  const first = refused[0] as { path: string; reason: string };
  api.notice(refused.length === 1 ? `${first.path} was not discarded. ${first.reason}` : `${refused.length} files were not discarded. ${first.path}: ${first.reason}`);
}

export function movePaths({ api, page }: RegionProps, side: Side, paths: readonly string[]): Promise<void> {
  const repo = page.repo;
  if (repo === null || paths.length === 0 || side === 'conflicted') return Promise.resolve();
  return moving(repo, side, paths, () => guarded(api, () => api.call(side === 'unstaged' ? 'stage' : 'unstage', { repo, paths: [...paths] })));
}

export const moveFiles = (region: RegionProps, side: Side, files: readonly Changed[]): Promise<void> => movePaths(region, side, pathsOf(files));

export function moveAll({ api, page }: RegionProps, side: 'unstaged' | 'staged', shown: readonly Changed[] = []): Promise<void> {
  const repo = page.repo;
  if (repo === null) return Promise.resolve();
  return moving(repo, side, pathsOf(shown), () => guarded(api, () => api.call(side === 'unstaged' ? 'stage' : 'unstage', { repo, all: true })));
}

const sessionsOf = (api: GitUi, repo: string): Promise<string[]> => api.call('sessionsHere', { repo }).then(
  (answer) => answer.names,
  () => [],
);

export function discardFiles({ api, page }: RegionProps, side: Side, files: readonly Changed[]): Promise<void> {
  const repo = page.repo;
  const paths = pathsOf(files);
  if (repo === null || paths.length === 0 || side === 'conflicted') return Promise.resolve();
  const staged = side === 'staged';
  return guarded(api, async () => {
    const [plan, sessions] = await Promise.all([api.call('discardPlan', { repo, paths, staged }), sessionsOf(api, repo)]);
    const left = plan.refused ?? [];
    if (plan.files.length === 0) return left.length > 0 ? refusedNotice(api, left) : api.notice('These files have no changes to discard.');
    if (!(await confirm(plans.discard(plan.files, 'files', sessions)))) return;
    const answer = await api.call('discard', { repo, paths: plan.files.map((file) => file.path), staged });
    refusedNotice(api, [...left, ...answer.refused]);
  });
}

export function discardAll({ api, page }: RegionProps): Promise<void> {
  const repo = page.repo;
  if (repo === null) return Promise.resolve();
  return guarded(api, async () => {
    const [plan, sessions] = await Promise.all([api.call('discardPlan', { repo, all: true, staged: false }), sessionsOf(api, repo)]);
    const left = plan.refused ?? [];
    if (plan.files.length === 0) return left.length > 0 ? refusedNotice(api, left) : api.notice('The working tree has no changes to discard.');
    const untracked = plan.files.filter((file) => file.untracked).length;
    const counts = plans.discardAll(plan.files.length - untracked, untracked, sessions);
    if (!(await confirm({ ...counts, items: [...counts.items, ...plans.discard(plan.files).items] }))) return;
    const answer = await api.call('discard', { repo, paths: plan.files.map((file) => file.path), staged: false });
    refusedNotice(api, [...left, ...answer.refused]);
  });
}

export function ignoreFiles({ api, page }: RegionProps, pattern: string, file: 'gitignore' | 'exclude', untrack: readonly string[]): Promise<void> {
  const repo = page.repo;
  if (repo === null) return Promise.resolve();
  return guarded(api, () => api.call('ignore', { repo, pattern, file, untrack: [...untrack] }));
}

function IgnoreDialog({ region, files, close }: { region: RegionProps; files: readonly Changed[]; close(): void }) {
  const { api } = region;
  const first = files[0];
  const [pattern, setPattern] = useState(first === undefined ? '' : ignorePattern(first.path, 'file'));
  const [target, setTarget] = useState<'gitignore' | 'exclude'>('gitignore');
  const untrack = tracked(files);
  const run = async (): Promise<void> => {
    await ignoreFiles(region, pattern, target, untrack);
    close();
  };
  return (
    <api.Dialog
      title="Ignore a pattern"
      onClose={close}
      footer={
        <>
          <button type="button" onClick={close} className="btn btn-secondary">
            Cancel
          </button>
          <api.BusyButton className="btn btn-primary" disabled={pattern.trim() === ''} busyText="Ignore…" onClick={run}>
            Ignore
          </api.BusyButton>
        </>
      }
    >
      <label className="flex flex-col gap-1">
        <span>Pattern</span>
        <input autoFocus aria-label="Pattern" className="field h-7 font-mono" value={pattern} onChange={(event) => setPattern(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && pattern.trim() !== '' && void run()} />
      </label>
      <div role="radiogroup" aria-label="Where" className="flex flex-col gap-1">
        <api.Radio name="git-ignore-file" checked={target === 'gitignore'} onChange={() => setTarget('gitignore')}>
          .gitignore of the Repo (shared with the team)
        </api.Radio>
        <api.Radio name="git-ignore-file" checked={target === 'exclude'} onChange={() => setTarget('exclude')}>
          .git/info/exclude (only on this PC)
        </api.Radio>
      </div>
      {untrack.length > 0 && <p className="text-muted">{untrack.length === 1 ? `git tracks ${untrack[0]}. It stops being tracked, and the file stays.` : `git tracks ${untrack.length} of these files. They stop being tracked, and the files stay.`}</p>}
    </api.Dialog>
  );
}

export function openIgnore(region: RegionProps, files: readonly Changed[]): void {
  openDialog((close) => <IgnoreDialog region={region} files={files} close={close} />);
}
