import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import type { MenuEntry, z } from '@harness/extension-api';
import type { InProgressKind, PageState, RepoTab } from '../shared.ts';
import type { RegionProps } from './Page.tsx';
import { useRepoComing } from './coming.ts';
import { registerCommand } from './commands.ts';
import { forgetSelection, rememberedSelection } from './CommitList.tsx';
import { keepLast } from './kept.ts';
import { forgetFilter } from './sidebar/filter.ts';
import { phoneMenu, repoFirst } from './phone/menus.ts';
import { openItem } from './phone/parts.tsx';
import { SidebarIcon } from './sidebar/icons.tsx';
import { isUnsafe, trustFolder } from './remote/actions.tsx';
import { openDialog } from './dialog/host.tsx';
import { switchWorkspace, workspaceTree } from './workspace/actions.tsx';
import { firstView } from './phone/stack.ts';

type Tab = z.infer<typeof RepoTab>;
type Target = Pick<Tab, 'id' | 'name'>;

const dragType = 'application/x-harness-repo-tab';
const heartbeatMs = 15_000;
const fixDelayMs = 1000;
const saveDelayMs = 400;

export const stateNames: Record<z.infer<typeof InProgressKind>, string> = { merge: 'Merging', rebase: 'Rebasing', 'cherry-pick': 'Cherry-picking', revert: 'Reverting', bisect: 'Bisecting', am: 'Applying patches' };

const glyphs = {
  plus: <path d="M8 3v10M3 8h10" />,
  down: <path d="m4 6 4 4 4-4" />,
  x: <path d="m4.5 4.5 7 7m0-7-7 7" />,
};

function Glyph({ name }: { name: keyof typeof glyphs }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" className="size-3.5">
      {glyphs[name]}
    </svg>
  );
}

export const tabColors: ReadonlyArray<{ id: string; label: string; bar: string }> = [
  { id: 'lane-1', label: 'Orange', bar: 'bg-lane-1' },
  { id: 'lane-2', label: 'Green', bar: 'bg-lane-2' },
  { id: 'lane-3', label: 'Blue', bar: 'bg-lane-3' },
  { id: 'lane-4', label: 'Yellow', bar: 'bg-lane-4' },
  { id: 'lane-5', label: 'Purple', bar: 'bg-lane-5' },
  { id: 'lane-6', label: 'Teal', bar: 'bg-lane-6' },
  { id: 'lane-7', label: 'Red', bar: 'bg-lane-7' },
  { id: 'lane-8', label: 'Peach', bar: 'bg-lane-8' },
];

const barOf = (color: string | null): string | null => tabColors.find((item) => item.id === color)?.bar ?? null;

export function openRenameRepo(api: RegionProps['api'], tab: Pick<Tab, 'id' | 'name' | 'path'>): void {
  openDialog((close) => <RenameDialog api={api} tab={tab} onClose={close} />);
}

function RenameDialog({ api, tab, onClose }: { api: RegionProps['api']; tab: Pick<Tab, 'id' | 'name' | 'path'>; onClose(): void }) {
  const phone = api.usePhone();
  const [name, setName] = useState(tab.name);
  const [error, setError] = useState<string | null>(null);
  const save = async (value: string | null): Promise<void> => {
    try {
      await api.call('tabMark', { repo: tab.id, name: value });
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };
  return (
    <api.Dialog
      title={phone ? `Rename ${tab.name}` : `Rename the Repo tab ${tab.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary mr-auto" onClick={() => void save(null)}>
            Use the folder name
          </button>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <api.BusyButton className="btn btn-primary" disabled={name.trim() === ''} busyText="Saving…" onClick={() => save(name)}>
            Rename
          </api.BusyButton>
        </>
      }
    >
      <label className="flex flex-col gap-1">
        <span className="text-muted">{phone ? 'Name in the list. The folder keeps its name.' : 'Name of the Repo tab. The folder keeps its name.'}</span>
        <input
          autoFocus
          className="field h-7"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && name.trim() !== '') void save(name);
          }}
        />
      </label>
      <p className="truncate font-mono text-xs text-faint" title={tab.path}>
        {tab.path}
      </p>
      {error !== null && (
        <p role="alert" className="text-red">
          {error}
        </p>
      )}
    </api.Dialog>
  );
}

const headText = (tab: Tab): string => (tab.branch !== null ? tab.branch : tab.commit !== null ? `HEAD detached at ${tab.commit}` : 'No branch');

const tooltipOf = (tab: Tab): string => [tab.path, headText(tab), tab.state === null ? null : stateNames[tab.state], tab.signIn ? 'The automatic fetch needs a sign-in. Fetch by hand to sign in.' : null, tab.missing ? 'The folder is gone' : null].filter(Boolean).join('\n');

function TabName({ name }: { name: string }) {
  const at = name.indexOf(': ');
  if (at === -1) return <span className="min-w-0 flex-auto truncate text-center">{name}</span>;
  return (
    <span className="flex min-w-0 flex-auto justify-center">
      <span className="min-w-0 shrink-[1000] truncate">{name.slice(0, at + 1)}</span>
      <span className="max-w-full flex-none truncate pl-1">{name.slice(at + 2)}</span>
    </span>
  );
}

function StripButton({ label, onClick, children, pressed }: { label: string; onClick(event: MouseEvent<HTMLButtonElement>): void; children: ReactNode; pressed?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} aria-expanded={pressed} onClick={onClick} className="grid w-8 flex-none place-items-center text-faint hover:bg-hover hover:text-text">
      {children}
    </button>
  );
}

function RepoList({ api, tabs, closed, current, workspace, others, onPick, onReopen, onOther, onClose }: { api: RegionProps['api']; tabs: readonly Tab[]; closed: ReadonlyArray<{ id: string; path: string; name: string }>; current: string | null; workspace: string | null; others: ReadonlyArray<{ name: string; repos: readonly string[] }>; onPick(tab: Tab): void; onReopen(path: string): void; onOther(workspace: string, path: string): void; onClose(): void }) {
  const [filter, setFilter] = useState('');
  const box = useRef<HTMLDivElement>(null);
  api.usePopup(onClose, () => [box.current, box.current?.parentElement]);
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const fits = (row: { name: string; path: string }): boolean => words.every((word) => `${row.name} ${row.path}`.toLowerCase().includes(word));
  const shown = tabs.filter(fits);
  const shownClosed = closed.filter(fits);
  const row = (key: string, name: string, detail: string, onClick: () => void, active = false) => (
    <button
      key={key}
      type="button"
      role="menuitem"
      title={detail}
      onClick={() => {
        onClose();
        onClick();
      }}
      className={`flex w-full min-w-0 flex-col rounded-[3px] px-2 py-1 text-left outline-none hover:bg-hover focus:bg-hover ${active ? 'text-text' : 'text-muted'}`}
    >
      <span className="truncate text-base">{name}</span>
      <span className="truncate font-mono text-xs text-faint">{detail}</span>
    </button>
  );
  return (
    <div
      ref={box}
      role="menu"
      aria-label="Repo tab list"
      onKeyDown={(event) => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        const items = [...event.currentTarget.querySelectorAll<HTMLElement>('input, [role="menuitem"]')];
        const at = items.indexOf(document.activeElement as HTMLElement);
        if (at < 1) return;
        event.preventDefault();
        items[Math.min(items.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1))]?.focus();
      }}
      className="absolute top-full right-0 z-50 mt-1 flex max-h-[70vh] w-[320px] flex-col gap-0.5 overflow-y-auto rounded-[3px] border border-line2 bg-raised p-1 shadow-[var(--shadow-float)]"
    >
      <input
        autoFocus
        aria-label="Filter the Repo tabs"
        placeholder="Filter"
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            box.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
          }
          if (event.key !== 'Enter') return;
          const first = shown[0];
          if (first !== undefined) {
            onClose();
            onPick(first);
          }
        }}
        className="field mb-1 h-7 text-base"
      />
      <p className="type-module-title px-2 pt-1 pb-1 text-faint">{workspace === null ? 'Repo tabs' : `Repo tabs: ${workspace}`}</p>
      {shown.map((tab) => row(tab.id, tab.name, `${tab.path} · ${headText(tab)}`, () => onPick(tab), tab.id === current))}
      {shown.length === 0 && <p className="px-2 py-1 text-faint">No Repo tab fits the filter.</p>}
      {others.map((other) => {
        const rows = other.repos.map((folder) => ({ name: folder.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? folder, path: folder })).filter(fits);
        if (rows.length === 0) return null;
        return (
          <div key={`workspace-${other.name}`} className="contents">
            <p className="type-module-title px-2 pt-2 pb-1 text-faint">Workspace: {other.name}</p>
            {rows.map((item) => row(`${other.name}:${item.path}`, item.name, item.path, () => onOther(other.name, item.path)))}
          </div>
        );
      })}
      {shownClosed.length > 0 && <p className="type-module-title px-2 pt-2 pb-1 text-faint">Closed Repo tabs</p>}
      {shownClosed.map((tab) => row(`closed-${tab.id}`, tab.name, tab.path, () => onReopen(tab.path)))}
    </div>
  );
}

let restoring: string | null = null;
let entered: string | null = null;

export const enteredAlone = (repo: string | null): boolean => repo !== null && entered === repo;

export const repoTabActions: { menu(tab: Tab, at: { x: number; y: number }): void; reopen(path: string): void } = { menu: () => {}, reopen: () => {} };

export function showRepoTab({ api, page, setPage }: RegionProps, tab: Target): void {
  if (tab.id !== page.repo) restoring = tab.id;
  entered = null;
  const view = keepLast<{ view: PageState['view'] }>('view', tab.id, undefined)?.view ?? (page.view === 'open' ? 'commits' : page.view);
  setPage({ repo: tab.id, name: tab.name, view, ...rememberedSelection(tab.id) });
  void api.call('activateRepo', { repo: tab.id });
}

export function enterRepo({ api, setPage }: RegionProps, tab: Target & { dirty: boolean }): void {
  entered = null;
  setPage({ repo: tab.id, name: tab.name, view: firstView(tab.id, tab.dirty), commit: null, commits: [] });
  void api.call('activateRepo', { repo: tab.id });
}

export function RepoTabs({ api, page, setPage, phone = false }: RegionProps & { phone?: boolean }) {
  const data = api.useData('tabs');
  const view = api.useData('view', page.repo);
  keepLast('view', page.repo, view ?? undefined);
  const repo = api.useData('repo', page.repo);
  const workspaces = api.useData('workspaces');
  const keysOf = api.useKeys();
  const coming = useRepoComing();
  const tabs = data?.tabs ?? [];
  const waiting = useRef<{ repo: string; save(): void } | null>(null);
  const pageId = useRef(`git-page-${Math.random().toString(36).slice(2)}`);
  const row = useRef<HTMLDivElement>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const live = useRef({ page, tabs, show: (_tab: Target): void => {}, close: (_ids: readonly string[]): void => {}, reopen: (): void => {}, open: (): void => {} });

  const show = (tab: Target): void => {
    if (tab.id !== page.repo || view == null) return showRepoTab({ api, page, setPage }, tab);
    setPage({ name: tab.name, view: view.view });
    void api.call('activateRepo', { repo: tab.id });
  };

  const leave = (closing: ReadonlySet<string>): void => {
    if (page.repo === null || !closing.has(page.repo)) return;
    const at = tabs.findIndex((tab) => tab.id === page.repo);
    const next = [...tabs.slice(at + 1), ...tabs.slice(0, Math.max(0, at)).reverse()].find((tab) => !closing.has(tab.id));
    if (phone || next === undefined) setPage({ repo: next?.id ?? null, name: next?.name ?? null, view: 'open', commit: null, commits: [] });
    else show(next);
  };

  const closeTabs = (ids: readonly string[]): void => {
    const closing = new Set(ids);
    leave(closing);
    for (const id of closing) {
      forgetSelection(id);
      forgetFilter(id);
    }
    void api.call('closeRepos', { repos: [...closing] });
  };

  const moveTab = async (tab: Tab, workspace: string): Promise<void> => {
    leave(new Set([tab.id]));
    await api.call('tabMark', { repo: tab.id, workspace });
  };

  const reopen = async (path?: string): Promise<void> => {
    const target = path ?? data?.closed[0]?.path;
    if (target === undefined) return;
    const result = path === undefined ? await api.call('reopenRepo', {}).then(() => ({ repo: data?.closed[0]?.id ?? '' })) : await api.call('openRepo', { path: target, activate: true });
    if ('repo' in result && result.repo !== '') show({ id: result.repo, name: data?.closed.find((tab) => tab.id === result.repo)?.name ?? result.repo });
  };

  live.current = { page, tabs, show, close: closeTabs, reopen: () => void reopen(), open: () => setPage({ view: 'open' }) };

  useEffect(() => {
    if (waiting.current?.repo === page.repo) waiting.current = null;
    if (page.repo === null || view == null || phone) return;
    if (restoring === page.repo) {
      restoring = null;
      if (view.view !== page.view) setPage({ view: view.view });
      return;
    }
    if (page.view === 'open' || view.view === page.view) return;
    const target = page.repo;
    const patch = { view: page.view };
    const save = (): void => {
      waiting.current = null;
      void api.call('setView', { repo: target, patch });
    };
    const timer = setTimeout(save, saveDelayMs);
    waiting.current = { repo: target, save };
    return () => clearTimeout(timer);
  }, [page.repo, page.view, view, phone]);

  useEffect(() => {
    const own = page.repo;
    return () => {
      if (waiting.current?.repo === own) waiting.current?.save();
    };
  }, [page.repo]);

  useEffect(() => {
    if (repo?.bare === true && page.view === 'changes') setPage({ view: 'commits' });
  }, [repo?.bare, page.view]);

  useEffect(() => {
    if (data === undefined) return;
    if (page.repo === null) {
      const last = data.tabs.find((tab) => tab.id === data.active);
      if (coming || page.view === 'open' || last === undefined) return;
      if (phone) enterRepo({ api, page, setPage }, last);
      else show(last);
      entered = last.id;
      return;
    }
    if (page.view === 'open' || data.tabs.some((tab) => tab.id === page.repo)) return;
    const missing = page.repo;
    const timer = setTimeout(() => {
      if (data.closed.some((tab) => tab.id === missing)) {
        const last = data.tabs.find((tab) => tab.id === data.active) ?? data.tabs[0];
        if (phone) setPage({ repo: null, name: null, view: 'open', commit: null });
        else if (last === undefined) setPage({ repo: null, name: null, view: 'commits', commit: null });
        else show(last);
      } else void api.call('openRepo', { path: missing, activate: false });
    }, fixDelayMs);
    return () => clearTimeout(timer);
  }, [data, page.repo, page.view, coming]);

  useEffect(() => {
    const id = pageId.current;
    const send = (): void => void api.call('showRepo', { page: id, repo: document.visibilityState === 'hidden' ? null : page.repo }).catch(() => {});
    send();
    const timer = setInterval(send, heartbeatMs);
    document.addEventListener('visibilitychange', send);
    const focus = (): void => {
      if (page.repo !== null) void api.call('refresh', { repo: page.repo }).catch(() => {});
    };
    window.addEventListener('focus', focus);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', send);
      window.removeEventListener('focus', focus);
      void api.call('showRepo', { page: id, repo: null }).catch(() => {});
    };
  }, [page.repo]);

  useEffect(() => {
    const step = (by: number): void => {
      const { page: now, tabs: list, show: open } = live.current;
      const at = list.findIndex((tab) => tab.id === now.repo);
      const next = list[(at + by + list.length) % list.length];
      if (next !== undefined) open(next);
    };
    const offs = [
      registerCommand('next-repo', { when: () => live.current.tabs.length > 1, run: () => step(1) }),
      registerCommand('previous-repo', { when: () => live.current.tabs.length > 1, run: () => step(-1) }),
      registerCommand('new-repo-tab', { run: () => live.current.open() }),
      registerCommand('reopen-repo', { run: () => live.current.reopen() }),
      registerCommand('close-repo', {
        run: () => {
          const { page: now, tabs: list, show: open, close } = live.current;
          const shown = list.find((tab) => tab.id === now.repo);
          if (now.view !== 'open' && shown !== undefined) close([shown.id]);
          else if (now.view === 'open' && shown !== undefined) open(shown);
        },
      }),
      registerCommand('refresh', {
        when: () => live.current.page.repo !== null,
        run: () => {
          const current = live.current.page.repo;
          return current === null ? undefined : api.call('refresh', { repo: current });
        },
      }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, []);

  useEffect(() => {
    row.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [page.repo, tabs.length]);

  const openMenu = (tab: Tab, at: { x: number; y: number }): void => {
    const others = tabs.filter((other) => other.id !== tab.id).map((other) => other.id);
    const groups: MenuEntry[][] = [
      [
        { id: 'close', label: 'Close', hint: `${api.name}.close-repo`, run: () => closeTabs([tab.id]) },
        { id: 'close-others', label: 'Close All But This', ...(others.length === 0 ? { off: 'No other Repo tab is open.' } : {}), run: () => closeTabs(others) },
        { id: 'close-all', label: 'Close All', run: () => closeTabs(tabs.map((other) => other.id)) },
      ],
      [{ id: 'reopen', label: 'Restore Closed Tab', hint: `${api.name}.reopen-repo`, ...((data?.closed.length ?? 0) === 0 ? { off: 'No Repo tab was closed.' } : {}), run: () => reopen() }],
      [
        { id: 'rename', label: 'Rename Repository…', run: () => openRenameRepo(api, tab) },
        {
          id: 'color',
          label: 'Color',
          items: [
            { id: 'color:none', label: 'None', checked: tab.color === null, run: () => api.call('tabMark', { repo: tab.id, color: null }) },
            ...tabColors.map((color) => ({ id: `color:${color.id}`, label: color.label, checked: tab.color === color.id, run: () => api.call('tabMark', { repo: tab.id, color: color.id }) })),
          ],
        },
        {
          id: 'move',
          label: 'Move to Workspace',
          ...((workspaces?.rows.length ?? 0) < 2 ? { off: 'There is no other workspace. Make one with "Configure Workspaces…".' } : {}),
          items: workspaceTree(
            (workspaces?.rows ?? []).filter((row) => row.name !== workspaces?.current).map((row) => row.name),
            (name, label) => ({ id: `move:${name}`, label, run: () => moveTab(tab, name) }),
          ),
        },
      ],
      [
        { id: 'console', label: 'Open in Terminal', hint: 'git.console', ...(tab.missing ? { off: 'The folder is gone.' } : {}), run: () => api.openTerminalTab(tab.path, { newTab: true }) },
        { id: 'explorer', label: 'Open in File Explorer', ...(tab.missing ? { off: 'The folder is gone.' } : {}), run: () => api.showInExplorer(tab.path) },
        { id: 'copy-path', label: 'Copy Repository Path', run: () => api.copy(tab.path) },
      ],
    ];
    if (phone) return openItem(api, tab.name, phoneMenu(api, groups, repoFirst), at);
    api.openMenu({ groups, at, label: `Repo tab menu: ${tab.name}` });
  };

  repoTabActions.menu = openMenu;
  repoTabActions.reopen = (path) => void reopen(path);
  const closeKey = keysOf(`${api.name}.close-repo`)[0];
  const current = tabs.find((tab) => tab.id === page.repo);
  const highlighted = page.view === 'open' ? null : (current?.id ?? null);

  return (
    <div className="flex min-w-0 flex-1 items-stretch">
      <div
        ref={row}
        role="tablist"
        aria-label="Open Repos"
        onWheel={(event) => {
          if (row.current !== null && event.deltaX === 0) row.current.scrollLeft += event.deltaY;
        }}
        className="no-scrollbar flex min-w-0 flex-1 items-stretch overflow-x-auto"
      >
        {tabs.map((tab, index) => {
          const active = tab.id === highlighted;
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={active}
              data-testid="repo-tab"
              title={tooltipOf(tab)}
              draggable
              tabIndex={active ? 0 : -1}
              onMouseDown={(event) => {
                if (event.button === 0) show(tab);
                if (event.button === 1) event.preventDefault();
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') show(tab);
              }}
              onClick={(event) => event.currentTarget.closest('[data-testid="git-page"]')?.querySelector<HTMLElement>('[data-git-region="Main view"]')?.focus()}
              onAuxClick={(event) => {
                if (event.button === 1) closeTabs([tab.id]);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                openMenu(tab, { x: event.clientX, y: event.clientY });
              }}
              onDragStart={(event) => {
                event.dataTransfer.setData(dragType, tab.id);
                event.dataTransfer.effectAllowed = 'move';
                setDragged(tab.id);
              }}
              onDragOver={(event) => {
                if (dragged === null) return;
                event.preventDefault();
                setDropAt(index);
              }}
              onDragLeave={() => setDropAt((was) => (was === index ? null : was))}
              onDragEnd={() => {
                setDragged(null);
                setDropAt(null);
              }}
              onDrop={(event) => {
                event.preventDefault();
                const moved = event.dataTransfer.getData(dragType);
                setDragged(null);
                setDropAt(null);
                if (moved !== '' && moved !== tab.id) void api.call('moveRepo', { repo: moved, index });
              }}
              className={`group @container/repotab relative flex min-w-[110px] flex-[1_1_0px] cursor-default items-center gap-2 border-r border-line px-3 text-base outline-none focus-visible:bg-hover ${active ? 'bg-active text-text' : 'text-muted hover:bg-hover hover:text-text'} ${tab.missing ? 'italic' : ''}`}
            >
              {active && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 bg-[image:var(--grad)]" />}
              {barOf(tab.color) !== null && <span aria-hidden="true" data-testid="repo-tab-color" className={`absolute inset-x-0 top-0 h-[3px] ${barOf(tab.color)}`} />}
              {dropAt === index && dragged !== null && dragged !== tab.id && <span aria-hidden="true" className={`absolute inset-y-1 w-0.5 rounded-full bg-acc ${tabs.findIndex((other) => other.id === dragged) < index ? 'right-0' : 'left-0'}`} />}
              <span aria-label={tab.dirty ? 'Uncommitted changes' : undefined} role={tab.dirty ? 'img' : undefined} className={`size-1.5 flex-none rounded-full ${tab.dirty ? 'bg-acc' : ''} ${tab.state === null && !tab.signIn ? '' : '@max-[210px]/repotab:hidden'}`} />
              {(tab.state !== null || tab.signIn) && <SidebarIcon name="warning" className={`-ml-1 hidden size-3.5 @max-[210px]/repotab:block ${tab.state === null ? 'text-acc2' : 'text-acc'}`} />}
              <TabName name={tab.name} />
              {tab.state !== null && (
                <span data-testid="repo-tab-state" className="flex-none rounded-[3px] border border-acc px-1 font-mono text-xs leading-4 text-acc @max-[210px]/repotab:hidden">
                  {stateNames[tab.state]}
                </span>
              )}
              {tab.signIn && <span className="flex-none rounded-[3px] border border-acc2 px-1 text-xs leading-4 text-acc2 @max-[210px]/repotab:hidden">Sign in needed</span>}
              {!active && <span aria-hidden="true" className="-ml-2 w-[22px] shrink-[100000]" />}
              <button
                type="button"
                aria-label={`Close ${tab.name}`}
                title={closeKey === undefined ? 'Close' : `Close (${closeKey})`}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={() => closeTabs([tab.id])}
                className={`text-faint hover:text-text ${active ? 'flex-none' : 'absolute inset-y-0 right-0 flex items-center bg-hover px-2.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100'}`}
              >
                <Glyph name="x" />
              </button>
            </div>
          );
        })}
      </div>
      {repo?.error != null && page.view !== 'open' && current?.missing !== true && (
        <div role="alert" className="flex max-w-[50%] flex-none items-center gap-2 border-l border-line px-3 text-sm">
          <span title={repo.error} className="truncate text-red">
            {repo.error}
          </span>
          {current !== undefined && isUnsafe(repo.error) && (
            <button type="button" className="flex-none text-muted hover:text-text" onClick={() => void trustFolder(api, current.path).then((trusted) => trusted && api.call('refresh', { repo: current.id }))}>
              Trust this folder
            </button>
          )}
          <button type="button" className="flex-none text-muted hover:text-text" onClick={() => page.repo !== null && void api.call('refresh', { repo: page.repo })}>
            Try again
          </button>
        </div>
      )}
      <StripButton
        label="Open a Repo"
        pressed={page.view === 'open'}
        onClick={(event) => {
          setPage({ view: 'open' });
          event.currentTarget.closest('[data-testid="git-page"]')?.querySelector<HTMLElement>('[data-testid="git-open-page"] input')?.focus();
        }}
      >
        <Glyph name="plus" />
      </StripButton>
      <div className="relative flex flex-none">
        <StripButton label="Repo tab list" pressed={listOpen} onClick={() => setListOpen(!listOpen)}>
          <Glyph name="down" />
        </StripButton>
        {listOpen && (
          <RepoList
            api={api}
            tabs={tabs}
            closed={data?.closed ?? []}
            current={page.repo}
            workspace={workspaces?.current ?? null}
            others={(workspaces?.rows ?? []).filter((row) => row.name !== workspaces?.current)}
            onPick={show}
            onReopen={(path) => void reopen(path)}
            onOther={(workspace, path) => void switchWorkspace({ api, page, setPage }, workspace, path)}
            onClose={() => setListOpen(false)}
          />
        )}
      </div>
    </div>
  );
}
