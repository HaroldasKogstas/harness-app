import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { GitOperationView, z } from '@harness/extension-api';
import type { RepoSettings, Tracker } from '../../shared.ts';
import type { RegionProps } from '../Page.tsx';
import { anyFile } from '../commands/RunDialog.tsx';
import { confirm } from '../confirm.tsx';
import { useEnterConfirm } from '../dialog/enter.ts';
import { OperationFailure, RefCombo } from '../dialog/parts.tsx';
import { markFailureShown } from '../failures.ts';
import { plans3, plans4 } from '../dialog/plans.ts';
import { openRemote } from '../remote/actions.tsx';
import { useRowInView } from '../row-in-view.ts';
import { openRepoSettings } from './actions.tsx';

type Settings = z.infer<typeof RepoSettings>;
type Field = Exclude<keyof Settings, 'lfs'>;
type Row = z.infer<typeof Tracker>;

export type SettingsDraft = { fields: Partial<Record<Field, string>>; trackers: Row[] | null; tracker: Row };

const noTracker: Row = { pattern: '', url: '' };
export const noDraft: SettingsDraft = { fields: {}, trackers: null, tracker: noTracker };

function patternProblem(pattern: string): string | null {
  try {
    new RegExp(pattern);
    return null;
  } catch (error) {
    return `This pattern is no regular expression: ${(error instanceof Error ? error.message : String(error)).split(': ').at(-1)}.`;
  }
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Line({ id, label, children }: { id?: string; label: string; children: ReactNode }) {
  return (
    <div data-git-field="" className="flex items-center gap-3">
      <label htmlFor={id} className="w-40 flex-none text-muted">
        {label}
      </label>
      {children}
    </div>
  );
}

type SettingsProps = { region: RegionProps; kept: { current: SettingsDraft }; onClose(): void };

export function RepoSettingsDialog(props: SettingsProps) {
  const { api, page } = props.region;
  const settings = api.useData('repoSettings', page.repo ?? '');
  if (settings != null) return <SettingsForm {...props} settings={settings} />;
  return (
    <api.Dialog title="Repository settings" onClose={props.onClose}>
      <api.Wait text="Reading the settings…" />
    </api.Dialog>
  );
}

function SettingsForm({ region, kept, onClose, settings }: SettingsProps & { settings: Settings }) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const refs = api.useData('refs', repo);
  const marks = api.useData('marks', repo);
  const [draft, setDraft] = useState(kept.current.fields);
  const [trackers, setTrackers] = useState(kept.current.trackers);
  const [tracker, setTracker] = useState(kept.current.tracker);
  const marker = useRef<HTMLSpanElement>(null);
  const [failure, setFailure] = useState<GitOperationView | null>(null);
  const [lfsError, setLfsError] = useState<string | null>(null);
  useEnterConfirm(marker, true);
  useEffect(() => setFailure(null), [draft]);
  useEffect(() => {
    kept.current = { fields: draft, trackers, tracker };
  }, [kept, draft, trackers, tracker]);
  const value = (field: Field): string => draft[field] ?? settings[field] ?? '';
  const set = (field: Field) => (text: string) => setDraft((current) => ({ ...current, [field]: text }));
  const text = (field: Field, label: string, placeholder?: string) => (
    <Line id={`repo-settings-${field}`} label={label}>
      <input id={`repo-settings-${field}`} className="field h-7 min-w-0 flex-1" value={value(field)} placeholder={placeholder} onChange={(event) => set(field)(event.target.value)} />
    </Line>
  );
  const remotes = refs?.remotes ?? [];
  const branches = refs?.branches.map((branch) => branch.name) ?? [];
  const rows = trackers ?? marks?.trackers ?? [];
  const typed = tracker.pattern.trim() !== '' && tracker.url.trim() !== '';
  const withTyped = typed ? [...rows, { pattern: tracker.pattern.trim(), url: tracker.url.trim() }] : trackers;
  const problem = patternProblem(tracker.pattern.trim());
  const reopenAfter = async (work: () => Promise<unknown>): Promise<void> => {
    onClose();
    try {
      await work();
    } catch (error) {
      api.notice(error instanceof Error ? error.message : String(error));
    }
    openRepoSettings(region, kept);
  };
  const removeRemote = (name: string, count: number) =>
    reopenAfter(async () => {
      if (await confirm(plans3.removeRemote(name, count))) await api.call('remoteRemove', { repo, name });
    });
  const removeLfs = () =>
    reopenAfter(async () => {
      const { items } = await api.call('lfsPlan', { repo, step: 'remove' });
      if (await confirm(plans4.lfsRemove(items))) await api.call('lfsRun', { repo, step: 'remove' });
    });
  const installLfs = async (): Promise<void> => {
    setLfsError(null);
    try {
      const { operation } = await api.call('lfsRun', { repo, step: 'install' });
      if (operation.state !== 'done') {
        markFailureShown(operation.id);
        setLfsError(operation.output.trimEnd().split('\n').at(-1) ?? 'Git LFS failed.');
      }
    } catch (error) {
      setLfsError(error instanceof Error ? error.message : String(error));
    }
  };
  const save = async (): Promise<void> => {
    const patch: Partial<Record<Field, string | null>> = {};
    for (const [field, raw] of Object.entries(draft) as Array<[Field, string]>) if (raw !== (settings[field] ?? '')) patch[field] = raw.trim() === '' ? null : raw;
    if (withTyped !== null) await api.call('setMarks', { repo, trackers: withTyped });
    if (Object.keys(patch).length > 0) {
      const { operation } = await api.call('setRepoSettings', { repo, ...patch });
      if (operation !== null && operation.state !== 'done') {
        setFailure(operation);
        return;
      }
    }
    onClose();
  };
  return (
    <api.Dialog
      title="Repository settings"
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <api.BusyButton data-git-confirm="" className="btn btn-primary" disabled={problem !== null} busyText="Saving…" onClick={save}>
            Save
          </api.BusyButton>
        </>
      }
    >
      <span ref={marker} hidden />
      <Section title="This repository">
        {text('userName', 'User name', settings.globalName ?? '')}
        {text('userEmail', 'Email', settings.globalEmail ?? '')}
        <p className="text-sm text-faint">An empty field uses the value of all repositories. All worktrees of this repository share these settings.</p>
        <Line id="repo-settings-template" label="Commit template">
          <input id="repo-settings-template" className="field h-7 min-w-0 flex-1 font-mono" value={value('template')} placeholder="No template" onChange={(event) => set('template')(event.target.value)} />
          {api.opensPaths() && (
            <button type="button" className="btn btn-secondary h-7" onClick={() => void api.openDialog(anyFile).then((file) => file !== null && set('template')(file))}>
              Browse…
            </button>
          )}
        </Line>
        <Line label="Default remote">
          <api.Select label="Default remote" value={value('defaultRemote')} options={[{ value: '', label: 'Not set' }, ...remotes.map((remote) => ({ value: remote.name, label: remote.name }))]} onChange={set('defaultRemote')} className="min-w-0 flex-1" />
        </Line>
        <Line label="Main branch (Lean)">
          <RefCombo api={api} label="Main branch of Lean branching" value={value('leanTarget')} options={[{ value: '', label: 'Not set' }, ...[...new Set([value('leanTarget'), ...branches])].filter((name) => name !== '').map((name) => ({ value: name, label: name }))]} onChange={set('leanTarget')} className="min-w-0 flex-1" />
        </Line>
      </Section>
      <Section title="All repositories (your git config)">
        {text('globalName', 'User name')}
        {text('globalEmail', 'Email')}
      </Section>
      <Section title="Remotes">
        <ul aria-label="Remotes" className="flex flex-col rounded-[3px] border border-line">
          {remotes.length === 0 && <li className="px-2 py-1 text-faint">No remotes</li>}
          {remotes.map((remote) => (
            <li key={remote.name} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-2 py-1 last:border-b-0">
              <span className="w-32 flex-none truncate">{remote.name}</span>
              <span className="min-w-40 flex-1 truncate font-mono text-sm text-muted">{remote.url}</span>
              <button type="button" className="btn btn-secondary h-6" onClick={() => openRemote(region, remote.name)}>
                Edit…
              </button>
              <button type="button" className="btn btn-secondary h-6" onClick={() => void removeRemote(remote.name, remote.branches.length)}>
                Remove…
              </button>
            </li>
          ))}
        </ul>
        <div>
          <button type="button" className="btn btn-secondary h-7" onClick={() => openRemote(region, null)}>
            Add a remote…
          </button>
        </div>
      </Section>
      <Section title="Issue tracker">
        <p className="text-sm text-faint">A pattern is a regular expression for a commit message. The link uses $1 for its first group, such as #(\d+) and https://github.com/me/repo/issues/$1.</p>
        {rows.map((row, index) => (
          <div key={`${row.pattern}-${index}`} className="flex items-center gap-2 font-mono text-sm">
            <span className="w-48 truncate">{row.pattern}</span>
            <span className="min-w-0 flex-1 truncate text-muted">{row.url}</span>
            <button type="button" className="btn btn-secondary h-6" onClick={() => setTrackers(rows.filter((_, at) => at !== index))}>
              Remove
            </button>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <input aria-label="Issue pattern" placeholder="#(\d+)" className="field h-7 w-48 font-mono" value={tracker.pattern} onChange={(event) => setTracker({ ...tracker, pattern: event.target.value })} />
          <input aria-label="Issue link" placeholder="https://github.com/me/repo/issues/$1" className="field h-7 min-w-48 flex-1 font-mono" value={tracker.url} onChange={(event) => setTracker({ ...tracker, url: event.target.value })} />
          <button
            type="button"
            className="btn btn-secondary h-7"
            disabled={!typed || problem !== null}
            onClick={() => {
              setTrackers(withTyped);
              setTracker(noTracker);
            }}
          >
            Add
          </button>
        </div>
        {problem !== null && (
          <p role="alert" className="text-red">
            {problem}
          </p>
        )}
      </Section>
      <Section title="Git LFS">
        <p className="text-muted">
          {!settings.lfs.installed ? 'Git LFS is not installed on this PC.' : settings.lfs.on ? `Git LFS is on. It tracks ${settings.lfs.tracked.length === 1 ? '1 pattern' : `${settings.lfs.tracked.length} patterns`}.` : 'Git LFS is off in this repository.'}
        </p>
        {settings.lfs.installed && (
          <div>
            {settings.lfs.on ? (
              <button type="button" className="btn btn-secondary h-7" onClick={() => void removeLfs()}>
                Remove Git LFS from this repository…
              </button>
            ) : (
              <api.BusyButton className="btn btn-secondary h-7" busyText="Initialize Git LFS…" onClick={installLfs}>
                Initialize Git LFS
              </api.BusyButton>
            )}
          </div>
        )}
        {lfsError !== null && <p className="text-red">{lfsError}</p>}
      </Section>
      {failure !== null && <OperationFailure view={failure} />}
    </api.Dialog>
  );
}

export function GitignoreDialog({ region, onClose }: { region: RegionProps; onClose(): void }) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const [names, setNames] = useState<string[] | null>(null);
  const [filter, setFilter] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void api.call('gitignoreTemplates', {}).then((result) => live && setNames(result.names));
    return () => {
      live = false;
    };
  }, [api]);
  const shown = (names ?? []).filter((name) => name.toLowerCase().includes(filter.trim().toLowerCase()));
  const chosen = picked !== null && shown.includes(picked) ? picked : filter.trim() === '' ? null : (shown[0] ?? null);
  const list = useRowInView(shown.indexOf(chosen ?? ''));
  const add = async (name: string | null): Promise<void> => {
    if (name === null) return;
    const result = await api.call('gitignoreAdd', { repo, name });
    if (result.error !== null) setError(result.error);
    else onClose();
  };
  const filterKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void add(chosen);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const at = shown.indexOf(chosen ?? '') + (event.key === 'ArrowDown' ? 1 : -1);
      setPicked(shown[Math.max(0, Math.min(shown.length - 1, at))] ?? null);
    }
  };
  return (
    <api.Dialog
      title="Add a .gitignore template"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <api.BusyButton className="btn btn-primary" disabled={chosen === null} busyText="Adding…" onClick={() => add(chosen)}>
            Add
          </api.BusyButton>
        </>
      }
    >
      <p className="text-muted">The lines of the template go to the end of .gitignore.</p>
      <input aria-label="Filter the templates" autoFocus className="field h-7" placeholder="Filter" value={filter} onChange={(event) => setFilter(event.target.value)} onKeyDown={filterKey} />
      {names === null ? (
        <api.Wait text="Reading the templates…" />
      ) : (
        <div ref={list} className="h-56 overflow-y-auto rounded-[3px] border border-line">
          <ul role="listbox" aria-label="Templates">
            {shown.map((name) => (
              <li key={name} role="option" aria-selected={name === chosen} onClick={() => setPicked(name)} onDoubleClick={() => void add(name)} className={`cursor-default px-2 py-0.5 ${name === chosen ? 'bg-active text-text' : 'text-muted hover:bg-hover'}`}>
                {name}
              </li>
            ))}
            {shown.length === 0 && <li className="px-2 py-0.5 text-faint">No match</li>}
          </ul>
        </div>
      )}
      {error !== null && (
        <p role="alert" className="text-red">
          {error}
        </p>
      )}
    </api.Dialog>
  );
}
