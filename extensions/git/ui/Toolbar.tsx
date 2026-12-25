import type { RegionProps } from './Page.tsx';
import { ConsoleButton, OpenInButton, QuickLaunchButton, RepoBox } from './toolbar/s1.tsx';
import { StashButton } from './toolbar/stash.tsx';
import { OperationLine } from './Activity.tsx';
import { FetchButton, PullButton, PushButton } from './toolbar/remote.tsx';
import { BranchButton } from './branch/BranchButton.tsx';
import { WorkspaceButton } from './workspace/WorkspaceButton.tsx';
import { GitHubBell } from './github/GitHubBell.tsx';
import { AppearanceButton } from './toolbar/appearance.tsx';
import { noRepo, ToolbarIcon } from './toolbar/button.tsx';

export type SidebarToggle = { hidden: boolean; toggle(): void };

export function Toolbar(props: RegionProps & { sidebar: SidebarToggle }) {
  const { sidebar } = props;
  const label = sidebar.hidden ? 'Show the Git sidebar' : 'Hide the Git sidebar';
  const off = props.page.repo === null;
  return (
    <div role="toolbar" aria-label="Git toolbar" onMouseDown={(event) => event.preventDefault()} className="@container/gittools flex h-[46px] flex-none items-center gap-1 px-2">
      <div className="flex flex-[1_0_auto] items-center gap-1 @max-[700px]/gittools:gap-0 @max-[940px]/gittools:min-w-0 @max-[940px]/gittools:flex-auto @max-[460px]/gittools:flex-none">
        <button type="button" data-git-sidebar-toggle="" aria-label={label} title={off ? noRepo : label} aria-disabled={off} aria-pressed={!sidebar.hidden} onClick={off ? undefined : sidebar.toggle} className={`flex h-[38px] w-[34px] flex-none items-center justify-center rounded-[3px] text-muted ${off ? 'opacity-45' : 'hover:bg-hover hover:text-text'}`}>
          <ToolbarIcon name="sidebar" />
        </button>
        <span className="contents @max-[560px]/gittools:hidden">
          <QuickLaunchButton {...props} />
        </span>
        <FetchButton {...props} />
        <PullButton {...props} />
        <PushButton {...props} />
        <StashButton {...props} />
      </div>
      <div className="mx-2 flex h-[34px] overflow-hidden @max-[460px]/gittools:mx-0 @max-[460px]/gittools:min-w-0 min-w-[140px] @max-[700px]/gittools:mx-1 @max-[700px]/gittools:min-w-[90px] @max-[700px]/gittools:px-1 flex-[0_1_300px] items-center justify-center rounded-[3px] border border-line bg-field px-3 @max-[940px]/gittools:flex-1">
        <OperationLine {...props}>
          <RepoBox {...props} />
        </OperationLine>
      </div>
      <div className="flex flex-[1_0_auto] items-center gap-1 @max-[700px]/gittools:gap-0 @max-[940px]/gittools:min-w-0 @max-[940px]/gittools:flex-auto @max-[460px]/gittools:flex-none">
        <BranchButton {...props} />
        <span className="min-w-0 flex-1" />
        <OpenInButton {...props} />
        <span className="contents @max-[560px]/gittools:hidden">
          <ConsoleButton {...props} />
        </span>
        <AppearanceButton {...props} />
        <WorkspaceButton {...props} />
        <GitHubBell {...props} />
      </div>
    </div>
  );
}
