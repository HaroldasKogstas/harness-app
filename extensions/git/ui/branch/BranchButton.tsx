import { useEffect, useRef } from 'react';
import type { RegionProps } from '../Page.tsx';
import { noRepo, ToolbarButton } from '../toolbar/button.tsx';
import { registerCommand } from '../commands.ts';
import { openNewWorktree } from '../worktree/actions.tsx';
import { flowMenu } from '../flow/actions.tsx';
import { openNewBranch, openNewTag, quickCheckout } from './actions.tsx';
import { useBranchState } from './state.ts';

const inDialog = (): boolean => document.activeElement?.closest('[role="dialog"]:not([data-quick-launch])') != null;

export function BranchButton(region: RegionProps) {
  const { api, page } = region;
  const keysOf = api.useKeys();
  useBranchState(api, page.repo);
  const latest = useRef(region);
  latest.current = region;
  useEffect(() => {
    const ready = (): boolean => latest.current.page.repo !== null && latest.current.page.view !== 'open' && !inDialog();
    const offs = [
      registerCommand('new-branch', { when: ready, run: () => openNewBranch(latest.current) }),
      registerCommand('new-tag', { when: ready, run: () => openNewTag(latest.current) }),
      registerCommand('quick-checkout', { when: ready, run: () => quickCheckout(latest.current) }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, []);
  return (
    <ToolbarButton
      label="Branch"
      name="New branch"
      icon="branch"
      keys={keysOf(`${api.name}.new-branch`)}
      {...(page.repo === null ? { off: noRepo, arrowOff: noRepo } : {})}
      onClick={() => openNewBranch(region)}
      arrowLabel="More: New tag, New worktree, Quick checkout, Git flow, Lean branching"
      onArrow={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        api.openMenu({
          label: 'Branch',
          at: { x: rect.left, y: rect.bottom },
          groups: [
            [
              { id: 'new-branch', label: 'New Branch…', hint: 'git.new-branch', run: () => openNewBranch(region) },
              { id: 'new-worktree', label: 'New Worktree…', run: () => openNewWorktree(region) },
            ],
            [
              { id: 'new-tag', label: 'New Tag…', hint: 'git.new-tag', run: () => openNewTag(region) },
              { id: 'quick-checkout', label: 'Quick Checkout…', hint: 'git.quick-checkout', run: () => quickCheckout(region) },
            ],
            ...flowMenu(region),
          ],
        });
      }}
    />
  );
}
