import { useState, type ReactNode } from 'react';
import type { SettingName, SettingValue } from '@harness/extension-api';
import { s1Settings, s2Settings, s3Settings, s4Settings, type shared } from '../shared.ts';
import type { GitUi } from './Page.tsx';

type Name = SettingName<typeof shared>;
type Value<N extends Name> = SettingValue<typeof shared, N>;

const schemas = { ...s1Settings, ...s2Settings, ...s3Settings, ...s4Settings };

const switches: Array<[Name, string]> = [
  ['compactBranchLabels', 'Compact branch labels'],
  ['showWorktrees', 'Show worktrees in the Git sidebar'],
  ['diffEntireFile', 'Show the entire file in a diff'],
  ['diffIgnoreWhitespace', 'Ignore white space'],
  ['diffShowWhitespace', 'Show white space'],
  ['diffWordWrap', 'Wrap lines'],
  ['diffChangeMarks', 'Show + and − marks'],
  ['syntaxColors', 'Syntax colors'],
  ['imageDiffHighlightPixels', 'Start an image diff in the Difference mode'],
  ['activityDetail', 'Open the rows of the Activity log'],
  ['commitSpellCheck', 'Spell check in the commit box'],
  ['stashStageNewFiles', 'Save stash takes the untracked files'],
  ['applyStashDelete', 'Delete the stash after the apply'],

  ['autoFetch', 'Fetch the Repo that shows every 10 minutes'],
  ['fetchAllRemotes', 'Fetch all remotes'],
  ['fetchAllTags', 'Fetch all tags'],
  ['pullRebase', 'Pull with a rebase in place of a merge'],
  ['pullStashAndReapply', 'Stash and reapply the changes at a pull'],
  ['pushAllTags', 'Push all tags'],
  ['pushOnCommit', 'Push after each commit'],
  ['createTagPush', 'Push a new tag'],
  ['createBranchCheckout', 'Check out a new branch'],
  ['checkoutStashAndReapply', 'Stash and reapply the changes at a checkout'],
  ['checkoutAndSyncStashAndReapply', 'Stash and reapply the changes at a checkout and fast-forward'],
  ['updateSubmodulesOnCheckout', 'Update the submodules after a checkout'],
  ['rebaseAutostash', 'Stash and reapply the changes at a rebase'],
  ['rebaseUpdateRefs', 'Update the branches on the way at a rebase'],
  ['verboseGitOutput', 'Verbose output of network commands'],

  ['rebaseBackup', 'Make a backup branch before an interactive rebase'],
  ['interactiveRebaseUpdateRefs', 'Update the branches on the way at an interactive rebase'],
  ['avatarsFromWeb', 'Pictures of the authors from GitHub and Gravatar'],
];

const numbers: Array<[Name, string]> = [
  ['maxCommits', 'Most commits in the commit list'],
  ['diffFontSize', 'Font size of code (px)'],
  ['diffTabWidth', 'Tab width in a diff (columns)'],
  ['statusRefreshSeconds', 'Status read of the other Repo tabs (seconds)'],
  ['commitSubjectSoft', 'Subject length for the warning color'],
  ['commitSubjectHard', 'Subject length for the error color'],
  ['commitPageGuide', 'Column of the guide line in the description'],
  ['repoScanDepth', 'Folder depth of the repository scan'],
];

const flowSwitches = [
  ['deleteBranch', 'Git flow: delete the branch after the finish'],
  ['rebaseFeature', 'Git flow: rebase a feature before the finish'],
  ['noFastForward', 'Git flow: no fast-forward at the finish'],
  ['mergeReleaseBack', 'Git flow: merge a release back into develop'],
] as const;

const mergerLayouts = [
  { value: 'two-over-one', label: 'Both sides over the result' },
  { value: 'three-columns', label: 'Three columns, the result in the middle' },
] as const;

const toolLists = [
  ['externalDiffTools', 'External diff tools'],
  ['externalMergeTools', 'External merge tools'],
] as const;

const layouts = [
  { value: 'unified', label: 'Unified' },
  { value: 'side-by-side', label: 'Side by side' },
] as const;

const places = [
  ['details', 'Diff layout in the Details pane'],
  ['localChanges', 'Diff layout in Local Changes'],
  ['history', 'Diff layout in the file history'],
  ['large', 'Diff layout in the Large view'],
] as const;

const mergeTypes = [
  { value: 'default', label: 'The default of git' },
  { value: 'no-ff', label: 'Always make a merge commit' },
  { value: 'squash', label: 'Squash' },
  { value: 'ff-only', label: 'Fast-forward only' },
] as const;

const spaceCharacters = [
  { value: '-', label: '-' },
  { value: '_', label: '_' },
] as const;

export const settingNames = [
  'Layout of the conflict resolver',
  'Folders of the Repository manager',
  ...flowSwitches.map(([, label]) => label),
  ...toolLists.map(([, label]) => label),
  'Merge kind',
  'A space in a branch name becomes',
  'Commit order',
  'Commit list layout',
  'File list mode',
  'Branch order',
  'Remote branch order',
  'Tag order',
  'Context lines',
  ...places.map(([, label]) => label),
  ...switches.map(([, label]) => label),
  ...numbers.map(([, label]) => label),
];

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-1.5">
      <span className="min-w-72">{label}</span>
      {children}
    </div>
  );
}

function NumberRow({ api, name, label }: { api: GitUi; name: Name; label: string }) {
  const value = api.useSetting(name);
  const [text, setText] = useState(String(value));
  const id = `git-setting-${name}`;
  return (
    <div className="flex items-center gap-3 py-1.5">
      <label htmlFor={id} className="min-w-72">
        {label}
      </label>
      <input
        id={id}
        type="number"
        className="field h-7 w-32"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          const parsed = schemas[name].safeParse(Number(event.target.value));
          if (event.target.value !== '' && parsed.success) change(api, name, parsed.data as Value<typeof name>);
        }}
      />
    </div>
  );
}

function change<N extends Name>(api: GitUi, name: N, value: Value<N>): void {
  const fallback = schemas[name].parse(undefined);
  api.setSetting(name, JSON.stringify(value) === JSON.stringify(fallback) ? undefined : value);
}

export const writeSetting = change;

type Tool = { name: string; program: string; args: string };

type Preset = { id: string; name: string; program: string; diff: string; merge: string };

export const toolPresets: readonly Preset[] = [
  { id: 'beyond-compare', name: 'Beyond Compare', program: 'C:\\Program Files\\Beyond Compare 4\\BComp.exe', diff: '"${local}" "${remote}"', merge: '"${local}" "${remote}" "${base}" "${merged}"' },
  { id: 'araxis', name: 'Araxis Merge', program: 'C:\\Program Files\\Araxis\\Araxis Merge\\Compare.exe', diff: '/wait /2 "${local}" "${remote}"', merge: '/wait /merge /3 /a1 "${base}" "${local}" "${remote}" "${merged}"' },
  { id: 'p4merge', name: 'P4Merge', program: 'C:\\Program Files\\Perforce\\p4merge.exe', diff: '"${local}" "${remote}"', merge: '"${base}" "${local}" "${remote}" "${merged}"' },
  { id: 'kdiff3', name: 'KDiff3', program: 'C:\\Program Files\\KDiff3\\bin\\kdiff3.exe', diff: '"${local}" "${remote}"', merge: '"${base}" "${local}" "${remote}" -o "${merged}"' },
  { id: 'vscode', name: 'Visual Studio Code', program: 'C:\\Program Files\\Microsoft VS Code\\Code.exe', diff: '--wait --diff "${local}" "${remote}"', merge: '--wait --merge "${local}" "${remote}" "${base}" "${merged}"' },
  { id: 'rider', name: 'Rider', program: 'rider', diff: 'diff "${local}" "${remote}"', merge: 'merge "${local}" "${remote}" "${base}" "${merged}"' },
];

const custom = 'custom';

function ToolsRow({ api, name, label }: { api: GitUi; name: 'externalDiffTools' | 'externalMergeTools'; label: string }) {
  const tools = api.useSetting(name);
  const [draft, setDraft] = useState<Tool>({ name: '', program: '', args: '' });
  const [preset, setPreset] = useState(custom);
  const ready = draft.name.trim() !== '' && draft.program.trim() !== '';
  const merge = name === 'externalMergeTools';
  return (
    <div className="flex flex-col gap-1 py-1.5">
      <span>{label}</span>
      {tools.map((tool, index) => (
        <div key={`${tool.name}-${index}`} className="flex items-center gap-2 font-mono text-[12px]">
          <span className="w-32 truncate">{tool.name}</span>
          <span className="min-w-0 flex-1 truncate text-muted" title={`${tool.program} ${tool.args}`}>
            {tool.program} {tool.args}
          </span>
          <button type="button" className="btn btn-secondary h-6" onClick={() => change(api, name, tools.filter((_, at) => at !== index))}>
            Remove
          </button>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <api.Select
          label={`${label}: preset`}
          value={preset}
          options={[...toolPresets.map((item) => ({ value: item.id, label: item.name })), { value: custom, label: 'Custom' }]}
          onChange={(id) => {
            setPreset(id);
            const found = toolPresets.find((item) => item.id === id);
            setDraft(found === undefined ? { name: '', program: '', args: '' } : { name: found.name, program: found.program, args: merge ? found.merge : found.diff });
          }}
          className="w-40 flex-none"
        />
        <input aria-label={`${label}: name`} placeholder="Name" className="field h-7 w-32" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
        <input aria-label={`${label}: program`} placeholder="Program, or rider" className="field h-7 flex-1" value={draft.program} onChange={(event) => setDraft({ ...draft, program: event.target.value })} />
        <input aria-label={`${label}: arguments`} placeholder="${local} ${remote} ${base} ${merged}" className="field h-7 flex-1 font-mono" value={draft.args} onChange={(event) => setDraft({ ...draft, args: event.target.value })} />
        <button
          type="button"
          className="btn btn-secondary h-7"
          disabled={!ready}
          onClick={() => {
            change(api, name, [...tools, { name: draft.name.trim(), program: draft.program.trim(), args: draft.args.trim() }]);
            setDraft({ name: '', program: '', args: '' });
            setPreset(custom);
          }}
        >
          Add
        </button>
      </div>
    </div>
  );
}

function FoldersRow({ api }: { api: GitUi }) {
  const folders = api.useSetting('repoSourceFolders');
  const label = 'Folders of the Repository manager';
  return (
    <div className="flex flex-col gap-1 py-1.5">
      <span>{label}</span>
      {folders === null && <span className="text-muted">Your home folder</span>}
      {(folders ?? []).map((folder) => (
        <div key={folder} className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate font-mono text-[12px]">{folder}</span>
          <button type="button" className="btn btn-secondary h-6" onClick={() => change(api, 'repoSourceFolders', (folders ?? []).filter((item) => item !== folder))}>
            Remove
          </button>
        </div>
      ))}
      <div>
        <button
          type="button"
          className="btn btn-secondary h-7"
          onClick={() => {
            void api.pickFolder().then((folder) => {
              if (folder !== null && !(folders ?? []).includes(folder)) change(api, 'repoSourceFolders', [...(folders ?? []), folder]);
            });
          }}
        >
          Add a folder…
        </button>
      </div>
    </div>
  );
}

export function GitSettings({ api }: { api: GitUi }) {
  const diffLayout = api.useSetting('diffLayout');
  const gitFlow = api.useSetting('gitFlow');
  return (
    <>
      <Row label="Commit order">
        <api.Select label="Commit order" value={api.useSetting('commitOrder')} options={[{ value: 'date', label: 'By date' }, { value: 'topo', label: 'By topology' }]} onChange={(value) => change(api, 'commitOrder', value)} />
      </Row>
      <Row label="Commit list layout">
        <api.Select label="Commit list layout" value={api.useSetting('layout')} options={[{ value: 'top-bottom', label: 'Top and bottom' }, { value: 'side-by-side', label: 'Side by side' }]} onChange={(value) => change(api, 'layout', value)} />
      </Row>
      <Row label="File list mode">
        <api.Select label="File list mode" value={api.useSetting('fileListMode')} options={[{ value: 'list', label: 'List' }, { value: 'tree', label: 'Tree' }, { value: 'combined', label: 'Combined' }]} onChange={(value) => change(api, 'fileListMode', value)} />
      </Row>
      <Row label="File list mode of Local Changes">
        <api.Select label="File list mode of Local Changes" value={api.useSetting('localChangesListMode')} options={[{ value: 'list', label: 'List' }, { value: 'tree', label: 'Tree' }, { value: 'combined', label: 'Combined' }]} onChange={(value) => change(api, 'localChangesListMode', value)} />
      </Row>
      <Row label="Branch order">
        <api.Select label="Branch order" value={api.useSetting('branchSort')} options={[{ value: 'name', label: 'By name' }, { value: 'date', label: 'By date' }]} onChange={(value) => change(api, 'branchSort', value)} />
      </Row>
      <Row label="Remote branch order">
        <api.Select label="Remote branch order" value={api.useSetting('remoteBranchSort')} options={[{ value: 'name', label: 'By name' }, { value: 'date', label: 'By date' }]} onChange={(value) => change(api, 'remoteBranchSort', value)} />
      </Row>
      <Row label="Tag order">
        <api.Select label="Tag order" value={api.useSetting('tagSort')} options={[{ value: 'newest', label: 'Newest first' }, { value: 'name', label: 'By name' }]} onChange={(value) => change(api, 'tagSort', value)} />
      </Row>
      <Row label="Context lines">
        <api.Select label="Context lines" value={api.useSetting('diffContext')} options={([1, 3, 6, 12, 25] as const).map((value) => ({ value, label: String(value) }))} onChange={(value) => change(api, 'diffContext', value)} />
      </Row>
      {places.map(([place, label]) => (
        <Row key={place} label={label}>
          <api.Select label={label} value={diffLayout[place]} options={layouts} onChange={(value) => change(api, 'diffLayout', { ...diffLayout, [place]: value })} />
        </Row>
      ))}
      <Row label="Merge kind">
        <api.Select label="Merge kind" value={api.useSetting('mergeType')} options={mergeTypes} onChange={(value) => change(api, 'mergeType', value)} />
      </Row>
      <Row label="A space in a branch name becomes">
        <api.Select label="A space in a branch name becomes" value={api.useSetting('branchSpaceCharacter')} options={spaceCharacters} onChange={(value) => change(api, 'branchSpaceCharacter', value)} />
      </Row>
      <Row label="Layout of the conflict resolver">
        <api.Select label="Layout of the conflict resolver" value={api.useSetting('mergerLayout')} options={mergerLayouts} onChange={(value) => change(api, 'mergerLayout', value)} />
      </Row>
      {flowSwitches.map(([key, label]) => (
        <div key={key} className="py-1.5">
          <api.Switch checked={gitFlow[key]} onChange={(on) => change(api, 'gitFlow', { ...gitFlow, [key]: on })}>
            {label}
          </api.Switch>
        </div>
      ))}
      {toolLists.map(([name, label]) => (
        <ToolsRow key={name} api={api} name={name} label={label} />
      ))}
      <FoldersRow api={api} />
      {switches.map(([name, label]) => (
        <div key={name} className="py-1.5">
          <api.Switch checked={api.useSetting(name) === true} onChange={(on) => change(api, name, on as Value<typeof name>)}>
            {label}
          </api.Switch>
        </div>
      ))}
      {numbers.map(([name, label]) => (
        <NumberRow key={name} api={api} name={name} label={label} />
      ))}
    </>
  );
}
