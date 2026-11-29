import { useState, type MouseEvent, type ReactNode } from 'react';
import type { MenuEntry } from '@harness/extension-api';
import type { RegionProps } from '../Page.tsx';
import { selectRef } from '../GitSidebar.tsx';
import { SidebarIcon, type SidebarIconName } from '../sidebar/icons.tsx';
import { waitTexts } from '../dialog/texts.ts';
import { createPullRequest } from '../remote/actions.tsx';

type Item = { key: string; number: number; title: string; author: string; assignee: string | null; url: string; branch?: string; state?: string };

const stateLooks: Record<string, string> = { open: 'border-green text-green', draft: 'border-line2 text-faint', merged: 'border-lane-5 text-lane-5', closed: 'border-red text-red' };

const anyone = '';

function Section({ region, title, icon, items, onPick, action }: { region: RegionProps; title: string; icon: SidebarIconName; items: readonly Item[]; onPick(item: Item): void; action?: ReactNode }) {
  const { api } = region;
  const [open, setOpen] = useState(true);
  const [author, setAuthor] = useState(anyone);
  const [assignee, setAssignee] = useState(anyone);
  const authors = [...new Set(items.map((item) => item.author).filter((name) => name !== ''))].sort();
  const assignees = [...new Set(items.flatMap((item) => (item.assignee === null ? [] : [item.assignee])))].sort();
  const shown = items.filter((item) => (author === anyone || item.author === author) && (assignee === anyone || item.assignee === assignee));
  const menu = (event: MouseEvent, item: Item): void => {
    event.preventDefault();
    const groups: MenuEntry[][] = [
      [
        { id: 'browser', label: 'Open in the browser', run: () => void window.open(item.url, '_blank') },
        { id: 'copy', label: 'Copy the URL', run: () => api.copy(item.url) },
      ],
    ];
    if (item.branch !== undefined) groups.unshift([{ id: 'show', label: `Show the branch ${item.branch}`, run: () => onPick(item) }]);
    api.openMenu({ label: `${title} menu`, at: { x: event.clientX, y: event.clientY }, groups });
  };
  const options = (names: readonly string[]) => [{ value: anyone, label: 'Anyone' }, ...names.map((name) => ({ value: name, label: name }))];
  return (
    <div data-testid={`github-${icon === 'branch' ? 'pulls' : 'issues'}`}>
      <div role="treeitem" aria-expanded={open} aria-selected={false} onClick={() => setOpen(!open)} className="mt-2 flex h-6 cursor-default items-center gap-1.5 rounded-[3px] px-1.5 text-faint hover:text-muted">
        <span className={`flex-none ${open ? '' : '-rotate-90'}`}>
          <SidebarIcon name="down" className="size-3" />
        </span>
        <span className="type-module-title min-w-0 flex-1 truncate">{title}</span>
        {action}
        <span className="font-mono text-[11px]">{items.length}</span>
      </div>
      {open && items.length > 0 && (
        <div className="flex gap-1 px-1.5 pb-1">
          <api.Select label="Author" className="min-w-0 flex-1" value={author} options={options(authors)} onChange={(value) => setAuthor(String(value))} shown={author === anyone ? 'Author: anyone' : `Author: ${author}`} />
          <api.Select label="Assignee" className="min-w-0 flex-1" value={assignee} options={options(assignees)} onChange={(value) => setAssignee(String(value))} shown={assignee === anyone ? 'Assignee: anyone' : `Assignee: ${assignee}`} />
        </div>
      )}
      {open &&
        shown.map((item) => (
          <div
            key={item.key}
            role="treeitem"
            aria-selected={false}
            title={[`#${item.number} ${item.title}`, `By ${item.author}`, item.assignee === null ? null : `Assigned to ${item.assignee}`, item.branch === undefined ? null : `Branch: ${item.branch}`].filter((line) => line !== null).join('\n')}
            onClick={() => onPick(item)}
            onContextMenu={(event) => menu(event, item)}
            className="flex h-6 cursor-default items-center gap-1.5 rounded-[3px] pr-1.5 pl-5 text-muted hover:bg-hover hover:text-text"
          >
            <SidebarIcon name={icon} className="size-3 flex-none text-faint" />
            <span className="flex-none font-mono text-[11px] text-faint">#{item.number}</span>
            <span className="min-w-0 flex-1 truncate">{item.title}</span>
            {item.state !== undefined && item.state !== 'open' && <span className={`flex-none rounded-[3px] border px-1 font-mono text-[10px] leading-4 ${stateLooks[item.state] ?? ''}`}>{item.state}</span>}
          </div>
        ))}
      {open && items.length > 0 && shown.length === 0 && <p className="px-5 py-1 text-[12px] text-faint">No row fits the filter.</p>}
      {open && items.length === 0 && <p className="px-5 py-1 text-[12px] text-faint">None</p>}
    </div>
  );
}

export function GitHubLine({ children }: { children: ReactNode }) {
  return (
    <p data-testid="github-off" className="mt-2 px-2 text-[12px] text-faint">
      {children}
    </p>
  );
}

export function GitHubSections(region: RegionProps) {
  const { api, page } = region;
  const data = api.useData('github', page.repo ?? 'none');
  const refs = api.useData('refs', page.repo ?? 'none');
  const branch = api.useData('repo', page.repo ?? 'none')?.head.branch;
  if (page.repo === null) return null;
  if (data == null) return <api.Wait text={waitTexts.github} className="mt-2 px-2" />;
  if (!data.on) return data.off === null ? null : <GitHubLine>{data.off}</GitHubLine>;
  const showBranch = (branch: string): void => {
    const local = refs?.branches.some((item) => item.name === branch) === true;
    const remote = refs?.remotes.find((item) => item.branches.some((one) => one.name === branch || one.name === `${item.name}/${branch}`));
    if (local) selectRef(region, branch);
    else if (remote !== undefined) selectRef(region, `${remote.name}/${branch}`);
    else api.notice(`The branch ${branch} is not in this Repo. Fetch first.`);
  };
  return (
    <>
      <Section
        region={region}
        title="Pull requests"
        icon="branch"
        items={data.pulls.map((pull) => ({ ...pull, key: `pull-${pull.number}` }))}
        onPick={(item) => item.branch !== undefined && showBranch(item.branch)}
        action={
          <button
            type="button"
            aria-label="Create a pull request"
            title={branch == null ? 'Check out a branch first.' : `Create a pull request for ${branch}`}
            aria-disabled={branch == null}
            onClick={(event) => {
              event.stopPropagation();
              if (branch != null) void createPullRequest(region, branch);
            }}
            className="grid size-5 flex-none place-items-center rounded-[3px] text-[14px] leading-none hover:bg-hover hover:text-text"
          >
            +
          </button>
        }
      />
      <Section region={region} title="Issues" icon="changes" items={data.issues.map((issue) => ({ ...issue, key: `issue-${issue.number}` }))} onPick={(item) => void window.open(item.url, '_blank')} />
    </>
  );
}
