import { useEffect, useRef } from 'react';
import { clock, type MenuEntry } from '@harness/extension-api';
import { registerCommand } from '../commands.ts';
import type { RegionProps } from '../Page.tsx';
import { setQuickLaunch } from '../QuickLaunch.tsx';
import { BranchIcon } from '../OpenPage.tsx';
import { ToolbarButton } from './button.tsx';
import { openParentRepo, parentOfSubmodule } from '../submodule/actions.tsx';

const noRepo = 'No Repo is open';

const sameFolder = (one: string, two: string): boolean => one.replace(/[\\/]+$/, '').toLowerCase() === two.replace(/[\\/]+$/, '').toLowerCase();

export function webLink(url: string): string | null {
  const text = url.trim();
  const scp = /^[\w.-]+@([\w.-]+):(?!\/\/)(.+?)(?:\.git)?\/?$/.exec(text);
  if (scp !== null) return `https://${scp[1]}/${scp[2]}`;
  const full = /^(?:ssh|git|https?):\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/.exec(text);
  return full === null ? null : `https://${full[1]}/${full[2]}`;
}

function useRepoFolder({ api, page }: RegionProps): string | null {
  const tabs = api.useData('tabs');
  const repo = api.useData('repo', page.repo);
  if (page.repo === null) return null;
  return repo?.path ?? tabs?.tabs.find((tab) => tab.id === page.repo)?.path ?? null;
}

function useFolderCommand(name: string, folder: string | null, run: (folder: string) => void): void {
  const latest = useRef({ folder, run });
  latest.current = { folder, run };
  useEffect(
    () =>
      registerCommand(name, {
        when: () => latest.current.folder !== null,
        run: () => {
          const { folder: current, run: action } = latest.current;
          if (current !== null) action(current);
        },
      }),
    [name],
  );
}

export function QuickLaunchButton(_props: RegionProps) {
  return <ToolbarButton label="Quick Launch" icon="launch" onClick={() => setQuickLaunch(true)} />;
}

export function RepoBox(props: RegionProps) {
  const { api, page, setPage } = props;
  const tabs = api.useData('tabs');
  const repo = api.useData('repo', page.repo);
  const operations = api.useData('operations');
  const tab = tabs?.tabs.find((item) => item.id === page.repo);
  const folder = repo?.path ?? tab?.path ?? null;
  useEffect(() => {
    if (tab !== undefined && tab.name !== page.name) setPage({ name: tab.name });
  }, [tab?.name, page.name]);

  if (page.repo === null) return <p className="min-w-0 truncate text-center text-faint">{tabs === undefined || (tabs.tabs.length > 0 && page.view !== 'open') ? '' : noRepo}</p>;
  const running = folder === null ? undefined : operations?.find((operation) => (operation.state === 'running' || operation.state === 'waiting') && sameFolder(operation.folder, folder));
  const head = repo?.head;
  const branch = head === undefined ? (tab?.branch ?? null) : head.detached ? `HEAD detached at ${(head.sha ?? '').slice(0, 8)}` : head.unborn ? `${head.branch ?? 'HEAD'} (no commits yet)` : head.branch;
  const read = repo === undefined || repo === null ? null : clock(repo.readAt);
  return (
    <div data-testid="git-repo-box" className="flex min-w-0 flex-col items-center leading-tight" title={`${folder ?? page.repo}${branch === null ? '' : `\n${branch}`}`}>
      {repo != null && parentOfSubmodule(repo.gitDir) !== null ? (
        <button type="button" title="Open the parent repository" onClick={() => void openParentRepo(props, repo.gitDir)} className="max-w-full truncate text-[12.5px] font-semibold text-text hover:underline">
          {tab?.name ?? page.name ?? page.repo}
        </button>
      ) : (
        <span className="max-w-full truncate text-[12.5px] font-semibold text-text">{tab?.name ?? page.name ?? page.repo}</span>
      )}
      {running !== undefined ? (
        <span className="flex max-w-full items-center gap-1.5 truncate text-[11.5px] text-muted">
          <api.Spinner className="size-3" />
          <span className="truncate">{running.state === 'waiting' && running.waitsFor !== null ? `Waits for: ${running.waitsFor}` : `${running.progress?.phase ?? running.title}${running.progress?.percent == null ? '' : ` ${Math.round(running.progress.percent)}%`}`}</span>
        </span>
      ) : (
        <span className="flex max-w-full items-center gap-1 truncate font-mono text-[11.5px] text-muted">
          {branch !== null && <BranchIcon />}
          <span className="truncate">{branch ?? (repo?.error ?? '')}</span>
          {repo?.slow === true && read !== null && <span className="flex-none font-sans text-faint">· Slow refresh, read at {read}</span>}
        </span>
      )}
    </div>
  );
}

export function OpenInButton(props: RegionProps) {
  const { api, page } = props;
  const folder = useRepoFolder(props);
  const refs = api.useData('refs', page.repo);
  useFolderCommand('explorer', folder, (current) => api.showInExplorer(current));
  const upstream = refs?.branches.find((branch) => branch.head)?.upstream ?? null;
  const remote = refs?.remotes.find((item) => upstream?.startsWith(`${item.name}/`) === true) ?? refs?.remotes.find((item) => item.name === 'origin') ?? refs?.remotes[0];
  const link = remote === undefined ? null : webLink(remote.url);
  return (
    <ToolbarButton
      label="Open in"
      icon="folder"
      {...(folder === null ? { off: noRepo } : {})}
      onClick={(event) => {
        if (folder === null) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const extra: MenuEntry[] = [
          { id: 'open-remote', label: 'Open the remote in the browser', ...(link === null ? { off: remote === undefined ? 'The Repo has no remote' : 'The remote has no web page' } : {}), run: () => link !== null && window.open(link, '_blank') },
          { id: 'console', label: 'Console', hint: `${api.name}.console`, run: () => api.openTerminalTab(folder, { newTab: true }) },
        ];
        api.openPathMenu(folder, { at: { x: rect.left, y: rect.bottom }, extra: [extra] });
      }}
    />
  );
}

export function ConsoleButton(props: RegionProps) {
  const { api } = props;
  const folder = useRepoFolder(props);
  useFolderCommand('console', folder, (current) => api.openTerminalTab(current, { newTab: true }));
  return <ToolbarButton label="Console" icon="console" {...(folder === null ? { off: noRepo } : {})} onClick={() => folder !== null && api.openTerminalTab(folder, { newTab: true })} />;
}
