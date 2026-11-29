import { z } from '@harness/extension-api';
import { DiffSpec, GitOperationView, RepoId } from './s1.ts';

const count = z.number().int().nonnegative();
const text = z.string();
const name = z.string().min(1);
const maybe = z.string().nullable();

const withRepo = <T extends z.ZodRawShape>(shape: T) => z.object({ repo: RepoId, ...shape });
const done = z.null();
const started = z.object({ operation: GitOperationView });
const names = z.array(name).min(1);
const failed = z.object({ error: maybe });

export const Expect = z.object({ head: maybe.optional(), branch: maybe.optional() });
export const ChangesChoice = z.enum(['keep', 'stash', 'discard']);
export const MergeType = z.enum(['default', 'no-ff', 'squash', 'ff-only']);
export const ResetMode = z.enum(['soft', 'mixed', 'hard']);
export const SyncChoice = z.enum(['none', 'fast-forward', 'merge', 'rebase', 'reset']);
export const ShortCommit = z.object({ sha: text, subject: text });

export const WebHost = z.enum(['github', 'gitlab', 'bitbucket', 'gitea', 'azure']);
export const WebLinks = z.object({ host: WebHost.nullable(), home: maybe, commit: maybe, branch: maybe, pullRequest: maybe });

export const PushTarget = z.object({ local: name, remote: name, name });
export const PushRow = z.object({ local: name, remote: name, name, exists: z.boolean(), ahead: count, behind: count, removes: z.array(ShortCommit) });

export const BranchDeleteRow = z.object({ name, merged: z.boolean(), only: count, upstream: maybe });
export const TagDetails = z.object({ name, sha: text, tagger: maybe, time: z.number().nullable(), message: maybe });

export const Forecast = z.object({ conflicts: z.array(text).nullable(), upToDate: z.boolean(), fastForward: z.boolean() });
export const ResetPlan = z.object({ files: count, commits: z.array(ShortCommit), more: count, pushed: z.boolean(), remote: maybe });
export const StateNames = z.object({ ours: maybe, theirs: maybe, commit: ShortCommit.nullable(), done: count });

export const PatchFile = z.object({ path: text, added: count, removed: count });
export const PatchCheck = z.object({ files: z.array(PatchFile), applies: z.boolean(), commits: count, error: maybe });
const patchSource = <T extends z.ZodRawShape>(shape: T) => z.union([withRepo({ spec: DiffSpec, paths: z.array(name).nullable(), ...shape }), withRepo({ shas: names, ...shape })]);
export const WorktreePlan = z.object({ changed: count, untracked: count, files: z.array(z.object({ path: text, untracked: z.boolean() })), lost: count, locked: maybe, sessions: z.array(text), made: maybe });
const patchInput =<T extends z.ZodRawShape>(shape: T) => z.union([withRepo({ text: name, ...shape }), withRepo({ file: name, ...shape })]);

export const DialogMemory = z.object({ patchFolder: maybe, cloneFolder: maybe, branchPrefix: maybe, choices: z.record(text, z.union([z.boolean(), text])) });
export type DialogMemory = z.infer<typeof DialogMemory>;

export const s3 = {
  data: {
    dialogMemory: { scope: 'all', schema: DialogMemory },
  },
  actions: {
    setDialogMemory: { input: DialogMemory.partial(), output: done },

    fetch: { input: withRepo({ remote: maybe, all: z.boolean(), prune: z.boolean(), tags: z.boolean(), automatic: z.boolean().default(false) }), output: started },
    pull: { input: withRepo({ remote: name, branch: name, rebase: z.boolean(), stash: z.boolean(), into: maybe }), output: started },
    push: { input: withRepo({ branches: z.array(PushTarget).min(1), tags: z.boolean(), force: z.boolean(), track: z.boolean(), refspec: maybe, upTo: maybe }), output: started },
    pushPlan: { input: withRepo({ branches: z.array(PushTarget).min(1) }), output: z.object({ rows: z.array(PushRow), submodules: z.array(text) }) },
    pushTags: { input: withRepo({ names, remote: name, delete: z.boolean() }), output: started },
    clone: { input: z.object({ url: name, folder: name }), output: z.object({ operation: GitOperationView, repo: RepoId.nullable() }) },
    init: { input: z.object({ folder: name }), output: z.object({ operation: GitOperationView, repo: RepoId.nullable() }) },
    remoteSave: { input: withRepo({ name, url: name, was: maybe }), output: started },
    remoteRemove: { input: withRepo({ name }), output: started },
    remoteTest: { input: z.object({ url: name, repo: RepoId.nullable() }), output: z.object({ ok: z.boolean(), error: maybe }) },
    webLinks: { input: withRepo({ remote: maybe }), output: WebLinks },
    trustFolder: { input: z.object({ path: name }), output: failed },

    checkout: { input: withRepo({ ref: name, changes: ChangesChoice, track: maybe, detach: z.boolean(), sync: SyncChoice.default('none'), submodules: z.boolean(), expect: Expect.optional() }), output: started },
    branchCreate: { input: withRepo({ name, from: name, checkout: z.boolean(), changes: ChangesChoice }), output: started },
    branchFromStash: { input: withRepo({ name, sha: name }), output: started },
    refNameCheck: { input: withRepo({ name: text, kind: z.enum(['branch', 'tag']) }), output: failed },
    branchRename: { input: withRepo({ from: name, to: name, remote: z.boolean() }), output: started },
    branchDelete: { input: withRepo({ names, remotes: z.boolean(), force: z.boolean() }), output: started },
    branchDeletePlan: { input: withRepo({ names }), output: z.object({ rows: z.array(BranchDeleteRow) }) },
    branchTrack: { input: withRepo({ name, upstream: maybe }), output: started },
    fastForward: { input: withRepo({ names }), output: started },
    staleBranches: { input: withRepo({}), output: z.object({ names: z.array(text) }) },
    tagCreate: { input: withRepo({ name, at: name, message: maybe, push: z.boolean(), remote: maybe }), output: started },
    tagDelete: { input: withRepo({ names, remote: maybe }), output: started },
    tagDetails: { input: withRepo({ name }), output: TagDetails },

    merge: { input: withRepo({ ref: name, type: MergeType, noCommit: z.boolean(), unrelated: z.boolean(), expect: Expect, into: maybe.optional() }), output: started },
    rebase: { input: withRepo({ onto: name, branch: maybe, autostash: z.boolean(), updateRefs: z.boolean(), expect: Expect }), output: started },
    cherryPick: { input: withRepo({ shas: names, origin: z.boolean(), noCommit: z.boolean(), parent: z.number().int().min(1).nullable(), expect: Expect }), output: started },
    revert: { input: withRepo({ sha: name, noCommit: z.boolean(), parent: z.number().int().min(1).nullable(), expect: Expect }), output: started },
    reset: { input: withRepo({ to: name, mode: ResetMode, expect: Expect }), output: started },
    resetPlan: { input: withRepo({ to: name }), output: ResetPlan },
    undoCommit: { input: withRepo({ expect: Expect }), output: started },
    forecast: { input: withRepo({ kind: z.enum(['merge', 'rebase', 'cherry-pick', 'revert']), refs: names }), output: Forecast },
    progress: { input: withRepo({ step: z.enum(['continue', 'skip', 'abort']) }), output: started },
    stateNames: { input: withRepo({}), output: StateNames },
    resolveWith: { input: withRepo({ paths: names, side: z.enum(['ours', 'theirs']) }), output: started },
    markResolved: { input: withRepo({ paths: names }), output: started },

    patchSave: { input: patchSource({ to: name }), output: failed },
    patchText: { input: patchSource({}), output: z.object({ text }) },
    patchCheck: { input: patchInput({}), output: PatchCheck },
    patchApply: { input: patchInput({ mode: z.enum(['worktree', 'index', 'am']) }), output: started },
    fileReset: { input: withRepo({ paths: names, rev: name }), output: started },
    worktreeAdd: { input: withRepo({ folder: name, branch: name, create: z.boolean(), from: maybe }), output: started },
    worktreeRemove: { input: withRepo({ path: name, force: z.boolean() }), output: started },
    worktreePlan: { input: withRepo({ path: name }), output: WorktreePlan },
    worktreePrune: { input: withRepo({}), output: started },
    worktreeLock: { input: withRepo({ path: name, reason: maybe }), output: started },
    worktreeUnlock: { input: withRepo({ path: name }), output: started },
    worktreeMove: { input: withRepo({ path: name, to: name }), output: started },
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
