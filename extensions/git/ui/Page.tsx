import { useEffect, useRef, useState, type ComponentType, type CSSProperties, type ReactNode } from 'react';
import type { PageProps, ResizeLimits, UiApi } from '@harness/extension-api';
import { PageState, type shared } from '../shared.ts';
import { registerCommand, runRegistered } from './commands.ts';
import { Toolbar } from './Toolbar.tsx';
import { RepoTabs } from './RepoTabs.tsx';
import { GitSidebar } from './GitSidebar.tsx';
import { CommitList } from './CommitList.tsx';
import { LocalChanges } from './LocalChanges.tsx';
import { OpenPage } from './OpenPage.tsx';
import { Details, useDetailsCollapsed } from './Details.tsx';
import { QuickLaunch } from './QuickLaunch.tsx';
import { LargeView } from './LargeView.tsx';
import { ActivityLog } from './Activity.tsx';
import { ConfirmHost } from './confirm.tsx';
import { useDiffKeys } from './FileList.tsx';
import { Banner } from './Banner.tsx';
import { Prompts } from './Prompts.tsx';
import { DialogHost } from './dialog/host.tsx';
import { forgetFocus, noteFocus } from './dialog/focus-back.ts';
import { focusCommitSubject } from './CommitBox.tsx';
import { usePatchWays } from './patch/actions.tsx';
import { useWorktreeCommands } from './worktree/actions.tsx';
import { RebaseCommands } from './rebase/actions.tsx';
import { FileViews } from './history/FileViews.tsx';
import { useLfsCommands } from './lfs/actions.tsx';
import { useSubmoduleCommands } from './submodule/actions.tsx';
import { CommandsHost } from './commands/actions.tsx';
import { giveWay } from './panes.ts';
import { useLength } from './Split.tsx';

export type GitUi = UiApi<typeof shared>;

export type RegionProps = { api: GitUi; page: PageState; setPage(patch: Partial<PageState>): void };

export const sidebarLimits: ResizeLimits = { min: 200, max: Infinity, initial: 300 };
export const detailsLimits: ResizeLimits = { min: 120, max: Infinity, initial: 320 };
export const sideDetailsLimits: ResizeLimits = { min: 280, max: Infinity, initial: 480 };
const mainLeast = 360;
const listLeast = 160;
const collapsedSize = 32;

const sizeIn = (limits: ResizeLimits, size: number | null | undefined): number => Math.min(limits.max, Math.max(limits.min, size ?? limits.initial));

const regionSelector = '[data-git-region]';

function regionOf(element: Element | null): HTMLElement | null {
  return element?.closest<HTMLElement>(regionSelector) ?? null;
}

function moveRegion(step: number): void {
  const current = regionOf(document.activeElement);
  const page = current?.closest('[data-testid="git-page"]');
  if (current === null || page == null) return;
  const regions = [...page.querySelectorAll<HTMLElement>(regionSelector)];
  regions[(regions.indexOf(current) + step + regions.length) % regions.length]?.focus();
}

export function Region({ name, className = '', style, children }: { name: string; className?: string; style?: CSSProperties; children: ReactNode }) {
  return (
    <section aria-label={name} data-git-region={name} tabIndex={-1} style={style} className={`relative flex min-h-0 min-w-0 flex-col outline-none ${className}`}>
      {children}
    </section>
  );
}

export function Stub({ name }: { name: string }) {
  return <p className="m-auto p-3 text-center text-faint">{name}</p>;
}

function GoneFolder({ api, repo, path }: { api: GitUi; repo: string; path: string }) {
  return (
    <div role="alert" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 border-t border-line p-4 text-center">
      <p className="text-[14px] font-semibold text-text">The folder is gone</p>
      <p className="max-w-full truncate font-mono text-[12px] text-muted" title={path}>
        {path}
      </p>
      <div className="flex gap-2">
        <api.BusyButton className="btn btn-secondary" busyText="Reading the Repo…" onClick={() => api.call('refresh', { repo })}>
          Try again
        </api.BusyButton>
        <button type="button" className="btn btn-secondary" onClick={() => void runRegistered('close-repo')}>
          Close the Repo tab
        </button>
      </div>
    </div>
  );
}

export function GitPage({ api, state, setState }: PageProps & { api: GitUi }) {
  const page = PageState.parse(state ?? {});
  const setPage = (patch: Partial<PageState>): void => setState({ ...page, ...(patch.repo !== undefined && patch.repo !== page.repo ? { commits: [] } : {}), ...patch });
  const layout = api.useData('layout');
  const side = api.useSetting('layout') === 'side-by-side';
  const [sidebarDrag, setSidebarDrag] = useState<number | null>(null);
  const [detailsDrag, setDetailsDrag] = useState<number | null>(null);
  const [hiddenNow, setHiddenNow] = useState<boolean | null>(null);
  const sidebarHidden = hiddenNow ?? layout?.panes['sidebar.hidden'] === 1;
  const sidebarToggle = {
    hidden: sidebarHidden,
    toggle: () => {
      setHiddenNow(!sidebarHidden);
      void api.call('setPane', { key: 'sidebar.hidden', size: sidebarHidden ? null : 1 });
    },
  };
  const row = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const rowWidth = useLength(row, true);
  const columnHeight = useLength(column, false);
  const detailsLimit = side ? sideDetailsLimits : detailsLimits;
  const collapsed = useDetailsCollapsed();
  const region: RegionProps = { api, page, setPage };
  const showDetails = page.repo !== null && page.view === 'commits';
  let sidebar = sidebarHidden ? 0 : (sidebarDrag ?? sizeIn(sidebarLimits, layout?.sidebar));
  let details = collapsed ? collapsedSize : (detailsDrag ?? sizeIn(detailsLimit, side ? layout?.side : layout?.details));
  if (rowWidth !== null && showDetails && side && sidebarHidden) [details = details] = giveWay(rowWidth, [details], [collapsed ? collapsedSize : detailsLimit.min], mainLeast);
  else if (rowWidth !== null && showDetails && side) [details = details, sidebar = sidebar] = giveWay(rowWidth, [details, sidebar], [collapsed ? collapsedSize : detailsLimit.min, sidebarLimits.min], mainLeast);
  else if (rowWidth !== null && !sidebarHidden) [sidebar = sidebar] = giveWay(rowWidth, [sidebar], [sidebarLimits.min], mainLeast);
  if (columnHeight !== null && showDetails && !side && !collapsed) [details = details] = giveWay(columnHeight, [details], [detailsLimit.min], listLeast);
  useDiffKeys();
  useLfsCommands(region);
  useSubmoduleCommands(region);
  const tabs = api.useData('tabs')?.tabs;
  const gone = page.view === 'open' ? undefined : tabs?.find((tab) => tab.id === page.repo && tab.missing);
  const MainView: ComponentType<RegionProps> = page.repo === null || page.view === 'open' ? OpenPage : page.view === 'changes' ? LocalChanges : CommitList;
  const shell = useRef<HTMLDivElement>(null);
  usePatchWays(region, shell);
  useWorktreeCommands(region);
  const latest = useRef({ page, setPage });
  latest.current = { page, setPage };
  const landed = useRef(false);
  useEffect(forgetFocus, [page.repo]);
  useEffect(() => {
    if (page.repo === null || page.view === 'open') return;
    const active = document.activeElement;
    const wayIn = !landed.current && active?.closest('button, a, [role="tab"]') != null && active.closest('[role="dialog"], [role="menu"]') === null && shell.current?.contains(active) !== true;
    landed.current = true;
    if (!wayIn && active !== null && active !== document.body && !(shell.current !== null && active.contains(shell.current))) return;
    shell.current?.querySelector<HTMLElement>('[data-git-region="Main view"]')?.focus();
  }, [page.repo, page.view]);
  useEffect(() => {
    const inRegion = (): boolean => {
      const element = document.activeElement;
      return regionOf(element)?.closest('[data-testid="git-page"]') != null && element?.closest('[role="dialog"]') == null;
    };
    const offs = [
      registerCommand('next-region', { when: inRegion, run: () => moveRegion(1) }),
      registerCommand('previous-region', { when: inRegion, run: () => moveRegion(-1) }),
      registerCommand('local-changes', {
        when: () => latest.current.page.repo !== null && shell.current?.isConnected === true && shell.current.offsetParent !== null,
        run: () => {
          latest.current.setPage({ view: 'changes' });
          focusCommitSubject();
        },
      }),
      registerCommand('all-commits', {
        when: () => latest.current.page.repo !== null && latest.current.page.view !== 'commits',
        run: () => latest.current.setPage({ view: 'commits', commit: null, commits: [] }),
      }),
      registerCommand('changes-view', {
        when: () => latest.current.page.repo !== null,
        run: () => {
          if (latest.current.page.view === 'changes') focusCommitSubject();
          else latest.current.setPage({ view: 'changes' });
        },
      }),
      registerCommand('git-settings', { run: () => api.openSettings(api.name) }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, []);

  return (
    <div ref={shell} data-testid="git-page" data-keeps-esc="" onFocusCapture={(event) => noteFocus(event.target)} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <Toolbar {...region} sidebar={sidebarToggle} />
      <section aria-label="Repo tabs" className="flex h-8 min-w-0 flex-none items-stretch border-t border-line">
        <RepoTabs {...region} />
      </section>
      <Banner {...region} />
      {gone !== undefined && <GoneFolder api={api} repo={gone.id} path={gone.path} />}
      <div ref={row} className={`${gone === undefined ? 'flex' : 'hidden'} min-h-0 flex-1 border-t border-line`}>
        {!sidebarHidden && (
          <Region name="Git sidebar" style={{ width: sidebar }} className="flex-none border-r border-line">
            <GitSidebar {...region} />
            <api.ResizeEdge
              label="Width of the Git sidebar"
              side="right"
              size={sidebar}
              limits={sidebarLimits}
              room={() => (row.current === null ? Infinity : Math.max(0, row.current.clientWidth - sidebar - mainLeast - (showDetails && side ? details : 0)))}
              onDrag={setSidebarDrag}
              onSize={(size) => void api.call('setLayout', { sidebar: size })}
              className="absolute inset-y-0 -right-1 z-10 w-1.5"
              testId="git-sidebar-edge"
            />
          </Region>
        )}
        <div ref={column} className={`flex min-h-0 min-w-0 flex-1 ${side ? 'flex-row' : 'flex-col'}`}>
          <Region name="Main view" className="flex-1">
            <MainView key={MainView === CommitList ? (page.repo ?? '') : undefined} {...region} />
          </Region>
          {showDetails && (
            <Region name="Details pane" style={side ? { width: details } : { height: details }} className={`flex-none ${side ? 'border-l' : 'border-t'} border-line`}>
              <Details {...region} />
              {!collapsed && (
              <api.ResizeEdge
                label={side ? 'Width of the Details pane' : 'Height of the Details pane'}
                side={side ? 'left' : 'top'}
                size={details}
                limits={detailsLimit}
                room={() => {
                  const element = column.current;
                  if (element === null) return Infinity;
                  return Math.max(0, side ? element.clientWidth - details - mainLeast : element.clientHeight - details - listLeast);
                }}
                onDrag={setDetailsDrag}
                onSize={(size) => void api.call('setLayout', side ? { side: size } : { details: size })}
                className={side ? 'absolute inset-y-0 -left-1 z-10 w-1.5' : 'absolute inset-x-0 -top-1 z-10 h-1.5'}
                testId="git-details-edge"
              />
              )}
            </Region>
          )}
        </div>
      </div>
      <QuickLaunch {...region} />
      <LargeView {...region} />
      <FileViews {...region} />
      <ActivityLog {...region} />
      <DialogHost />
      <RebaseCommands {...region} />
      <CommandsHost {...region} />
      <Prompts {...region} />
      <ConfirmHost api={api} />
    </div>
  );
}
