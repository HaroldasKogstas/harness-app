import { useState } from 'react';
import type { MenuEntry, z } from '@harness/extension-api';
import type { Workspaces } from '../../shared.ts';
import type { RegionProps } from '../Page.tsx';
import { openDialog } from '../dialog/host.tsx';
import { confirm } from '../confirm.tsx';
import { openRepoManager } from '../manager/actions.tsx';

type Data = z.infer<typeof Workspaces>;

let latest: Data | undefined;

const baseName = (folder: string): string => folder.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? folder;

export const shortName = (name: string): string => name.split('/').pop() ?? name;

export async function switchWorkspace(region: RegionProps, name: string | null, repo?: string): Promise<void> {
  const { api } = region;
  let target = name;
  if (target === null) {
    const rows = latest?.rows ?? [];
    const at = rows.findIndex((row) => row.name === latest?.current);
    target = rows[(at + 1) % Math.max(1, rows.length)]?.name ?? null;
  }
  if (target === null) return;
  try {
    await api.call('workspaceSwitch', { name: target });
    if (repo !== undefined) await api.call('openRepo', { path: repo, activate: true });
  } catch (error) {
    api.notice(error instanceof Error ? error.message : String(error));
  }
}

export function workspaceTree(names: readonly string[], leaf: (name: string, label: string) => MenuEntry): MenuEntry[] {
  const groups = new Map<string, string[]>();
  const entries: MenuEntry[] = [];
  for (const name of names) {
    const at = name.indexOf('/');
    if (at < 0) {
      entries.push(leaf(name, name));
      continue;
    }
    const folder = name.slice(0, at);
    if (!groups.has(folder)) {
      groups.set(folder, []);
      entries.push({ id: `folder:${folder}`, label: folder, items: [] });
    }
    groups.get(folder)?.push(name);
  }
  return entries.map((entry) => (entry.items === undefined ? entry : { ...entry, items: (groups.get(entry.label) ?? []).map((name) => leaf(name, name.slice(entry.label.length + 1))) }));
}

export function workspaceMenu(region: RegionProps, data: Data | undefined): MenuEntry[][] {
  latest = data ?? latest;
  const rows = data?.rows ?? [];
  return [
    workspaceTree(
      rows.map((row) => row.name),
      (name, label) => ({ id: `workspace:${name}`, label, checked: name === data?.current, run: () => switchWorkspace(region, name) }),
    ),
    [
      { id: 'configure', label: 'Configure Workspaces…', run: () => openWorkspaces(region) },
      { id: 'manager', label: 'Repository Manager…', run: () => openRepoManager(region) },
    ],
  ];
}

export function rememberWorkspaces(data: Data | undefined): void {
  if (data !== undefined) latest = data;
}

function WorkspacesDialog({ region, onClose }: { region: RegionProps; onClose(): void }) {
  const { api } = region;
  const data = api.useData('workspaces');
  rememberWorkspaces(data);
  const tabs = api.useData('tabs');
  const [picked, setPicked] = useState<string | null>(data?.current ?? null);
  const [creating, setCreating] = useState(false);
  const row = creating ? undefined : data?.rows.find((item) => item.name === picked);
  const [name, setName] = useState<string | null>(null);
  const [repos, setRepos] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const isCurrent = !creating && row !== undefined && row.name === data?.current;
  const shownName = name ?? (creating ? '' : (row?.name ?? ''));
  const shownRepos = isCurrent ? (tabs?.tabs.map((tab) => tab.path) ?? []) : (repos ?? row?.repos ?? []);

  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const foundRepos = shownRepos.filter((folder) => words.every((word) => folder.toLowerCase().includes(word)));

  const pick = (next: string | null, create = false): void => {
    setPicked(next);
    setText('');
    setCreating(create);
    setName(null);
    setRepos(null);
    setError(null);
  };

  const save = async (): Promise<void> => {
    setError(null);
    try {
      await api.call('workspaceSave', { name: shownName, repos: shownRepos, was: creating ? null : (row?.name ?? null) });
      pick(shownName.trim().replace(/\s*\/\s*/g, '/'));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };

  const remove = async (): Promise<void> => {
    if (row === undefined) return;
    const yes = await confirm({ title: `Remove the workspace ${row.name}?`, items: [{ text: row.name, detail: `${row.repos.length} ${row.repos.length === 1 ? 'Repo' : 'Repos'}` }], note: 'Only the workspace goes. No folder is deleted.', confirm: 'Remove' });
    if (!yes) return;
    try {
      await api.call('workspaceRemove', { name: row.name });
      pick(data?.current ?? null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };

  const addFolder = async (): Promise<void> => {
    const folder = await api.pickFolder();
    if (folder !== null && !shownRepos.some((item) => item.toLowerCase() === folder.toLowerCase())) setRepos([...shownRepos, folder]);
  };

  const changed = name !== null || repos !== null || creating;

  return (
    <api.Dialog
      title="Configure workspaces"
      wide
      onClose={onClose}
      footer={
        <>
          {row !== undefined && (
            <button type="button" className="btn btn-secondary mr-auto" disabled={isCurrent} title={isCurrent ? 'This is the current workspace. Switch to another workspace first.' : 'Remove this workspace'} onClick={() => void remove()}>
              Remove
            </button>
          )}
          {row !== undefined && !isCurrent && (
            <api.BusyButton
              className="btn btn-secondary"
              busyText="Switching…"
              onClick={async () => {
                await switchWorkspace(region, row.name);
                onClose();
              }}
            >
              Switch to it
            </api.BusyButton>
          )}
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
          <api.BusyButton className="btn btn-primary" disabled={!changed || shownName.trim() === ''} busyText="Saving…" onClick={save}>
            Save
          </api.BusyButton>
        </>
      }
    >
      <div className="flex h-[360px] min-h-0 gap-3">
        <div className="flex w-[200px] flex-none flex-col gap-1">
          <ul role="listbox" aria-label="Workspaces" className="min-h-0 flex-1 overflow-y-auto rounded-[3px] border border-line p-1">
            {(data?.rows ?? []).map((item) => (
              <li
                key={item.name}
                role="option"
                aria-selected={!creating && item.name === picked}
                onClick={() => pick(item.name)}
                className={`flex cursor-default items-center gap-2 truncate rounded-[3px] px-2 py-1 ${!creating && item.name === picked ? 'bg-active text-text' : 'text-muted hover:bg-hover'}`}
              >
                <span className="min-w-0 flex-1 truncate">{item.name}</span>
                {item.name === data?.current && <span className="flex-none text-xs text-acc">current</span>}
              </li>
            ))}
            {creating && (
              <li role="option" aria-selected className="truncate rounded-[3px] bg-active px-2 py-1 text-text">
                {shownName === '' ? 'New workspace' : shownName}
              </li>
            )}
          </ul>
          <button type="button" className="btn btn-secondary" onClick={() => pick(null, true)}>
            New workspace
          </button>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          {row === undefined && !creating ? (
            <p className="text-faint">Pick a workspace.</p>
          ) : (
            <>
              <label className="flex flex-col gap-1">
                <span className="text-muted">Name. A "/" puts the workspace in a group.</span>
                <input key={creating ? 'new' : 'was'} autoFocus className="field h-7" value={shownName} onChange={(event) => setName(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && changed && shownName.trim() !== '' && void save()} placeholder="Work/Clients" />
              </label>
              <span className="text-muted">{isCurrent ? 'Repos: the open Repo tabs of this workspace' : 'Repos: they open when you switch to this workspace'}</span>
              <input aria-label="Find a Repo of the workspace" placeholder="Find a Repo" className="field h-7 flex-none" value={text} onChange={(event) => setText(event.target.value)} />
              <ul aria-label="Repos of the workspace" className="min-h-0 flex-1 overflow-y-auto rounded-[3px] border border-line p-1">
                {foundRepos.length === 0 && <li className="px-2 py-1 text-faint">{shownRepos.length === 0 ? 'No Repo yet.' : 'No Repo fits this text.'}</li>}
                {foundRepos.map((folder) => (
                  <li key={folder} title={folder} className="group flex items-center gap-2 rounded-[3px] px-2 py-0.5 hover:bg-hover">
                    <span className="flex-none text-text">{baseName(folder)}</span>
                    <span className="min-w-0 flex-1 truncate font-mono text-xs text-faint">{folder}</span>
                    {!isCurrent && (
                      <button type="button" aria-label={`Remove ${baseName(folder)} from the workspace`} title="Remove from the workspace. The folder stays." className="flex-none text-faint opacity-0 group-hover:opacity-100 hover:text-text focus-visible:opacity-100" onClick={() => setRepos(shownRepos.filter((item) => item !== folder))}>
                        ×
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {!isCurrent && (
                <div className="flex gap-2">
                  <button type="button" className="btn btn-secondary" onClick={() => void addFolder()}>
                    Add a folder…
                  </button>
                  <button type="button" className="btn btn-secondary" disabled={(tabs?.tabs.length ?? 0) === 0} onClick={() => setRepos([...new Map([...shownRepos, ...(tabs?.tabs.map((tab) => tab.path) ?? [])].map((item) => [item.toLowerCase(), item] as const)).values()])}>
                    Add the open Repo tabs
                  </button>
                </div>
              )}
              {isCurrent && <p className="text-faint">Open or close Repo tabs to change this list.</p>}
            </>
          )}
          {error !== null && (
            <p role="alert" className="text-red">
              {error}
            </p>
          )}
        </div>
      </div>
    </api.Dialog>
  );
}

export function openWorkspaces(region: RegionProps): void {
  openDialog((close) => <WorkspacesDialog region={region} onClose={close} />);
}
