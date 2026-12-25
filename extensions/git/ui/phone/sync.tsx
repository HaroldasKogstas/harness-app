import { useState } from 'react';
import type { RegionProps } from '../Page.tsx';
import { openActivity, repoOf } from '../Activity.tsx';
import { confirm } from '../confirm.tsx';
import { forcePush, openPush, quickFetch, quickPull, quickPush } from '../remote/actions.tsx';
import { currentBranchOf, upstreamOf, useRemoteFacts, type Facts } from '../remote/facts.ts';
import { ToolbarIcon } from '../toolbar/button.tsx';
import { Glyph } from './parts.tsx';

export type Step = { kind: 'pull' | 'push' | 'force' | 'publish' | 'fetch' | 'none'; count: number };

export function nextStep(facts: Pick<Facts, 'repo' | 'refs'>): Step {
  const { repo, refs } = facts;
  if (repo === null || refs === null || refs.remotes.length === 0) return { kind: 'none', count: 0 };
  const { upstream, head } = repo;
  if (upstream?.rewritten === true) return { kind: 'force', count: upstream.ahead };
  if (upstream !== null && !upstream.gone && upstream.behind > 0) return { kind: 'pull', count: upstream.behind };
  if (upstream !== null && !upstream.gone && upstream.ahead > 0) return { kind: 'push', count: upstream.ahead };
  if (upstream === null && head.branch !== null && !head.detached && !head.unborn) return { kind: 'publish', count: 0 };
  return { kind: 'fetch', count: 0 };
}

const plural = (count: number, word: string): string => `${count} ${count === 1 ? word : `${word}s`}`;

function useSync(region: RegionProps) {
  const { api, page } = region;
  const facts = useRemoteFacts(api, page.repo);
  const operations = api.useData('operations');
  const [busy, setBusy] = useState(false);
  const running = page.repo === null ? undefined : operations?.find((operation) => operation.endedAt === null && repoOf(operation.folder) === page.repo);
  const step = nextStep(facts);
  const run = async (work: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      api.notice(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  const push = async (): Promise<void> => {
    const branch = currentBranchOf(facts) ?? 'HEAD';
    const upstream = upstreamOf(facts);
    if (upstream === null) return openPush(region);
    if (await confirm({ title: `Push ${plural(step.count, 'commit')}?`, items: [], note: `${branch} → ${upstream.remote}/${upstream.branch}`, confirm: 'Push', safe: true })) await run(() => quickPush(region));
  };
  const steps = {
    pull: { label: `Pull ${plural(step.count, 'commit')}`, icon: <ToolbarIcon name="pull" />, go: () => run(() => quickPull(region)) },
    push: { label: `Push ${plural(step.count, 'commit')}`, icon: <ToolbarIcon name="push" />, go: push },
    force: { label: `Force push ${plural(step.count, 'commit')}`, icon: <ToolbarIcon name="push" />, go: () => run(() => forcePush(region.api, region.page.repo)) },
    publish: { label: 'Push the branch to the remote', icon: <ToolbarIcon name="push" />, go: () => openPush(region) },
    fetch: { label: 'Fetch', icon: <Glyph name="sync" />, go: () => run(() => quickFetch(region)) },
  };
  return { running, busy, step, now: step.kind === 'none' ? null : steps[step.kind] };
}

export function SyncHint({ region }: { region: RegionProps }) {
  const { running, busy, step, now } = useSync(region);
  if (running !== undefined || busy || now === null || step.kind === 'fetch') return null;
  return (
    <button type="button" className="btn btn-secondary h-11 px-4 text-md" onClick={() => void now.go()}>
      {now.label}
    </button>
  );
}

export function SyncButton({ region }: { region: RegionProps }) {
  const { api } = region;
  const { running, busy, step, now } = useSync(region);
  if (running !== undefined || busy) {
    return (
      <button type="button" aria-label={running === undefined ? 'Working…' : `${running.title}: show the Activity log`} onClick={() => running !== undefined && openActivity(running.id)}>
        <api.Spinner className="size-5" />
      </button>
    );
  }
  if (now === null) return null;
  return (
    <button type="button" data-testid="phone-sync" aria-label={now.label} title={now.label} onClick={() => void now.go()} {...(step.count > 0 ? { style: { width: 'auto', paddingInline: 10, gap: 3, color: 'var(--acc2)' } } : {})}>
      {now.icon}
      {step.count > 0 && <span className="text-md font-semibold tabular-nums">{step.count}</span>}
    </button>
  );
}
