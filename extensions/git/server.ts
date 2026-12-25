import path from 'node:path';
import { defineServer } from '@harness/extension-api';
import { DialogMemory, Layout, shared, type GitServerApi } from './shared.ts';
import { tables } from './server/tables.ts';
import { createRepos, type Repos } from './server/repos.ts';
import { createState, type State } from './server/state.ts';
import { createRefresh, type Refresh } from './server/refresh.ts';
import { createRefs, type RefsPart } from './server/refs.ts';
import { createLog, type LogPart } from './server/log.ts';
import { createCommit, type CommitPart } from './server/commit.ts';
import { createOffers, type OffersPart } from './server/offers.ts';
import { createQueue, type Queue } from './server/ops/queue.ts';
import { createActivity, type ActivityPart } from './server/ops/activity.ts';
import { createChanges, type ChangesPart } from './server/ops/index.ts';
import { createLines, type LinesPart } from './server/ops/lines.ts';
import { createCommitBox, type CommitBoxPart } from './server/ops/commit.ts';
import { createStash, type StashPart } from './server/ops/stash.ts';
import { createRemote, type RemotePart } from './server/ops/remote.ts';
import { createWeb, type WebPart } from './server/ops/web.ts';
import { createAutoFetch, type AutoFetch } from './server/ops/auto-fetch.ts';
import { createBranch, type BranchPart } from './server/ops/branch.ts';
import { createTag, type TagPart } from './server/ops/tag.ts';
import { createRestore, type RestorePart } from './server/ops/restore.ts';
import { createMerge, type MergePart } from './server/ops/merge.ts';
import { createRebase, type RebasePart } from './server/ops/rebase.ts';
import { createPick, type PickPart } from './server/ops/pick.ts';
import { createReset, type ResetPart } from './server/ops/reset.ts';
import { createProgress, type ProgressPart } from './server/ops/progress.ts';
import { createPatch, type PatchPart } from './server/ops/patch.ts';
import { createWorktree, type WorktreePart } from './server/ops/worktree.ts';
import { createInteractive, type InteractivePart } from './server/ops/interactive.ts';
import { createConflict, type ConflictPart } from './server/ops/conflict.ts';
import { createBlame, type BlamePart } from './server/blame.ts';
import { createHistory, type HistoryPart } from './server/history.ts';
import { createLfs, type LfsPart } from './server/ops/lfs.ts';
import { createSubmodule, type SubmodulePart } from './server/ops/submodule.ts';
import { createBisect, type BisectPart } from './server/ops/bisect.ts';
import { createGraphExtras, type GraphExtrasPart } from './server/graph-extras.ts';
import { createFlow, type FlowPart } from './server/ops/flow.ts';
import { createLean, type LeanPart } from './server/ops/lean.ts';
import { createCommands, type CommandsPart } from './server/ops/commands.ts';
import { createTools, type ToolsPart } from './server/ops/tools.ts';
import { createRepoSettings, type RepoSettingsPart } from './server/ops/repo-settings.ts';
import { createWorkspaces, type WorkspacesPart } from './server/workspaces.ts';
import { createScan, type ScanPart } from './server/scan.ts';
import { createGitHub, type GitHubPart } from './server/github.ts';
import { createStats, type StatsPart } from './server/stats.ts';
import { createClaude, type ClaudePart } from './server/claude.ts';

export type GitServer = { api: GitServerApi; repos: Repos; state: State; refresh: Refresh; refs: RefsPart; log: LogPart; commit: CommitPart; offers: OffersPart } & { queue: Queue; activity: ActivityPart; changes: ChangesPart; lines: LinesPart; commitBox: CommitBoxPart; stash: StashPart } & {
    remote: RemotePart;
    web: WebPart;
    autoFetch: AutoFetch;
    branch: BranchPart;
    tag: TagPart;
    restore: RestorePart;
    merge: MergePart;
    rebase: RebasePart;
    pick: PickPart;
    reset: ResetPart;
    progress: ProgressPart;
    patch: PatchPart;
    worktree: WorktreePart;
  } & {
    interactive: InteractivePart;
    conflict: ConflictPart;
    blame: BlamePart;
    history: HistoryPart;
    lfs: LfsPart;
    submodule: SubmodulePart;
    bisect: BisectPart;
    graphExtras: GraphExtrasPart;
    flow: FlowPart;
    lean: LeanPart;
    commands: CommandsPart;
    tools: ToolsPart;
    repoSettings: RepoSettingsPart;
    workspaces: WorkspacesPart;
    scan: ScanPart;
    github: GitHubPart;
    stats: StatsPart;
    claude: ClaudePart;
  };

const noLayout: Layout = { sidebar: null, details: null, side: null, columns: {}, panes: {} };
const noMemory: DialogMemory = { patchFolder: null, cloneFolder: null, branchPrefix: null, choices: {} };

export default defineServer(
  shared,
  async (api) => {
    const git = { api } as GitServer;
    git.repos = createRepos(git);
    git.state = createState(git);
    git.refresh = createRefresh(git);
    git.refs = createRefs(git);
    git.log = createLog(git);
    git.commit = createCommit(git);
    git.offers = createOffers(git);
    api.core.repos.subscribeOperations(() => api.changed('operations'));

    git.queue = createQueue(git);
    git.activity = createActivity(git);
    git.changes = createChanges(git);
    git.lines = createLines(git);
    git.commitBox = createCommitBox(git);
    git.stash = createStash(git);
    api.core.repos.subscribePrompts(() => api.changed('prompts'));

    git.remote = createRemote(git);
    git.web = createWeb(git);
    git.autoFetch = createAutoFetch(git);
    git.branch = createBranch(git);
    git.tag = createTag(git);
    git.restore = createRestore(git);
    git.merge = createMerge(git);
    git.rebase = createRebase(git);
    git.pick = createPick(git);
    git.reset = createReset(git);
    git.progress = createProgress(git);
    git.patch = createPatch(git);
    git.worktree = createWorktree(git);

    git.interactive = createInteractive(git);
    git.conflict = createConflict(git);
    git.blame = createBlame(git);
    git.history = createHistory(git);
    git.lfs = createLfs(git);
    git.submodule = createSubmodule(git);
    git.bisect = createBisect(git);
    git.graphExtras = createGraphExtras(git);
    git.flow = createFlow(git);
    git.lean = createLean(git);
    git.commands = createCommands(git);
    git.tools = createTools(git);
    git.repoSettings = createRepoSettings(git);
    git.workspaces = createWorkspaces(git);
    git.scan = createScan(git);
    git.github = createGitHub(git);
    git.stats = createStats(git);
    git.claude = createClaude(git);

    const readMemory = async (): Promise<DialogMemory> => {
      const [row] = await api.store.all<{ value: string | null }>('SELECT value FROM ext_git_state WHERE name = ?', ['dialogs']);
      const parsed = DialogMemory.safeParse(JSON.parse(row?.value ?? 'null'));
      return parsed.success ? parsed.data : noMemory;
    };

    const readLayout = async (): Promise<Layout> => {
      const [row] = await api.store.all<{ value: string | null }>('SELECT value FROM ext_git_state WHERE name = ?', ['layout']);
      const parsed = Layout.safeParse(JSON.parse(row?.value ?? 'null'));
      return parsed.success ? parsed.data : noLayout;
    };

    const writeLayout = async (next: Layout): Promise<void> => {
      await api.store.run('INSERT INTO ext_git_state (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value', ['layout', JSON.stringify(next)]);
      api.changed('layout');
    };

    return {
      data: {
        ...git.repos.data,
        ...git.state.data,
        ...git.refresh.data,
        ...git.refs.data,
        ...git.log.data,
        ...git.commit.data,
        ...git.offers.data,
        operations: () => api.core.repos.operations().slice(0, 50),
        layout: readLayout,

        ...git.changes.data,
        ...git.commitBox.data,
        prompts: () => [...api.core.repos.prompts()],

        dialogMemory: readMemory,

        ...git.blame.data,
        ...git.history.data,
        ...git.lfs.data,
        ...git.bisect.data,
        ...git.graphExtras.data,
        ...git.flow.data,
        ...git.commands.data,
        ...git.repoSettings.data,
        ...git.workspaces.data,
        ...git.scan.data,
        ...git.github.data,
        ...git.claude.data,
      },
      actions: {
        ...git.repos.actions,
        ...git.state.actions,
        ...git.refresh.actions,
        ...git.refs.actions,
        ...git.log.actions,
        ...git.commit.actions,
        ...git.offers.actions,
        cancelOperation: async ({ id }) => {
          await api.core.repos.cancel(id);
          return null;
        },
        setLayout: async (patch) => {
          await writeLayout({ ...(await readLayout()), ...patch });
          return null;
        },
        setPane: async ({ key, size }) => {
          const current = await readLayout();
          const panes = { ...current.panes };
          if (size === null) delete panes[key];
          else panes[key] = size;
          await writeLayout({ ...current, panes });
          return null;
        },

        ...git.activity.actions,
        ...git.changes.actions,
        ...git.lines.actions,
        ...git.commitBox.actions,
        ...git.stash.actions,
        answerPrompt: async (input) => {
          await api.core.repos.answer(input.id, 'cancel' in input ? { cancel: true } : { text: input.text });
          return null;
        },
        sessionsHere: ({ repo }) => ({
          names: api.core.sessions
            .list()
            .filter((session) => {
              const now = api.core.states.state(session.sessionId);
              return session.folder !== null && path.resolve(session.folder).toLowerCase() === repo && (now.state !== 'idle' || now.tasks);
            })
            .map((session) => session.name ?? session.sessionId.slice(0, 8)),
        }),

        ...git.remote.actions,
        ...git.web.actions,
        ...git.branch.actions,
        ...git.tag.actions,
        ...git.restore.actions,
        ...git.merge.actions,
        ...git.rebase.actions,
        ...git.pick.actions,
        ...git.reset.actions,
        ...git.progress.actions,
        ...git.patch.actions,
        ...git.worktree.actions,
        setDialogMemory: async (patch) => {
          const now = await readMemory();
          const next = { ...now, ...patch, choices: { ...now.choices, ...patch.choices } };
          await api.store.run('INSERT INTO ext_git_state (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value', ['dialogs', JSON.stringify(next)]);
          api.changed('dialogMemory');
          return null;
        },

        ...git.interactive.actions,
        ...git.conflict.actions,
        ...git.blame.actions,
        ...git.history.actions,
        ...git.lfs.actions,
        ...git.submodule.actions,
        ...git.bisect.actions,
        ...git.graphExtras.actions,
        ...git.flow.actions,
        ...git.lean.actions,
        ...git.commands.actions,
        ...git.tools.actions,
        ...git.repoSettings.actions,
        ...git.workspaces.actions,
        ...git.scan.actions,
        ...git.github.actions,
        ...git.stats.actions,
        ...git.claude.actions,
      },
    };
  },
  { tables },
);
