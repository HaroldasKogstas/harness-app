import { z } from '@harness/extension-api';
import { FreeText, FullPath, RepoPath, Revision, SaveTarget } from './forms.ts';

const count = z.number().int().nonnegative();
const text = z.string();
const maybe = z.string().nullable();

export const RepoId = z.string().min(1);
export const InProgressKind = z.enum(['merge', 'rebase', 'cherry-pick', 'revert', 'bisect', 'am']);

export const RepoTab = z.object({ id: RepoId, path: text, name: text, branch: maybe, commit: maybe, dirty: z.boolean(), changes: count.optional(), state: InProgressKind.nullable(), color: maybe, missing: z.boolean(), signIn: z.boolean() });
export const Tabs = z.object({ tabs: z.array(RepoTab), closed: z.array(z.object({ id: RepoId, path: text, name: text })), active: RepoId.nullable() });

export const Offer = z.object({ path: text, name: text, branch: maybe, source: z.enum(['project', 'worktree', 'fork-app']), parent: maybe });
export const Offers = z.object({ ready: z.boolean(), rows: z.array(Offer) });

export const Repo = z.object({
  id: RepoId,
  path: text,
  name: text,
  gitDir: text,
  commonDir: text,
  main: z.boolean(),
  bare: z.boolean(),
  head: z.object({ branch: maybe, sha: maybe, detached: z.boolean(), unborn: z.boolean() }),
  upstream: z.object({ ref: text, ahead: count, behind: count, gone: z.boolean(), rewritten: z.boolean().optional() }).nullable(),
  state: z.object({ kind: InProgressKind, step: count.nullable(), total: count.nullable(), onto: maybe, commit: maybe, edit: z.boolean().optional() }).nullable(),
  counts: z.object({ staged: count, unstaged: count, untracked: count, conflicted: count }),
  versions: z.object({ status: count, refs: count }),
  readAt: z.number(),
  slow: z.boolean(),
  lfs: z.boolean(),
  error: maybe,
});

export const ChangedFile = z.object({ path: text, oldPath: maybe, status: z.enum(['A', 'M', 'D', 'R', 'C', 'T', 'U', '?', '!']), submodule: z.boolean(), mode: z.tuple([text, text]).nullable() });

export const Status = z.object({ version: count, staged: z.array(ChangedFile), unstaged: z.array(ChangedFile), conflicted: z.array(ChangedFile), more: z.object({ staged: count, unstaged: count }) });

export const Refs = z.object({
  version: count,
  branches: z.array(z.object({ name: text, sha: text, upstream: maybe, ahead: count, behind: count, gone: z.boolean(), head: z.boolean(), worktree: maybe, time: z.number() })),
  remotes: z.array(z.object({ name: text, url: text, branches: z.array(z.object({ name: text, sha: text, time: z.number() })) })),
  tags: z.array(z.object({ name: text, sha: text, annotated: z.boolean(), time: z.number(), subject: maybe })),
  stashes: z.array(z.object({ index: count, sha: text, base: text, message: text, time: z.number() })),
  submodules: z.array(z.object({ path: text, sha: maybe, state: z.enum(['ok', 'changed', 'off', 'conflict']) })),
  worktrees: z.array(z.object({ path: text, branch: maybe, sha: maybe, main: z.boolean(), missing: z.boolean(), locked: maybe.optional() })),
});

export const Log = z.object({ snapshot: text, count, done: z.boolean(), headRow: count.nullable(), more: z.boolean(), error: maybe });

export const RepoView = z.object({
  view: z.enum(['changes', 'commits']),
  commit: maybe,
  detailsTab: z.enum(['commit', 'changes', 'tree']),
  sidebar: z.object({ open: z.array(text), filter: text }),
  pinned: z.array(text),
  hidden: z.array(text),
  solo: z.array(text),
  log: z.object({ order: z.enum(['date', 'topo']), activeBranch: z.boolean(), remotes: z.boolean(), tags: z.boolean(), stashes: z.boolean(), reflog: z.boolean(), collapsed: z.array(text) }),
});

export const RefLabel = z.object({ kind: z.enum(['head', 'branch', 'remote', 'tag', 'stash']), name: text, current: z.boolean() });

export const LogRow = z.object({
  sha: text,
  parents: z.array(text),
  author: text,
  email: text,
  time: z.number(),
  subject: text,
  body: z.boolean(),
  refs: z.array(RefLabel),
  ahead: z.boolean(),
  behind: z.boolean(),
  onHead: z.boolean(),
  kind: z.enum(['commit', 'stash', 'lost']),
  node: count,
  color: count,
  edges: z.array(z.number().int()),
  folded: count,
});

export const SearchKind = z.enum(['message', 'author', 'sha', 'path', 'diff']);

export const RecentSearch = z.object({ kind: SearchKind, text });

export const SearchHits = z.object({ rows: z.array(count), shas: z.array(text), files: z.record(text, z.array(text)).optional(), done: z.boolean(), seconds: z.number(), error: maybe });

export const DiffSpec = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('commit'), sha: Revision }),
  z.object({ kind: z.literal('range'), from: Revision, to: Revision }),
  z.object({ kind: z.literal('stash'), sha: Revision }),
  z.object({ kind: z.literal('worktree') }),
  z.object({ kind: z.literal('index') }),
  z.object({ kind: z.literal('commit-to-worktree'), sha: Revision }),
]);

export const DiffHunk = z.object({ oldStart: count, oldLines: count, newStart: count, newLines: count, lines: z.array(text) });

export const BlobRef = z.object({ url: text, size: count, lfs: z.object({ oid: text, size: count, here: z.boolean() }).nullable() });

const Person = z.object({ name: text, email: text, time: z.number(), zone: text });

export const CommitDetails = z.object({
  sha: text,
  parents: z.array(z.object({ sha: text, subject: text })),
  author: Person,
  committer: Person.nullable(),
  subject: text,
  body: text,
  refs: z.array(RefLabel),
  files: z.array(ChangedFile),
  moreFiles: count,
  web: maybe,
});

export const FileDiff = z.object({
  kind: z.enum(['text', 'image', 'binary', 'lfs', 'submodule']),
  hunks: z.array(DiffHunk),
  added: count,
  removed: count,
  cut: z.boolean(),
  old: BlobRef.nullable(),
  new: BlobRef.nullable(),
  mode: z.tuple([text, text]).nullable(),
  language: maybe,
  stamp: text,
});

export const TreeEntry = z.object({ name: text, path: text, type: z.enum(['tree', 'blob', 'commit']), size: count.nullable(), lfs: z.boolean() });

export const FileText = z.object({ text: maybe, size: count, binary: z.boolean(), large: z.boolean(), blob: BlobRef, language: maybe });

export const GitOperationView = z.object({
  id: text,
  folder: text,
  kind: text,
  title: text,
  command: text,
  state: z.enum(['waiting', 'running', 'done', 'failed', 'canceled', 'unknown']),
  waitsFor: maybe,
  failure: z.enum(['locked', 'conflict', 'auth', 'rejected', 'moved', 'timeout', 'other']).nullable(),
  startedAt: z.number(),
  endedAt: z.number().nullable(),
  code: z.number().int().nullable(),
  progress: z.object({ phase: text, percent: z.number().nullable() }).nullable(),
  output: text,
  automatic: z.boolean(),
  survives: z.boolean(),
});

export const Layout = z.object({ sidebar: z.number().nullable(), details: z.number().nullable(), side: z.number().nullable(), columns: z.record(text, z.number()), panes: z.record(text, z.number()).default({}) });

export type Layout = z.infer<typeof Layout>;

export const PageState = z.object({
  repo: RepoId.nullable().catch(null),
  name: maybe.catch(null),
  view: z.enum(['changes', 'commits', 'open']).catch('commits'),
  commit: maybe.catch(null),
  commits: z.array(text).catch([]),
});

export type PageState = z.infer<typeof PageState>;

const withRepo = <T extends z.ZodRawShape>(shape: T) => z.object({ repo: RepoId, ...shape });
const done = z.null();

export const s1 = {
  data: {
    tabs: { scope: 'all', schema: Tabs },
    offers: { scope: 'all', schema: Offers },
    repo: { scope: 'key', schema: Repo.nullable() },
    status: { scope: 'key', schema: Status.nullable() },
    refs: { scope: 'key', schema: Refs.nullable() },
    log: { scope: 'key', schema: Log.nullable() },
    view: { scope: 'key', schema: RepoView.nullable() },
    searchHits: { scope: 'key', schema: SearchHits.nullable() },
    searches: { scope: 'key', schema: z.array(RecentSearch) },
    operations: { scope: 'all', schema: z.array(GitOperationView) },
    layout: { scope: 'all', schema: Layout },
  },
  actions: {
    setView: { input: withRepo({ patch: RepoView.partial() }), output: done },
    openRepo: { input: z.object({ path: FullPath.min(1), activate: z.boolean() }), output: z.union([z.object({ repo: RepoId, dirty: z.boolean().optional() }), z.object({ error: text })]) },
    sessionFolder: { input: z.object({ sessionId: text }), output: z.object({ folder: maybe }), read: true },
    closeRepos: { input: z.object({ repos: z.array(RepoId) }), output: done },
    reopenRepo: { input: z.object({}), output: done },
    moveRepo: { input: withRepo({ index: count }), output: done },
    activateRepo: { input: withRepo({}), output: done },
    refresh: { input: withRepo({}), output: done },
    showRepo: { input: z.object({ page: text.min(1), repo: RepoId.nullable() }), output: done },
    logRows: { input: withRepo({ snapshot: text, from: count, count: z.number().int().min(1).max(500) }), output: z.union([z.object({ rows: z.array(LogRow) }), z.object({ stale: z.literal(true) })]), read: true },
    logMore: { input: withRepo({}), output: done },
    logFind: { input: withRepo({ sha: Revision }), output: z.object({ row: count.nullable(), merge: maybe.optional() }), read: true },
    search: { input: withRepo({ kind: SearchKind, text: FreeText, scope: z.enum(['all', 'branch']) }), output: z.object({ job: text }), read: true },
    forgetSearch: { input: withRepo({ kind: SearchKind, text: FreeText }), output: done },
    cancelJob: { input: z.object({ job: text }), output: done },
    commitDetails: { input: withRepo({ sha: Revision }), output: CommitDetails, read: true },
    changedFiles: { input: withRepo({ spec: DiffSpec, from: count, count: z.number().int().min(1) }), output: z.object({ files: z.array(ChangedFile), total: count }), read: true },
    fileDiff: { input: withRepo({ spec: DiffSpec, path: RepoPath, oldPath: RepoPath.optional(), context: count, ignoreWhitespace: z.boolean(), entire: z.boolean() }), output: FileDiff, read: true },
    tree: { input: withRepo({ rev: Revision, path: RepoPath }), output: z.object({ entries: z.array(TreeEntry) }), read: true },
    fileText: { input: withRepo({ rev: Revision, path: RepoPath, force: z.boolean() }), output: FileText, read: true },
    saveFile: { input: withRepo({ rev: Revision, path: RepoPath, to: SaveTarget.nullable() }), output: z.object({ path: maybe, error: maybe }) },
    cancelOperation: { input: z.object({ id: text }), output: done },
    setLayout: { input: Layout.omit({ panes: true }).partial(), output: done },
    setPane: { input: z.object({ key: text, size: z.number().nullable() }), output: done },
  },
} as const;

const diffLayout = z.enum(['unified', 'side-by-side']);
const flag = (value: boolean) => z.boolean().default(value);

export const s1Settings = {
  maxCommits: z.number().int().min(1000).max(1_000_000).default(50_000),
  commitOrder: z.enum(['date', 'topo']).default('date'),
  layout: z.enum(['top-bottom', 'side-by-side']).default('top-bottom'),
  compactBranchLabels: flag(true),
  fileListMode: z.enum(['list', 'tree', 'combined']).default('list'),
  localChangesListMode: z.enum(['list', 'tree', 'combined']).default('tree'),
  branchSort: z.enum(['name', 'date']).default('name'),
  remoteBranchSort: z.enum(['name', 'date']).default('name'),
  tagSort: z.enum(['newest', 'name']).default('newest'),
  showWorktrees: flag(true),
  diffLayout: z.object({ details: diffLayout, localChanges: diffLayout, history: diffLayout, large: diffLayout }).default({ details: 'unified', localChanges: 'unified', history: 'unified', large: 'side-by-side' }),
  diffContext: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12), z.literal(25)]).default(3),
  diffEntireFile: flag(false),
  diffIgnoreWhitespace: flag(false),
  diffShowWhitespace: flag(false),
  diffWordWrap: flag(false),
  diffChangeMarks: flag(false),
  diffFontSize: z.number().int().min(8).max(32).default(13),
  diffTabWidth: z.number().int().min(1).max(16).default(4),
  syntaxColors: flag(true),
  imageDiffHighlightPixels: flag(false),
  statusRefreshSeconds: z.number().int().min(10).max(3600).default(60),
};
