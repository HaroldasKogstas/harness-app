import { useEffect, useRef } from 'react';
import type { RegionProps } from '../Page.tsx';
import { registerCommand } from '../commands.ts';
import { showCommit } from '../CommitList.tsx';
import { forgetBisect, noteBisect, runBisect } from './actions.tsx';

export function BisectBar(region: RegionProps) {
  const { api, page } = region;
  const repo = page.repo;
  const repoData = api.useData('repo', repo);
  const active = repo !== null && repoData?.state?.kind === 'bisect';
  const state = api.useData('bisectState', active ? repo : null);
  const latest = useRef({ region, active });
  latest.current = { region, active };
  const shown = useRef<string | null>(null);

  useEffect(() => {
    if (repo === null) return;
    if (active) noteBisect(repo, state);
    else forgetBisect(repo);
  }, [repo, active, state]);

  useEffect(() => {
    const current = state?.current ?? null;
    if (!active || current === null || shown.current === current) return;
    shown.current = current;
    showCommit(region, current);
  }, [active, state?.current]);

  useEffect(() => registerCommand('bisect-end', { when: () => latest.current.active, run: () => runBisect(latest.current.region, 'end') }), []);

  if (!active) return null;

  const link = (sha: string) => (
    <button key={sha} type="button" title="Show this commit" onClick={() => showCommit(region, sha)} className="font-mono text-acc2 hover:underline">
      {sha.slice(0, 7)}
    </button>
  );
  const found = state != null && state.left === 0 && state.bad[0] !== undefined ? state.bad[0] : null;
  let text;
  if (state == null) text = <api.Wait text="Reading the bisect…" delay={0} />;
  else if (found !== null) text = <span>Bisect: the first bad commit is {link(found)}</span>;
  else if (state.bad.length === 0) text = <span>Bisect: mark a bad commit</span>;
  else if (state.good.length === 0) text = <span>Bisect: mark a good commit</span>;
  else text = <span>{state.left === null ? 'Bisect' : `Bisect: about ${state.left} ${state.left === 1 ? 'step' : 'steps'} left`}</span>;
  const off = found !== null ? 'The bisect found the first bad commit' : undefined;

  return (
    <div role="status" aria-label="Bisect" data-testid="bisect-bar" className="flex h-9 flex-none items-center gap-3 border-t border-line bg-tint px-3 text-[12.5px]">
      <span className="flex min-w-0 items-center gap-1.5 truncate">{text}</span>
      {state != null && found === null && (state.good.length > 0 || state.bad.length > 0) && (
        <span className="flex min-w-0 items-center gap-1.5 truncate text-muted">
          {state.good.length > 0 && <span className="text-green">good</span>}
          {state.good.slice(0, 2).map(link)}
          {state.good.length > 2 && <span>+{state.good.length - 2}</span>}
          {state.bad.length > 0 && <span className="pl-1 text-red">bad</span>}
          {state.bad.slice(0, 1).map(link)}
        </span>
      )}
      <span className="flex-1" />
      <api.BusyButton busyText="Bisect…" disabled={off !== undefined} title={off} onClick={() => runBisect(region, 'good')} className="btn btn-secondary h-7">
        Good
      </api.BusyButton>
      <api.BusyButton busyText="Bisect…" disabled={off !== undefined} title={off} onClick={() => runBisect(region, 'bad')} className="btn btn-secondary h-7">
        Bad
      </api.BusyButton>
      <api.BusyButton busyText="Bisect…" disabled={off !== undefined} title={off} onClick={() => runBisect(region, 'skip')} className="btn btn-secondary h-7">
        Skip
      </api.BusyButton>
      <api.BusyButton busyText="Ending the bisect…" onClick={() => runBisect(region, 'end')} className="btn btn-plain h-7">
        End bisect
      </api.BusyButton>
    </div>
  );
}
