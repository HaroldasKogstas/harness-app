import { useEffect, useState, type ReactNode } from 'react';
import type { RegionProps } from '../Page.tsx';
import { runBisect } from '../bisect/actions.tsx';
import { showCommit } from '../CommitList.tsx';
import { keepLast } from '../kept.ts';
import { stepState } from '../merge/actions.tsx';
import { isUnsafe, trustFolder } from '../remote/actions.tsx';
import { Glyph, RowButton } from './parts.tsx';

type Names = { ours: string | null; theirs: string | null; commit: { sha: string; subject: string } | null };

const titles = { merge: 'Merge', rebase: 'Rebase', 'cherry-pick': 'Cherry-pick', revert: 'Revert', am: 'Patch series', bisect: 'Bisect' } as const;

const plural = (count: number, word: string): string => `${count} ${count === 1 ? word : `${word}s`}`;

function Frame({ tone, title, detail, onDetail, children, menu }: { tone: 'work' | 'error'; title: ReactNode; detail: ReactNode; onDetail?: (() => void) | undefined; children?: ReactNode; menu?: ReactNode }) {
  const words = (
    <>
      <span className="text-md font-semibold text-text [overflow-wrap:anywhere]">{title}</span>
      <span className={`text-sm [overflow-wrap:anywhere] ${tone === 'error' ? 'text-red' : 'text-muted'}`}>{detail}</span>
    </>
  );
  return (
    <section aria-label="In-progress state" data-testid="phone-git-state" className={`flex flex-none flex-col gap-2 border-b border-line bg-raised py-2 pr-1 pl-3 shadow-[inset_3px_0_0_var(--acc2)]`}>
      <div className="flex items-start gap-1">
        {onDetail === undefined ? (
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 py-1">{words}</div>
        ) : (
          <button type="button" onClick={onDetail} className="flex min-w-0 flex-1 flex-col gap-0.5 py-1 text-left active:bg-hover">
            {words}
          </button>
        )}
        {menu}
      </div>
      {children !== undefined && <div className="flex gap-2 pr-2">{children}</div>}
    </section>
  );
}

export function StateBar({ region, changes }: { region: RegionProps; changes: boolean }) {
  const { api, page, setPage } = region;
  const repo = page.repo;
  const data = keepLast('repo', repo, api.useData('repo', repo));
  const state = data?.state ?? null;
  const bisect = api.useData('bisectState', state?.kind === 'bisect' ? repo : null);
  const [names, setNames] = useState<Names | null>(null);
  const stamp = state === null ? null : `${state.kind}:${state.step ?? ''}:${state.commit ?? ''}:${data?.head.sha ?? ''}`;
  useEffect(() => {
    if (repo === null || stamp === null || state?.kind === 'bisect') return setNames(null);
    let live = true;
    api.call('stateNames', { repo }).then(
      (answer) => live && setNames(answer),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [api, repo, stamp]);
  if (repo === null || data == null) return null;
  const button = (label: string, run: () => Promise<void>, primary = false, off = false) => (
    <api.BusyButton className={`btn ${primary ? 'btn-primary' : 'btn-secondary'} min-w-0 flex-1`} disabled={off} busyText={`${label}…`} onClick={run}>
      {label}
    </api.BusyButton>
  );
  if (data.error !== null) {
    return (
      <Frame tone="error" title="git could not read the repository" detail={data.error}>
        {isUnsafe(data.error) && button('Trust this folder', () => trustFolder(api, data.path).then((trusted) => (trusted ? api.call('refresh', { repo }).then(() => {}) : undefined)), true)}
        {button('Try again', () => api.call('refresh', { repo }).then(() => {}))}
      </Frame>
    );
  }
  const conflicts = data.counts.conflicted;
  const resolve = (
    <button type="button" className="btn btn-primary min-w-0 flex-1" onClick={() => setPage({ view: 'changes' })}>
      Resolve
    </button>
  );
  if (state === null) {
    if (conflicts === 0 || changes) return null;
    return (
      <Frame tone="work" title="Conflicts" detail={`${plural(conflicts, 'conflict')} to resolve.`}>
        {resolve}
      </Frame>
    );
  }
  if (state.kind === 'bisect') {
    const found = bisect != null && bisect.left === 0 && bisect.bad[0] !== undefined ? bisect.bad[0] : null;
    const current = bisect?.current ?? null;
    const detail = bisect == null ? 'Reading the bisect…' : found !== null ? `The first bad commit is ${found.slice(0, 7)}. Tap to see it.` : bisect.bad.length === 0 ? 'Mark a bad commit.' : bisect.good.length === 0 ? 'Mark a good commit.' : `${bisect.left === null ? '' : `About ${plural(bisect.left, 'step')} left. `}${current === null ? '' : `Test the commit ${current.slice(0, 7)}, then mark it.`}`;
    const target = found ?? current;
    return (
      <Frame tone="work" title="Bisect" detail={detail} onDetail={target === null ? undefined : () => showCommit(region, target)} menu={<RowButton label="End the bisect" onClick={() => void runBisect(region, 'end')}><Glyph name="x" /></RowButton>}>
        {found === null && button('Good', () => runBisect(region, 'good'), false, bisect == null)}
        {found === null && button('Bad', () => runBisect(region, 'bad'), false, bisect == null)}
        {found === null && button('Skip', () => runBisect(region, 'skip'), false, bisect == null)}
        {found !== null && button('End the bisect', () => runBisect(region, 'end'), true)}
      </Frame>
    );
  }
  const stopped = state.kind === 'rebase' && state.edit === true && conflicts === 0;
  const step = state.step !== null && state.total !== null ? ` ${state.step} of ${state.total}` : '';
  const commit = names?.commit ?? null;
  const what =
    state.kind === 'merge'
      ? `${names?.theirs ?? '…'} into ${names?.ours ?? data.head.branch ?? 'HEAD'}`
      : state.kind === 'rebase'
        ? `${names?.theirs ?? data.head.branch ?? 'HEAD'} on ${names?.ours ?? state.onto?.slice(0, 7) ?? '…'}`
        : commit === null
          ? (state.commit?.slice(0, 7) ?? '')
          : `${commit.sha.slice(0, 7)} ${commit.subject}`;
  const next = stopped ? 'Stopped to edit. Change the files, then continue.' : conflicts > 0 ? `${plural(conflicts, 'conflict')} to resolve.` : state.kind === 'merge' ? 'All conflicts are resolved. Commit to end the merge.' : 'All conflicts are resolved. Continue.';
  const away = conflicts > 0 && !changes;
  return (
    <Frame tone="work" title={`${titles[state.kind]}${step}: ${what}`} detail={next}>
      {away && resolve}
      {!away && state.kind !== 'merge' && button('Continue', () => stepState(region, 'continue'), true, conflicts > 0)}
      {state.kind !== 'merge' && button('Skip', () => stepState(region, 'skip'))}
      {button('Abort', () => stepState(region, 'abort', true))}
    </Frame>
  );
}
