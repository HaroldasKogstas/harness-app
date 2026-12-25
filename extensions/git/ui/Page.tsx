import { useEffect, useRef, useState, type ComponentType, type CSSProperties, type ReactNode } from 'react';
import type { PageProps, ResizeLimits, UiApi } from '@harness/extension-api';
import { PageState, type shared } from '../shared.ts';
import { registerCommand, runRegistered } from './commands.ts';
import { Toolbar } from './Toolbar.tsx';
import { enteredAlone, RepoTabs } from './RepoTabs.tsx';
import { GitSidebar, ViewSwitch } from './GitSidebar.tsx';
import { CommitList, LogAhead } from './CommitList.tsx';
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
import { openStats } from './stats/actions.tsx';
import { CommandsHost } from './commands/actions.tsx';
import { giveWay } from './panes.ts';
import { useLength } from './Split.tsx';
import { ActivitySheet } from './phone/ActivitySheet.tsx';
import { Bar } from './phone/parts.tsx';
import { PhoneGit } from './phone/PhoneGit.tsx';
import { oneTap } from './phone/taps.ts';
import { usePhoneRegion } from './phone/region.ts';

export type GitUi = UiApi<typeof shared>;

export type RegionProps = { api: GitUi; page: PageState; phone?: boolean; setPage(patch: Partial<PageState>): void };

export const sidebarLimits: ResizeLimits = { min: 200, max: Infinity, initial: 300 };
export const detailsLimits: ResizeLimits = { min: 120, max: Infinity, initial: 320 };
export const sideDetailsLimits: ResizeLimits = { min: 280, max: Infinity, initial: 480 };
const mainLeast = 360;
const mainRoom = 600;
const listLeast = 160;
const collapsedSize = 32;
const foldBelow = 760;
const detailsShare = 0.42;

const sizeIn = (limits: ResizeLimits, size: number | null | undefined): number => Math.min(limits.max, Math.max(limits.min, size ?? limits.initial));

const regionSelector = '[data-git-region]';

function regionOf(element: Element | null): HTMLElement | null {
  return element?.closest<HTMLElement>(regionSelector) ?? null;
}

function rowWithMenu(): HTMLElement | null {
  const active = document.activeElement;
  const region = regionOf(active);
  if (active === null || region === null || active.closest('input, textarea, [contenteditable="true"]') !== null) return null;
  const list = active.closest('[role="listbox"], [role="list"], [role="tree"]') ?? region;
  const rows = [...list.querySelectorAll<HTMLElement>('[aria-selected="true"]:not([role="tab"])')];
  const { top, bottom } = list.getBoundingClientRect();
  return rows.find((row) => row.getBoundingClientRect().top >= top && row.getBoundingClientRect().bottom <= bottom) ?? null;
}

function openRowMenu(): void {
  const row = rowWithMenu();
  if (row === null) return;
  const { left, bottom } = row.getBoundingClientRect();
  row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: left + 40, clientY: bottom - 4 }));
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
      <p className="text-md font-semibold text-text">The folder is gone</p>
      <p className="max-w-full truncate font-mono text-sm text-muted" title={path}>
        {path}
      </p>
      <div className="flex gap-2">
        <api.BusyButton className="btn btn-secondary" busyText="Reading the Repo…" onClick={() => api.call('refresh', { repo })}>
          Try again
        </api.BusyButton>
        <button type="button" className="btn btn-secondary" onClick={() => void runRegistered('close-repo')}>
          {api.usePhone() ? 'Close this repository' : 'Close the Repo tab'}
        </button>
      </div>
    </div>
  );
}

function FailedPage({ api, page, error, onRetry, onList }: { api: GitUi; page: PageState; error: Error; onRetry(): void; onList(): void }) {
  const phone = api.usePhone();
  const failed = useRef(page.repo);
  const alone = !api.opensPaths() && page.repo === failed.current && enteredAlone(page.repo);
  useEffect(() => {
    if (alone) onList();
    else if (page.repo !== failed.current) onRetry();
  }, [alone, page.repo]);
  if (alone || page.repo !== failed.current) return null;
  const name = page.name ?? 'the repository';
  return (
    <div role="alert" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-4 text-center">
      {phone && page.repo !== null && <Bar api={api} title={page.name ?? 'Git'} back={onList} />}
      <p className="text-md font-semibold [overflow-wrap:anywhere] text-text">{page.repo === null ? 'The Git page cannot open' : `Cannot open ${name}`}</p>
      <p className="max-w-[560px] text-sm [overflow-wrap:anywhere] whitespace-pre-wrap text-muted">{error.message}</p>
      <div className="flex gap-2">
        <button type="button" className="btn btn-secondary" onClick={onRetry}>
          Try again
        </button>
        {page.repo !== null && (
          <button type="button" className="btn btn-secondary" onClick={onList}>
            All repositories
          </button>
        )}
      </div>
    </div>
  );
}

function FloatingSidebar({ region, width, onClose }: { region: RegionProps; width: number; onClose(): void }) {
  const box = useRef<HTMLDivElement>(null);
  region.api.usePopup(onClose, () => [box.current, box.current?.closest('[data-testid="git-page"]')?.querySelector('[data-git-sidebar-toggle]'), ...document.querySelectorAll('[role="menu"], [role="dialog"]')]);
  const setPage = (patch: Partial<PageState>): void => {
    region.setPage(patch);
    if (patch.view !== undefined && patch.commit === undefined) onClose();
  };
  return (
    <div ref={box} style={{ width }} className="absolute inset-y-0 left-0 z-30 flex flex-col border-r border-line2 bg-raised shadow-[var(--shadow-float)]">
      <Region name="Git sidebar" className="flex-1">
        <GitSidebar {...region} setPage={setPage} />
      </Region>
    </div>
  );
}

export function GitPage(props: PageProps & { api: GitUi }) {
  const { api, setState } = props;
  const page = PageState.parse(props.state ?? {});
  const list = (): void => setState({ ...page, repo: null, name: null, view: 'open', commit: null, commits: [] });
  return (
    <api.Boundary fallback={(error, retry) => <FailedPage api={api} page={page} error={error} onRetry={retry} onList={list} />}>
      <GitParts {...props} />
    </api.Boundary>
  );
}

function GitParts({ api, state, setState }: PageProps & { api: GitUi }) {
  const page = PageState.parse(state ?? {});
  const setPage = (patch: Partial<PageState>): void => setState({ ...page, ...(patch.repo !== undefined && patch.repo !== page.repo ? { commits: [] } : {}), ...patch });
  const layout = api.useData('layout');
  const side = api.useSetting('layout') === 'side-by-side';
  const [sidebarDrag, setSidebarDrag] = useState<number | null>(null);
  const [detailsDrag, setDetailsDrag] = useState<number | null>(null);
  const [hiddenNow, setHiddenNow] = useState<boolean | null>(null);
  const [floating, setFloating] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const rowWidth = useLength(row, true);
  const columnHeight = useLength(column, false);
  const tabs = api.useData('tabs')?.tabs;
  const opening = page.view === 'open' || (page.repo === null && tabs?.length === 0);
  const folded = rowWidth !== null && rowWidth < foldBelow;
  const hiddenByHand = hiddenNow ?? layout?.panes['sidebar.hidden'] === 1;
  const sidebarHidden = opening || folded || hiddenByHand;
  const floats = floating && folded && !opening;
  const sidebarToggle = {
    hidden: folded ? !floats : hiddenByHand,
    toggle: () => {
      if (folded) {
        setFloating(!floats);
        return;
      }
      setHiddenNow(!hiddenByHand);
      void api.call('setPane', { key: 'sidebar.hidden', size: hiddenByHand ? null : 1 });
    },
  };
  const detailsLimit = side ? sideDetailsLimits : detailsLimits;
  const collapsed = useDetailsCollapsed(api);
  const phone = api.usePhone();
  const raw: RegionProps = { api, page, setPage };
  const region = usePhoneRegion(phone, raw);
  const unborn = api.useData('repo', page.repo)?.head.unborn === true;
  const unbornRefs = api.useData('refs', unborn ? page.repo : null);
  const noCommits = unborn && (unbornRefs == null || (unbornRefs.branches.length === 0 && unbornRefs.remotes.every((remote) => remote.branches.length === 0)));
  const showDetails = page.repo !== null && page.view === 'commits' && !noCommits;
  let sidebar = sidebarHidden ? 0 : (sidebarDrag ?? sizeIn(sidebarLimits, layout?.sidebar));
  const detailsStart = side || columnHeight === null ? undefined : Math.min(detailsLimit.initial, Math.round(columnHeight * detailsShare));
  let details = collapsed ? collapsedSize : (detailsDrag ?? sizeIn(detailsLimit, (side ? layout?.side : layout?.details) ?? detailsStart));
  if (rowWidth !== null && showDetails && side && sidebarHidden) [details = details] = giveWay(rowWidth, [details], [collapsed ? collapsedSize : detailsLimit.min], mainLeast);
  else if (rowWidth !== null && showDetails && side) [details = details, sidebar = sidebar] = giveWay(rowWidth, [details, sidebar], [collapsed ? collapsedSize : detailsLimit.min, sidebarLimits.min], mainLeast);
  else if (rowWidth !== null && !sidebarHidden) [sidebar = sidebar] = giveWay(rowWidth, [sidebar], [sidebarLimits.min], mainRoom);
  if (columnHeight !== null && showDetails && !side && !collapsed) [details = details] = giveWay(columnHeight, [details], [detailsLimit.min], listLeast);
  useDiffKeys();
  useLfsCommands(region);
  useSubmoduleCommands(region);
  const gone = page.view === 'open' ? undefined : tabs?.find((tab) => tab.id === page.repo && tab.missing);
  const MainView: ComponentType<RegionProps> = page.repo === null || page.view === 'open' ? OpenPage : page.view === 'changes' ? LocalChanges : CommitList;
  const shell = useRef<HTMLDivElement>(null);
  usePatchWays(region, shell);
  useWorktreeCommands(region);
  const latest = useRef({ page, setPage: region.setPage, phone });
  latest.current = { page, setPage: region.setPage, phone };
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
      registerCommand('menu', { when: () => rowWithMenu() !== null, run: openRowMenu }),
      registerCommand('next-region', { when: inRegion, run: () => moveRegion(1) }),
      registerCommand('previous-region', { when: inRegion, run: () => moveRegion(-1) }),
      registerCommand('local-changes', {
        when: () => latest.current.page.repo !== null && shell.current?.isConnected === true && shell.current.offsetParent !== null,
        run: () => {
          latest.current.setPage({ view: 'changes' });
          if (!latest.current.phone) focusCommitSubject();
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
      registerCommand('statistics', { when: () => latest.current.page.repo !== null, run: () => openStats({ api, ...latest.current }) }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, []);

  return (
    <div ref={shell} data-testid="git-page" data-keeps-esc="" onFocusCapture={(event) => noteFocus(event.target)} onClickCapture={phone ? oneTap : undefined} className={`flex min-h-0 min-w-0 flex-1 flex-col ${phone ? '[--diff-ground:var(--bg)]' : ''}`}>
      <div className={phone ? 'hidden' : 'contents'}>
        <Toolbar {...raw} page={opening ? { ...page, repo: null } : page} sidebar={sidebarToggle} />
        <section aria-label="Repo tabs" className="flex h-8 min-w-0 flex-none items-stretch border-t border-line">
          <RepoTabs {...raw} phone={phone} />
        </section>
        <Banner {...raw} />
      </div>
      {phone && <PhoneGit {...region} gone={gone === undefined ? null : <GoneFolder api={api} repo={gone.id} path={gone.path} />} />}
      {!phone && gone !== undefined && <GoneFolder api={api} repo={gone.id} path={gone.path} />}
      {!phone && (
      <div ref={row} className={`${gone === undefined ? 'flex' : 'hidden'} relative min-h-0 flex-1 border-t border-line`}>
        {floats && <FloatingSidebar region={region} width={Math.min(sizeIn(sidebarLimits, layout?.sidebar), (rowWidth ?? 0) - 48)} onClose={() => setFloating(false)} />}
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
            {sidebarHidden && !opening && <ViewSwitch {...region} />}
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
      )}
      {!phone && MainView === LocalChanges && <LogAhead {...region} />}
      <QuickLaunch {...region} />
      {!phone && <LargeView {...region} />}
      {!phone && <FileViews {...region} />}
      <ActivityLog {...region} />
      {phone && <ActivitySheet api={api} />}
      <DialogHost />
      <RebaseCommands {...region} />
      <CommandsHost {...region} />
      <Prompts {...region} />
      <ConfirmHost api={api} />
    </div>
  );
}
