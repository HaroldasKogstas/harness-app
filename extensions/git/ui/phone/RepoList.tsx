import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { MenuEntry, z } from '@harness/extension-api';
import type { Offer, RepoTab } from '../../shared.ts';
import type { RegionProps } from '../Page.tsx';
import { enterRepo, repoTabActions, stateNames, tabColors } from '../RepoTabs.tsx';
import { keepLast } from '../kept.ts';
import { folderName, looksLikeFolder, openRepoAt, openRows, plainFolder } from '../OpenPage.tsx';
import { usePeerRepos } from '../PeerRepos.tsx';
import { openRepoManager } from '../manager/actions.tsx';
import { isUnsafe, openClone, openInit, trustFolder } from '../remote/actions.tsx';
import { SidebarIcon } from '../sidebar/icons.tsx';
import { ToolbarIcon } from '../toolbar/button.tsx';
import { workspaceMenu } from '../workspace/actions.tsx';
import { Bar, Empty, ErrorNote, Glyph, ListHead, menuAt, Scroll } from './parts.tsx';
import { firstView, useTop } from './stack.ts';

type Tab = z.infer<typeof RepoTab>;
type OfferRow = z.infer<typeof Offer>;

const parentOf = (folder: string): string => folder.replace(/[\\/]+$/, '').replace(/[\\/][^\\/]*$/, '');

const headOf = (tab: Tab): string => tab.branch ?? (tab.commit === null ? 'No commits yet' : `HEAD detached at ${tab.commit}`);

function RepoRow({ name, pc, branch, detail, inner = false, bar, state, count, busy, onOpen, onMenu }: { name: string; pc?: ReactNode; branch: string | null; detail: string; inner?: boolean; bar?: string | undefined; state?: ReactNode; count?: number; busy?: ReactNode; onOpen(): void; onMenu?(at: { x: number; y: number }): void }) {
  return (
    <button
      type="button"
      data-testid="phone-repo"
      onClick={onOpen}
      onContextMenu={(event) => {
        if (onMenu === undefined) return;
        event.preventDefault();
        onMenu(menuAt(event));
      }}
      className={`relative flex min-h-[60px] w-full items-center gap-3 border-b border-line py-2 pr-3 text-left active:bg-hover ${inner ? 'pl-8' : 'pl-3'}`}
    >
      {bar !== undefined && <span aria-hidden="true" className={`absolute inset-y-2 left-0 w-[3px] rounded-r ${bar}`} />}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2 text-md text-text">
          {pc}
          <span className="truncate">{name}</span>
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-sm text-faint">
          {branch !== null && <SidebarIcon name={inner ? 'worktree' : 'branch'} className="size-3.5" />}
          {branch !== null && <span className="max-w-[70%] flex-none truncate text-muted">{branch}</span>}
          <span className="min-w-0 truncate" dir="rtl">
            <bdi>{detail}</bdi>
          </span>
        </span>
      </span>
      {busy ?? state}
      {busy === undefined && count !== undefined && count > 0 && (
        <span aria-label={count === 1 ? '1 change' : `${count} changes`} className="flex-none rounded-[3px] bg-line2 px-1.5 font-mono text-xs leading-5 text-text">
          {count.toLocaleString('en-US')}
        </span>
      )}
    </button>
  );
}

function OpenFolderSheet({ region, parents, onClose, onOpen }: { region: RegionProps; parents: readonly string[]; onClose(): void; onOpen(folder: string): Promise<string | null> }) {
  const { api } = region;
  const [folder, setFolder] = useState('');
  const [error, setError] = useState<string | null>(null);
  const target = plainFolder(folder);
  const open = async (): Promise<void> => {
    if (!looksLikeFolder(target)) return setError('Type the full path of a folder, for example C:\\work\\demo.');
    setError(null);
    const failed = await onOpen(target);
    if (failed === null) onClose();
    else setError(failed);
  };
  return (
    <api.Sheet
      label="Open a folder"
      title="Open a folder"
      onClose={onClose}
      footer={
        <>
          {api.opensPaths() && (
            <button type="button" className="btn btn-secondary" onClick={() => void api.pickFolder().then((picked) => picked !== null && setFolder(picked))}>
              Browse…
            </button>
          )}
          <api.BusyButton className="btn btn-primary" busyText="Opening…" disabled={target === ''} onClick={open}>
            Open
          </api.BusyButton>
        </>
      }
    >
      <div className="sheet-content">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm text-muted">Path on this PC</span>
          <input
            autoFocus
            aria-label="Path of the folder"
            placeholder="C:\work\demo"
            autoCapitalize="none"
            autoCorrect="off"
            enterKeyHint="go"
            value={folder}
            onChange={(event) => setFolder(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void open();
            }}
            className="field h-11 text-md"
          />
        </label>
        {error !== null && (
          <p role="alert" className="text-sm [overflow-wrap:anywhere] whitespace-pre-wrap text-red">
            {error}
          </p>
        )}
      </div>
      {folder === '' && parents.length > 0 && <p className="sheet-heading">Start from</p>}
      {folder === '' && parents.map((parent) => <api.SheetRow key={parent} icon={<SidebarIcon name="folder" className="size-4.5" />} label={parent} stay onSelect={() => setFolder(`${parent}\\`)} />)}
    </api.Sheet>
  );
}

function ClosedSheet({ region, closed, onClose, onPick }: { region: RegionProps; closed: ReadonlyArray<{ id: string; name: string; path: string }>; onClose(): void; onPick(folder: string, name: string): void }) {
  const { api } = region;
  const [text, setText] = useState('');
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = closed.filter((tab) => words.every((word) => `${tab.name} ${tab.path}`.toLowerCase().includes(word)));
  return (
    <api.Sheet label="Closed Repositories" title="Closed Repositories" onClose={onClose}>
      <div className="sheet-search">
        <label className="sheet-find">
          <SidebarIcon name="search" className="text-faint" />
          <input aria-label="Find a repository" placeholder="Find a repository" autoCapitalize="none" autoCorrect="off" enterKeyHint="search" value={text} onChange={(event) => setText(event.target.value)} />
        </label>
      </div>
      {found.length === 0 && <p className="sheet-empty">No repository fits this text.</p>}
      {found.map((tab) => (
        <api.SheetRow
          key={tab.id}
          label={tab.name}
          detail={parentOf(tab.path)}
          onSelect={() => {
            onClose();
            onPick(tab.path, tab.name);
          }}
        />
      ))}
    </api.Sheet>
  );
}

const parentsShown = 5;

let leftWith = '';

export function RepoList({ region }: { region: RegionProps }) {
  const { api, setPage } = region;
  const tabs = api.useData('tabs');
  const offers = keepLast('offers', 'all', api.useData('offers'));
  const workspaces = api.useData('workspaces');
  const top = useTop();
  const area = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState(() => leftWith);
  useEffect(() => void (leftWith = ''), []);
  api.usePopup(top && filter !== '' ? () => setFilter('') : null);
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ folder: string; text: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const [reopening, setReopening] = useState(false);
  const words = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const peers = usePeerRepos(api, words);
  const here = peers.here === undefined ? undefined : <api.DeviceIcon device={peers.here} />;
  const fits = (...texts: Array<string | null>): boolean => words.every((word) => texts.join(' ').toLowerCase().includes(word));
  const typed = looksLikeFolder(filter) ? plainFolder(filter) : null;
  const open = tabs?.tabs.filter((tab) => fits(tab.name, tab.path, tab.branch)) ?? [];
  const all = offers?.rows ?? [];
  const rows = openRows(all.filter((offer) => fits(offer.name, offer.path, offer.branch)), unfolded, words.length > 0);
  const closed = words.length > 0 ? (tabs?.closed.filter((tab) => fits(tab.name, tab.path) && !all.some((offer) => offer.path.toLowerCase() === tab.path.toLowerCase())) ?? []) : [];
  const names = new Map(all.filter((offer) => offer.source === 'project').map((offer) => [offer.path, offer.name]));

  const openAt = async (folder: string, name: string): Promise<string | null> => {
    setBusy(folder);
    setFailed(null);
    const opened = await openRepoAt(api, folder);
    setBusy(null);
    if ('error' in opened) return opened.error;
    leftWith = typed === null ? filter : '';
    setPage({ repo: opened.repo, name, view: firstView(opened.repo, opened.dirty ?? true), commit: null, commits: [] });
    return null;
  };
  const pick = async (folder: string, name: string): Promise<void> => {
    if (busy !== null) return;
    const text = await openAt(folder, name);
    if (text !== null) setFailed({ folder, text });
  };
  const parents = [...new Set([...(tabs?.tabs ?? []), ...all].map((item) => parentOf(item.path)))].filter((folder) => folder.length > 3).slice(0, parentsShown);
  const menu: MenuEntry[][] = [
    [
      { id: 'clone', label: 'Clone…', icon: <ToolbarIcon name="fetch" />, run: () => openClone(region) },
      { id: 'open-folder', label: 'Open a Folder…', icon: <ToolbarIcon name="folder" />, run: () => setAsking(true) },
      { id: 'init', label: 'Initialize a Repository…', icon: <Glyph name="plus" />, run: () => openInit(region) },
    ],
    [
      { id: 'manager', label: 'Repository Manager…', icon: <SidebarIcon name="submodule" />, run: () => openRepoManager(region) },
      ...((workspaces?.rows.length ?? 0) > 1 ? [{ id: 'workspace', label: workspaces?.current == null ? 'Workspace' : `Workspace: ${workspaces.current}`, icon: <ToolbarIcon name="workspace" />, groups: workspaceMenu(region, workspaces ?? undefined) }] : []),
      ...((tabs?.closed.length ?? 0) > 0 ? [{ id: 'closed', label: 'Closed Repositories', icon: <Glyph name="undo" />, run: () => setReopening(true) }] : []),
      { id: 'settings', label: 'Git Settings', icon: <SidebarIcon name="gear" />, run: () => api.openSettings(api.name) },
    ],
  ];

  const offerRow = (offer: OfferRow): ReactNode => {
    const inner = offer.source === 'worktree';
    const name = inner && offer.parent !== null ? `${names.get(offer.parent) ?? folderName(offer.parent)}: ${offer.name}` : offer.name;
    return <RepoRow key={`${offer.source}:${offer.path}`} name={offer.name} pc={here} branch={offer.branch} detail={parentOf(offer.path)} inner={inner} busy={busy === offer.path ? <api.Spinner className="size-4" /> : undefined} onOpen={() => void pick(offer.path, name)} />;
  };
  const projects = rows.filter((row) => row.kind === 'fold' || row.offer.source !== 'fork-app');
  const others = rows.filter((row) => row.kind === 'offer' && row.offer.source === 'fork-app');
  const rowOf = (row: (typeof rows)[number]): ReactNode =>
    row.kind === 'offer' ? (
      offerRow(row.offer)
    ) : (
      <button
        key={`fold:${row.parent}`}
        type="button"
        aria-expanded={row.open}
        onClick={() => setUnfolded((old) => new Set(old.has(row.parent) ? [...old].filter((item) => item !== row.parent) : [...old, row.parent]))}
        className="flex h-12 w-full items-center gap-2 border-b border-line pr-3 pl-8 text-left text-md text-muted active:bg-hover"
      >
        <Glyph name="down" className={`size-4 text-faint ${row.open ? '' : '-rotate-90'}`} />
        {row.count} worktrees
      </button>
    );
  const nothing = tabs !== undefined && offers !== undefined && open.length === 0 && rows.length === 0 && closed.length === 0 && peers.devices.every((device) => device.rows.length === 0);

  return (
    <div data-testid="phone-repos" className={top ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
      <Bar api={api} title="Git" sub={workspaces?.current != null && workspaces.rows.length > 1 ? workspaces.current : null} menu={menu} />
      <div className="flex flex-none p-2">
        <label className="sheet-find min-w-0 flex-1">
          <SidebarIcon name="search" className="text-faint" />
          <input
            aria-label="Find a repository"
            placeholder="Find a repository"
            autoCapitalize="none"
            autoCorrect="off"
            enterKeyHint={typed === null ? 'search' : 'go'}
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              if (typed !== null) void pick(typed, folderName(typed));
              else event.currentTarget.blur();
            }}
          />
          {filter !== '' && (
            <button type="button" aria-label="Clear" onClick={() => setFilter('')} className="-mr-2 grid size-9 flex-none place-items-center text-faint">
              <Glyph name="x" className="size-4" />
            </button>
          )}
        </label>
      </div>
      {failed !== null && (
        <ErrorNote text={`${failed.folder}\n${failed.text}`}>
          {isUnsafe(failed.text) && (
            <button type="button" className="btn btn-secondary" onClick={() => void trustFolder(api, failed.folder).then((trusted) => (trusted ? pick(failed.folder, folderName(failed.folder)) : undefined))}>
              Trust this folder
            </button>
          )}
          {/not in a git repository/i.test(failed.text) && (
            <button type="button" className="btn btn-secondary" onClick={() => openInit(region, failed.folder)}>
              Initialize a repository here
            </button>
          )}
          <button type="button" className="btn btn-plain" onClick={() => setFailed(null)}>
            Close
          </button>
        </ErrorNote>
      )}
      <Scroll area={area} keep="repos" ready={tabs !== undefined} label="Repositories">
        {typed !== null && (
          <button type="button" onClick={() => void pick(typed, folderName(typed))} className="flex min-h-[52px] w-full items-center gap-3 border-b border-line px-3 text-left active:bg-hover">
            {busy === typed ? <api.Spinner className="size-4.5" /> : <SidebarIcon name="folder" className="size-4.5 text-muted" />}
            <span className="min-w-0 flex-1 text-md [overflow-wrap:anywhere]">Open {typed}</span>
          </button>
        )}
        {open.length > 0 && <ListHead name="Open" count={open.length} />}
        {open.map((tab) => (
          <RepoRow
            key={tab.id}
            name={tab.name}
            pc={here}
            branch={tab.missing ? null : headOf(tab)}
            detail={tab.missing ? 'The folder is gone' : parentOf(tab.path)}
            bar={tabColors.find((color) => color.id === tab.color)?.bar}
            state={tab.state === null ? tab.signIn ? <span className="flex-none text-sm text-acc2">Sign in</span> : undefined : <span className="flex-none rounded-[2px] border border-acc px-1.5 font-mono text-xs leading-5 text-acc">{stateNames[tab.state]}</span>}
            count={tab.changes ?? 0}
            onOpen={() => {
              leftWith = filter;
              enterRepo(region, tab);
            }}
            onMenu={(at) => repoTabActions.menu(tab, at)}
          />
        ))}
        {(tabs === undefined || offers === undefined) && open.length === 0 && <api.Wait text="Looking for repositories…" className="px-3 py-4 text-md" />}
        {projects.length > 0 && <ListHead name="Projects" />}
        {projects.map(rowOf)}
        {others.length > 0 && <ListHead name="From the Fork app" />}
        {others.map(rowOf)}
        {closed.length > 0 && <ListHead name="Closed" />}
        {closed.map((tab) => (
          <RepoRow key={`closed:${tab.id}`} name={tab.name} pc={here} branch={null} detail={parentOf(tab.path)} busy={busy === tab.path ? <api.Spinner className="size-4" /> : undefined} onOpen={() => void pick(tab.path, tab.name)} />
        ))}
        {peers.peers.length > 0 && typed === null && <api.DeviceLines answers={peers.answers} missing="repositories" className="px-3 pt-3 text-sm" />}
        {typed === null &&
          peers.devices.map(({ device, name, rows: found }) =>
            found.length === 0 ? null : (
              <section key={device} aria-label={`Repositories on ${name}`}>
                <ListHead
                  name={
                    <span className="flex items-center gap-1.5">
                      <api.DeviceIcon device={device} className="size-4" />
                      {`On ${name}`}
                    </span>
                  }
                />
                {found.map((repo) => (
                  <RepoRow
                    key={repo.path}
                    name={repo.name}
                    pc={<api.DeviceIcon device={device} />}
                    branch={repo.branch}
                    detail={parentOf(repo.path)}
                    onOpen={() => {
                      leftWith = filter;
                      api.openRemotePage(device, 'git', repo.path);
                    }}
                  />
                ))}
              </section>
            ),
          )}
        {nothing && typed === null && (
          <Empty>
            {words.length > 0 ? 'No repository fits this text.' : 'No repository yet. Clone one, or open a folder.'}
            {words.length === 0 && (
              <span className="flex flex-wrap justify-center gap-2">
                <button type="button" className="btn btn-primary" onClick={() => openClone(region)}>
                  Clone…
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => setAsking(true)}>
                  Open a folder…
                </button>
              </span>
            )}
          </Empty>
        )}
        <div className="h-6" />
      </Scroll>
      {reopening && <ClosedSheet region={region} closed={tabs?.closed ?? []} onClose={() => setReopening(false)} onPick={(folder, name) => void pick(folder, name)} />}
      {asking && <OpenFolderSheet region={region} parents={parents} onClose={() => setAsking(false)} onOpen={(folder) => openAt(folder, folderName(folder))} />}
    </div>
  );
}
