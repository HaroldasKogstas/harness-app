import { useEffect, useState, type ReactNode } from 'react';
import { effortFor, modelName, noModels, type EngineDefaults, type ModelList, type NewSessionState, type WorktreeRow } from '@harness/protocol/launch';
import { Select, Switch } from './controls.tsx';
import { Wait } from './Wait.tsx';
import { DeviceFilter, DeviceIcons, type LaunchLists, type PlaceSection, type RemotePick } from './devices/launchPlaces.tsx';
import { peerOff } from './devices/peerMenu.ts';
import type { RowDevice } from './devices/sidebar.ts';
import { Spinner } from './Spinner.tsx';

export type ProjectChoice = { path: string; name: string };

const field = 'field';

const pathKey = (folder: string): string => folder.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();

const newWorktree = 'New worktree and branch';

const newKey = 'new';

const rowName = (row: WorktreeRow): string => (row.main ? 'Main folder' : row.name);

const rowPlace = (row: WorktreeRow): string => row.branch ?? (row.commit === null ? '' : `detached at ${row.commit}`);

export type AwayPlaces = { self: RowDevice; ownOn?: boolean; sections: readonly PlaceSection[]; onPick(pick: RemotePick): void };

type PlaceOption = { value: string; label: string; detail?: string; off?: string | null; title?: string; line?: boolean };

const awaySections = ({ self, sections }: AwayPlaces) => {
  const headed = sections.map((section, index) => {
    const id = `${index}:${section.device.id}`;
    const main = section.rows.find((row) => row.main);
    const place = (option: PlaceOption): PlaceOption => ({ ...option, title: `${option.title ?? section.folder} on ${section.device.name}`, ...(section.off === null ? {} : { off: '' }) });
    const options: PlaceOption[] = [
      place({ value: `${id}:main`, label: 'Main folder', detail: main === undefined ? '' : rowPlace(main), title: section.folder }),
      ...section.rows.filter((row) => !row.main).map((row) => place({ value: `${id}:${row.path}`, label: row.name, detail: rowPlace(row), off: row.off, title: row.path })),
      ...(section.git && section.off === null ? [place({ value: `${id}:${newKey}`, label: newWorktree, detail: 'claude/…', line: true })] : []),
    ];
    const heading = { id, name: section.name === null ? section.device.name : `${section.device.name}: ${section.name}`, icon: <DeviceIcons devices={[section.device]} />, ...(section.off !== null ? { note: section.off } : section.reading ? { note: <Spinner /> } : {}) };
    return { section, id, options: options.map((option) => ({ ...option, section: heading })) };
  });
  return {
    own: { id: 'own', name: self.name, icon: <DeviceIcons devices={[self]} />, note: 'this PC' },
    options: headed.flatMap((item) => item.options),
    pickOf(value: string): RemotePick | null {
      const item = headed.find(({ id }) => value.startsWith(`${id}:`));
      if (item === undefined) return null;
      const rest = value.slice(item.id.length + 1);
      return { device: item.section.device.id, folder: item.section.folder, ...(rest === newKey ? { fresh: true } : rest === 'main' ? {} : { place: rest }) };
    },
  };
};

function WorktreePicker({ state: given, git, rows, existingOnly, away, onChange }: { state: NewSessionState; git: boolean | null; rows: readonly WorktreeRow[] | null; existingOnly: boolean; away: AwayPlaces | undefined; onChange(state: NewSessionState): void }) {
  const state = existingOnly && given.worktree ? { ...given, worktree: false, worktreeFolder: null } : given;
  const on = git === true;
  const list = rows ?? [];
  const current = state.worktreeFolder ?? state.folder;
  const picked = state.worktree ? undefined : (list.find((row) => current !== null && pathKey(row.path) === pathKey(current)) ?? list.find((row) => row.main));
  const there = away === undefined || away.sections.length === 0 ? null : awaySections(away);
  const headed = there === null ? {} : { section: there.own };
  const ownRows = there === null || away?.ownOn !== false;
  const ownPick = state.worktree ? { name: newWorktree, place: 'claude/…' } : { name: picked === undefined ? 'Main folder' : rowName(picked), place: picked === undefined ? '' : rowPlace(picked) };
  if (git === null && state.folder !== null)
    return (
      <div aria-label="Worktree" className={`${field} flex h-[34px] min-w-0 flex-1 items-center`}>
        <Wait text="Reading the worktrees…" />
      </div>
    );
  return (
    <Select
      label="Worktree"
      listLabel="Worktrees"
      value={state.worktree ? newKey : (picked?.path ?? '')}
      options={[
        ...(!ownRows ? [] : on || there === null ? list.map((row) => ({ value: row.path, label: rowName(row), detail: rowPlace(row), off: row.off, ...headed })) : [{ value: '', label: 'Main folder', ...headed }]),
        ...(existingOnly || !on || !ownRows ? [] : [{ value: newKey, label: newWorktree, detail: 'claude/…', line: list.length > 0, ...headed }]),
        ...(there?.options ?? []),
      ]}
      onChange={(value) => {
        const pick = there?.pickOf(value) ?? null;
        if (pick !== null) away?.onPick(pick);
        else onChange(value === newKey ? { ...state, worktree: true, worktreeFolder: null } : { ...state, worktree: false, worktreeFolder: value === '' ? null : value });
      }}
      disabled={!on && there === null}
      title={git === false ? 'The folder is not a git repo' : undefined}
      shown={
        !ownRows ? (
          <span className="flex items-center gap-2">
            {away !== undefined && <DeviceIcons devices={[away.self]} />}
            <span className="min-w-0 flex-1 truncate">{ownPick.name}</span>
            <span className="option-detail">{ownPick.place}</span>
          </span>
        ) : !on && there === null ? (
          'Not a git repo'
        ) : !state.worktree && picked === undefined ? (
          'Main folder'
        ) : undefined
      }
      className="h-[34px] min-w-0 flex-1 text-[13px]"
    />
  );
}

function FolderCheck({ folder, isFolder }: { folder: string; isFolder: ((path: string) => Promise<boolean>) | undefined }) {
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let on = true;
    void isFolder?.(folder).then((found) => on && setMissing(!found));
    return () => {
      on = false;
    };
  }, [folder, isFolder]);
  return missing ? <span className="flex-none text-[12px] text-red">Not a folder on this PC</span> : null;
}

const modes = [
  ['claude', 'Claude'],
  ['terminal', 'Terminal'],
] as const;

function Choices({ label, choices, picked, onPick }: { label: string; choices: readonly (readonly [string, string])[]; picked: string; onPick(value: string): void }) {
  return (
    <div role="group" aria-label={label} className="flex h-8 self-start overflow-hidden rounded-[3px] border border-line2">
      {choices.map(([value, text]) => (
        <button
          key={value}
          type="button"
          aria-pressed={picked === value}
          onClick={() => picked !== value && onPick(value)}
          className={`px-4 text-[13px] ${picked === value ? 'bg-raised text-text shadow-[inset_0_-2px_0_var(--acc)]' : 'text-faint hover:text-muted'}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export const continuesSession = (state: NewSessionState): boolean => state.mode === 'claude' && state.continue === true && state.folder !== null;

const starts = [
  ['new', 'New'],
  ['continue', 'Continue'],
] as const;

export function LaunchOptions({
  state,
  defaults,
  models = noModels,
  projects,
  onChange,
  onBrowse,
  git = null,
  worktrees = null,
  start = null,
  isFolder,
  continueList,
  lists,
  onDevice,
  away,
}: {
  state: NewSessionState;
  defaults: EngineDefaults;
  models?: ModelList;
  projects: readonly ProjectChoice[];
  onChange(state: NewSessionState): void;
  onBrowse?(start?: string | null): Promise<string | null>;
  git?: boolean | null;
  worktrees?: readonly WorktreeRow[] | null;
  start?: string | null;
  isFolder?(path: string): Promise<boolean>;
  continueList?: ReactNode;
  lists?: LaunchLists | undefined;
  onDevice?(device: RowDevice, only: boolean): void;
  away?: AwayPlaces | undefined;
}) {
  const [extra, setExtra] = useState('');
  const terminal = state.mode === 'terminal';
  const continuing = continuesSession(state) && continueList !== undefined;
  const choices = state.folder === null || projects.some((project) => project.path === state.folder) ? projects : [{ path: state.folder, name: state.folder }, ...projects];
  const listed = lists === undefined ? null : !terminal ? lists.rows : lists.rows.map((row) => {
    const off = row.away === undefined ? null : peerOff(row.away.device, 'terminal');
    return off === null ? row : { ...row, off };
  });
  const kept = listed === null || state.folder === null || listed.some((choice) => choice.value === state.folder) ? undefined : (projects.find((project) => project.path === state.folder)?.name ?? state.folder);
  const columns = lists?.devices.filter((device) => listed?.some((choice) => choice.devices.includes(device))) ?? [];
  const folderOptions = [
    ...(state.folder === null ? [{ value: '', label: 'No folder' }] : []),
    ...(listed === null
      ? choices.map((project) => ({ value: project.path, label: project.name, ...(project.name === project.path ? {} : { detail: project.path }), title: project.path }))
      : [
          ...listed.map((choice) => ({ value: choice.value, label: choice.name, detail: choice.path, title: choice.title, icon: <DeviceIcons devices={choice.devices} columns={columns} />, pickedIcon: <DeviceIcons devices={choice.devices} />, ...(choice.off === undefined ? {} : { off: choice.off }) })),
        ]),
  ];
  const pickFolder = (value: string): void => {
    const place = listed?.find((choice) => choice.value === value)?.away;
    if (place !== undefined) away?.onPick({ device: place.device.id, folder: place.path, ...(terminal ? { terminal } : {}) });
    else onChange({ ...state, folder: value === '' ? null : value, worktreeFolder: null });
  };
  const addExtra = (folder: string): void => {
    const clean = folder.trim().replace(/^"(.*)"$/, '$1');
    setExtra('');
    if (clean !== '' && !state.extraFolders.some((folder) => pathKey(folder) === pathKey(clean))) onChange({ ...state, extraFolders: [...state.extraFolders, clean] });
  };
  return (
    <section aria-label="Launch options" className="flex flex-col gap-2.5 text-[13px]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Choices label="New Session kind" choices={modes} picked={state.mode} onPick={(mode) => onChange({ ...state, mode: mode === 'terminal' ? 'terminal' : 'claude' })} />
        {!terminal && continueList !== undefined && <Choices label="New or Continue" choices={starts} picked={continuing ? 'continue' : 'new'} onPick={(value) => onChange({ ...state, continue: value === 'continue' })} />}
        {lists !== undefined && onDevice !== undefined && <DeviceFilter lists={lists} onToggle={onDevice} />}
      </div>
      <div className="flex items-center gap-2">
        <label htmlFor="launch-folder" className="w-[96px] flex-none text-muted">
          Folder
        </label>
        <Select
          id="launch-folder"
          label="Folder"
          value={state.folder ?? ''}
          options={folderOptions}
          shown={
            kept === undefined ? undefined : (
              <span className="flex items-center gap-2">
                {away !== undefined && <DeviceIcons devices={[away.self]} />}
                <span className="min-w-0 truncate">{kept}</span>
              </span>
            )
          }
          onChange={pickFolder}
          className="h-[34px] min-w-0 flex-1 text-[13px]"
        />
        {onBrowse !== undefined && (
          <button
            type="button"
            onClick={() =>
              void onBrowse(state.folder).then((folder) => {
                if (folder !== null) onChange({ ...state, folder, worktreeFolder: null });
              })
            }
            className="btn btn-secondary"
          >
            Browse
          </button>
        )}
      </div>
      {continuing && (
        <div className="flex items-start gap-2">
          <span className="w-[96px] flex-none pt-2 text-muted">Session</span>
          {continueList}
        </div>
      )}
      {!terminal && !continuing && (
        <>
          <div className="flex items-center gap-2">
            <label htmlFor="launch-name" className="w-[96px] flex-none text-muted">
              Name
            </label>
            <input id="launch-name" aria-label="Name" value={state.name} placeholder="The first Prompt names it" onChange={(event) => onChange({ ...state, name: event.target.value })} className={`${field} min-w-0 flex-1`} />
          </div>
          <div className="flex items-start gap-2">
            <span className="w-[96px] flex-none pt-2 text-muted">Extra folders</span>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              {state.extraFolders.map((folder) => (
                <div key={folder} className="flex items-center gap-2">
                  <span title={folder} className="min-w-0 flex-1 truncate font-mono text-[12px]">{folder}</span>
                  <FolderCheck folder={folder} isFolder={isFolder} />
                  <button type="button" aria-label={`Remove ${folder}`} onClick={() => onChange({ ...state, extraFolders: state.extraFolders.filter((item) => item !== folder) })} className="btn btn-plain h-7 px-2">
                    ×
                  </button>
                </div>
              ))}
              <div className="flex items-center gap-2">
                <input
                  aria-label="Extra folder"
                  value={extra}
                  placeholder="A folder path"
                  spellCheck={false}
                  onChange={(event) => setExtra(event.target.value)}
                  onBlur={() => addExtra(extra)}
                  onKeyDown={(event) => event.key === 'Enter' && addExtra(extra)}
                  className={`${field} min-w-0 flex-1`}
                />
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    if (extra.trim() !== '') addExtra(extra);
                    else if (onBrowse !== undefined) void onBrowse().then((folder) => folder !== null && addExtra(folder));
                  }}
                  className="btn btn-secondary"
                >
                  Add
                </button>
              </div>
            </div>
          </div>
        </>
      )}
      {!continuing && (
        <div className="flex items-center gap-2">
          <span className="w-[96px] flex-none text-muted">Worktree</span>
          <WorktreePicker state={state} git={git} rows={worktrees} existingOnly={terminal} away={terminal ? undefined : away} onChange={onChange} />
        </div>
      )}
      {start !== null && !terminal && !continuing && (
        <div className="flex items-center gap-2">
          <span className="w-[96px] flex-none text-muted">Start command</span>
          <Switch label="Start command" checked={state.runStart} onChange={(runStart) => onChange({ ...state, runStart })} className="min-w-0 flex-1">
            <code title={start} className={`min-w-0 truncate font-mono text-[12px] ${state.runStart ? 'text-text' : 'text-faint line-through'}`}>
              {start}
            </code>
          </Switch>
        </div>
      )}
      {!terminal && !continuing && (
        <div data-testid="engine-defaults" className="min-h-5 font-mono text-[11.5px] text-faint">
          {git === null && state.folder !== null ? <Wait text="Reading the defaults of the Project…" /> : [`model ${modelName(state.model ?? defaults.model ?? 'default', models)}`, `effort ${state.effort ?? effortFor(state.model, defaults, models) ?? 'default'}`, `mode ${state.permissionMode ?? defaults.permissionMode ?? 'default'}`].join(' · ')}
        </div>
      )}
    </section>
  );
}
