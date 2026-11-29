import { Fragment, useEffect, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import type { CommandInput } from '@harness/extension-api';
import type { PageState } from '../shared.ts';
import { registerCommand } from './commands.ts';
import type { GitUi, RegionProps } from './Page.tsx';
import { isUnsafe, openClone, openInit, trustFolder } from './remote/actions.tsx';
import { openRepoManager } from './manager/actions.tsx';

type Offer = { path: string; name: string; branch: string | null; source: 'project' | 'worktree' | 'fork-app'; parent: string | null };
type View = PageState['view'];

const sourceLabels: Record<Offer['source'], string> = { project: 'Project', worktree: 'worktree', 'fork-app': 'Fork app' };

export const folderName = (folder: string): string => folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder;
export const looksLikeFolder = (text: string): boolean => /^(?:[a-zA-Z]:[\\/]|\\\\[^\\])/.test(text.trim());
export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

let failure: string | null = null;
const failureListeners = new Set<() => void>();

function setFailure(text: string | null): void {
  failure = text;
  for (const listener of failureListeners) listener();
}

function useFailure(): string | null {
  return useSyncExternalStore(
    (listener) => (failureListeners.add(listener), () => failureListeners.delete(listener)),
    () => failure,
  );
}

const pageOf = (api: GitUi): string => `${api.name}.main`;
const shownView = (view: View): Exclude<View, 'open'> => (view === 'open' ? 'commits' : view);

export async function openRepoAt(api: GitUi, folder: string): Promise<{ repo: string } | { error: string }> {
  try {
    return await api.call('openRepo', { path: folder, activate: true });
  } catch (error) {
    return { error: messageOf(error) };
  }
}

export async function openFolder(api: GitUi, folder: string, view: View): Promise<void> {
  const opened = await openRepoAt(api, folder);
  if ('error' in opened) {
    setFailure(`${folder}: ${opened.error}`);
    api.openPage(pageOf(api), { state: { repo: null, name: null, view: 'open', commit: null, commits: [] } satisfies PageState });
    return;
  }
  setFailure(null);
  api.openPage(pageOf(api), { state: { repo: opened.repo, name: folderName(folder), view: shownView(view), commit: null, commits: [] } satisfies PageState });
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
  const target = folder ?? (await sessionFolder(api, input));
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
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" className="size-3 flex-none">
      <circle cx="5" cy="3.5" r="1.5" />
      <circle cx="5" cy="12.5" r="1.5" />
      <circle cx="11" cy="5.5" r="1.5" />
      <path d="M5 5v6M11 7c0 2.5-2 3-6 4" />
    </svg>
  );
}

export function OpenPage({ api, page, setPage }: RegionProps) {
  const offers = api.useData('offers');
  const tabs = api.useData('tabs');
  const shownFailure = useFailure();
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const active = tabs?.tabs.find((tab) => tab.id === tabs.active) ?? tabs?.tabs[0];
  const adopt = page.repo === null && page.view !== 'open' && active !== undefined;

  useEffect(() => {
    if (adopt) setPage({ repo: active.id, name: active.name, commit: null });
  }, [adopt, active?.id]);

  if (adopt || (page.repo === null && page.view !== 'open' && tabs === undefined)) return <api.Wait text="Looking for repositories…" className="m-auto" />;

  const words = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = looksLikeFolder(filter) ? [] : (offers?.rows ?? []).filter((offer) => matches(offer, words));
  const current = Math.min(selected, Math.max(0, rows.length - 1));
  const names = new Map((offers?.rows ?? []).filter((offer) => offer.source === 'project').map((offer) => [offer.path, offer.name]));
  const view = shownView(page.view);
  const failedText = error ?? shownFailure ?? '';
  const failedFolder = failedText.includes('\n') ? '' : failedText.slice(0, Math.max(0, failedText.indexOf(': ')));

  async function open(folder: string, name: string): Promise<void> {
    setBusy(folder);
    setError(null);
    const opened = await openRepoAt(api, folder);
    setBusy(null);
    if ('error' in opened) {
      setError(`${folder}: ${opened.error}`);
      return;
    }
    setFailure(null);
    setPage({ repo: opened.repo, name, view, commit: null });
  }

  async function openAll(source: Offer['source']): Promise<void> {
    const list = (offers?.rows ?? []).filter((offer) => offer.source === source);
    setBusy(`all:${source}`);
    setError(null);
    const failed: string[] = [];
    let first: { repo: string; name: string } | null = null;
    for (const offer of list) {
      try {
        const opened: { repo: string } | { error: string } = await api.call('openRepo', { path: offer.path, activate: first === null });
        if ('error' in opened) failed.push(`${offer.path}: ${opened.error}`);
        else first ??= { repo: opened.repo, name: offer.name };
      } catch (caught) {
        failed.push(`${offer.path}: ${messageOf(caught)}`);
      }
    }
    setBusy(null);
    if (failed.length > 0) setError(failed.join('\n'));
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

  function onKey(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setSelected(Math.max(0, Math.min(rows.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1))));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      const offer = rows[current];
      if (looksLikeFolder(filter)) void open(filter.trim(), folderName(filter.trim()));
      else if (offer !== undefined) void open(offer.path, labelOf(offer));
    }
  }

  const header = (source: Offer['source']) => {
    const count = (offers?.rows ?? []).filter((offer) => offer.source === source).length;
    const title = source === 'fork-app' ? 'Repo tabs of the Fork app' : 'Projects';
    return (
      <div className="mt-4 flex items-center gap-2 px-3 pb-1 first:mt-0">
        <h3 className="type-module-title flex-1">{title}</h3>
        {source === 'project' && (offers?.rows ?? []).some((offer) => offer.source === 'worktree') && (
          <api.BusyButton type="button" className="btn btn-plain h-6 px-2 text-[11.5px]" busy={busy === 'all:worktree'} busyText="Opening…" disabled={busy !== null} onClick={() => openAll('worktree')}>
            Open all worktrees
          </api.BusyButton>
        )}
        <api.BusyButton type="button" className="btn btn-plain h-6 px-2 text-[11.5px]" busy={busy === `all:${source}`} busyText="Opening…" disabled={busy !== null || count === 0} onClick={() => openAll(source)}>
          {source === 'project' ? 'Open all Projects' : 'Open all'}
        </api.BusyButton>
      </div>
    );
  };

  return (
    <div data-testid="git-open-page" className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none items-center gap-2 border-b border-line px-4 py-3">
        <h2 className="mr-2 text-[14px] font-semibold text-text">Open a repository</h2>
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
          className="field h-8 min-w-0 flex-1 px-2 text-[12.5px]"
        />
        <api.BusyButton type="button" className="btn btn-secondary h-8 gap-2 px-3 text-[12.5px]" disabled={busy !== null} onClick={() => openPicked()}>
          Open folder…
          <api.KeyHint action={`${api.name}.open-item`} />
        </api.BusyButton>
        <button type="button" className="btn btn-secondary h-8 gap-2 px-3 text-[12.5px]" onClick={() => openClone({ api, page, setPage })}>
          Clone…
          <api.KeyHint action={`${api.name}.clone`} />
        </button>
        <button type="button" className="btn btn-secondary h-8 gap-2 px-3 text-[12.5px]" onClick={() => openInit({ api, page, setPage })}>
          Initialize…
          <api.KeyHint action={`${api.name}.init`} />
        </button>
        <button type="button" className="btn btn-secondary h-8 px-3 text-[12.5px]" onClick={() => openRepoManager({ api, page, setPage })}>
          Repository manager…
        </button>
      </div>
      {(shownFailure ?? error) !== null && (
        <p role="alert" className="mx-4 mt-3 flex flex-none items-start gap-3 rounded-[3px] border border-line2 px-3 py-2 text-[12.5px] whitespace-pre-wrap text-red">
          <span className="min-w-0 flex-1">{error ?? shownFailure}</span>
          {failedFolder !== '' && isUnsafe(error ?? shownFailure ?? '') && (
            <button type="button" className="flex-none text-muted hover:text-text" onClick={() => void trustFolder(api, failedFolder).then((trusted) => (trusted ? open(failedFolder, folderName(failedFolder)) : undefined))}>
              Trust this folder
            </button>
          )}
          {failedFolder !== '' && /not in a git repository/i.test(error ?? shownFailure ?? '') && (
            <button type="button" className="flex-none text-muted hover:text-text" onClick={() => openInit({ api, page, setPage }, failedFolder)}>
              Initialize a repository here
            </button>
          )}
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
      <div role="listbox" aria-label="Repositories that are not open" className="min-h-0 flex-1 overflow-y-auto px-1 py-3">
        {offers === undefined ? (
          <api.Wait text="Looking for repositories…" className="px-3" />
        ) : rows.length === 0 ? (
          <p className="px-3 text-faint">{looksLikeFolder(filter) ? 'Press Enter to open this folder.' : offers.rows.length === 0 ? 'Each repository that is known is open. "Open folder…" opens another folder.' : 'No repository matches the filter.'}</p>
        ) : (
          rows.map((offer, index) => {
            const previous = rows[index - 1];
            const sourceGroup = offer.source === 'fork-app' ? 'fork-app' : 'project';
            const newGroup = previous === undefined || (previous.source === 'fork-app') !== (offer.source === 'fork-app');
            const lonely = offer.source === 'worktree' && offer.parent !== null && previous?.path !== offer.parent && previous?.parent !== offer.parent;
            return (
              <Fragment key={`${offer.source}:${offer.path}`}>
                {newGroup && header(sourceGroup)}
                {lonely && offer.parent !== null && <p className="truncate px-3 pt-1 font-mono text-[12px] text-faint">{names.get(offer.parent) ?? folderName(offer.parent)} (open)</p>}
                <div
                  role="option"
                  aria-selected={index === current}
                  title={`${offer.path}${offer.branch === null ? '' : `\n${offer.branch}`}`}
                  onPointerMove={() => index !== current && setSelected(index)}
                  onClick={() => busy === null && void open(offer.path, labelOf(offer))}
                  className={`flex h-9 cursor-pointer items-center gap-3 rounded-[3px] pr-3 ${offer.source === 'worktree' ? 'pl-8' : 'pl-3'} ${index === current ? 'bg-tint text-text' : 'text-muted'}`}
                >
                  <span className="max-w-[40%] flex-none truncate font-mono text-[12.5px] text-text">{offer.name}</span>
                  {offer.branch !== null && (
                    <span className="flex max-w-[30%] flex-none items-center gap-1 truncate font-mono text-[11.5px] text-muted">
                      <BranchIcon />
                      <span className="truncate">{offer.branch}</span>
                    </span>
                  )}
                  <span className="min-w-0 flex-1 truncate text-[11.5px] text-faint">{offer.path}</span>
                  {busy === offer.path ? <api.Wait text={`Opening ${offer.name}...`} className="flex-none text-[11.5px]" /> : <span className="chip h-5 flex-none px-1.5 text-[10.5px]">{sourceLabels[offer.source]}</span>}
                </div>
              </Fragment>
            );
          })
        )}
      </div>
    </div>
  );
}
