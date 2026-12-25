import type { RegionProps } from '../Page.tsx';
import type { RepoData } from '../branch/state.ts';
import { openPull, openPush } from '../remote/actions.tsx';

export type NextStep = { text: string; action: 'pull' | 'push' | 'force' | null };

const plural = (count: number, one: string): string => `${count.toLocaleString('en-US')} ${count === 1 ? one : `${one}s`}`;

export function nextSteps(repo: Pick<RepoData, 'head' | 'upstream' | 'state'>, remotes: number): NextStep[] {
  const { head, upstream, state } = repo;
  if (state !== null) return [];
  if (head.unborn) return [{ text: 'This repository has no commits yet. Add a file to its folder, and commit it here.', action: null }];
  if (head.branch === null || remotes === 0) return [];
  if (upstream === null) return [{ text: `${head.branch} is not on a remote yet.`, action: 'push' }];
  const name = upstream.ref.replace(/^refs\/remotes\//, '');
  if (upstream.gone) return [{ text: `${name} is gone on the remote.`, action: 'push' }];
  if (upstream.rewritten === true) return [{ text: `${head.branch} was rewritten here after its last push. ${plural(upstream.ahead, 'commit')} to push in place of ${upstream.behind.toLocaleString('en-US')} on ${name}`, action: 'force' }];
  const steps: NextStep[] = [];
  if (upstream.behind > 0) steps.push({ text: `${plural(upstream.behind, 'commit')} to pull from ${name}`, action: 'pull' });
  if (upstream.ahead > 0) steps.push({ text: `${plural(upstream.ahead, 'commit')} to push to ${name}`, action: 'push' });
  return steps.length > 0 ? steps : [{ text: `${head.branch} is up to date with ${name}.`, action: null }];
}

export function CleanPanel(region: RegionProps) {
  const { api, page } = region;
  const repo = api.useData('repo', page.repo);
  const refs = api.useData('refs', page.repo);
  if (repo == null) return null;
  const steps = nextSteps(repo, refs?.remotes.length ?? 0);
  return (
    <div data-testid="clean-panel" className="m-auto flex max-w-full flex-col items-center gap-3 p-6 text-center text-base">
      <h3 className="text-md font-semibold text-text">No local changes</h3>
      {steps.map((step, index) => (
        <div key={step.text} className="flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-2">
          <span className="min-w-0 text-muted">{step.text}</span>
          {step.action !== null && (
            <button type="button" onClick={() => (step.action === 'pull' ? openPull(region) : openPush(region))} className={`btn ${index === 0 ? 'btn-primary' : 'btn-secondary'} h-7 flex-none px-3 text-base`}>
              {step.action === 'pull' ? 'Pull…' : step.action === 'force' ? 'Force push…' : 'Push…'}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
