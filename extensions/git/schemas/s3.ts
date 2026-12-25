import { z } from '@harness/extension-api';
import { DiffSpec, GitOperationView, RepoId } from './s1.ts';
import { Deleted, deletion } from './s2.ts';
import { FreeText, FullPath, RefName, RemoteUrl, RepoPath, Revision, SaveTarget } from './forms.ts';

const count = z.number().int().nonnegative();
const text = z.string();
const name = z.string().min(1);
const maybe = z.string().nullable();

const withRepo = <T extends z.ZodRawShape>(shape: T) => z.object({ repo: RepoId, ...shape });
const done = z.null();
const started = z.object({ operation: GitOperationView });
const refNames = z.array(RefName).min(1);
const revisions = z.array(Revision).min(1);
const repoPaths = z.array(RepoPath.min(1)).min(1);
const failed = z.object({ error: maybe });

export const Expect = z.object({ head: Revision.nullable().optional(), branch: RefName.nullable().optional() });
export const ChangesChoice = z.enum(['keep', 'stash', 'discard']);
export const MergeType = z.enum(['default', 'no-ff', 'squash', 'ff-only']);
export const ResetMode = z.enum(['soft', 'mixed', 'hard']);
export const SyncChoice = z.enum(['none', 'fast-forward', 'merge', 'rebase', 'reset']);
export const ShortCommit = z.object({ sha: text, subject: text });

export const WebHost = z.enum(['github', 'gitlab', 'bitbucket', 'gitea', 'azure']);
export const WebLinks = z.object({ host: WebHost.nullable(), home: maybe, commit: maybe, branch: maybe, pullRequest: maybe });

export const PushTarget = z.object({ local: RefName, remote: RefName, name: RefName, seen: Revision.nullable().optional() });
export const PushRow = z.object({ local: name, remote: name, name, seen: maybe, ahead: count, behind: count, removes: z.array(ShortCommit) });

export const BranchDeleteRow = z.object({ name, merged: z.boolean(), only: count, upstream: maybe });
export const TagDetails = z.object({ name, sha: text, tagger: maybe, time: z.number().nullable(), message: maybe });

export const Forecast = z.object({ conflicts: z.array(text).nullable(), upToDate: z.boolean(), fastForward: z.boolean() });
export const Losses = z.object({ files: z.array(z.object({ path: text, what: z.enum(['changed', 'new', 'deleted', 'untracked', 'resolved']) })), total: count });
export const StepLosses = Losses.extend({ made: z.object({ commits: z.array(ShortCommit), more: count }) });
export const ResetPlan = z.object({ lost: Losses, commits: z.array(ShortCommit), more: count, pushed: z.boolean(), remote: maybe });
export const StateNames = z.object({ ours: maybe, theirs: maybe, commit: ShortCommit.nullable(), done: count });

export const PatchFile = z.object({ path: text, added: count, removed: count });
export const PatchCheck = z.object({ files: z.array(PatchFile), applies: z.boolean(), commits: count, error: maybe });
const patchSource = <T extends z.ZodRawShape>(shape: T) => z.union([withRepo({ spec: DiffSpec, paths: z.array(RepoPath.min(1)).nullable(), ...shape }), withRepo({ shas: revisions, ...shape })]);
export const WorktreePlan = z.object({ changed: count, untracked: count, files: z.array(z.object({ path: text, untracked: z.boolean() })), lost: count, locked: maybe, sessions: z.array(text), made: maybe, worktrees: z.array(text), repos: z.array(z.object({ path: text, submodule: z.boolean(), changed: count, commits: count })), links: z.array(z.object({ path: text, target: maybe })) });
const patchInput =<T extends z.ZodRawShape>(shape: T) => z.union([withRepo({ text: FreeText.min(1), ...shape }), withRepo({ file: FullPath.min(1), ...shape })]);

export const DialogMemory = z.object({ patchFolder: maybe, cloneFolder: maybe, branchPrefix: maybe, choices: z.record(text, z.union([z.boolean(), text])) });
export type DialogMemory = z.infer<typeof DialogMemory>;

export const s3 = {
  data: {
    dialogMemory: { scope: 'all', schema: DialogMemory },
  },
  actions: {
    setDialogMemory: { input: DialogMemory.partial(), output: done },

    fetch: { input: withRepo({ remote: RefName.nullable(), all: z.boolean(), prune: z.boolean(), tags: z.boolean(), automatic: z.boolean().default(false) }), output: started },
    pull: { input: withRepo({ remote: RefName, branch: RefName, rebase: z.boolean(), stash: z.boolean(), into: RefName.nullable() }), output: started },
    push: { input: withRepo({ branches: z.array(PushTarget).min(1), tags: z.boolean(), force: z.boolean(), track: z.boolean(), refspec: Revision.nullable(), upTo: Revision.nullable() }), output: started },
    pushPlan: { input: withRepo({ branches: z.array(PushTarget).min(1) }), output: z.object({ rows: z.array(PushRow), submodules: z.array(text) }), read: true },
    pushTags: { input: withRepo({ names: refNames, remote: RefName, delete: z.boolean() }), output: started },
    clone: { input: z.object({ url: RemoteUrl, folder: SaveTarget.min(1) }), output: z.object({ operation: GitOperationView, repo: RepoId.nullable() }) },
    init: { input: z.object({ folder: SaveTarget.min(1) }), output: z.object({ operation: GitOperationView, repo: RepoId.nullable() }) },
    remoteSave: { input: withRepo({ name: RefName, url: RemoteUrl, was: RefName.nullable() }), output: started },
    remoteRemove: { input: withRepo({ name: RefName }), output: started },
    remoteTest: { input: z.object({ url: RemoteUrl, repo: RepoId.nullable() }), output: z.object({ ok: z.boolean(), error: maybe }), read: true },
    webLinks: { input: withRepo({ remote: RefName.nullable() }), output: WebLinks, read: true },
    trustFolder: { input: z.object({ path: FullPath.min(1) }), output: failed },

    checkout: { input: withRepo({ ref: Revision, changes: ChangesChoice, track: RefName.nullable(), detach: z.boolean(), sync: SyncChoice.default('none'), submodules: z.boolean(), expect: Expect.optional() }), output: started },
    branchCreate: { input: withRepo({ name: RefName, from: Revision, checkout: z.boolean(), changes: ChangesChoice }), output: started },
    branchFromStash: { input: withRepo({ name: RefName, sha: Revision }), output: started },
    refNameCheck: { input: withRepo({ name: text, kind: z.enum(['branch', 'tag']) }), output: failed, read: true },
    branchRename: { input: withRepo({ from: RefName, to: RefName, remote: z.boolean() }), output: started },
    branchDelete: { input: withRepo({ names: refNames, remotes: z.boolean(), force: z.boolean(), seen: z.record(RefName, Revision) }), output: deletion },
    branchDeletePlan: { input: withRepo({ names: refNames }), output: z.object({ rows: z.array(BranchDeleteRow), seen: z.record(text, text) }), read: true },
    restoreDeleted: { input: withRepo({ deleted: Deleted }), output: started },
    branchTrack: { input: withRepo({ name: RefName, upstream: RefName.nullable() }), output: started },
    fastForward: { input: withRepo({ names: refNames }), output: started },
    staleBranches: { input: withRepo({}), output: z.object({ names: z.array(text) }), read: true },
    tagCreate: { input: withRepo({ name: RefName, at: Revision, message: FreeText.nullable(), push: z.boolean(), remote: RefName.nullable() }), output: started },
    tagDelete: { input: withRepo({ names: refNames, remote: RefName.nullable() }), output: deletion },
    tagDetails: { input: withRepo({ name: RefName }), output: TagDetails, read: true },

    merge: { input: withRepo({ ref: Revision, type: MergeType, noCommit: z.boolean(), unrelated: z.boolean(), expect: Expect, into: RefName.nullable().optional() }), output: started },
    rebase: { input: withRepo({ onto: Revision, branch: RefName.nullable(), autostash: z.boolean(), updateRefs: z.boolean(), expect: Expect }), output: started },
    cherryPick: { input: withRepo({ shas: revisions, origin: z.boolean(), noCommit: z.boolean(), parent: z.number().int().min(1).nullable(), expect: Expect }), output: started },
    revert: { input: withRepo({ sha: Revision, noCommit: z.boolean(), parent: z.number().int().min(1).nullable(), expect: Expect }), output: started },
    reset: { input: withRepo({ to: Revision, mode: ResetMode, expect: Expect }), output: started },
    resetPlan: { input: withRepo({ to: Revision, from: Revision.optional() }), output: ResetPlan, read: true },
    checkoutLosses: { input: withRepo({ to: Revision }), output: Losses, read: true },
    stepLosses: { input: withRepo({ step: z.enum(['skip', 'abort']) }), output: StepLosses, read: true },
    undoCommit: { input: withRepo({ expect: Expect }), output: started },
    forecast: { input: withRepo({ kind: z.enum(['merge', 'rebase', 'cherry-pick', 'revert']), refs: revisions }), output: Forecast, read: true },
    progress: { input: withRepo({ step: z.enum(['continue', 'skip', 'abort']) }), output: started },
    stateNames: { input: withRepo({}), output: StateNames, read: true },
    resolveWith: { input: withRepo({ paths: repoPaths, side: z.enum(['ours', 'theirs']) }), output: started },
    markResolved: { input: withRepo({ paths: repoPaths }), output: started },

    patchSave: { input: patchSource({ to: SaveTarget.min(1) }), output: failed },
    patchText: { input: patchSource({}), output: z.object({ text }), read: true },
    patchCheck: { input: patchInput({}), output: PatchCheck, read: true },
    patchApply: { input: patchInput({ mode: z.enum(['worktree', 'index', 'am']) }), output: started },
    fileReset: { input: withRepo({ paths: repoPaths, rev: Revision }), output: started },
    worktreeAdd: { input: withRepo({ folder: SaveTarget.min(1), branch: RefName, create: z.boolean(), from: Revision.nullable() }), output: started },
    worktreeRemove: { input: withRepo({ path: FullPath.min(1), force: z.boolean() }), output: started.extend({ gone: z.boolean() }) },
    worktreePlan: { input: withRepo({ path: FullPath.min(1) }), output: WorktreePlan, read: true },
    worktreePrune: { input: withRepo({}), output: started },
    worktreeLock: { input: withRepo({ path: FullPath.min(1), reason: FreeText.nullable() }), output: started },
    worktreeUnlock: { input: withRepo({ path: FullPath.min(1) }), output: started },
    worktreeMove: { input: withRepo({ path: FullPath.min(1), to: SaveTarget.min(1) }), output: started },
  },
} as const;

export const s3Titles = {
  fetch: 'Fetch',
  pull: 'Pull',
  push: 'Push',
  pushTags: 'Push tags',
  clone: 'Clone',
  init: 'Initialize',
  remoteSave: 'Save remote',
  remoteRemove: 'Remove remote',
  remoteTest: 'Test connection',
  trustFolder: 'Trust this folder',
  checkout: 'Checkout',
  branchCreate: 'New branch',
  branchFromStash: 'New branch from stash',
  branchRename: 'Rename branch',
  branchDelete: 'Delete branch',
  restoreDeleted: 'Undo the delete',
  branchTrack: 'Track',
  fastForward: 'Fast-forward',
  tagCreate: 'New tag',
  tagDelete: 'Delete tag',
  merge: 'Merge',
  rebase: 'Rebase',
  cherryPick: 'Cherry-pick',
  revert: 'Revert',
  reset: 'Reset',
  undoCommit: 'Undo the last commit',
  continue: 'Continue',
  skip: 'Skip',
  abort: 'Abort',
  resolveWith: 'Resolve',
  markResolved: 'Mark as resolved',
  patchSave: 'Save as patch',
  patchApply: 'Apply patch',
  fileReset: 'Reset file',
  worktreeAdd: 'New worktree',
  worktreeRemove: 'Remove worktree',
  worktreePrune: 'Prune worktrees',
  worktreeLock: 'Lock worktree',
  worktreeUnlock: 'Unlock worktree',
  worktreeMove: 'Move worktree',
} as const;

const flag = (value: boolean) => z.boolean().default(value);

export const s3Settings = {
  autoFetch: flag(true),
  fetchAllRemotes: flag(false),
  fetchAllTags: flag(false),
  pullRebase: flag(false),
  pullStashAndReapply: flag(false),
  pushAllTags: flag(true),
  pushOnCommit: flag(false),
  createTagPush: flag(false),
  createBranchCheckout: flag(true),
  checkoutStashAndReapply: flag(false),
  checkoutAndSyncStashAndReapply: flag(false),
  updateSubmodulesOnCheckout: flag(true),
  mergeType: MergeType.default('default'),
  rebaseAutostash: flag(false),
  rebaseUpdateRefs: flag(false),
  branchSpaceCharacter: z.enum(['-', '_']).default('-'),
  verboseGitOutput: flag(false),
};
