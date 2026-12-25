import { useState } from 'react';
import type { GitUi } from '../Page.tsx';
import { GitDialog } from '../dialog/GitDialog.tsx';
import { waitTexts } from '../dialog/texts.ts';
import { Field, PlaceNote } from './field.tsx';
import { GitHubRepoList } from '../github/Repos.tsx';

export function nameFromUrl(url: string): string {
  const last =
    url
      .trim()
      .replace(/[\\/]+$/, '')
      .split(/[\\/:]/)
      .at(-1) ?? '';
  return last.replace(/\.git$/i, '');
}

const joined = (parent: string, name: string): string => (parent === '' || name === '' ? '' : `${parent.replace(/[\\/]+$/, '')}\\${name}`);

function TestConnection({ api, url, repo }: { api: GitUi; url: string; repo: string | null }) {
  const [answer, setAnswer] = useState<{ ok: boolean; error: string | null } | null>(null);
  const [tested, setTested] = useState('');
  const shown = tested === url.trim() ? answer : null;
  return (
    <div className="flex items-center gap-3 pl-[132px]">
      <api.BusyButton
        type="button"
        className="btn btn-secondary h-7 flex-none px-3"
        busyText={waitTexts.connection}
        disabled={url.trim() === ''}
        onClick={async () => {
          const text = url.trim();
          setTested(text);
          setAnswer(null);
          try {
            setAnswer(await api.call('remoteTest', { url: text, repo }));
          } catch (error) {
            setAnswer({ ok: false, error: error instanceof Error ? error.message : String(error) });
          }
        }}
      >
        Test connection
      </api.BusyButton>
      {shown !== null && <span className={`min-w-0 truncate ${shown.ok ? 'text-green' : 'text-red'}`} title={shown.error ?? undefined}>{shown.ok ? 'The remote answers.' : shown.error}</span>}
    </div>
  );
}

function FolderField({ api, label, value, onChange }: { api: GitUi; label: string; value: string; onChange(value: string): void }) {
  return (
    <>
      <Field label={label}>
        <input aria-label={label} className="field h-7 min-w-0 flex-1 font-mono text-sm" value={value} onChange={(event) => onChange(event.target.value)} />
        {api.opensPaths() && (
          <button
            type="button"
            className="btn btn-secondary h-7 flex-none px-3"
            onClick={async () => {
              const picked = await api.pickFolder(value);
              if (picked !== null) onChange(picked);
            }}
          >
            Browse…
          </button>
        )}
      </Field>
      <PlaceNote api={api} className="pl-[132px]" />
    </>
  );
}

export function CloneDialog({ api, onClose, onOpened }: { api: GitUi; onClose(): void; onOpened(repo: string, name: string): void }) {
  const memory = api.useData('dialogMemory');
  const phone = api.usePhone();
  const [url, setUrl] = useState('');
  const [parent, setParent] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const folderParent = parent ?? memory?.cloneFolder ?? '';
  const folderName = name ?? nameFromUrl(url);
  const target = joined(folderParent.trim(), folderName.trim());
  const off = url.trim() === '' ? 'Type the URL of the repository' : target === '' ? 'Pick the folder for the repository' : null;
  return (
    <GitDialog
      api={api}
      repo={null}
      folder={folderParent.trim()}
      title="Clone a repository"
      command={`git clone --progress -- ${url.trim() || '<url>'} ${target || '<folder>'}`}
      confirm="Clone"
      off={off}
      onRun={async () => {
        void api.call('setDialogMemory', { cloneFolder: folderParent.trim() });
        const answer = await api.call('clone', { url: url.trim(), folder: target });
        setOpened(answer.repo);
        if (answer.repo !== null) onOpened(answer.repo, folderName.trim());
        return { operation: answer.operation };
      }}
      onClose={onClose}
    >
      <Field label="URL">
        <input autoFocus aria-label="URL" placeholder="https://github.com/owner/name.git" className="field h-7 min-w-0 flex-1 font-mono text-sm" value={url} onChange={(event) => setUrl(event.target.value)} />
      </Field>
      <TestConnection api={api} url={url} repo={null} />
      <GitHubRepoList
        api={api}
        picked={url}
        onPick={(next) => {
          setUrl(next);
          setName(null);
        }}
      />
      <FolderField api={api} label="Parent folder" value={folderParent} onChange={setParent} />
      <Field label="Name">
        <input aria-label="Name" className="field h-7 min-w-0 flex-1 font-mono text-sm" value={folderName} onChange={(event) => setName(event.target.value)} />
      </Field>
      {opened === null && target !== '' && <p className="truncate text-sm text-faint">{`The repository goes to ${target}. It opens ${phone ? '' : 'as a Repo tab '}when the clone ends.`}</p>}
    </GitDialog>
  );
}

export function InitDialog({ api, folder: asked, onClose, onOpened }: { api: GitUi; folder: string | null; onClose(): void; onOpened(repo: string, name: string): void }) {
  const [folder, setFolder] = useState(asked ?? '');
  const target = folder.trim();
  return (
    <GitDialog
      api={api}
      repo={null}
      folder={target}
      title="Initialize a repository"
      command="git init"
      confirm="Initialize"
      off={target === '' ? 'Pick a folder' : null}
      onRun={async () => {
        const answer = await api.call('init', { folder: target });
        if (answer.repo !== null) onOpened(answer.repo, nameFromUrl(target));
        return { operation: answer.operation };
      }}
      onClose={onClose}
    >
      <FolderField api={api} label="Folder" value={folder} onChange={setFolder} />
      <p className="text-sm text-faint">git makes a new repository in this folder. The page makes the folder when it is not there.</p>
    </GitDialog>
  );
}

export function RemoteDialog({ api, repo, was, onClose }: { api: GitUi; repo: string; was: { name: string; url: string } | null; onClose(): void }) {
  const refs = api.useData('refs', repo);
  const [name, setName] = useState(was?.name ?? (refs?.remotes.length === 0 ? 'origin' : ''));
  const [url, setUrl] = useState(was?.url ?? '');
  const cleanName = name.trim();
  const taken = cleanName !== was?.name && refs?.remotes.some((remote) => remote.name === cleanName) === true;
  const off = cleanName === '' ? 'Type a name' : /\s/.test(cleanName) ? 'A remote name has no spaces' : taken ? `The remote ${cleanName} is there already` : url.trim() === '' ? 'Type the URL' : null;
  const command =
    was === null
      ? `git remote add -- ${cleanName || '<name>'} ${url.trim() || '<url>'}`
      : [...(was.name === cleanName ? [] : [`git remote rename ${was.name} ${cleanName}`]), `git remote set-url ${cleanName} ${url.trim()}`].join(' && ');
  return (
    <GitDialog api={api} repo={repo} title={was === null ? 'Add a remote' : `Edit the remote ${was.name}`} command={command} confirm={was === null ? 'Add' : 'Save'} off={off} onRun={() => api.call('remoteSave', { repo, name: cleanName, url: url.trim(), was: was?.name ?? null })} onClose={onClose}>
      <Field label="Name">
        <input autoFocus aria-label="Name" className="field h-7 min-w-0 flex-1 font-mono text-sm" value={name} onChange={(event) => setName(event.target.value)} />
      </Field>
      <Field label="URL">
        <input aria-label="URL" placeholder="https://github.com/owner/name.git" className="field h-7 min-w-0 flex-1 font-mono text-sm" value={url} onChange={(event) => setUrl(event.target.value)} />
      </Field>
      <TestConnection api={api} url={url} repo={repo} />
    </GitDialog>
  );
}
