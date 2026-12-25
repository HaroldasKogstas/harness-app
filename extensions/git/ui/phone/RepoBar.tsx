import { useState } from 'react';
import type { MenuEntry } from '@harness/extension-api';
import type { RegionProps } from '../Page.tsx';
import { openActivity, repoOf } from '../Activity.tsx';
import { lineText } from '../dialog/texts.ts';
import { openNewBranch, openNewTag } from '../branch/actions.tsx';
import { customCommands } from '../commands/actions.tsx';
import { runRegistered } from '../commands.ts';
import { flowMenu } from '../flow/actions.tsx';
import { keepLast } from '../kept.ts';
import { openLfsLocks, openLfsStatus } from '../lfs/actions.tsx';
import { undoCommit } from '../merge/actions.tsx';
import { openApplyPatch } from '../patch/actions.tsx';
import { createPullRequest, openFetch, openOnWeb, openPull, openPush, openRemote } from '../remote/actions.tsx';
import { openGitignoreTemplates, openRepoSettings } from '../repo-settings/actions.tsx';
import { openRenameRepo } from '../RepoTabs.tsx';
import { SidebarIcon } from '../sidebar/icons.tsx';
import { openSaveStash } from '../stash/actions.tsx';
import { openStats } from '../stats/actions.tsx';
import { openAddSubmodule, openParentRepo, parentOfSubmodule } from '../submodule/actions.tsx';
import { ToolbarIcon } from '../toolbar/button.tsx';
import { openNewWorktree } from '../worktree/actions.tsx';
import { BranchSheet } from './BranchSheet.tsx';
import { Notices } from './Notices.tsx';
import { Bar, Glyph } from './parts.tsx';
import { usePlace } from './stack.ts';
import { SyncButton } from './sync.tsx';

export function RepoBar({ gone, ...region }: RegionProps & { gone: boolean }) {
  const { api, page, setPage } = region;
  const repo = page.repo ?? '';
  const info = keepLast('repo', page.repo, api.useData('repo', page.repo));
  const tabs = api.useData('tabs')?.tabs;
  const tab = tabs?.find((item) => item.id === page.repo);
  const operations = api.useData('operations');
  const unread = api.useData('githubNotices')?.rows.filter((row) => row.unread).length ?? 0;
  const { first, from } = usePlace();
  const [branches, setBranches] = useState(false);
  const [notices, setNotices] = useState(false);
  const running = operations?.find((operation) => operation.endedAt === null && repoOf(operation.folder) === repo);
  const head = info?.head;
  const branch = head === undefined ? (tab?.branch ?? null) : head.detached ? `HEAD detached at ${(head.sha ?? '').slice(0, 7)}` : head.branch;
  const { ahead = 0, behind = 0 } = info?.upstream ?? {};
  const counts = info?.counts;
  const clean = counts !== undefined && counts.staged + counts.unstaged + counts.untracked + counts.conflicted === 0;
  const path = info?.path ?? tab?.path ?? '';
  const name = tab?.name ?? page.name ?? '';
  const sub = running !== undefined ? lineText(running) : [branch ?? '', ahead > 0 ? `↑${ahead}` : '', behind > 0 ? `↓${behind}` : ''].filter(Boolean).join(' ');
  const noRemote = api.useData('refs', page.repo)?.remotes.length === 0 ? { off: 'The Repo has no remote.' } : {};
  const noChanges = clean ? { off: 'There are no local changes to stash.' } : {};
  const parent = info == null ? null : parentOfSubmodule(info.gitDir);
  const back = (): void => {
    if (from === null || tabs?.some((item) => item.id === from.repo) !== true) return setPage({ view: 'open' });
    setPage({ repo: from.repo, name: from.name, view: from.view });
    if (from.repo !== null) void api.call('activateRepo', { repo: from.repo });
  };
  const close: MenuEntry = { id: 'close', label: 'Close This Repository', icon: <Glyph name="x" className="size-4.5" />, run: () => runRegistered('close-repo') };
  const menu: MenuEntry[][] = gone
    ? [[close]]
    : [
        [
          { id: 'fetch', label: 'Fetch…', icon: <ToolbarIcon name="fetch" />, ...noRemote, run: () => openFetch(region) },
          { id: 'pull', label: 'Pull…', icon: <ToolbarIcon name="pull" />, ...noRemote, run: () => openPull(region) },
          { id: 'push', label: 'Push…', icon: <ToolbarIcon name="push" />, run: () => openPush(region) },
        ],
        [
          { id: 'new-branch', label: 'New Branch…', icon: <SidebarIcon name="branch" />, run: () => openNewBranch(region) },
          { id: 'stash', label: 'Save Stash…', icon: <SidebarIcon name="stash" />, ...noChanges, run: () => openSaveStash(region, null) },
          {
            id: 'new',
            label: 'New',
            icon: <Glyph name="plus" className="size-4.5" />,
            groups: [
              [
                { id: 'new-tag', label: 'New Tag…', run: () => openNewTag(region) },
                { id: 'new-worktree', label: 'New Worktree…', run: () => openNewWorktree(region) },
                { id: 'pull-request', label: 'Create Pull Request…', ...(branch === null || head?.detached === true ? { off: 'Check out a branch first.' } : {}), run: () => createPullRequest(region, branch ?? '') },
                { id: 'snapshot', label: 'Save Snapshot…', ...noChanges, run: () => openSaveStash(region, null, true) },
                { id: 'remote', label: 'Add Remote…', run: () => openRemote(region, null) },
                { id: 'submodule', label: 'Add Submodule…', run: () => openAddSubmodule(region) },
              ],
              ...flowMenu(region),
            ],
          },
        ],
        [
          {
            id: 'open',
            label: 'Open',
            icon: <ToolbarIcon name="folder" />,
            items: [
              { id: 'web', label: 'Open in the Browser', ...noRemote, run: () => openOnWeb(region, { home: true }) },
              { id: 'console', label: 'Open in Terminal', run: () => api.openTerminalTab(path, { newTab: true }) },
              ...(api.opensPaths() ? [{ id: 'explorer', label: 'Open in File Explorer', run: () => api.showInExplorer(path) }] : []),
              ...(parent === null ? [] : [{ id: 'parent', label: 'Open the Parent Repository', run: () => openParentRepo(region, info?.gitDir ?? '') }]),
              { id: 'copy-path', label: 'Copy Repository Path', run: () => api.copy(path) },
            ],
          },
          {
            id: 'repository',
            label: 'Repository',
            icon: <SidebarIcon name="gear" />,
            groups: [
              [
                { id: 'rename', label: 'Rename Repository…', run: () => openRenameRepo(api, { id: repo, name, path }) },
                { id: 'repo-settings', label: 'Settings for This Repository…', run: () => openRepoSettings(region) },
                { id: 'stats', label: 'Statistics…', run: () => openStats(region) },
                { id: 'gitignore', label: '.gitignore Templates…', run: () => openGitignoreTemplates(region) },
              ],
              [
                { id: 'undo-commit', label: 'Undo Last Commit', run: () => undoCommit(region) },
                ...(api.opensPaths() ? [{ id: 'apply-patch', label: 'Apply Patch…', run: () => openApplyPatch(region) }] : []),
              ],
              ...(info?.lfs === true
                ? [
                    [
                      { id: 'lfs-status', label: 'Git LFS Status…', run: () => openLfsStatus(region) },
                      { id: 'lfs-locks', label: 'Git LFS Locks…', run: () => openLfsLocks(region) },
                    ],
                  ]
                : []),
              ...Object.values(customCommands(region, { kind: 'repo' })).filter((group) => group.length > 0),
              [{ id: 'settings', label: 'Git Settings', run: () => api.openSettings(api.name) }],
            ],
          },
          { id: 'activity', label: 'Activity Log', icon: <SidebarIcon name="commits" />, run: () => openActivity() },
          { id: 'notices', label: unread > 0 ? `GitHub Notifications (${unread})` : 'GitHub Notifications', icon: <ToolbarIcon name="bell" />, run: () => setNotices(true) },
        ],
        [{ id: 'refresh', label: 'Refresh', icon: <Glyph name="sync" className="size-4.5" />, run: () => api.call('refresh', { repo }) }, close],
      ];
  return (
    <>
      <Bar api={api} title={name} sub={sub} back={back} first={first} {...(gone ? {} : { onPress: () => setBranches(true) })} actions={gone ? undefined : <SyncButton region={region} />} menu={menu} />
      {branches && <BranchSheet region={region} onClose={() => setBranches(false)} />}
      {notices && <Notices api={api} onClose={() => setNotices(false)} />}
    </>
  );
}
