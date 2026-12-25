import { useEffect, useRef, useState } from 'react';
import type { MenuEntry } from '@harness/extension-api';
import { registerCommand } from '../commands.ts';
import { customCommands } from '../commands/actions.tsx';
import { confirmLosses } from '../confirm.tsx';
import { GitDialog } from '../dialog/GitDialog.tsx';
import { openDialog } from '../dialog/host.tsx';
import { plans4 } from '../dialog/plans.ts';
import { folderName, openRepoAt } from '../OpenPage.tsx';
import type { GitUi, RegionProps } from '../Page.tsx';
import { viewOf } from '../phone/stack.ts';

type Step = 'add' | 'update' | 'sync' | 'move' | 'url' | 'delete' | 'discard';

const join = (top: string, sub: string): string => `${top.replace(/[\\/]+$/, '')}\\${sub.replaceAll('/', '\\')}`;

export const nameFromUrl = (url: string): string => url.trim().replace(/[\\/]+$/, '').replace(/\.git$/i, '').split(/[\\/:]/).at(-1) ?? '';

export function parentOfSubmodule(gitDir: string): string | null {
  const match = /^(.*?)[\\/]\.git[\\/]modules[\\/]/i.exec(gitDir);
  return match === null ? null : (match[1] ?? null);
}

function run(region: RegionProps, input: { step: Step; path: string; url?: string; to?: string; all?: boolean }) {
  return region.api.call('submoduleRun', { repo: region.page.repo ?? '', ...input });
}

function folderOf(api: GitUi, repo: string | null): string {
  return api.useData('repo', repo)?.path ?? repo ?? '';
}

function AddDialog({ region, close }: { region: RegionProps; close(): void }) {
  const { api, page } = region;
  const [url, setUrl] = useState('');
  const [place, setPlace] = useState('');
  const [touched, setTouched] = useState(false);
  const target = touched ? place.trim() : nameFromUrl(url);
  return (
    <GitDialog
      api={api}
      repo={page.repo ?? ''}
      title="Add a submodule"
      command={`git submodule add -- ${url.trim() || '<url>'} ${target || '<path>'}`}
      confirm="Add"
      off={url.trim() === '' ? 'Give a URL' : target === '' ? 'Give a path' : null}
      onRun={() => run(region, { step: 'add', path: target, url: url.trim() })}
      onClose={close}
    >
      <label className="flex flex-col gap-1">
        <span className="text-muted">URL</span>
        <input className="field h-7 font-mono" placeholder="https://github.com/owner/name.git" value={url} onChange={(event) => setUrl(event.target.value)} autoFocus />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-muted">Path in this repository</span>
        <input
          className="field h-7 font-mono"
          placeholder="libs/name"
          value={target}
          onChange={(event) => {
            setTouched(true);
            setPlace(event.target.value);
          }}
        />
      </label>
    </GitDialog>
  );
}

export function openAddSubmodule(region: RegionProps): void {
  if (region.page.repo === null) return;
  openDialog((close) => <AddDialog region={region} close={close} />);
}

function TextDialog({ region, sub, step, close }: { region: RegionProps; sub: string; step: 'move' | 'url'; close(): void }) {
  const { api, page } = region;
  const [value, setValue] = useState(step === 'move' ? sub : '');
  const text = value.trim();
  return (
    <GitDialog
      api={api}
      repo={page.repo ?? ''}
      title={step === 'move' ? `Move the submodule ${sub}` : `Change the URL of ${sub}`}
      command={step === 'move' ? `git mv -- ${sub} ${text}` : `git submodule set-url -- ${sub} ${text} && git submodule sync -- ${sub}`}
      confirm={step === 'move' ? 'Move' : 'Change'}
      off={text === '' ? (step === 'move' ? 'Give the new path' : 'Give a URL') : step === 'move' && text === sub ? 'Give another path' : null}
      onRun={() => run(region, step === 'move' ? { step, path: sub, to: text } : { step, path: sub, url: text })}
      onClose={close}
    >
      <label className="flex flex-col gap-1">
        <span className="text-muted">{step === 'move' ? 'New path' : 'New URL'}</span>
        <input className="field h-7 font-mono" value={value} onChange={(event) => setValue(event.target.value)} autoFocus />
      </label>
      {step === 'url' && <p className="text-muted">The page writes the URL to .gitmodules and syncs it to the config of the submodule.</p>}
    </GitDialog>
  );
}

async function destroy(region: RegionProps, sub: string, step: 'delete' | 'discard'): Promise<void> {
  const { api, page } = region;
  if (page.repo === null) return;
  const repo = page.repo;
  const yes = await confirmLosses({
    load: () => api.call('submodulePlan', { repo, path: sub, step }),
    lost: ({ lost }) => lost,
    plan: ({ lost, commits }) => (step === 'delete' ? plans4.submoduleDelete(sub, lost) : plans4.submoduleDiscard(sub, lost, commits)),
  });
  if (yes !== null) await run(region, { step, path: sub });
}

export async function openSubmodule(region: RegionProps, path: string): Promise<void> {
  const { api, page, setPage } = region;
  if (page.repo === null) return;
  const folder = join(currentTop.get(page.repo) ?? page.repo, path);
  const opened = await openRepoAt(api, folder);
  if ('error' in opened) {
    api.notice(`${folder}: ${opened.error}`);
    return;
  }
  setPage({ repo: opened.repo, name: folderName(folder), view: viewOf(region, opened), commit: null, commits: [] });
}

const currentTop = new Map<string, string>();

export async function openParentRepo(region: RegionProps, gitDir: string): Promise<void> {
  const parent = parentOfSubmodule(gitDir);
  if (parent === null) return;
  const opened = await openRepoAt(region.api, parent);
  if ('error' in opened) {
    region.api.notice(`${parent}: ${opened.error}`);
    return;
  }
  region.setPage({ repo: opened.repo, name: folderName(parent), view: viewOf(region, opened), commit: null, commits: [] });
}

export function useSubmoduleCommands(region: RegionProps): void {
  const top = folderOf(region.api, region.page.repo);
  if (region.page.repo !== null && top !== '') currentTop.set(region.page.repo, top);
  const latest = useRef(region);
  latest.current = region;
  useEffect(() => {
    const open = (): boolean => latest.current.page.repo !== null;
    const offs = [
      registerCommand('add-submodule', { when: open, run: () => openAddSubmodule(latest.current) }),
      registerCommand('update-submodules', { when: open, run: () => run(latest.current, { step: 'update', path: '', all: true }) }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, []);
}

export function submodulesMenu(region: RegionProps): MenuEntry[][] {
  if (region.page.repo === null) return [];
  return [
    [
      { id: 'submodule-add', label: 'Add New Submodule…', run: () => openAddSubmodule(region) },
      { id: 'submodule-update-all', label: 'Update Submodules', run: () => run(region, { step: 'update', path: '', all: true }) },
    ],
  ];
}

export function submoduleMenu(region: RegionProps, path: string): MenuEntry[][] {
  if (region.page.repo === null) return [];
  const custom = customCommands(region, { kind: 'submodule', submodule: path });
  return [
    [
      { id: 'submodule-open', label: 'Open as a Repo Tab', run: () => openSubmodule(region, path) },
      { id: 'submodule-update', label: 'Update', run: () => run(region, { step: 'update', path }) },
      { id: 'submodule-update-all', label: 'Update All Submodules', run: () => run(region, { step: 'update', path: '', all: true }) },
      { id: 'submodule-sync', label: 'Sync the URL', run: () => run(region, { step: 'sync', path }) },
    ],
    [
      { id: 'submodule-url', label: 'Change the URL…', run: () => void openDialog((close) => <TextDialog region={region} sub={path} step="url" close={close} />) },
      { id: 'submodule-move', label: 'Move…', run: () => void openDialog((close) => <TextDialog region={region} sub={path} step="move" close={close} />) },
      { id: 'submodule-add', label: 'Add a Submodule…', run: () => openAddSubmodule(region) },
    ],
    [
      { id: 'submodule-discard', label: 'Discard the Changes of the Submodule…', danger: true, run: () => destroy(region, path, 'discard') },
      { id: 'submodule-delete', label: 'Delete…', danger: true, run: () => destroy(region, path, 'delete') },
    ],
    [...custom.own, ...custom.more],
  ];
}

export function SubmoduleCommits({ api, repo, path, from, to }: { api: GitUi; repo: string; path: string; from: string; to: string }) {
  const [rows, setRows] = useState<ReadonlyArray<{ sha: string; subject: string; author: string; time: number }> | null>(null);
  useEffect(() => {
    if (!/^[0-9a-f]{7,}$/.test(from) || !/^[0-9a-f]{7,}$/.test(to)) {
      setRows([]);
      return;
    }
    let live = true;
    setRows(null);
    api.call('submoduleCommits', { repo, path, from, to }).then(
      (answer) => live && setRows(answer.rows),
      () => live && setRows([]),
    );
    return () => {
      live = false;
    };
  }, [repo, path, from, to]);
  if (rows === null) return <api.Wait text="Reading the commits…" className="px-3 py-1" />;
  if (rows.length === 0) return <p className="px-3 py-1 text-sm text-faint">The commits between are not on this PC. Update the submodule to read them.</p>;
  return (
    <ul aria-label="Commits of the submodule" className="px-3 pb-2">
      {rows.map((row) => (
        <li key={row.sha} className="flex gap-2 py-0.5 text-sm">
          <span className="flex-none font-mono text-faint">{row.sha.slice(0, 7)}</span>
          <span className="truncate text-text">{row.subject}</span>
          <span className="ml-auto flex-none text-muted">{row.author}</span>
        </li>
      ))}
    </ul>
  );
}
