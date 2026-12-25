import { useEffect, useState, type ReactNode } from 'react';
import type { RegionProps } from '../Page.tsx';
import { closeFileViews, useFileViews } from '../history/views.ts';
import { Blame } from './Blame.tsx';
import { Changes } from './Changes.tsx';
import { Branches } from './Branches.tsx';
import { Commit } from './Commit.tsx';
import { Conflict } from './Conflict.tsx';
import { CommitFile, LocalFile } from './Diff.tsx';
import { FileHistory } from './FileHistory.tsx';
import { History } from './History.tsx';
import { RepoBar } from './RepoBar.tsx';
import { RepoList } from './RepoList.tsx';
import { StateBar } from './StateBar.tsx';
import { Tree } from './Tree.tsx';
import { goHome, keepView, push, tapAgain, Top, usePlace, useTop, type Placed } from './stack.ts';

type Segment = 'changes' | 'history' | 'branches';

const segmentNames: Record<Segment, string> = { changes: 'Changes', history: 'History', branches: 'Branches' };

function Segments({ region, segment, bare }: { region: RegionProps; segment: Segment; bare: boolean }) {
  const { api, page, setPage } = region;
  const counts = api.useData('repo', page.repo)?.counts;
  const changes = counts === undefined ? 0 : counts.staged + counts.unstaged + counts.untracked + counts.conflicted;
  const names = (Object.keys(segmentNames) as Segment[]).filter((name) => name !== 'changes' || !bare);
  const show = (name: Segment): void => {
    if (name === segment) return tapAgain();
    if (name === 'branches') return goHome(true);
    const view = name === 'changes' ? 'changes' : 'commits';
    if (page.repo !== null) keepView(page.repo, view);
    setPage({ view });
  };
  return (
    <div role="tablist" aria-label="Parts of the repository" className="flex h-11 flex-none border-b border-line">
      {names.map((name) => (
        <button key={name} type="button" role="tab" aria-selected={segment === name} onClick={() => show(name)} className={`relative flex min-w-0 flex-1 items-center justify-center gap-1.5 text-md active:bg-hover ${segment === name ? 'font-semibold text-text' : 'text-muted'}`}>
          {segmentNames[name]}
          {name === 'changes' && changes > 0 && <span className={`rounded-full px-1.5 text-xs leading-5 font-semibold tabular-nums ${counts?.conflicted ? 'bg-acc text-on-grad' : 'bg-active text-text'}`}>{changes.toLocaleString('en-US')}</span>}
          {segment === name && <span aria-hidden="true" className="absolute inset-x-3 -bottom-px h-0.5 rounded-full bg-acc" />}
        </button>
      ))}
    </div>
  );
}

function Home({ region, segment, gone }: { region: RegionProps; segment: Segment; gone: ReactNode }) {
  const { api, page } = region;
  const top = useTop();
  const bare = api.useData('repo', page.repo)?.bare === true;
  const [visited, setVisited] = useState<readonly Segment[]>([segment]);
  if (!visited.includes(segment)) setVisited([...visited, segment]);
  return (
    <div data-testid="phone-git-home" className={top ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
      <RepoBar {...region} gone={gone !== null} />
      {gone ?? (
        <>
          <Segments region={region} segment={segment} bare={bare} />
          <StateBar region={region} changes={segment === 'changes'} />
          <Top value={top && segment === 'changes'}>{visited.includes('changes') && <Changes {...region} />}</Top>
          <Top value={top && segment === 'history'}>{visited.includes('history') && <History {...region} />}</Top>
          <Top value={top && segment === 'branches'}>{visited.includes('branches') && <Branches {...region} />}</Top>
        </>
      )}
    </div>
  );
}

function ScreenOf({ region, screen }: { region: RegionProps; screen: Placed }) {
  if (screen.kind === 'commit') return <Commit region={region} target={screen.target} />;
  if (screen.kind === 'local') return <LocalFile region={region} screen={screen} />;
  if (screen.kind === 'file') return <CommitFile region={region} screen={screen} />;
  if (screen.kind === 'conflict') return <Conflict region={region} screen={screen} />;
  if (screen.kind === 'history') return <FileHistory region={region} screen={screen} />;
  if (screen.kind === 'blame') return <Blame region={region} screen={screen} />;
  return <Tree region={region} screen={screen} />;
}

export function PhoneGit({ gone, ...region }: RegionProps & { gone: ReactNode }) {
  const { api, page } = region;
  const place = usePlace();
  const tabs = api.useData('tabs');
  const repo = page.repo;
  const views = useFileViews();
  useEffect(() => {
    const view = views.at(-1);
    if (view === undefined) return;
    closeFileViews();
    if (view.repo === repo) push(view.kind === 'blame' ? { kind: 'blame', path: view.path, rev: view.rev } : { kind: 'history', path: view.path, from: view.from, lines: view.lines, folder: view.folder });
  }, [views, repo]);
  const list = page.view === 'open' || repo === null;
  const waits = repo === null && page.view !== 'open' && (tabs === undefined || tabs.tabs.some((tab) => tab.id === tabs.active));
  const screens = place.repo === repo && !list && gone === null ? place.screens : [];
  if (waits) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <api.Wait text="Looking for repositories…" className="text-md" />
      </div>
    );
  }
  return (
    <div data-testid="phone-git" className="flex min-h-0 min-w-0 flex-1 flex-col">
      {list && <RepoList region={region} />}
      {repo !== null && !list && (
        <Top value={screens.length === 0}>
          <Home key={repo} region={region} segment={place.branches ? 'branches' : page.view === 'changes' ? 'changes' : 'history'} gone={gone} />
        </Top>
      )}
      {screens.map((screen, index) => (
        <Top key={screen.id} value={index === screens.length - 1}>
          <ScreenOf region={region} screen={screen} />
        </Top>
      ))}
    </div>
  );
}
