import { useState, type ReactNode } from 'react';
import { z, type SettingName, type SettingValue } from '@harness/extension-api';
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
  ['stashStageNewFiles', 'Put the untracked files into a stash too'],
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
  ['statusRefreshSeconds', 'Refresh the other Repo tabs every (seconds)'],
  ['commitSubjectSoft', 'Subject length for the warning color'],
  ['commitSubjectHard', 'Subject length for the error color'],
  ['commitPageGuide', 'Column of the guide line in the description'],
  ['repoScanDepth', 'Folder depth of the repository scan'],
];

const switchLabels = new Map(switches);

const numberLabels = new Map(numbers);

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
  'File list mode of Local Changes',
  'Branch order',
  'Remote branch order',
  'Tag order',
  'Context lines',
  ...places.map(([, label]) => label),
  ...switches.map(([, label]) => label),
  ...numbers.map(([, label]) => label),
];

export const settingWords: Readonly<Record<string, string>> = {
  'Fetch the Repo that shows every 10 minutes': 'automatic auto',
  ...Object.fromEntries(toolLists.map(([, label]) => [label, 'vs code rider beyond compare'])),
  ...Object.fromEntries(places.map(([, label]) => [label, 'side by side split unified'])),
};

export const deskNames: readonly string[] = [
  'Commit list layout',
  'File list mode',
  'File list mode of Local Changes',
  'Open the rows of the Activity log',
  ...places.map(([, label]) => label),
  'Wrap lines',
  'Font size of code (px)',
  'Tab width in a diff (columns)',
  'Layout of the conflict resolver',
  'Folders of the Repository manager',
  ...toolLists.map(([, label]) => label),
];

const defaultOf = <N extends Name>(name: N): Value<N> => schemas[name].parse(undefined) as Value<N>;

const same = (one: unknown, two: unknown): boolean => JSON.stringify(one) === JSON.stringify(two);

function Row({ api, name, label, note, below, children }: { api: GitUi; name: Name; label: string; note?: ReactNode; below?: ReactNode; children?: ReactNode }) {
  return (
    <api.SettingRow name={label} desk={deskNames.includes(label)} changed={!same(api.useSetting(name), defaultOf(name))} onReset={() => api.setSetting(name, undefined)} note={note} below={below}>
      {children}
    </api.SettingRow>
  );
}

function PickRow<N extends Name>({ api, name, label, options }: { api: GitUi; name: N; label: string; options: ReadonlyArray<{ value: Value<N> & (string | number); label: string }> }) {
  return (
    <Row api={api} name={name} label={label}>
      <api.Select label={label} value={api.useSetting(name) as Value<N> & (string | number)} options={options} onChange={(value) => change(api, name, value)} />
    </Row>
  );
}

function SwitchRow({ api, name }: { api: GitUi; name: Name }) {
  const label = switchLabels.get(name) ?? name;
  return (
    <Row api={api} name={name} label={label}>
      <api.Switch label={label} checked={api.useSetting(name) === true} onChange={(on) => change(api, name, on as Value<typeof name>)} />
    </Row>
  );
}

function NumberRow({ api, name }: { api: GitUi; name: Name }) {
  const label = numberLabels.get(name) ?? name;
  const value = String(api.useSetting(name));
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? value;
  const parsed = schemas[name].safeParse(shown.trim() === '' ? undefined : Number(shown));
  return (
    <Row api={api} name={name} label={label}>
      {!parsed.success && (
        <span role="alert" className="text-sm text-red">
          {limitText(name)}
        </span>
      )}
      <input
        type="number"
        aria-label={label}
        aria-invalid={!parsed.success}
        className="field h-7 w-20 px-2 text-right [&::-webkit-inner-spin-button]:appearance-none"
        value={shown}
        onBlur={() => setText(null)}
        onChange={(event) => {
          setText(event.target.value);
          const next = schemas[name].safeParse(Number(event.target.value));
          if (event.target.value.trim() !== '' && next.success) change(api, name, next.data as Value<typeof name>);
        }}
      />
    </Row>
  );
}

function limitText(name: Name): string {
  const { minimum, maximum } = z.toJSONSchema(schemas[name], { io: 'input' });
  return `A whole number from ${minimum} to ${maximum}`;
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} data-part="" className="flex flex-col pb-3">
      <h3 className="py-1 pl-3.5 text-muted">{title}</h3>
      {children}
    </div>
  );
}

function change<N extends Name>(api: GitUi, name: N, value: Value<N>): void {
  api.setSetting(name, value);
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
    <Row
      api={api}
      name={name}
      label={label}
      below={
        <>
          {tools.map((tool, index) => (
            <div key={`${tool.name}-${index}`} className="flex items-center gap-2">
              <span className="w-32 truncate">{tool.name}</span>
              <span className="min-w-0 flex-1 truncate font-mono text-sm text-muted" title={`${tool.program} ${tool.args}`}>
                {tool.program} {tool.args}
              </span>
              <button type="button" className="btn btn-secondary h-7" onClick={() => change(api, name, tools.filter((_, at) => at !== index))}>
                Remove
              </button>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2">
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
            <input aria-label={`${label}: program`} placeholder="Program, or rider" className="field h-7 min-w-40 flex-1" value={draft.program} onChange={(event) => setDraft({ ...draft, program: event.target.value })} />
            <input aria-label={`${label}: arguments`} placeholder={merge ? '${local} ${remote} ${base} ${merged}' : '${local} ${remote}'} className="field h-7 min-w-40 flex-1 font-mono" value={draft.args} onChange={(event) => setDraft({ ...draft, args: event.target.value })} />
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
        </>
      }
    />
  );
}

function FoldersRow({ api }: { api: GitUi }) {
  const folders = api.useSetting('repoSourceFolders');
  const label = 'Folders of the Repository manager';
  return (
    <Row
      api={api}
      name="repoSourceFolders"
      label={label}
      note={folders === null ? 'The Repository manager looks for Repos in your home folder.' : folders.length === 0 ? 'The Repository manager looks in no folder.' : 'The Repository manager looks for Repos in these folders.'}
      {...(folders === null || folders.length === 0
        ? {}
        : {
            below: folders.map((folder) => (
              <div key={folder} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-mono text-sm">{folder}</span>
                <button type="button" className="btn btn-secondary h-7" onClick={() => change(api, 'repoSourceFolders', folders.filter((item) => item !== folder))}>
                  Remove
                </button>
              </div>
            )),
          })}
    >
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
    </Row>
  );
}

const order = [
  { value: 'name', label: 'By name' },
  { value: 'date', label: 'By date' },
] as const;

const listModes = [
  { value: 'list', label: 'List' },
  { value: 'tree', label: 'Tree' },
  { value: 'combined', label: 'Combined' },
] as const;

export function GitSettings({ api }: { api: GitUi }) {
  const diffLayout = api.useSetting('diffLayout');
  const gitFlow = api.useSetting('gitFlow');
  const layoutDefault = defaultOf('diffLayout');
  const flowDefault = defaultOf('gitFlow');
  const putBack = <N extends 'diffLayout' | 'gitFlow'>(name: N, value: Value<N>): void => api.setSetting(name, same(value, defaultOf(name)) ? undefined : value);
  const switchRows = (...names: Name[]): ReactNode => names.map((name) => <SwitchRow key={name} api={api} name={name} />);
  const numberRows = (...names: Name[]): ReactNode => names.map((name) => <NumberRow key={name} api={api} name={name} />);
  return (
    <>
      <Part title="Lists">
        <PickRow api={api} name="commitOrder" label="Commit order" options={[{ value: 'date', label: 'By date' }, { value: 'topo', label: 'By topology' }]} />
        <PickRow api={api} name="layout" label="Commit list layout" options={[{ value: 'top-bottom', label: 'Top and bottom' }, { value: 'side-by-side', label: 'Side by side' }]} />
        {numberRows('maxCommits')}
        <PickRow api={api} name="fileListMode" label="File list mode" options={listModes} />
        <PickRow api={api} name="localChangesListMode" label="File list mode of Local Changes" options={listModes} />
        <PickRow api={api} name="branchSort" label="Branch order" options={order} />
        <PickRow api={api} name="remoteBranchSort" label="Remote branch order" options={order} />
        <PickRow api={api} name="tagSort" label="Tag order" options={[{ value: 'newest', label: 'Newest first' }, { value: 'name', label: 'By name' }]} />
        {switchRows('compactBranchLabels', 'showWorktrees', 'avatarsFromWeb', 'activityDetail')}
      </Part>
      <Part title="Diffs">
        <PickRow api={api} name="diffContext" label="Context lines" options={([1, 3, 6, 12, 25] as const).map((value) => ({ value, label: String(value) }))} />
        {places.map(([place, label]) => (
          <api.SettingRow key={place} name={label} desk changed={diffLayout[place] !== layoutDefault[place]} onReset={() => putBack('diffLayout', { ...diffLayout, [place]: layoutDefault[place] })}>
            <api.Select label={label} value={diffLayout[place]} options={layouts} onChange={(value) => change(api, 'diffLayout', { ...diffLayout, [place]: value })} />
          </api.SettingRow>
        ))}
        {switchRows('diffEntireFile', 'diffIgnoreWhitespace', 'diffShowWhitespace', 'diffWordWrap', 'diffChangeMarks', 'syntaxColors', 'imageDiffHighlightPixels')}
        {numberRows('diffFontSize', 'diffTabWidth')}
      </Part>
      <Part title="Commits and stashes">
        {switchRows('commitSpellCheck', 'pushOnCommit')}
        {numberRows('commitSubjectSoft', 'commitSubjectHard', 'commitPageGuide')}
        {switchRows('stashStageNewFiles', 'applyStashDelete')}
      </Part>
      <Part title="Fetch, pull, and push">{switchRows('autoFetch', 'fetchAllRemotes', 'fetchAllTags', 'pullRebase', 'pullStashAndReapply', 'pushAllTags', 'createTagPush', 'verboseGitOutput')}</Part>
      <Part title="Branches, merge, and rebase">
        <PickRow api={api} name="branchSpaceCharacter" label="A space in a branch name becomes" options={spaceCharacters} />
        {switchRows('createBranchCheckout', 'checkoutStashAndReapply', 'checkoutAndSyncStashAndReapply', 'updateSubmodulesOnCheckout')}
        <PickRow api={api} name="mergeType" label="Merge kind" options={mergeTypes} />
        <PickRow api={api} name="mergerLayout" label="Layout of the conflict resolver" options={mergerLayouts} />
        {switchRows('rebaseAutostash', 'rebaseUpdateRefs', 'rebaseBackup', 'interactiveRebaseUpdateRefs')}
        {flowSwitches.map(([key, label]) => (
          <api.SettingRow key={key} name={label} changed={gitFlow[key] !== flowDefault[key]} onReset={() => putBack('gitFlow', { ...gitFlow, [key]: flowDefault[key] })}>
            <api.Switch label={label} checked={gitFlow[key]} onChange={(on) => change(api, 'gitFlow', { ...gitFlow, [key]: on })} />
          </api.SettingRow>
        ))}
      </Part>
      <Part title="Repos and external tools">
        <FoldersRow api={api} />
        {numberRows('repoScanDepth', 'statusRefreshSeconds')}
        {toolLists.map(([name, label]) => (
          <ToolsRow key={name} api={api} name={name} label={label} />
        ))}
      </Part>
    </>
  );
}
