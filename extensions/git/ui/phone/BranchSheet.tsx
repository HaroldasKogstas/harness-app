import { useState } from 'react';
import type { RegionProps } from '../Page.tsx';
import { checkoutRef, openNewBranch } from '../branch/actions.tsx';
import { keepLast } from '../kept.ts';
import { SidebarIcon } from '../sidebar/icons.tsx';
import { Glyph } from './parts.tsx';
import { goHome } from './stack.ts';

const shownMost = 60;

export function BranchSheet({ region, onClose }: { region: RegionProps; onClose(): void }) {
  const { api, page, setPage } = region;
  const refs = keepLast('refs', page.repo, api.useData('refs', page.repo));
  const [text, setText] = useState('');
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const fits = (name: string): boolean => words.every((word) => name.toLowerCase().includes(word));
  const locals = [...(refs?.branches ?? [])].filter((branch) => fits(branch.name)).sort((a, b) => Number(b.head) - Number(a.head) || b.time - a.time);
  const names = new Set((refs?.branches ?? []).map((branch) => branch.name));
  const remotes =
    words.length === 0
      ? []
      : (refs?.remotes ?? [])
          .flatMap((remote) => remote.branches.map((branch) => ({ ...branch, short: branch.name, name: `${remote.name}/${branch.name}` })))
          .filter((branch) => !names.has(branch.short) && fits(branch.name))
          .sort((a, b) => b.time - a.time);
  const take = (ref: string, kind: 'local' | 'remote'): void => {
    onClose();
    void checkoutRef(region, ref, kind);
  };
  const more = locals.length + remotes.length - shownMost;
  return (
    <api.Sheet label="Switch the branch" title="Switch the branch" onClose={onClose}>
      <div className="sheet-search">
        <label className="sheet-find">
          <SidebarIcon name="search" className="text-faint" />
          <input aria-label="Find a branch" placeholder="Find a branch" autoCapitalize="none" autoCorrect="off" enterKeyHint="search" value={text} onChange={(event) => setText(event.target.value)} />
        </label>
      </div>
      <api.SheetRow
        icon={<Glyph name="plus" />}
        label="New Branch…"
        onSelect={() => {
          onClose();
          openNewBranch(region);
        }}
      />
      <api.SheetRow
        icon={<SidebarIcon name="branch" />}
        label="All branches, tags, and stashes"
        onSelect={() => {
          onClose();
          goHome(true);
        }}
      />
      <api.SheetRow
        icon={<SidebarIcon name="folder" />}
        label="All repositories"
        onSelect={() => {
          onClose();
          setPage({ view: 'open' });
        }}
      />
      <div className="sheet-line" />
      {refs === undefined && <api.Wait text="Reading the branches…" className="px-4 py-3" />}
      {refs !== undefined && locals.length + remotes.length === 0 && <p className="sheet-heading">No branch fits this text.</p>}
      {locals.slice(0, shownMost).map((branch) => (
        <api.SheetRow
          key={branch.name}
          icon={<SidebarIcon name="branch" />}
          label={branch.name}
          detail={branch.worktree !== null && !branch.head ? `Checked out in ${branch.worktree}` : undefined}
          value={[branch.ahead > 0 ? `↑${branch.ahead}` : '', branch.behind > 0 ? `↓${branch.behind}` : ''].filter(Boolean).join(' ') || undefined}
          checked={branch.head}
          onSelect={() => (branch.head ? onClose() : take(`refs/heads/${branch.name}`, 'local'))}
        />
      ))}
      {remotes.slice(0, Math.max(0, shownMost - locals.length)).map((branch) => (
        <api.SheetRow key={branch.name} icon={<SidebarIcon name="remote" />} label={branch.name} onSelect={() => take(`refs/remotes/${branch.name}`, 'remote')} />
      ))}
      {more > 0 && <p className="sheet-heading">{`${more} more: type a part of the name.`}</p>}
    </api.Sheet>
  );
}
