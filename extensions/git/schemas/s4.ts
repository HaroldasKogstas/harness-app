import { z } from '@harness/extension-api';
import { BlobRef, DiffSpec, GitOperationView, LogRow, RepoId } from './s1.ts';
import { Expect, Losses, ShortCommit } from './s3.ts';
import { FreeText, FullPath, RefName, RefPrefix, RemoteUrl, RepoPath, Revision } from './forms.ts';

const count = z.number().int().nonnegative();
const text = z.string();
const name = z.string().min(1);
const maybe = z.string().nullable();

const withRepo = <T extends z.ZodRawShape>(shape: T) => z.object({ repo: RepoId, ...shape });
const done = z.null();
const started = z.object({ operation: GitOperationView });
const job = z.object({ job: text });
const failed = z.object({ error: maybe });
const side = z.enum(['ours', 'theirs']);

export const RebaseAction = z.enum(['pick', 'reword', 'edit', 'squash', 'fixup', 'drop']);
export const RebaseRow = z.object({ sha: text, subject: text, body: text, author: text, time: z.number(), pushed: z.boolean() });
export const RebaseStep = z.object({ sha: Revision, action: RebaseAction, message: FreeText.nullable() });

export const ConflictSide = z.object({ text: maybe, blob: BlobRef.nullable(), sha: maybe });
export const Conflict = z.object({
  kind: z.enum(['text', 'image', 'binary', 'lfs', 'submodule']),
  base: ConflictSide.nullable(),
  ours: ConflictSide.nullable(),
  theirs: ConflictSide.nullable(),
  result: maybe,
  names: z.object({ ours: text, theirs: text }),
  crlf: z.boolean(),
});
const ConflictCommit = z.object({ sha: text, subject: text, author: text, time: z.number() });
const ConflictBranch = z.object({ status: z.enum(['modified', 'added', 'deleted']), commits: z.array(ConflictCommit) });
export const ConflictSides = z.object({ ours: ConflictBranch, theirs: ConflictBranch, whole: z.boolean() });

export const BlameBand = z.object({ sha: text, author: text, time: z.number(), subject: text, from: count, count, previous: z.object({ sha: text, path: text }).nullable() });
export const BlameLines = z.object({ path: text, rev: text, lines: z.array(BlameBand), text: z.array(text), done: z.boolean(), error: maybe });
export const HistoryRow = z.object({ sha: text, subject: text, author: text, time: z.number(), path: text });
export const HistoryRows = z.object({ rows: z.array(HistoryRow), done: z.boolean(), error: maybe });

export const LfsState = z.object({ installed: z.boolean(), on: z.boolean(), tracked: z.array(text), macro: z.array(text) });
export const LfsFile = z.object({ path: text, oid: text, size: count });
export const LfsLock = z.object({ id: text, path: text, owner: text, time: z.number() });
export const LfsStep = z.enum(['install', 'remove', 'fetch', 'pull', 'prune', 'download', 'lock', 'unlock', 'track', 'untrack']);
export const SubmoduleStep = z.enum(['add', 'update', 'sync', 'move', 'url', 'delete', 'discard']);
export const SubmoduleCommit = z.object({ sha: text, subject: text, author: text, time: z.number() });

export const BisectState = z.object({ good: z.array(text), bad: z.array(text), skipped: z.array(text), current: maybe, left: count.nullable() });
export const Tracker = z.object({ pattern: name, url: name });
export const Marks = z.object({ authors: z.record(text, count), trackers: z.array(Tracker) });

export const FlowKind = z.enum(['feature', 'release', 'hotfix']);
export const FlowConfig = z.object({ main: name, develop: name, feature: text, release: text, hotfix: text, versionTag: text });
const FlowConfigInput = z.object({ main: RefName, develop: RefName, feature: RefPrefix, release: RefPrefix, hotfix: RefPrefix, versionTag: RefPrefix });
export const FlowFinish = z.object({ deleteBranch: z.boolean(), rebaseFeature: z.boolean(), noFastForward: z.boolean(), mergeReleaseBack: z.boolean() });
export const FlowState = z.object({ on: z.boolean(), config: FlowConfig.nullable(), current: z.object({ kind: FlowKind, name: text }).nullable() });

export const CommandTargetKind = z.enum(['repo', 'commit', 'branch', 'tag', 'file', 'submodule']);
export const CommandControl = z.object({ name, kind: z.enum(['text', 'branch', 'file', 'check']), label: text, value: text });
export const CustomCommand = z.object({
  id: name,
  name,
  target: CommandTargetKind,
  scope: z.enum(['all', 'repo']),
  kind: z.enum(['program', 'bash', 'url']),
  program: text,
  args: text,
  script: text,
  url: text,
  controls: z.array(CommandControl),
  showOutput: z.boolean(),
  refresh: z.boolean(),
});
export const SharedCommand = z.object({ hash: text, name: text, allowed: z.boolean(), command: CustomCommand.nullable() });
export const Commands = z.object({ rows: z.array(CustomCommand), shared: z.array(SharedCommand), sharedError: maybe });
export const CommandTarget = z.object({ sha: Revision.optional(), ref: Revision.optional(), file: RepoPath.min(1).optional(), submodule: RepoPath.min(1).optional() });

export const RepoSettings = z.object({
  userName: maybe,
  userEmail: maybe,
  globalName: maybe,
  globalEmail: maybe,
  template: maybe,
  defaultRemote: maybe,
  leanTarget: maybe,
  lfs: LfsState,
});

export const Workspace = z.object({ name, repos: z.array(text), active: maybe });
export const Workspaces = z.object({ rows: z.array(Workspace), current: maybe });
export const ScanRow = z.object({ path: text, name: text, valid: z.boolean(), recent: z.boolean() });
export const ScanRows = z.object({ rows: z.array(ScanRow), done: z.boolean(), error: maybe });

export const PullRequest = z.object({ number: count, title: text, author: text, assignee: maybe, branch: text, url: text, state: z.enum(['open', 'draft', 'merged', 'closed']) });
export const Issue = z.object({ number: count, title: text, author: text, assignee: maybe, url: text });
export const GitHub = z.object({ on: z.boolean(), off: maybe, pulls: z.array(PullRequest), issues: z.array(Issue) });
export const GitHubNotice = z.object({ id: text, title: text, repo: text, kind: text, url: maybe, time: z.number(), unread: z.boolean() });
export const GitHubNotices = z.object({ on: z.boolean(), off: maybe, rows: z.array(GitHubNotice) });

export const Stats = z.object({
  total: count,
  authors: z.array(z.object({ name: text, email: text, commits: count })),
  weekdays: z.array(count).length(7),
  hours: z.array(count).length(24),
  files: z.array(z.object({ path: text, changes: count })),
  days: z.array(z.object({ day: z.number(), commits: count })),
});
export const ClaudeText = z.object({ text, done: z.boolean(), error: maybe });

export const s4 = {
  data: {
    blameLines: { scope: 'key', schema: BlameLines.nullable() },
    historyRows: { scope: 'key', schema: HistoryRows.nullable() },
    lfsState: { scope: 'key', schema: LfsState.nullable() },
    bisectState: { scope: 'key', schema: BisectState.nullable() },
    marks: { scope: 'key', schema: Marks.nullable() },
    flowState: { scope: 'key', schema: FlowState.nullable() },
    commands: { scope: 'key', schema: Commands.nullable() },
    repoSettings: { scope: 'key', schema: RepoSettings.nullable() },
    workspaces: { scope: 'all', schema: Workspaces },
    scanRows: { scope: 'key', schema: ScanRows.nullable() },
    github: { scope: 'key', schema: GitHub.nullable() },
    githubNotices: { scope: 'all', schema: GitHubNotices },
    claudeText: { scope: 'key', schema: ClaudeText.nullable() },
  },
  actions: {
    rebasePlan: { input: withRepo({ from: Revision.nullable(), branch: RefName.nullable() }), output: z.object({ rows: z.array(RebaseRow), onto: maybe, merges: count }), read: true },
    rebaseRun: { input: withRepo({ onto: Revision.nullable(), branch: RefName.nullable(), rows: z.array(RebaseStep).min(1), backup: z.boolean(), updateRefs: z.boolean(), autosquash: z.boolean(), autostash: z.boolean().default(false), expect: Expect }), output: started },

    conflict: { input: withRepo({ path: RepoPath.min(1) }), output: Conflict, read: true },
    conflictSides: { input: withRepo({ path: RepoPath.min(1) }), output: ConflictSides, read: true },
    conflictEdits: { input: withRepo({ paths: z.array(RepoPath.min(1)).min(1) }), output: z.object({ edited: z.array(text), marked: z.array(text), gone: z.object({ ours: z.array(text), theirs: z.array(text) }) }), read: true },
    conflictSave: { input: withRepo({ path: RepoPath.min(1), text: FreeText, was: FreeText.nullable().optional() }), output: z.union([started, z.object({ changed: z.literal(true) })]) },
    conflictPick: { input: withRepo({ path: RepoPath.min(1), side }), output: started },
    conflictReset: { input: withRepo({ path: RepoPath.min(1) }), output: started },
    mergeToolRun: { input: withRepo({ path: RepoPath.min(1), tool: name }), output: z.object({ code: z.number().int().nullable(), resolved: z.boolean(), error: maybe }) },

    blame: { input: withRepo({ rev: Revision, path: RepoPath.min(1) }), output: job, read: true },
    history: { input: withRepo({ path: RepoPath, from: Revision.nullable(), lines: z.tuple([count, count]).nullable() }), output: job, read: true },
    historyFiles: { input: withRepo({ rev: Revision }), output: z.object({ paths: z.array(text), cut: z.boolean() }), read: true },

    lfsFiles: { input: withRepo({}), output: z.object({ toPush: z.array(LfsFile), missing: z.array(LfsFile) }), read: true },
    lfsLocks: { input: withRepo({}), output: z.object({ locks: z.array(LfsLock), error: maybe }), read: true },
    lfsPlan: { input: withRepo({ step: z.enum(['prune', 'remove']) }), output: z.object({ items: z.array(text) }), read: true },
    lfsRun: { input: withRepo({ step: LfsStep, paths: z.array(RepoPath.min(1)).optional(), pattern: FreeText.min(1).optional(), force: z.boolean().optional(), ref: Revision.optional() }), output: started },
    submoduleRun: { input: withRepo({ step: SubmoduleStep, path: RepoPath, url: RemoteUrl.optional(), to: RepoPath.min(1).optional(), all: z.boolean().optional() }), output: started },
    submoduleCommits: { input: withRepo({ path: RepoPath.min(1), from: Revision, to: Revision }), output: z.object({ rows: z.array(SubmoduleCommit) }), read: true },
    submodulePlan: { input: withRepo({ path: RepoPath.min(1), step: z.enum(['delete', 'discard']) }), output: z.object({ lost: Losses, commits: z.array(ShortCommit) }), read: true },

    bisect: { input: withRepo({ step: z.enum(['start', 'good', 'bad', 'skip', 'end']), sha: Revision.optional(), expect: Expect.optional() }), output: started },
    mergeGraph: { input: withRepo({ sha: Revision }), output: z.object({ rows: z.array(LogRow) }), read: true },
    setMarks: { input: withRepo({ authors: z.record(text, count).optional(), trackers: z.array(Tracker).optional() }), output: done },

    flow: { input: withRepo({ step: z.enum(['init', 'start', 'finish', 'remove']), kind: FlowKind.nullable(), name: RefName.nullable(), config: FlowConfigInput.optional(), finish: FlowFinish.optional(), tagMessage: FreeText.nullable().optional() }), output: started },
    lean: { input: withRepo({ step: z.enum(['start', 'sync', 'finish']), name: RefName.nullable(), target: RefName, noFf: z.boolean(), deleteBranch: z.boolean().default(true) }), output: started },
    commitCount: { input: withRepo({ from: Revision, to: Revision }), output: count.nullable(), read: true },
    commandSave: { input: withRepo({ command: CustomCommand }), output: done },
    commandRemove: { input: withRepo({ id: name }), output: done },
    commandMove: { input: withRepo({ id: name, index: count }), output: done },
    commandRun: { input: withRepo({ id: name, target: CommandTarget, values: z.record(text, text) }), output: z.object({ operation: GitOperationView.nullable(), url: maybe }) },
    commandAllow: { input: withRepo({ hash: name }), output: done },
    toolRun: { input: withRepo({ tool: name, spec: DiffSpec, path: RepoPath.min(1), oldPath: RepoPath.nullable().optional() }), output: failed },
    gitignoreTemplates: { input: z.object({}), output: z.object({ names: z.array(text) }), read: true },
    gitignoreAdd: { input: withRepo({ name }), output: failed },
    setRepoSettings: {
      input: withRepo({ userName: FreeText.nullable().optional(), userEmail: FreeText.nullable().optional(), globalName: FreeText.nullable().optional(), globalEmail: FreeText.nullable().optional(), template: FullPath.nullable().optional(), defaultRemote: RefName.nullable().optional(), leanTarget: RefName.nullable().optional() }),
      output: z.object({ operation: GitOperationView.nullable() }),
    },

    workspaceSave: { input: z.object({ name, repos: z.array(text), was: maybe }), output: done },
    workspaceRemove: { input: z.object({ name }), output: done },
    workspaceSwitch: { input: z.object({ name }), output: done },
    scan: { input: z.object({}), output: job, read: true },
    managerEdit: { input: z.object({ path: FullPath.min(1), name: maybe.optional(), remove: z.boolean().optional() }), output: done },
    tabMark: { input: withRepo({ name: maybe.optional(), color: maybe.optional(), workspace: maybe.optional() }), output: done },
    githubRepos: { input: z.object({}), output: z.object({ off: maybe, rows: z.array(z.object({ name: text, url: text, description: maybe })) }), read: true },
    avatar: { input: z.object({ email: name }), output: z.object({ url: maybe }), read: true },

    stats: { input: withRepo({ from: z.number().nullable(), to: z.number().nullable() }), output: Stats, read: true },
    messageFromClaude: { input: withRepo({}), output: job },
    explainWithClaude: { input: withRepo({ spec: DiffSpec, path: RepoPath.min(1).optional() }), output: job },
    reviewPrompt: { input: withRepo({ sha: Revision.optional(), branch: RefName.optional() }), output: z.object({ folder: text, text }), read: true },
  },
} as const;

export const s4Titles = {
  rebaseRun: 'Interactive rebase',
  conflictSave: 'Resolve',
  conflictPick: 'Resolve with',
  conflictReset: 'Reset to the conflict',
  lfsInstall: 'Initialize Git LFS',
  lfsRemove: 'Remove Git LFS',
  lfsFetch: 'Git LFS fetch',
  lfsPull: 'Git LFS pull',
  lfsPrune: 'Git LFS prune',
  lfsDownload: 'Download',
  lfsLock: 'Lock',
  lfsUnlock: 'Unlock',
  lfsTrack: 'Track with Git LFS',
  lfsUntrack: 'Stop tracking with Git LFS',
  submoduleAdd: 'Add submodule',
  submoduleUpdate: 'Update submodule',
  submoduleSync: 'Sync submodule',
  submoduleMove: 'Move submodule',
  submoduleUrl: 'Change the submodule URL',
  submoduleDelete: 'Delete submodule',
  submoduleDiscard: 'Discard the submodule changes',
  bisect: 'Bisect',
  flow: 'Git flow',
  lean: 'Lean branching',
  repoSettings: 'Repository settings',
} as const;

export const ExternalTool = z.object({ name, program: name, args: text });

const flag = (value: boolean) => z.boolean().default(value);

export const s4Settings = {
  rebaseBackup: flag(false),
  interactiveRebaseUpdateRefs: flag(false),
  mergerLayout: z.enum(['two-over-one', 'three-columns']).default('two-over-one'),
  externalDiffTools: z.array(ExternalTool).default([{ name: 'Rider', program: 'rider', args: 'diff "${local}" "${remote}"' }]),
  externalMergeTools: z.array(ExternalTool).default([]),
  gitFlow: FlowFinish.default({ deleteBranch: true, rebaseFeature: false, noFastForward: false, mergeReleaseBack: true }),
  repoSourceFolders: z.array(name).nullable().default(null),
  repoScanDepth: z.number().int().min(1).max(10).default(5),
  avatarsFromWeb: flag(false),
};
