import { z } from '@harness/extension-api';
import { ChangedFile, GitOperationView, RepoId } from './s1.ts';

const count = z.number().int().nonnegative();
const text = z.string();
const maybe = z.string().nullable();

const withRepo = <T extends z.ZodRawShape>(shape: T) => z.object({ repo: RepoId, ...shape });
const done = z.null();
const started = z.object({ operation: GitOperationView });
const paths = z.array(text.min(1)).min(1);
const fileSet = <T extends z.ZodRawShape>(shape: T) => z.union([withRepo({ paths, ...shape }), withRepo({ all: z.literal(true), ...shape })]);
const Refused = z.array(z.object({ path: text, reason: text }));

export const ChangesView = z.object({ hideUntracked: z.boolean(), showIgnored: z.boolean(), ignored: z.array(ChangedFile), large: z.array(text) });

export const DiscardFile = z.object({ path: text, added: count, removed: count, untracked: z.boolean() });

export const PatchLine = z.object({ old: count.nullable(), now: count.nullable(), text });

export const CommitBox = z.object({
  subject: text,
  description: text,
  amend: z.boolean(),
  template: maybe,
  last: z.object({ sha: text, subject: text, description: text, pushed: z.boolean() }).nullable(),
  authors: z.array(text),
  recent: z.array(z.object({ subject: text, description: text })),
  prepareHook: z.boolean(),
});

export const GitPrompt = z.object({ id: text, operation: text, kind: z.enum(['askpass', 'editor']), text, secret: z.boolean() });

export const s2 = {
  data: {
    changesView: { scope: 'key', schema: ChangesView.nullable() },
    commitBox: { scope: 'key', schema: CommitBox.nullable() },
    prompts: { scope: 'all', schema: z.array(GitPrompt) },
  },
  actions: {
    stage: { input: fileSet({}), output: started },
    unstage: { input: fileSet({}), output: started },
    discard: { input: fileSet({ staged: z.boolean().default(false) }), output: z.object({ operation: GitOperationView.nullable(), refused: Refused }) },
    discardPlan: { input: fileSet({ staged: z.boolean().default(false) }), output: z.object({ files: z.array(DiscardFile) }) },
    ignore: { input: withRepo({ pattern: text.min(1), file: z.enum(['gitignore', 'exclude']), untrack: z.array(text) }), output: z.object({ operation: GitOperationView.nullable() }) },
    untrack: { input: withRepo({ paths }), output: started },
    setChangesView: { input: withRepo({ hideUntracked: z.boolean().optional(), showIgnored: z.boolean().optional() }), output: done },
    applyLines: {
      input: withRepo({ path: text.min(1), oldPath: text.min(1).optional(), from: z.enum(['worktree', 'index']), to: z.enum(['index', 'worktree']), reverse: z.boolean(), stamp: text, lines: z.array(PatchLine).min(1) }),
      output: z.union([started, z.object({ stale: z.literal(true) })]),
    },
    linesPatch: {
      input: withRepo({ path: text.min(1), oldPath: text.min(1).optional(), staged: z.boolean(), lines: z.array(PatchLine).min(1) }),
      output: z.union([z.object({ text }), z.object({ stale: z.literal(true) })]),
    },
    setDraft: { input: withRepo({ subject: text, description: text, amend: z.boolean() }), output: done },
    commit: { input: withRepo({ subject: text, description: text, amend: z.boolean(), noVerify: z.boolean(), fixup: maybe, expect: z.object({ head: maybe }) }), output: started },
    stashSave: { input: withRepo({ message: text, untracked: z.boolean(), keepIndex: z.boolean(), paths: paths.nullable(), snapshot: z.boolean() }), output: started },
    stashApply: { input: withRepo({ sha: text.min(1), drop: z.boolean() }), output: started },
    stashDrop: { input: withRepo({ shas: z.array(text.min(1)).min(1) }), output: started },
    stashRename: { input: withRepo({ sha: text.min(1), message: text }), output: started },
    answerPrompt: { input: z.union([z.object({ id: text, text }), z.object({ id: text, cancel: z.literal(true) })]), output: done },
    removeLock: { input: withRepo({}), output: z.object({ error: maybe }) },
    lockPlan: { input: withRepo({}), output: z.object({ lock: z.object({ path: text, age: z.number().nonnegative(), gitRuns: z.boolean() }).nullable() }) },
    sessionsHere: { input: withRepo({}), output: z.object({ names: z.array(text) }) },
  },
} as const;

const flag = (value: boolean) => z.boolean().default(value);

export const s2Settings = {
  activityDetail: flag(true),
  commitSubjectSoft: z.number().int().min(10).max(200).default(50),
  commitSubjectHard: z.number().int().min(10).max(200).default(70),
  commitPageGuide: z.number().int().min(20).max(200).default(72),
  commitSpellCheck: flag(false),
  stashStageNewFiles: flag(false),
  applyStashDelete: flag(false),
};
