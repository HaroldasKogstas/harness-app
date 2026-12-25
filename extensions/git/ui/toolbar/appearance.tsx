import type { RegionProps } from '../Page.tsx';
import type { SidebarToggle } from '../Toolbar.tsx';
import { commandApplies, runRegistered } from '../commands.ts';
import { setDetailsCollapsed, useDetailsCollapsed } from '../Details.tsx';
import { defaultView, type View } from '../sidebar/menus.ts';
import { noRepo, ToolbarButton } from './button.tsx';

export function AppearanceButton(props: RegionProps & { sidebar: SidebarToggle }) {
  const { api, page, sidebar } = props;
  const repo = page.repo;
  const view = api.useData('view', repo);
  const side = api.useSetting('layout') === 'side-by-side';
  const collapsed = useDetailsCollapsed(api);
  const compact = api.useSetting('compactBranchLabels');
  const order = api.useSetting('commitOrder');
  const logView: View['log'] = view?.log ?? { ...defaultView.log, order };
  const filtered = (view?.solo ?? []).length > 0 || logView.activeBranch;
  const setLog = (patch: Partial<View['log']>): void => {
    if (repo !== null) void api.call('setView', { repo, patch: { log: { ...logView, ...patch } } });
  };
  return (
    <ToolbarButton
      label="Appearance"
      icon="appearance"
      {...(repo === null ? { off: noRepo } : {})}
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        api.openMenu({
          label: 'Appearance',
          at: { x: box.left, y: box.bottom },
          groups: [
            [
              { id: 'sidebar', label: 'Show Sidebar', checked: !sidebar.hidden, run: sidebar.toggle },
              { id: 'details', label: 'Show Commit Details', checked: !collapsed, run: () => setDetailsCollapsed(api, !collapsed) },
            ],
            [
              { id: 'layout-top', label: 'Details Below the Commit List', checked: !side, run: () => api.setSetting('layout', 'top-bottom') },
              { id: 'layout-side', label: 'Details Right of the Commit List', checked: side, run: () => api.setSetting('layout', 'side-by-side') },
            ],
            [{ id: 'go-to-head', label: 'Go to HEAD', hint: `${api.name}.all-commits`, ...(commandApplies('all-commits') ? {} : { off: 'The Repo has no HEAD commit yet' }), run: () => runRegistered('all-commits') }],
            [
              {
                id: 'order-date',
                label: 'Sort by Date',
                checked: logView.order === 'date',
                run: () => {
                  api.setSetting('commitOrder', 'date');
                  setLog({ order: 'date' });
                },
              },
              {
                id: 'order-topo',
                label: 'Sort by Topology',
                checked: logView.order === 'topo',
                run: () => {
                  api.setSetting('commitOrder', 'topo');
                  setLog({ order: 'topo' });
                },
              },
            ],
            [
              { id: 'compact', label: 'Compact Branch Labels', checked: compact, run: () => api.setSetting('compactBranchLabels', !compact) },
              { id: 'remotes', label: 'Hide Remote Branches', checked: !logView.remotes, run: () => setLog({ remotes: !logView.remotes }) },
              { id: 'tags', label: 'Hide Tags', checked: !logView.tags, run: () => setLog({ tags: !logView.tags }) },
              { id: 'stashes', label: 'Hide Stashes in the Commit List', checked: !logView.stashes, run: () => setLog({ stashes: !logView.stashes }) },
            ],
            [
              { id: 'reflog', label: 'Show Lost Commits (Reflog)', checked: logView.reflog, ...(filtered ? { off: 'Clear the branch filter first' } : {}), run: () => setLog({ reflog: !logView.reflog }) },
              { id: 'collapse-all', label: 'Collapse All Merges', checked: logView.collapsed.includes('*'), run: () => setLog({ collapsed: logView.collapsed.includes('*') ? [] : ['*'] }) },
              { id: 'expand-all', label: 'Expand All Merges', ...(logView.collapsed.length === 0 ? { off: 'No merge is collapsed' } : {}), run: () => setLog({ collapsed: [] }) },
            ],
          ],
        });
      }}
    />
  );
}
