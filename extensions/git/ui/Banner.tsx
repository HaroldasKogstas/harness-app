import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { RegionProps } from './Page.tsx';
import { keepLast } from './kept.ts';
import { BisectBar } from './bisect/BisectBar.tsx';
import { registerCommand } from './commands.ts';
import { showCommit } from './CommitList.tsx';
import { useFocusBack } from './dialog/focus-back.ts';
import { stepState } from './merge/actions.tsx';
import { noteRepo, repoFacts } from './merge/facts.ts';

type Names = { ours: string | null; theirs: string | null; commit: { sha: string; subject: string } | null; done: number };

const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;

function Name({ children }: { children: ReactNode }) {
  return <span className="text-acc">'{children}'</span>;
}

export function Banner(region: RegionProps) {
  const { api, page, setPage } = region;
  const repo = page.repo;
  const data = keepLast('repo', repo, api.useData('repo', repo));
  const refs = api.useData('refs', repo);
  noteRepo(repo, data, refs);
  const state = data?.state ?? null;
  const [names, setNames] = useState<Names | null>(null);
  useFocusBack(state !== null);
  const stamp = state === null ? null : `${state.kind}:${state.step ?? ''}:${state.commit ?? ''}:${data?.head.sha ?? ''}`;
  useEffect(() => {
    setNames(null);
    if (repo === null || stamp === null || state?.kind === 'bisect') return;
    let live = true;
    api.call('stateNames', { repo }).then(
      (answer) => live && setNames(answer),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [api, repo, stamp]);
  const latest = useRef(region);
  latest.current = region;
  useEffect(() => {
    const active = (): boolean => {
      const kind = repoFacts(latest.current.page.repo)?.state?.kind;
      return kind !== undefined && kind !== 'bisect';
    };
    const offs = [registerCommand('continue', { when: active, run: () => stepState(latest.current, 'continue') }), registerCommand('abort', { when: active, run: () => stepState(latest.current, 'abort') })];
    return () => {
      for (const off of offs) off();
    };
  }, []);
  if (repo === null || data == null || state === null) return null;
  if (state.kind === 'bisect') return <BisectBar {...region} />;

  const conflicts = data.counts.conflicted;
  const commit = names?.commit ?? (state.commit === null ? null : { sha: state.commit, subject: '' });
  const link =
    commit === null ? null : (
      <button type="button" onClick={() => showCommit(region, commit.sha)} title="Show the commit" className="group/link">
        <span className="font-mono text-sm text-acc group-hover/link:underline">{commit.sha.slice(0, 7)}</span>
        {commit.subject === '' ? '' : ` ${commit.subject}`}
      </button>
    );
  const step = state.step !== null && state.total !== null ? `: step ${state.step} of ${state.total}` : '';
  const stopped = state.kind === 'rebase' && state.edit === true && conflicts === 0;
  const text: Record<typeof state.kind, ReactNode> = {
    merge: (
      <>
        Merging <Name>{names?.theirs ?? '...'}</Name> into <Name>{names?.ours ?? data.head.branch ?? 'HEAD'}</Name>
      </>
    ),
    rebase: stopped ? (
      <>
        Rebasing <Name>{names?.theirs ?? data.head.branch ?? 'HEAD'}</Name>
        {step}. Stopped to edit
      </>
    ) : (
      <>
        Rebasing <Name>{names?.theirs ?? data.head.branch ?? 'HEAD'}</Name> on <Name>{names?.ours ?? state.onto?.slice(0, 7) ?? '...'}</Name>
        {step}
      </>
    ),
    'cherry-pick': <>Cherry-picking</>,
    revert: <>Reverting</>,
    am: <>Applying a patch series{state.step !== null && state.total !== null ? `: patch ${state.step} of ${state.total}` : ''}</>,
  };
  const off = conflicts > 0 ? 'Resolve the conflicts first.' : undefined;
  const button = (label: string, run: () => Promise<void>, primary = false, disabled?: string) => (
    <api.BusyButton className={`btn ${primary ? 'btn-primary' : 'btn-secondary'} h-6 px-2 text-sm`} disabled={disabled !== undefined} title={disabled ?? label} busyText={`${label}…`} onClick={run}>
      {label}
    </api.BusyButton>
  );
  return (
    <section aria-label="In-progress state" data-testid="git-banner" className="@container/gitstate flex h-9 flex-none items-center gap-3 border-t border-l-2 border-line border-l-acc2 bg-raised px-3 text-base">
      <span className="flex min-w-0 flex-1 text-text">
        <span className="min-w-0 truncate">
          {text[state.kind]}
          {state.kind !== 'merge' && link !== null && <span className="text-muted">, {link}</span>}
          {stopped ? '' : '. '}
        </span>
        {!stopped && (
          <span className="flex-none pl-1.5">
            {conflicts > 0 ? (
              <>
                <button type="button" title="Show the conflicts in Local Changes" onClick={() => setPage({ view: 'changes' })} className="underline decoration-dotted underline-offset-2 hover:text-acc">
                  Fix {plural(conflicts, 'conflict')}
                </button>
                <span className="@max-[700px]/gitstate:hidden"> and then continue.</span>
              </>
            ) : (
              'All conflicts fixed.'
            )}
          </span>
        )}
      </span>
      {state.kind !== 'merge' && button('Continue', () => stepState(region, 'continue'), true, off)}
      {state.kind !== 'merge' && button('Skip', () => stepState(region, 'skip'))}
      {button('Abort', () => stepState(region, 'abort'))}
    </section>
  );
}
