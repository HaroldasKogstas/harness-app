import { Fragment, useEffect, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import type { CommandInput } from '@harness/extension-api';
import type { PageState } from '../shared.ts';
import { repoComes, useRepoComing } from './coming.ts';
import { registerCommand } from './commands.ts';
import { confirm } from './confirm.tsx';
import type { GitUi, RegionProps } from './Page.tsx';
import { firstView, goToRepo } from './phone/stack.ts';
import { isUnsafe, openClone, openInit, trustFolder } from './remote/actions.tsx';
import { openRepoManager } from './manager/actions.tsx';
import { useRowInView } from './row-in-view.ts';
import { PeerRepos, usePeerRepos } from './PeerRepos.tsx';

type Offer = { path: string; name: string; branch: string | null; source: 'project' | 'worktree' | 'fork-app'; parent: string | null };
type View = PageState['view'];

const sourceLabels: Record<Offer['source'], string> = { project: 'Project', worktree: 'Worktree', 'fork-app': 'Fork app' };

export const folderName = (folder: string): string => folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder;
export const plainFolder = (text: string): string => text.trim().replace(/^"(.*)"$/, '$1').trim();
export const looksLikeFolder = (text: string): boolean => /^(?:[a-zA-Z]:[\\/]|\\\\[^\\])/.test(plainFolder(text));
export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export type OpenRow<T> = { kind: 'offer'; offer: T } | { kind: 'fold'; parent: string; count: number; open: boolean };

export const foldedFrom = 6;
const askFrom = 10;

export function openRows<T extends { path: string; source: Offer['source']; parent: string | null }>(offers: readonly T[], unfolded: ReadonlySet<string>, filtering: boolean): OpenRow<T>[] {
  const counts = new Map<string, number>();
  for (const offer of offers) if (offer.source === 'worktree' && offer.parent !== null) counts.set(offer.parent, (counts.get(offer.parent) ?? 0) + 1);
  const rows: OpenRow<T>[] = [];
  const named = new Set<string>();
  for (const offer of offers) {
    const parent = offer.source === 'worktree' ? offer.parent : null;
    const count = parent === null ? 0 : (counts.get(parent) ?? 0);
    if (parent === null || filtering || count < foldedFrom) {
      rows.push({ kind: 'offer', offer });
      continue;
    }
    const open = unfolded.has(parent);
    if (!named.has(parent)) rows.push({ kind: 'fold', parent, count, open });
    named.add(parent);
    if (open) rows.push({ kind: 'offer', offer });
  }
  return rows;
}

type Failed = { folder: string | null; text: string };

let failure: Failed | null = null;
const failureListeners = new Set<() => void>();

function setFailure(next: Failed | null): void {
  failure = next;
  for (const listener of failureListeners) listener();
}

function useFailure(): Failed | null {
  return useSyncExternalStore(
    (listener) => (failureListeners.add(listener), () => failureListeners.delete(listener)),
    () => failure,
  );
}

const pageOf = (api: GitUi): string => `${api.name}.main`;
const shownView = (view: View): Exclude<View, 'open'> => (view === 'open' ? 'commits' : view);

export async function openRepoAt(api: GitUi, folder: string): Promise<{ repo: string; dirty?: boolean | undefined } | { error: string }> {
  try {
    return await api.call('openRepo', { path: folder, activate: true });
  } catch (error) {
    return { error: messageOf(error) };
  }
}

export async function openFolder(api: GitUi, folder: string, view: View): Promise<void> {
  const arrived = repoComes();
  const opened = await openRepoAt(api, folder);
  arrived(!('error' in opened));
  if ('error' in opened) {
    setFailure({ folder, text: opened.error });
    api.openPage(pageOf(api), { state: { repo: null, name: null, view: 'open', commit: null, commits: [] } satisfies PageState });
    return;
  }
  setFailure(null);
  goToRepo(opened.repo, true);
  const first = document.documentElement.hasAttribute('data-phone') && view !== 'changes' ? firstView(opened.repo, opened.dirty ?? true) : shownView(view);
  api.openPage(pageOf(api), { state: { repo: opened.repo, name: folderName(folder), view: first, commit: null, commits: [] } satisfies PageState });
}

async function sessionFolder(api: GitUi, input: CommandInput): Promise<string | null> {
  if (input.sessionId === undefined) return null;
  try {
    return (await api.call('sessionFolder', { sessionId: input.sessionId })).folder;
  } catch {
    return null;
  }
}

async function openForSession(api: GitUi, input: CommandInput, view: View, folder?: string): Promise<void> {
  const arrived = repoComes();
  const target = folder ?? (await sessionFolder(api, input));
  arrived(target !== null);
  if (target === null) {
    api.openPage(pageOf(api), { state: { repo: null, name: null, view, commit: null, commits: [] } satisfies PageState });
    return;
  }
  await openFolder(api, target, view);
}

async function pickAndOpen(api: GitUi): Promise<void> {
  const folder = await api.pickFolder();
  if (folder !== null) await openFolder(api, folder, 'commits');
}

export function startWaysIn(api: GitUi): void {
  const argument = (input: CommandInput): string | undefined => {
    const text = input.args?.trim() ?? '';
    return text === '' ? undefined : text;
  };
  registerCommand('open', { run: (input) => openForSession(api, input, 'commits', argument(input)) });
  registerCommand('local-changes', { run: (input) => openForSession(api, input, 'changes') });
  registerCommand('open-session', { run: (input) => openForSession(api, input, 'commits') });
  registerCommand('open-folder', { run: (input) => (argument(input) === undefined ? pickAndOpen(api) : openFolder(api, argument(input) ?? '', 'commits')) });
  registerCommand('open-item', { run: () => pickAndOpen(api) });
}

function matches(offer: Offer, words: readonly string[]): boolean {
  const text = `${offer.name} ${offer.path} ${offer.branch ?? ''} ${sourceLabels[offer.source]}`.toLowerCase();
  return words.every((word) => text.includes(word));
}

export function BranchIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" className="size-3 flex-none self-center">
      <circle cx="5" cy="3.5" r="1.5" />
      <circle cx="5" cy="12.5" r="1.5" />
      <circle cx="11" cy="5.5" r="1.5" />
      <path d="M5 5v6M11 7c0 2.5-2 3-6 4" />
    </svg>
  );
}

function OfferRow({ api, offer, pc, selected, opening, onPoint, onOpen }: { api: GitUi; offer: Offer; pc: string | undefined; selected: boolean; opening: boolean; onPoint(): void; onOpen(): void }) {
  return (
    <div
      role="option"
      aria-selected={selected}
      title={`${offer.path}${offer.branch === null ? '' : `\n${offer.branch}`}`}
      onPointerMove={onPoint}
      onClick={onOpen}
      className={`flex h-9 cursor-pointer items-center gap-3 rounded-[3px] pr-3 ${offer.source === 'worktree' ? 'pl-8' : 'pl-3'} ${selected ? 'bg-tint text-text' : 'text-muted'}`}
    >
      {pc !== undefined && <api.DeviceIcon device={pc} className="-mr-1" />}
      <span className="flex min-w-0 flex-1 items-baseline gap-3">
        <span className="max-w-[40%] flex-none truncate text-base text-text">{offer.name}</span>
        {offer.branch !== null && (
          <span className="flex max-w-[30%] flex-none items-baseline gap-1 truncate font-mono text-sm text-muted">
            <BranchIcon />
            <span className="truncate">{offer.branch}</span>
          </span>
        )}
        <span className="min-w-0 flex-1 truncate text-sm text-faint">{offer.path}</span>
      </span>
      {opening ? <api.Wait text={`Opening ${offer.name}…`} className="flex-none text-sm" /> : offer.source === 'worktree' && <span className="chip h-5 flex-none px-1.5 text-xs">{sourceLabels.worktree}</span>}
    </div>
  );
}

const wayClass = 'btn btn-secondary h-7 flex-none gap-2 px-3 text-base @max-[500px]/gitopen:px-2';

function WayKey({ api, name }: { api: GitUi; name: string }) {
  return (
    <span className="contents @max-[960px]/gitopen:hidden">
      <api.KeyHint action={`${api.name}.${name}`} />
    </span>
  );
}

export function OpenPage({ api, page, setPage }: RegionProps) {
  const offers = api.useData('offers');
  const tabs = api.useData('tabs');
  const shownFailure = useFailure();
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState(0);
  const [byKey, setByKey] = useState(false);
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<Failed | null>(null);
  const active = tabs?.tabs.find((tab) => tab.id === tabs.active) ?? tabs?.tabs[0];
  const list = useRowInView(byKey ? selected : -1);
  const coming = useRepoComing() && page.repo === null && page.view !== 'open';
  const adopt = !coming && page.repo === null && page.view !== 'open' && active !== undefined;
  const words = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const waits = coming || adopt || (page.repo === null && page.view !== 'open' && tabs === undefined);
  const peers = usePeerRepos(api, words, waits);

  useEffect(() => {
    if (adopt) setPage({ repo: active.id, name: active.name, commit: null });
  }, [adopt, active?.id]);

  if (waits) return <api.Wait text="Looking for repositories…" className="m-auto" />;

  const rows = looksLikeFolder(filter) ? [] : openRows((offers?.rows ?? []).filter((offer) => matches(offer, words)), unfolded, words.length > 0);
  const away = looksLikeFolder(filter) ? [] : peers.devices.flatMap(({ device, rows: found }) => found.map((repo) => ({ device, path: repo.path })));
  const current = Math.min(selected, Math.max(0, rows.length + away.length - 1));
  const names = new Map((offers?.rows ?? []).filter((offer) => offer.source === 'project').map((offer) => [offer.path, offer.name]));
  const view = shownView(page.view);
  const failed = error ?? shownFailure;
  const failedFolder = failed?.folder ?? null;

  async function open(folder: string, name: string): Promise<void> {
    setBusy(folder);
    setError(null);
    const opened = await openRepoAt(api, folder);
    setBusy(null);
    if ('error' in opened) {
      setError({ folder, text: opened.error });
      return;
    }
    setFailure(null);
    setPage({ repo: opened.repo, name, view, commit: null });
  }

  async function openAll(source: Offer['source']): Promise<void> {
    const list = (offers?.rows ?? []).filter((offer) => offer.source === source);
    if (list.length > askFrom && !(await confirm({ title: `Open ${list.length} Repo tabs?`, items: [], note: 'Each repository opens in its own Repo tab.', confirm: 'Open All', safe: true }))) return;
    setBusy(`all:${source}`);
    setError(null);
    const lines: string[] = [];
    let first: { repo: string; name: string } | null = null;
    for (const offer of list) {
      try {
        const opened: { repo: string } | { error: string } = await api.call('openRepo', { path: offer.path, activate: first === null });
        if ('error' in opened) lines.push(`${offer.path}: ${opened.error}`);
        else first ??= { repo: opened.repo, name: offer.name };
      } catch (caught) {
        lines.push(`${offer.path}: ${messageOf(caught)}`);
      }
    }
    setBusy(null);
    if (lines.length > 0) setError({ folder: null, text: lines.join('\n') });
    if (first !== null) {
      setFailure(null);
      setPage({ repo: first.repo, name: first.name, view, commit: null });
    }
  }

  async function openPicked(): Promise<void> {
    const folder = await api.pickFolder();
    if (folder !== null) await open(folder, folderName(folder));
  }

  const labelOf = (offer: Offer): string => (offer.source === 'worktree' && offer.parent !== null ? `${names.get(offer.parent) ?? folderName(offer.parent)}: ${offer.name}` : offer.name);

  const fold = (parent: string): void => setUnfolded((old) => new Set(old.has(parent) ? [...old].filter((item) => item !== parent) : [...old, parent]));

  function onKey(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setByKey(true);
      setSelected(Math.max(0, Math.min(rows.length + away.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1))));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      const row = rows[current];
      const far = away[current - rows.length];
      if (looksLikeFolder(filter)) void open(plainFolder(filter), folderName(plainFolder(filter)));
      else if (row?.kind === 'fold') fold(row.parent);
      else if (row !== undefined && busy === null) void open(row.offer.path, labelOf(row.offer));
      else if (far !== undefined) api.openRemotePage(far.device, 'git', far.path, { newTab: event.ctrlKey });
    }
  }

  const point = (index: number): void => {
    if (index === current) return;
    setByKey(false);
    setSelected(index);
  };

  const header = (source: Offer['source']) => {
    const count = (offers?.rows ?? []).filter((offer) => offer.source === source).length;
    const title = source === 'fork-app' ? 'Repo tabs of the Fork app' : 'Projects';
    return (
      <div className="mt-4 flex items-center gap-2 px-3 pb-1 first:mt-0">
        <h3 className="type-module-title flex-1">{title}</h3>
        {source === 'project' && (offers?.rows ?? []).some((offer) => offer.source === 'worktree') && (
          <api.BusyButton type="button" className="btn btn-plain h-6 px-2 text-sm" busy={busy === 'all:worktree'} busyText="Opening…" disabled={busy !== null} onClick={() => openAll('worktree')}>
            Open all worktrees
          </api.BusyButton>
        )}
        <api.BusyButton type="button" className="btn btn-plain h-6 px-2 text-sm" busy={busy === `all:${source}`} busyText="Opening…" disabled={busy !== null || count === 0} onClick={() => openAll(source)}>
          {source === 'project' ? 'Open all Projects' : 'Open all'}
        </api.BusyButton>
      </div>
    );
  };

  return (
    <div data-testid="git-open-page" className="flex min-h-0 flex-1 flex-col">
      <div className="@container/gitopen flex-none border-b border-line">
        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          <h2 className="mr-2 flex-none text-md font-semibold text-text">Open a repository</h2>
          <input
            autoFocus
            aria-label="Filter the repositories, or type the path of a folder"
            placeholder="Filter, or type the path of a folder"
            value={filter}
            onChange={(event) => {
              setFilter(event.target.value);
              setSelected(0);
            }}
            onKeyDown={onKey}
            className="field h-7 min-w-[220px] flex-1 px-2 text-base"
          />
          <div className="flex flex-wrap items-center gap-2">
            <api.BusyButton type="button" className={wayClass} disabled={busy !== null} onClick={() => openPicked()}>
              Open folder…
              <WayKey api={api} name="open-item" />
            </api.BusyButton>
            <button type="button" className={wayClass} onClick={() => openClone({ api, page, setPage })}>
              Clone…
              <WayKey api={api} name="clone" />
            </button>
            <button type="button" className={wayClass} onClick={() => openInit({ api, page, setPage })}>
              Initialize…
              <WayKey api={api} name="init" />
            </button>
            <button type="button" className={wayClass} onClick={() => openRepoManager({ api, page, setPage })}>
              Repository manager…
            </button>
          </div>
        </div>
      </div>
      {failed !== null && (
        <p role="alert" className="mx-4 mt-3 flex flex-none items-start gap-3 rounded-[3px] border border-line2 px-3 py-2 text-base whitespace-pre-wrap text-red">
          <span className="flex min-w-0 flex-1 flex-wrap gap-x-3 gap-y-1">
            <span className="min-w-[min(100%,260px)] flex-1 [overflow-wrap:anywhere]">{failedFolder === null ? failed.text : `${failedFolder}: ${failed.text}`}</span>
            {failedFolder !== null && isUnsafe(failed.text) && (
              <button type="button" className="flex-none text-muted hover:text-text" onClick={() => void trustFolder(api, failedFolder).then((trusted) => (trusted ? open(failedFolder, folderName(failedFolder)) : undefined))}>
                Trust this folder
              </button>
            )}
            {failedFolder !== null && /not in a git repository/i.test(failed.text) && (
              <button type="button" className="flex-none text-muted hover:text-text" onClick={() => openInit({ api, page, setPage }, failedFolder)}>
                Initialize a repository here
              </button>
            )}
          </span>
          <button
            type="button"
            className="text-faint hover:text-text"
            aria-label="Hide the message"
            onClick={() => {
              setError(null);
              setFailure(null);
            }}
          >
            ×
          </button>
        </p>
      )}
      <div ref={list} role="listbox" aria-label="Repositories that are not open" onMouseDown={(event) => event.preventDefault()} className="min-h-0 flex-1 overflow-y-auto px-1 py-3">
        {offers === undefined ? (
          <api.Wait text="Looking for repositories…" className="px-3" />
        ) : rows.length === 0 && away.length > 0 ? null : rows.length === 0 ? (
          <p className="px-3 text-faint">{looksLikeFolder(filter) ? 'Press Enter to open this folder.' : offers.rows.length === 0 ? (tabs?.tabs.length ?? 0) === 0 ? 'No repository yet. Open a folder or clone one. The repositories of your Projects show here by themselves.' : 'Each known repository is open. "Open folder…" opens another one.' : 'No repository matches the filter.'}</p>
        ) : (
          rows.map((row, index) => {
            const before = rows[index - 1];
            const previous = before === undefined ? undefined : before.kind === 'fold' ? { source: 'worktree' as const, path: '', parent: before.parent } : before.offer;
            const offer = row.kind === 'fold' ? { source: 'worktree' as const, path: '', parent: row.parent } : row.offer;
            const sourceGroup = offer.source === 'fork-app' ? 'fork-app' : 'project';
            const newGroup = previous === undefined || (previous.source === 'fork-app') !== (offer.source === 'fork-app');
            const lonely = offer.source === 'worktree' && offer.parent !== null && previous?.path !== offer.parent && previous?.parent !== offer.parent;
            return (
              <Fragment key={row.kind === 'fold' ? `fold:${row.parent}` : `${offer.source}:${offer.path}`}>
                {newGroup && header(sourceGroup)}
                {lonely && offer.parent !== null && <p className="truncate px-3 pt-1 text-sm text-faint">{names.get(offer.parent) ?? `${folderName(offer.parent)} (open)`}</p>}
                {row.kind === 'fold' ? (
                  <div
                    role="option"
                    aria-selected={index === current}
                    aria-expanded={row.open}
                    onPointerMove={() => point(index)}
                    onClick={() => fold(row.parent)}
                    className={`flex h-9 cursor-pointer items-center gap-1.5 rounded-[3px] pr-3 pl-7 text-base ${index === current ? 'bg-tint text-text' : 'text-muted'}`}
                  >
                    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" className={`size-3.5 flex-none ${row.open ? '' : '-rotate-90'}`}>
                      <path d="m4 6 4 4 4-4" />
                    </svg>
                    {row.count} worktrees
                  </div>
                ) : (
                  <OfferRow offer={row.offer} pc={peers.here} selected={index === current} opening={busy === row.offer.path} onPoint={() => point(index)} onOpen={() => busy === null && void open(row.offer.path, labelOf(row.offer))} api={api} />
                )}
              </Fragment>
            );
          })
        )}
        {!looksLikeFolder(filter) && <PeerRepos api={api} found={peers} current={current - rows.length} onPoint={(index) => point(rows.length + index)} />}
      </div>
    </div>
  );
}
