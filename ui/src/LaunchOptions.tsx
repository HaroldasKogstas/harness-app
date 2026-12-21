import { useState, type ReactNode } from 'react';
import { effortFor, modelName, noModels, type EngineDefaults, type ModelList, type NewSessionState, type WorktreeRow } from '@harness/protocol/launch';
import { Select, Switch } from './controls.tsx';
import { Wait } from './Wait.tsx';

export type ProjectChoice = { path: string; name: string };

const field = 'field';

const pathKey = (folder: string): string => folder.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();

const newWorktree = 'New worktree and branch';

const newKey = 'new';

const rowName = (row: WorktreeRow): string => (row.main ? 'Main folder' : row.name);

const rowPlace = (row: WorktreeRow): string => row.branch ?? (row.commit === null ? '' : `detached at ${row.commit}`);

function WorktreePicker({ state: given, git, rows, existingOnly, onChange }: { state: NewSessionState; git: boolean | null; rows: readonly WorktreeRow[] | null; existingOnly: boolean; onChange(state: NewSessionState): void }) {
  const state = existingOnly && given.worktree ? { ...given, worktree: false, worktreeFolder: null } : given;
  const on = git === true;
  const list = rows ?? [];
  const current = state.worktreeFolder ?? state.folder;
  const picked = state.worktree ? undefined : (list.find((row) => current !== null && pathKey(row.path) === pathKey(current)) ?? list.find((row) => row.main));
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
        ...list.map((row) => ({ value: row.path, label: rowName(row), detail: rowPlace(row), off: row.off })),
        ...(existingOnly ? [] : [{ value: newKey, label: newWorktree, detail: 'claude/…', line: list.length > 0 }]),
      ]}
      onChange={(value) => onChange(value === newKey ? { ...state, worktree: true, worktreeFolder: null } : { ...state, worktree: false, worktreeFolder: value })}
      disabled={!on}
      title={git === false ? 'The folder is not a git repo' : undefined}
      shown={!on ? 'Not a git repo' : !state.worktree && picked === undefined ? 'Main folder' : undefined}
      className="h-[34px] min-w-0 flex-1 text-[13px]"
    />
  );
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
  continueList,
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
  continueList?: ReactNode;
}) {
  const [extra, setExtra] = useState('');
  const terminal = state.mode === 'terminal';
  const continuing = continuesSession(state) && continueList !== undefined;
  const choices = state.folder === null || projects.some((project) => project.path === state.folder) ? projects : [{ path: state.folder, name: state.folder }, ...projects];
  const addExtra = (folder: string): void => {
    const clean = folder.trim();
    if (clean !== '' && !state.extraFolders.some((folder) => pathKey(folder) === pathKey(clean))) onChange({ ...state, extraFolders: [...state.extraFolders, clean] });
  };
  return (
    <section aria-label="Launch options" className="flex flex-col gap-2.5 text-[13px]">
      <div className="flex items-center gap-3">
        <Choices label="New Session kind" choices={modes} picked={state.mode} onPick={(mode) => onChange({ ...state, mode: mode === 'terminal' ? 'terminal' : 'claude' })} />
        {!terminal && continueList !== undefined && <Choices label="New or Continue" choices={starts} picked={continuing ? 'continue' : 'new'} onPick={(value) => onChange({ ...state, continue: value === 'continue' })} />}
      </div>
      <div className="flex items-center gap-2">
        <label htmlFor="launch-folder" className="w-[96px] flex-none text-muted">
          Folder
        </label>
        <Select
          id="launch-folder"
          label="Folder"
          value={state.folder ?? ''}
          options={[...(state.folder === null ? [{ value: '', label: 'No folder' }] : []), ...choices.map((project) => ({ value: project.path, label: project.name, title: project.path }))]}
          onChange={(folder) => onChange({ ...state, folder: folder === '' ? null : folder, worktreeFolder: null })}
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
                  <span className="min-w-0 flex-1 truncate font-mono text-[12px]">{folder}</span>
                  <button type="button" aria-label={`Remove ${folder}`} onClick={() => onChange({ ...state, extraFolders: state.extraFolders.filter((item) => item !== folder) })} className="btn btn-plain h-7 px-2">
                    ×
                  </button>
                </div>
              ))}
              <div className="flex items-center gap-2">
                <input aria-label="Extra folder" value={extra} placeholder="A folder path" onChange={(event) => setExtra(event.target.value)} className={`${field} min-w-0 flex-1`} />
                <button
                  type="button"
                  onClick={() => {
                    if (extra.trim() !== '') {
                      addExtra(extra);
                      setExtra('');
                    } else if (onBrowse !== undefined) {
                      void onBrowse().then((folder) => folder !== null && addExtra(folder));
                    }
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
          <WorktreePicker state={state} git={git} rows={worktrees} existingOnly={terminal} onChange={onChange} />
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
