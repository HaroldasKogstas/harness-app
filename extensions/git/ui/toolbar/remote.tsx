import { useEffect, useRef } from 'react';
import type { MouseEvent } from 'react';
import type { RegionProps } from '../Page.tsx';
import { registerCommand } from '../commands.ts';
import { currentBranchOf, factsOf, useRemoteFacts } from '../remote/facts.ts';
import { createPullRequest, openClone, openFetch, openInit, openPull, openPush, openRemote, quickFetch, quickPull, quickPush } from '../remote/actions.tsx';
import { noRepo, ToolbarButton } from './button.tsx';

const noRemote = 'The Repo has no remote';

const quick = (event: MouseEvent): boolean => event.ctrlKey || event.metaKey;

function useRemoteCommands(region: RegionProps): void {
  const latest = useRef(region);
  latest.current = region;
  useEffect(() => {
    const open = (): boolean => latest.current.page.repo !== null;
    const run = (action: (region: RegionProps) => unknown) => ({ when: open, run: () => action(latest.current) });
    const offs = [
      registerCommand('fetch', run((region) => openFetch(region))),
      registerCommand('quick-fetch', run(quickFetch)),
      registerCommand('pull', run((region) => openPull(region))),
      registerCommand('quick-pull', run(quickPull)),
      registerCommand('push', run((region) => openPush(region))),
      registerCommand('quick-push', run(quickPush)),
      registerCommand('add-remote', run((region) => openRemote(region, null))),
      registerCommand('create-pull-request', {
        when: () => currentBranchOf(factsOf(latest.current.page.repo)) !== null,
        run: () => {
          const branch = currentBranchOf(factsOf(latest.current.page.repo));
          return branch === null ? undefined : createPullRequest(latest.current, branch);
        },
      }),
      registerCommand('clone', { run: () => openClone(latest.current) }),
      registerCommand('init', { run: () => openInit(latest.current) }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, []);
}

export function FetchButton(props: RegionProps) {
  const facts = useRemoteFacts(props.api, props.page.repo);
  const keysOf = props.api.useKeys();
  useRemoteCommands(props);
  const off = props.page.repo === null ? noRepo : facts.refs !== null && facts.refs.remotes.length === 0 ? noRemote : undefined;
  return <ToolbarButton label="Fetch" icon="fetch" keys={keysOf(`${props.api.name}.fetch`)} hint="Ctrl+click: fetch at once, with no dialog" {...(off === undefined ? {} : { off })} onClick={(event) => (quick(event) ? void quickFetch(props) : openFetch(props))} />;
}

export function PullButton(props: RegionProps) {
  const facts = useRemoteFacts(props.api, props.page.repo);
  const keysOf = props.api.useKeys();
  const off = props.page.repo === null ? noRepo : facts.refs !== null && facts.refs.remotes.length === 0 ? noRemote : undefined;
  return <ToolbarButton label="Pull" icon="pull" keys={keysOf(`${props.api.name}.pull`)} hint="Ctrl+click: pull at once, with no dialog" badge={facts.repo?.upstream?.behind ?? 0} {...(off === undefined ? {} : { off })} onClick={(event) => (quick(event) ? void quickPull(props) : openPull(props))} />;
}

export function PushButton(props: RegionProps) {
  const facts = useRemoteFacts(props.api, props.page.repo);
  const keysOf = props.api.useKeys();
  const off = props.page.repo === null ? noRepo : facts.repo?.head.unborn === true ? 'There is no commit to push yet' : undefined;
  return <ToolbarButton label="Push" icon="push" keys={keysOf(`${props.api.name}.push`)} hint="Ctrl+click: push at once, with no dialog" badge={facts.repo?.upstream?.ahead ?? 0} {...(off === undefined ? {} : { off })} onClick={(event) => (quick(event) ? void quickPush(props) : openPush(props))} />;
}
