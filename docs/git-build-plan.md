# Git build plan

This plan cuts the Git page into work packages. The behavior is in [Git page](spec/v1/git.md), and the architecture is in [ADR 0012](adr/0012-git-page.md). A package is the work of one agent session of about 150K tokens. The page is built in 4 slices, and each slice is merged and applied when it passes.

## Rules for every package

- Read `.claude/worktrees/BRIEF.md`, [Git page](spec/v1/git.md), and [ADR 0012](adr/0012-git-page.md) first. For work in `extensions/git/`, read `.claude/skills/add-extension/SKILL.md`.
- **First package of a slice:** the package with the number 0 (G1.0, G2.0, G3.0, G4.0) goes first, alone. It adds the contracts and one stub file for each other package of the slice. When it is merged, the other packages of the slice start from that commit and run in parallel.
- **Own files only:** a package changes only the files in its "Owns" row. A stub file belongs to the package that the plan names, not to the package that made the stub. When a package needs a change in a file that it does not own, it stops and reports the change that it needs. The files `extensions/git/shared.ts`, `server.ts`, `ui.tsx`, and `schemas/*.ts` change only in a first package.
- **No git process of your own:** the server half of the Extension calls git only through `api.core.repos`. A test may start `git` to make a fixture Repo.
- **Fixture Repos:** `test/helpers/git-repo.ts` (from G1.0) makes a Repo in a temp folder. No test and no screenshot run reads or writes a real Repo of the user.
- **Network:** a test uses only a remote that is a folder on this PC, or a test server on 127.0.0.1. A test sets `GCM_INTERACTIVE=never`, so no sign-in window opens.
- **Commands and keys:** each command and key of a slice is declared by its first package, in the list `s<n>Commands` of `extensions/git/ui/commands.ts`. A package gives the code of a command with `registerCommand(name, { run, when })` of the same file. It gives an unregister function, so a component registers in an effect and a ways-in file registers at start. `when` says whether the key applies now. With no code, or when no `when` gives true, the key goes on to the next row or to the field, so Enter, Space, Backspace, and Ctrl+C still work in a field. A key belongs to one row only. A second meaning of a key (Ctrl+O, Ctrl+C, Enter) is a second code for the same command with its own `when`. The newest code whose `when` gives true runs.
- **Page state and regions:** `extensions/git/ui/Page.tsx` owns the page state (`PageState` of `schemas/s1.ts`: `repo`, `name`, `view`, `commit`, `commits`) and the frames of the regions. Each region component gets `RegionProps`: `api`, `page`, and `setPage(patch)`. A function for other UI files takes the `RegionProps` first, such as `showCommit(region, sha)` and `selectRef(region, name)`.
- **Server parts:** each server file of the Extension exports `create<Part>(git)` and gives `{ data, actions }` of the type `GitPart` of `shared.ts`, with its own names only. `git` is the `GitServer` of `server.ts`: `git.api` and each other part, such as `git.refresh.versionsOf(repo)`. A part reads another part only when it calls it, not at create time.
- **Shared parts of the core:** the page uses the shared form controls of `UiApi` everywhere: `api.Select`, `api.Checkbox`, `api.Radio`, `api.Switch`, `api.Range`, `api.DateField`, and the `field` class for a text field. The style check fails on a native select, radio, checkbox, range, or date input. One spinner (`api.Spinner`), one wait (`api.Wait`), one busy button (`api.BusyButton`), one dialog frame (`api.Dialog`), and one sortable header (`api.SortHeader`, `api.useListSort`, `sortRows`) are in the core. The page makes no other one. The look of the app is in the style tables of [Window](spec/v1/window.md#style).
- **Waits and confirms:** each wait uses `api.Wait` with a text of the [Waits](spec/v1/git.md#waits) table, and a button that starts work is `api.BusyButton`. Each destructive action uses the confirm dialog of G2.0 (`extensions/git/ui/confirm.tsx`) with the text of the [Destructive actions](spec/v1/git.md#destructive-actions) table.
- **Accept:** `npm run check` passes, the smoke specs of the package pass, and the screenshots are in `.claude/worktrees/shots/<package>/`. The "Accept" row of the package adds what the overseer checks by hand.
- **Spec:** when the build shows that a rule of the spec cannot hold, the package changes that sentence of `docs/spec/v1/git.md` in its branch and names the change in its report.

## Contracts

The types below are the shared contracts. G1.0 writes them into the code. A later first package adds the types of its slice. A field list is the record: a package does not add or rename a field by itself.

### Core service `repos`

It is in `extension-api/src/index.ts` as `CoreServices.repos`, and `server/src/git/repos-service.ts` makes it.

| Name | Fields |
|---|---|
| `GitRead` | `folder`, `args: string[]`, `kind: 'meta' \| 'status' \| 'refs' \| 'log' \| 'diff' \| 'blob' \| 'history' \| 'search'`, `key?: string` (reads with the same folder and key share one run), `input?: string`, `cutAt?: number`, `wait?: 'user' \| 'background'` |
| `GitReadResult` | `{ ok: true, stdout, cut: boolean }` or `{ ok: false, reason: 'failed' \| 'timeout' \| 'canceled' \| 'busy' \| 'no-git' \| 'not-a-repo', code: number \| null, stderr }` |
| `repos.read(read)` | Gives a `GitReadResult`. It never throws. |
| `repos.stream(read, onText)` | Gives `{ done: Promise<GitReadResult>, cancel() }`. The text comes in parts, and `stdout` of the result is empty. |
| `RepoChange` | `tree`, `index`, `head`, `refs`, `state`, `forced` (all boolean) |
| `repos.watch(folder, refresh)` | `refresh(change: RepoChange): Promise<{ changed: boolean }>`. Gives `{ stop(), now(): Promise<void>, show(visible: boolean) }`. The core calls `refresh` by the pace rules of ADR 0012. |
| `GitOperationStart` | `folder`, `kind: string`, `title: string`, `steps: Array<{ args: string[], input?: string }>` (the steps run in order and stop at the first failure; `{input}` in `args` is the path of a temp file with `input`), `network: boolean`, `automatic?: boolean`, `expect?: { head?: string \| null, branch?: string \| null }`, `plan?: { todo?: string, messages?: string[] }` |
| `GitOperationView` | `id`, `folder`, `kind`, `title`, `command`, `state: 'waiting' \| 'running' \| 'done' \| 'failed' \| 'canceled' \| 'unknown'`, `waitsFor: string \| null`, `failure: null \| 'locked' \| 'conflict' \| 'auth' \| 'rejected' \| 'moved' \| 'timeout' \| 'other'`, `startedAt`, `endedAt: number \| null`, `code: number \| null`, `progress: { phase: string, percent: number \| null } \| null`, `output: string` (the last 200 KB), `automatic: boolean`, `survives: boolean` |
| `repos.run(start)` | Gives the `GitOperationView` of the end. It never throws for a git failure. |
| `repos.cancel(id)`, `repos.operations()`, `repos.subscribeOperations(listener)` | The operations of the last 30 days, the running ones first |
| `GitPrompt` | `id`, `operation`, `kind: 'askpass' \| 'editor'`, `text`, `secret: boolean` |
| `repos.prompts()`, `repos.subscribePrompts(listener)`, `repos.answer(id, { text } \| { cancel: true })` | The open prompts of git |
| `repos.blobUrl(blob)` | `blob` is `{ folder, rev, path }`, `{ folder, lfs: string }` (an object ID), or `{ folder, file: string }` (a file of the working tree). Gives the link of `GET /git-blob`: `/git-blob?folder=...` with `rev` and `path`, `lfs`, or `file`. |

The thin form of G1.0 (`server/src/git/repos-service.ts`): `read` runs `gitResult` of `server/src/worktrees.ts` with the read config of ADR 0012 and the time limit of the kind, and the reads with one folder and one `key` share one run. `stream` gives the whole output as one part. `watch` uses `watchGit` and calls `refresh` with all flags on, one call at a time. `run` gives a failed view ("Git operations come with slice 2"), and the lists are empty. The stubs `runner.ts`, `repo-watch.ts`, and `pace.ts` are empty files for G1.1.

### Contract additions

| Addition | Where | Package |
|---|---|---|
| Named data for one key: `scope: 'key'`, `api.useData(name, key)`, `api.changed(name, key)` | `extension-api`, `server/src/extensions.ts` | G1.0 |
| `api.openPage(id, { state?, newTab? })`. It goes through the one rule of `server/src/tabs.ts` for the active Tab, so a [Locked Tab](spec/v1/window.md#locked-tab) opens the page in a new Tab. | `extension-api`, `ui/src/extensions.tsx`, `ui/src/App.tsx` | G1.0 |
| `PageSpec.keyContext` takes each context but "Whole window"; the new context "Git page" | `extension-api`, `protocol/src/keys.ts` | G1.0 |
| `CommandSpec.when?(): boolean`: the key dispatcher skips a row whose `when` gives false | `extension-api`, `ui/src/keys.tsx` | G1.0 |
| `ServerApi.settings.get(name)` and `.subscribe(listener)`: the settings of the Extension in its server half | `extension-api`, `server/src/extensions.ts` | G1.0 |
| `api.openMenu({ groups, at, label })` (`MenuSpec`) with `MenuEntry`: `id`, `label`, `off?: string`, `checked?: boolean`, `hint?: string` (an action of the key map), `items?: MenuEntry[]`, `run?()`. Empty groups drop. A `run` that gives a promise shows the spinner on its item, and a rejected promise shows its error under the item. | `extension-api`, `ui/src/SessionMenu.tsx` (`entryItem`), `ui/src/extensions.tsx` (`ExtensionMenu`) | G1.0 |
| `api.openPathMenu(path, { extra?: MenuEntry[][] })`: the groups of `extra` come after the items of the Path menu | `extension-api`, `ui/src/App.tsx` | G1.0 |
| `api.Dialog`: `title`, `onClose()`, `footer?`, `wide?`, `children`. It is modal, it keeps Tab inside, and Esc closes it. The Project settings dialog uses it, so the app has one dialog frame. | `extension-api`, `ui/src/Dialog.tsx` (new), `ui/src/ProjectSettings.tsx` | G1.0 |
| `api.Wait` (`text`, `delay`, `className`; it shows after 0.3 s) and `api.BusyButton`, with the one spinner `api.Spinner` | On the base (`ui/src/Wait.tsx`, `ui/src/Spinner.tsx`) | Not a Git package |
| `api.ResizeEdge` (the core part) with `ResizeEdgeProps` and `ResizeLimits` | `extension-api`, `ui/src/extensions.tsx` | G1.0 |
| `api.DiffView` with `DiffViewProps` (below) | `extension-api`, `ui/src/diff/DiffView.tsx` | G1.0 (the type and a plain stub), G1.5 (the view) |
| `api.SortHeader`, `api.useListSort`, `sortRows`. The Git page uses them for its tables (the Activity log, the lock list, the Repository manager). | On the base | Not a Git package |
| The shared form controls `api.Select`, `api.Checkbox`, `api.Radio`, `api.Switch`, `api.Range`, `api.DateField` | On the base (`ui/src/controls.tsx`) | Not a Git package |
| `parseGitDiff(output, top)` moves to `protocol/src/diffs.ts`, and `extension-api` exports it. It joins each path to `top` with the separator of `top`. With `top` empty, the paths stay relative to the Repo. | `protocol`, `server/src/diffs/git-diff.ts` | G1.0 |
| `api.openTerminalTab(folder, { newTab? })`: a [Terminal Tab](spec/v1/window.md#terminal-tab) with the Default shell in that folder, by the one rule of `server/src/tabs.ts` for the active Tab (the `terminal-open` message) | `extension-api`, `protocol/src/index.ts`, `ui/src/App.tsx`, `server/src/app.ts` | G1.0 |
| The lane colors `--lane-1` to `--lane-8` and their theme classes (`bg-lane-1`, `text-lane-1`, ...) | `ui/src/index.css` | G1.0 |
| `CoreServices.recycleBin.move(paths)`: gives `{ moved: string[], refused: Array<{ path, reason }> }` | `extension-api`, `server/src/services.ts` | G2.0 |
| `CoreServices.repoLocks`: `check(folder)` gives `{ path, age, gitRuns } \| null` for the `index.lock` of the worktree, and `remove(folder)` gives `{ error }`. It is not in `repos`, so `repos-service.ts` of G1.1 needs no change. | `extension-api`, `server/src/services.ts`, `server/src/git/operations.ts` | G2.0 (type and thin form), G2.1 |
| `env?: Record<string, string>` on `spawn-command`, next to its `keep` field, and `commandEnv: true` in the status answer of the Session host, next to `keptCommands` | `protocol/src/pipe.ts`, `host/src/host.ts` | G2.1 |
| `CoreServices.programs.start({ command, args, cwd, wait? })`: a program for you, through the Session host. It gives `{ error }` at the start, or `{ code }` at the end with `wait`. `CoreServices.programs.read({ program: 'gh', args, folder })`: a read of an allowed program in the read lane of the runner, with a `GitReadResult`. | `extension-api`, `server/src/services.ts`, `server/src/git/runner.ts` | G4.0 |
| `CoreServices.claude.ask({ folder, prompt, input })`: a short Claude run with no Session. Gives `{ text }` or `{ error }`, with `cancel()`. | `extension-api`, `server/src/services.ts` | G4.8 |

What the page needs and the contract does not get:

| Need | How the page gets it | Package |
|---|---|---|
| A toolbar and inner tabs | They are parts of the page of the `git` Extension (`ui/Toolbar.tsx`, `ui/RepoTabs.tsx`). No other Extension needs them, so the contract gets no kind for them ([ADR 0006](adr/0006-core-extensions-and-builds.md)). | G1.0, G1.2 |
| A worker thread | The build already ships a worker that an Extension starts with `new URL('./<name>.ts', import.meta.url)`, as `export-import` does. | G1.4 |
| A long command with progress and Cancel | `repos.run` with the `operations` data and `cancelOperation`. A long read is a job: an action gives a job ID, and its parts come as data for that key. | G2.1, G1.4 |
| A context menu and a dialog | `api.openMenu` and `api.Dialog` of the table above | G1.0 |

`DiffViewProps`: `file` (`DiffFile`: `path`, `oldPath?`, `hunks: DiffHunk[]`, `binary: boolean`, `language?`), `layout: 'unified' | 'side-by-side'`, `wrap?`, `showWhitespace?`, `changeMarks?`, `syntax?`, `fontSize?`, `query?`, `selection?: { lines: ReadonlySet<number>, onChange(lines) }` (the numbers are indexes of the flat line list), `hunkActions?: Array<{ id, label(hasSelection: boolean): string, off?: string, run(hunk: number, lines: number[] | null) }>`, `lineSlot?(line, index): ReactNode` (the Diff comments of `diff-review` render there), `gutter?(line, index): ReactNode`, and `onLineMenu?(line, at)`. A `DiffLine` is `{ kind: ' ' | '+' | '-', text, old: number | null, now: number | null, hunk }`: `text` has no mark, and `old` and `now` are the line numbers of the two sides. `flatLines(file)` of `ui/src/diff/DiffView.tsx` gives the flat line list: the lines of all hunks in order.

### Data and actions of the `git` Extension

`RepoId` is the top folder of the worktree, resolved and in lower case. Each action takes `repo: RepoId` unless the table says "none". An action that starts a Git operation gives `{ operation: GitOperationView }`.

**Slice 1** (`extensions/git/schemas/s1.ts`, G1.0)

| Name | Kind | Fields | Reader or handler |
|---|---|---|---|
| `tabs` | data, all | `tabs: RepoTab[]`, `closed: Array<{ id, path, name }>`, `active: RepoId \| null`. `RepoTab`: `id`, `path`, `name`, `branch: string \| null`, `commit: string \| null` (the short ID of a detached HEAD), `dirty`, `state: InProgressKind \| null`, `color: string \| null`, `missing`, `signIn: boolean` | G1.2 |
| `offers` | data, all | `ready: boolean`, `rows: Array<{ path, name, branch: string \| null, source: 'project' \| 'worktree' \| 'fork-app', parent: string \| null }>` | G1.7 |
| `repo` | data, key | `id`, `path`, `name`, `gitDir`, `commonDir`, `main`, `bare`, `head: { branch: string \| null, sha: string \| null, detached, unborn }`, `upstream: { ref, ahead, behind, gone } \| null`, `state: { kind: InProgressKind, step: number \| null, total: number \| null, onto: string \| null, commit: string \| null } \| null`, `counts: { staged, unstaged, untracked, conflicted }`, `versions: { status, refs }`, `readAt: number`, `slow: boolean`, `lfs: boolean`, `error: string \| null`. `InProgressKind`: `merge`, `rebase`, `cherry-pick`, `revert`, `bisect`, `am`. | G1.2 |
| `status` | data, key | `version`, `staged: ChangedFile[]`, `unstaged: ChangedFile[]`, `conflicted: ChangedFile[]`, `more: { staged, unstaged }` (the counts over 5,000). `ChangedFile`: `path`, `oldPath: string \| null`, `status: 'A' \| 'M' \| 'D' \| 'R' \| 'C' \| 'T' \| 'U' \| '?' \| '!'`, `submodule`, `mode: [string, string] \| null` | G1.2 |
| `refs` | data, key | `version`, `branches: Array<{ name, sha, upstream: string \| null, ahead, behind, gone, head, worktree: string \| null, time }>`, `remotes: Array<{ name, url, branches: Array<{ name, sha, time }> }>`, `tags: Array<{ name, sha, annotated, time, subject: string \| null }>`, `stashes: Array<{ index, sha, base, message, time }>`, `submodules: Array<{ path, sha: string \| null, state: 'ok' \| 'changed' \| 'off' \| 'conflict' }>`, `worktrees: Array<{ path, branch: string \| null, sha: string \| null, main, missing }>` | G1.3 |
| `log` | data, key | `snapshot: string`, `count`, `done`, `headRow: number \| null`, `more: boolean`, `error: string \| null` | G1.4 |
| `view` | data, key | `RepoView`: `view: 'changes' \| 'commits'`, `commit: string \| null`, `detailsTab: 'commit' \| 'changes' \| 'tree'`, `sidebar: { open: string[], filter: string }`, `pinned: string[]`, `hidden: string[]`, `solo: string[]`, `log: { order: 'date' \| 'topo', activeBranch, remotes, tags, stashes, reflog: boolean, collapsed: string[] }` | G1.2 |
| `setView` | action | `patch: Partial<RepoView>`. Gives `null`. | G1.2 |
| `openRepo` | action, none | `path`, `activate: boolean`. Gives `{ repo: RepoId }` or `{ error }`. | G1.2 |
| `closeRepos`, `reopenRepo`, `moveRepo`, `activateRepo` | action, none | `repos: RepoId[]`; none; `repo`, `index`; `repo` | G1.2 |
| `refresh` | action | Gives `null` when the read ended | G1.2 |
| `logRows` | action | `snapshot`, `from`, `count` (at most 500). Gives `{ rows: LogRow[] }` or `{ stale: true }`. `LogRow`: `sha`, `parents: string[]`, `author`, `email`, `time`, `subject`, `body: boolean`, `refs: Array<{ kind: 'head' \| 'branch' \| 'remote' \| 'tag' \| 'stash', name, current }>`, `ahead: boolean`, `behind: boolean`, `kind: 'commit' \| 'stash' \| 'lost'`, `node: number`, `color: number`, `edges: number[]` (groups of 4: from column, to column, color, and kind: 0 through the row, 1 into the node, 2 out of the node), `folded: number` | G1.4 |
| `logFind` | action | `sha`. Gives `{ row: number \| null }`. | G1.4 |
| `search` | action | `kind: 'message' \| 'author' \| 'sha' \| 'path' \| 'diff'`, `text`, `scope: 'all' \| 'branch'`. Gives `{ job: string }`. | G1.4 (the first three kinds), G4.5 |
| `searchHits` | data, key (the job) | `rows: number[]`, `shas: string[]`, `done`, `seconds`, `error: string \| null` | G1.4 |
| `cancelJob` | action, none | `job` | G1.4 |
| `commitDetails` | action | `sha`. Gives `sha`, `parents: Array<{ sha, subject }>`, `author: { name, email, time, zone }`, `committer` (the same fields, or `null` when equal), `subject`, `body`, `refs`, `files: ChangedFile[]`, `moreFiles: number`, `web: string \| null` | G1.6 |
| `changedFiles` | action | `spec: DiffSpec`, `from`, `count`. Gives `{ files: ChangedFile[], total }`. `DiffSpec`: `{ kind: 'commit', sha }`, `{ kind: 'range', from, to }`, `{ kind: 'stash', sha }`, `{ kind: 'worktree' }`, `{ kind: 'index' }`, or `{ kind: 'commit-to-worktree', sha }` | G1.6 |
| `fileDiff` | action | `spec`, `path`, `oldPath?`, `context`, `ignoreWhitespace`, `entire`. Gives `kind: 'text' \| 'image' \| 'binary' \| 'lfs' \| 'submodule'`, `hunks: DiffHunk[]`, `added`, `removed`, `cut: boolean`, `old: BlobRef \| null`, `new: BlobRef \| null`, `mode: [string, string] \| null`, `language: string \| null`, `stamp: string` (the IDs of both sides, for a stage of lines). `BlobRef`: `url`, `size`, `lfs: { oid, size, here: boolean } \| null` | G1.6 |
| `tree` | action | `rev`, `path`. Gives `{ entries: Array<{ name, path, type: 'tree' \| 'blob' \| 'commit', size: number \| null, lfs: boolean }> }`. | G1.6 |
| `fileText` | action | `rev`, `path`, `force: boolean`. Gives `text: string \| null`, `size`, `binary`, `large`, `blob: BlobRef`, `language`. | G1.6 |
| `saveFile` | action | `rev`, `path`, `to: string \| null` (with `null`: a temp copy, for "Open this version"). Gives `{ path: string \| null, error: string \| null }`. | G1.6 |
| `operations` | data, all | `GitOperationView[]`: the running ones and the last 50 | G1.0 (a reader over `repos.operations()`), G2.1 (the panel) |
| `cancelOperation` | action, none | `id` | G1.0 |
| `layout` | data, all | `sidebar`, `details`, `side` (the sizes of the edges in px, `null` for the default), `columns: Record<string, number>` (the column widths). One row `layout` in `ext_git_state`. | G1.0 |
| `setLayout` | action, none | A part of `layout`. Gives `null`. | G1.0 |
| `PageState` | the page state of a Tab | `repo: RepoId \| null`, `name: string \| null` (the second line of the Tab label), `view: 'changes' \| 'commits' \| 'open'`, `commit: string \| null` (the commit that has the focus; `null` is the HEAD commit), `commits: string[]` (all selected commits, the oldest first, when more than one is selected; else empty). Two `commits` are a pair to compare: the Details pane shows the diff from the first to the second. More than two show their count. The Git sidebar sets a pair for Ctrl+click on a second ref. A bad field reads as its default. | G1.0, the join of slice 1 |

The stubs of G1.0 give empty data (`null` for data of one key) and an error "... is not built yet." for an action that has no empty answer.

**Slice 2** (`schemas/s2.ts`, G2.0)

| Name | Kind | Fields | Handler |
|---|---|---|---|
| `stage`, `unstage` | action | `paths: string[]` or `all: true` | G2.2 |
| `discard` | action | `paths: string[]` or `all: true`, and `staged` (default off: the file gets the content of the index; on: the staged changes go too, and the file gets the content of HEAD). Gives `operation: GitOperationView \| null` (`null` when only untracked files went to the Recycle Bin) and `refused: Array<{ path, reason }>`. | G2.2 |
| `discardPlan` | action | The same input. Gives `files: Array<{ path, added, removed, untracked }>`, for the confirm. | G2.2 |
| `ignore` | action | `pattern`, `file: 'gitignore' \| 'exclude'`, `untrack: string[]`. Gives `operation: GitOperationView \| null` (`null` with no file to untrack). | G2.2 |
| `untrack` | action | `paths` | G2.2 |
| `changesView` | data, key | `hideUntracked`, `showIgnored`, `ignored: ChangedFile[]` (read only while `showIgnored` is on), `large: string[]` (the new files over 10 MB that Git LFS does not track). One row `changes:<repo>` in `ext_git_state`. | G2.2 |
| `setChangesView` | action | `hideUntracked?`, `showIgnored?`. Gives `null`. | G2.2 |
| `applyLines` | action | `path`, `from: 'worktree' \| 'index'`, `to: 'index' \| 'worktree'`, `reverse: boolean`, `stamp`, `lines: Array<{ old: number \| null, now: number \| null, text: string }>`. It covers stage, unstage, and discard of a hunk or of lines. Gives `operation`, or `{ stale: true }` when the lines are not there. | G2.3 |
| `commitBox` | data, key | `subject`, `description`, `amend`, `template: string \| null`, `last: { sha, subject, description, pushed } \| null`, `authors: string[]`, `recent: Array<{ subject, description }>` | G2.4 |
| `setDraft` | action | `subject`, `description`, `amend` | G2.4 |
| `commit` | action | `subject`, `description`, `amend`, `noVerify`, `fixup: string \| null`, `expect: { head }` | G2.4 |
| `stashSave` | action | `message`, `untracked`, `keepIndex`, `paths: string[] \| null`, `snapshot: boolean` | G2.5 |
| `stashApply`, `stashDrop`, `stashRename` | action | `sha` and `drop: boolean`; `shas: string[]`; `sha` and `message` | G2.5 |
| `prompts`, `answerPrompt` | data, all; action, none | `GitPrompt[]`; `id`, `text` or `cancel` | G2.0 (over `repos.prompts()`), G3.1 (the dialog) |
| `removeLock` | action | Gives `{ error: string \| null }` | G2.1 |
| `lockPlan` | action | Gives `{ lock: { path, age (ms), gitRuns } \| null }`, for the confirm and for the choice to offer "Remove the lock" | G2.1 |
| `sessionsHere` | action | Gives `{ names: string[] }`: the Sessions that run with this worktree as their folder, for the note of the Discard dialog | G2.0 |

**Slice 3** (`schemas/s3.ts`, G3.0). Each action that starts a Git operation gives `{ operation }`, with the fields of its dialog in [Git page](spec/v1/git.md#branches-tags-and-remotes). An action that moves HEAD or rewrites a branch takes `expect` (`{ head?, branch? }`). `s3Titles` names each operation: the server sets it as the `title`, and a button shows it as its busy text ("Push..."). A name of a remote branch is `<remote>/<branch>`.

| Package | Actions |
|---|---|
| G3.0 | `dialogMemory` (data, all: `patchFolder`, `cloneFolder`, `branchPrefix`, `choices: Record<string, boolean \| string>`, the last choices of a dialog that no setting holds, such as Prune; one row `dialogs` in `ext_git_state`), `setDialogMemory` (none: a part of it; `choices` merges by key) |
| G3.2 | `fetch` (`remote: string \| null`, `all`, `prune`, `tags`, `automatic`), `pull` (`remote`, `branch`, `rebase`, `stash`, `into: string \| null`), `push` (`branches: Array<{ local, remote, name }>`, `tags`, `force`, `track`, `refspec: string \| null`, `upTo: string \| null`), `pushPlan` (`branches`; gives `rows: Array<{ local, remote, name, exists, ahead, behind, removes: Array<{ sha, subject }> }>` for the force push confirm, and `submodules`: the submodules with commits that are not pushed), `pushTags` (`names`, `remote`, `delete`), `clone` (none: `url`, `folder`; gives `operation` and `repo: RepoId \| null`), `init` (none: `folder`; the same answer), `remoteSave` (`name`, `url`, `was: string \| null`: add, edit the URL, and rename), `remoteRemove` (`name`), `remoteTest` (none: `url`, `repo: RepoId \| null`; gives `{ ok, error }`), `webLinks` (`remote: string \| null`; gives `host`, and the links `home`, `commit`, `branch`, and `pullRequest` with `{sha}`, `{branch}`, and `{base}` in them), `trustFolder` (none: `path`; gives `{ error }`) |
| G3.3 | `checkout` (`ref`, `changes: 'keep' \| 'stash' \| 'discard'`, `track: string \| null`, `detach`, `sync: 'none' \| 'fast-forward' \| 'merge' \| 'rebase' \| 'reset'` for "Checkout and fast-forward" and a local branch that is behind its remote one, `submodules`, `expect?`), `branchCreate` (`name`, `from`, `checkout`, `changes`), `branchFromStash` (`name`, `sha`), `refNameCheck` (`name`, `kind: 'branch' \| 'tag'`; gives `{ error }` while you type), `branchRename` (`from`, `to`, `remote: boolean`), `branchDelete` (`names`, `remotes: boolean`, `force`), `branchDeletePlan` (`names`; gives `rows: Array<{ name, merged, only: number, upstream }>`), `branchTrack` (`name`, `upstream: string \| null`), `fastForward` (`names`), `staleBranches` (gives `names`), `tagCreate` (`name`, `at`, `message: string \| null`, `push`, `remote: string \| null`), `tagDelete` (`names`, `remote: string \| null`), `tagDetails` (`name`; gives `name`, `sha`, `tagger`, `time`, `message`) |
| G3.4 | `merge` (`ref`, `type: 'default' \| 'no-ff' \| 'squash' \| 'ff-only'`, `noCommit`, `unrelated`, `expect`), `rebase` (`onto`, `branch: string \| null`, `autostash`, `updateRefs`, `expect`), `cherryPick` (`shas`, `origin`, `noCommit`, `parent: number \| null`, `expect`), `revert` (`sha`, `noCommit`, `parent`, `expect`), `reset` (`to`, `mode: 'soft' \| 'mixed' \| 'hard'`, `expect`), `resetPlan` (`to`; gives `files: number`, `commits: Array<{ sha, subject }>` (the first 10), `more`, `pushed`, `remote`), `undoCommit` (`expect`), `forecast` (`kind: 'merge' \| 'rebase' \| 'cherry-pick' \| 'revert'`, `refs`; gives `conflicts: string[] \| null` (`null`: no forecast), `upToDate`, `fastForward`), `progress` (`step: 'continue' \| 'skip' \| 'abort'`, for each state but bisect), `stateNames` (gives `ours`, `theirs`, `commit: { sha, subject } \| null`, `done`: the names for the banner, the Conflicts list, and the abort confirm), `resolveWith` (`paths`, `side: 'ours' \| 'theirs'`), `markResolved` (`paths`) |
| G3.5 | `patchSave` (`spec: DiffSpec` with `paths: string[] \| null`, or `shas`; and `to`; gives `{ error }`), `patchText` (the same source; gives `{ text }`, for Copy as patch), `patchCheck` (`text` or `file`; gives `files: Array<{ path, added, removed }>`, `applies`, `commits: number`, `error`), `patchApply` (`text` or `file`, `mode: 'worktree' \| 'index' \| 'am'`), `fileReset` (`paths`, `rev`), `worktreeAdd` (`folder`, `branch`, `create: boolean`, `from: string \| null`), `worktreeRemove` (`path`, `force`), `worktreePlan` (`path`; gives `changed: number`), `worktreePrune` (the worktrees whose folder is gone) |

**Slice 4** (`schemas/s4.ts`, G4.0). A long read gives `{ job }`, and its rows come as data for the key of the job; `cancelJob` of S1 stops it. `s4Titles` names the operations of the slice.

| Package | Data and actions |
|---|---|
| G4.1 | `rebasePlan` (`from: string \| null` (`null`: from the first commit), `branch: string \| null`; gives `rows: Array<{ sha, subject, body, author, time, pushed }>` and `onto`), `rebaseRun` (`onto: string \| null`, `branch`, `rows: Array<{ sha, action: 'pick' \| 'reword' \| 'edit' \| 'squash' \| 'fixup' \| 'drop', message: string \| null }>`, `backup`, `updateRefs`, `autosquash`, `expect`). The quick actions and the drag in the commit list build a `rebaseRun` plan. |
| G4.2 | `conflict` (`path`; gives `kind: 'text' \| 'image' \| 'binary' \| 'lfs' \| 'submodule'`, `base`, `ours`, `theirs` as `{ text, blob: BlobRef \| null, sha }` (the `sha` of a submodule), `result`, `names: { ours, theirs }`, `crlf`), `conflictSave` (`path`, `text`), `conflictPick` (`path`, `side: 'ours' \| 'theirs'`), `conflictReset` (`path`), `mergeToolRun` (`path`, `tool`; gives `code`, `resolved`, `error`) |
| G4.3 | `blame` (`rev`, `path`; gives `{ job }`), `blameLines` (data, key: `path`, `rev`, `lines: Array<{ sha, author, time, subject, from, count, previous: { sha, path } \| null }>` (one band for each run of lines of one commit; `previous` is for "Blame the commit before"), `text: string[]`, `done`, `error`), `history` (`path` (a file or a folder), `from: string \| null`, `lines: [number, number] \| null`; gives `{ job }`), `historyRows` (data, key: `rows: Array<{ sha, subject, author, time, path }>`, `done`, `error`) |
| G4.4 | `lfsState` (data, key: `installed` (git-lfs is on this PC), `on`, `tracked: string[]`), `lfsFiles` (gives `toPush`, `missing`: `Array<{ path, oid, size }>`), `lfsLocks` (gives `locks: Array<{ id, path, owner, time }>`, `error`), `lfsPlan` (`step: 'prune' \| 'remove'`; gives `items`: what goes, for the confirm), `lfsRun` (`step: 'install' \| 'remove' \| 'fetch' \| 'pull' \| 'prune' \| 'download' \| 'lock' \| 'unlock' \| 'track' \| 'untrack'`, `paths?`, `pattern?`, `force?`), `submoduleRun` (`step: 'add' \| 'update' \| 'move' \| 'url' \| 'delete' \| 'discard'`, `path`, `url?`, `to?`, `all?`), `submoduleCommits` (`path`, `from`, `to`; gives `rows: Array<{ sha, subject, author, time }>`), `submodulePlan` (`path`; gives `changed`) |
| G4.5 | `bisect` (`step: 'start' \| 'good' \| 'bad' \| 'skip' \| 'end'`, `sha?`, `expect?`), `bisectState` (data, key: `good`, `bad`, `skipped`, `current`, `left: number \| null`), the `path` and `diff` kinds of `search`, `mergeGraph` (`sha`; gives `rows: LogRow[]` of a folded merge), `marks` (data, key: `authors: Record<string, number>` (an author and a lane color), `trackers: Array<{ pattern, url }>`: the issue tracker rules, which Repository settings edits too), `setMarks` (`authors?`, `trackers?`). The server half is `ops/bisect.ts` and `graph-extras.ts`, so G4.5 needs no change of `log.ts` for them. |
| G4.6 | `flow` (`step: 'init' \| 'start' \| 'finish' \| 'remove'`, `kind: 'feature' \| 'release' \| 'hotfix' \| null`, `name`, `config?: { main, develop, feature, release, hotfix, versionTag }` for init, `finish?` with the fields of the `gitFlow` setting, `tagMessage?`), `flowState` (data, key: `on`, `config`, `current: { kind, name } \| null`), `lean` (`step: 'start' \| 'sync' \| 'finish'`, `name`, `target`, `noFf`, `deleteBranch`), `commands` (data, key: `rows: CustomCommand[]`, `shared: Array<{ hash, name, allowed, command: CustomCommand \| null }>`, `sharedError`), `commandSave` (`command`), `commandRemove` (`id`), `commandMove` (`id`, `index`), `commandRun` (`id`, `target: { sha?, ref?, file?, submodule? }`, `values: Record<string, string>`; gives `operation` or the `url` to open), `commandAllow` (`hash`), `toolRun` (`tool`, `spec`, `path`, `oldPath?`; gives `{ error }`), `gitignoreTemplates` (none; gives `names`), `gitignoreAdd` (`name`; gives `{ error }`), `repoSettings` (data, key: `userName`, `userEmail`, `globalName`, `globalEmail`, `template`, `defaultRemote`, `leanTarget`, `lfs`), `setRepoSettings` (a part of it; gives `operation \| null`). `CustomCommand`: `id`, `name`, `target: 'repo' \| 'commit' \| 'branch' \| 'tag' \| 'file' \| 'submodule'`, `scope: 'all' \| 'repo'`, `kind: 'program' \| 'bash' \| 'url'`, `program`, `args`, `script`, `url`, `controls: Array<{ name, kind: 'text' \| 'branch' \| 'file' \| 'check', label, value }>`, `showOutput`, `refresh`. |
| G4.7 | `workspaces` (data, all: `rows: Array<{ name, repos: string[], active }>`, `current`), `workspaceSave` (none: `name`, `repos`, `was`), `workspaceRemove` (none: `name`), `workspaceSwitch` (none: `name`), `scan` (none; gives `{ job }`), `scanRows` (data, key: `rows: Array<{ path, name, valid, recent }>`, `done`, `error`), `managerEdit` (none: `path`, `name?`, `remove?`), `tabMark` (`repo`, `name?`, `color?`, `workspace?`), `github` (data, key: `on`, `pulls: Array<{ number, title, author, assignee, branch, url }>`, `issues: Array<{ number, title, author, assignee, url }>`), `githubRepos` (none; gives `rows: Array<{ name, url, description }>`), `githubNotices` (data, all: `on`, `rows: Array<{ id, title, repo, kind, url, time, unread }>`), `avatar` (none: `email`; gives `{ url: string \| null }`). The server half of `tabMark` is in `workspaces.ts`, so G4.7 changes `repos.ts` only for the names and colors that `tabs` shows. |
| G4.8 | `stats` (`from`, `to`: times or `null`; gives `total`, `authors: Array<{ name, email, commits }>`, `weekdays` (7 counts, Monday first), `hours` (24 counts), `files: Array<{ path, changes }>`), `messageFromClaude` (gives `{ job }`), `claudeText` (data, key: `text`, `done`, `error`), `reviewPrompt` (`sha?`, `branch?`; gives `{ folder, text }`) |

## Files and owners

| File or folder | First owner | Later owners |
|---|---|---|
| `extension-api/src/index.ts`, `protocol/src/keys.ts`, `protocol/src/diffs.ts`, `protocol/src/index.ts`, `server/src/extensions.ts`, `server/src/services.ts`, `server/src/main.ts`, `ui/src/extensions.tsx`, `ui/src/keys.tsx`, `ui/src/SessionMenu.tsx`, `ui/src/Dialog.tsx`, `ui/src/ProjectSettings.tsx`, `ui/src/SettingsPage.tsx` (the list of key contexts), `ui/src/index.css`, `test/helpers/no-seen.ts`, `.claude/skills/add-extension/SKILL.md` | G1.0 | G2.0, G3.0, G4.0 (contract additions of their slice) |
| `server/src/app.ts` (only the blob route and the `terminal-open` message), `ui/src/App.tsx` (only `openPage`, `openTerminalTab`, the `extra` groups of the Path menu, and `ExtensionMenu`) | G1.0, before G1.7 starts | G1.7 |
| `extensions/git/shared.ts`, `schemas/s<n>.ts`, `server.ts`, `ui.tsx`, `server/tables.ts`, `ui/commands.ts`, `ui/Page.tsx`, `ui/Toolbar.tsx`, `ui/toolbar/button.tsx`, `ui/Settings.tsx`, `test/helpers/git-repo.ts`, `test/smoke/git-shell.spec.ts` | G1.0 | Each first package |
| `extensions/git/ui/confirm.tsx`, `extensions/git/server/ops/queue.ts` | G2.0 | - |
| `server/src/git/runner.ts`, `repo-watch.ts`, `pace.ts`, `repos-service.ts` (G1.0 made the thin form), `server/src/worktrees.ts`, `server/src/git/git-facts.ts`, `server/src/diffs/git-diff.ts`, `tools/check-imports.ts` | G1.1 | G2.1 (`runner.ts`) |
| `extensions/git/server/repos.ts`, `state.ts`, `refresh.ts`, `ui/RepoTabs.tsx` | G1.2 | G4.7 (`repos.ts`, `RepoTabs.tsx`) |
| `extensions/git/server/refs.ts`, `ui/GitSidebar.tsx`, `ui/sidebar/` | G1.3 | G3.3 (menus in `ui/sidebar/menus.ts`) |
| `extensions/git/server/log.ts`, `log-worker.ts`, `lanes.ts`, `ui/CommitList.tsx`, `ui/Graph.tsx`, `ui/SearchBar.tsx` | G1.4 | G4.5 |
| `ui/src/diff/` (G1.0 made the stub `DiffView.tsx`), `extensions/diff-review/ui.tsx` | G1.5 | G2.3 (`ui/src/diff/select.ts`) |
| `extensions/git/server/commit.ts`, `server/src/git/blob.ts` (G1.0 made `blobUrl` and the stub route), `extensions/git/ui/Details.tsx`, `FileList.tsx`, `FileTree.tsx`, `ImageDiff.tsx`, `LargeView.tsx`, `LocalChanges.tsx` | G1.6 | G2.2 (`LocalChanges.tsx`, `FileList.tsx`) |
| `extensions/git/server/fork-app.ts`, `offers.ts`, `ui/OpenPage.tsx`, `QuickLaunch.tsx`, `ui/toolbar/s1.tsx`, `ui/src/App.tsx`, `server/src/app.ts`, `ui/src/chat/ChatView.tsx`, `ui/src/Sidebar.tsx`, `ui/src/sessionMenu.ts`, `ui/src/fileMenu.ts`, `extensions/status-line/ui.tsx` | G1.7 | G3.2 (`QuickLaunch.tsx`) |
| `server/src/git/operations.ts`, `server/src/migrations.ts`, `protocol/src/pipe.ts`, `host/src/host.ts`, `server/src/host-link.ts`, `extensions/git/ui/Activity.tsx` | G2.1 | - |
| `server/src/git/helper.ts`, `git-helper.cs`, `protocol/src/builds.ts`, `tools/build.ts`, `extensions/git/ui/Prompts.tsx` | G3.1 | - |
| `extensions/git/server/ops/<area>.ts`, `extensions/git/ui/<area>/` | The package of the area | - |
| `docs/spec/v1/git.md` | Each package, only for a sentence about its own area | - |

## Slice 1: Repo tabs, graph, sidebar, commit details, diffs

G1.0 goes first. G1.1 to G1.7 then run in parallel.

### G1.0 Shell and contracts

- **Scope:** every contract addition of the table above that names G1.0. The `git` Extension with its page `git.main`, the Git button, the settings section with the S1 settings, and the "Git page" key context with every S1 command and key of [Keys](spec/v1/git.md#keys). The page shell: the toolbar frame, the Repo tab strip frame, the Git sidebar, the main view, and the Details pane as regions with the two resize edges, the focus order, and the page state (`repo`, `name`, `view`, `commit`). One stub file for each file that G1.1 to G1.7 own: a server stub gives empty data, and a UI stub shows its region name. `repos-service.ts` as a thin form over the `gitResult` of today, so the other packages can read git at once. The `GET /git-blob` route in `server/src/app.ts`, which calls the stub of `server/src/git/blob.ts`. The Project settings dialog on `api.Dialog`. The fixture helper. Until G1.7, the commands `git.open`, `git.local-changes`, `git.open-session`, and `git.open-folder` open the Git page with no Repo.
- **Owns:** the G1.0 rows of [Files and owners](#files-and-owners).
- **Needs:** nothing.
- **Gives:** all contracts of slice 1; `registerCommand`; `makeRepo(options)` in `test/helpers/git-repo.ts` (`commits`, `branches`, `merges`, `tags`, `stashes`, `worktrees`, `lfs`, `remote`, and `big: number` through `git fast-import`); Extension table steps 1 to 4.
- **Tests:** the server host test for the `key` scope and `ServerApi.settings`; the key dispatcher test for `when`; UI tests for `api.openMenu`, `api.openPage` with a state, `api.openTerminalTab`, and `api.Dialog` (the tests of `api.Wait` are on the base); a schema test that each S1 name has a reader or a handler; the thin `repos` service and `makeRepo` on a fixture Repo; `test/smoke/git-shell.spec.ts` (the Git button opens the page, the regions show, the edges drag and keep their size, Tab moves between the regions, Back leaves).
- **Accept:** the page opens from the button and shows five named regions. `npm run check` passes with the stubs. No other Extension changed its behavior.

### G1.1 Guarded runner and paced watch

- **Scope:** the read lane of `runner.ts` with the rules of [ADR 0012](adr/0012-git-page.md#the-guarded-runner): the limits at a time, the shared run of one key, the queue, the time limits by kind, the tree stop, the output limits, the stream, and the environment. `repo-watch.ts` with the narrow watches. `pace.ts`. `repos.read`, `repos.stream`, and `repos.watch` on them. `gitResult`, `runGit`, and `git` of `worktrees.ts` call the runner, so the git facts, the git diffs, and the worktree code keep their behavior. The import rule that refuses `node:child_process` in `extensions/`.
- **Owns:** `server/src/git/runner.ts`, `repo-watch.ts`, `pace.ts`, `repos-service.ts`, their tests, `server/src/worktrees.ts`, `git-facts.ts`, `git-diff.ts`, `tools/check-imports.ts`.
- **Needs:** the `Repos` types of G1.0.
- **Gives:** `repos.read`, `repos.stream`, `repos.watch`.
- **Tests:** 100 reads at once start at most 6 processes; a read over its limit stops with its child processes (a fixture script that starts a child); a full queue gives `busy`; a cut output gives `cut`; the environment has no `GIT_*` of the caller. Watch: a write of `objects`, `lfs\tmp`, and `logs\HEAD` gives no flag; a commit, a checkout, a stage, a new ref, and a stash give the right flags, for a main worktree and for a linked one. Pace: 1,000 events make one refresh; the gap grows with a slow refresh; three equal results double the gap; `now()` runs at once. The loop test of ADR 0012: each read of the page runs in a Repo with a changed LFS file while the watch runs, and no flag comes. The tests of `git-facts`, `git-diff`, and `worktrees` pass with no change.
- **Accept:** the overseer runs the loop test and the limit tests alone, and they pass 5 times in a row.

### G1.2 Repos, Repo state, and the Repo tab strip

- **Scope:** `repos.ts`: open, close, reopen, move, and activate a Repo; the Repo ID; the names of Repo tabs (worktrees and equal names); the missing folder; the stored tabs and view state. `state.ts`: the `repo` and `status` data from `rev-parse`, `status --porcelain=v2 --branch -z`, and the state files of the git folder. `refresh.ts`: one refresh function for each open Repo for `repos.watch`, the version numbers, `show()` for the Repo that a page shows, the read when the window gets the focus again, and the 60 s read of the other Repo tabs. `RepoTabs.tsx`: the strip, the dot, the mark, the drag, the ▾ list, and the Repo tab menu of S1.
- **Owns:** `extensions/git/server/repos.ts`, `state.ts`, `refresh.ts`, `ui/RepoTabs.tsx`, their tests.
- **Needs:** `repos.read`, `repos.watch`.
- **Gives:** the data `tabs`, `repo`, `status`, `view`; the actions `openRepo`, `closeRepos`, `reopenRepo`, `moveRepo`, `activateRepo`, `setView`, `refresh`; `versionsOf(repo)` for the other server files.
- **Tests:** the status parser on fixture output (renames, conflicts, submodules, an unborn branch, a detached HEAD, 6,000 untracked files); each in-progress state from a fixture Repo; a Repo tab comes back after a restart of the test instance; a hidden Repo starts no read; `test/smoke/git-repo-tabs.spec.ts`.
- **Accept:** a commit that a terminal makes in the fixture Repo shows on the page in under 3 s, with no click. The dot follows a changed file.

### G1.3 Git sidebar

- **Scope:** `refs.ts`: one `for-each-ref` read with the upstream state, the stash list, the worktree list, and the submodule list. `GitSidebar.tsx`: the rows and sections of [Git sidebar](spec/v1/git.md#git-sidebar) that say S1: the tree with folders, ahead and behind, the marks, the filter box, Pinned, the sort orders, the open folders, the "newest 20" rule, a click, Ctrl+click on a second ref, and the hide and filter marks (they write `view.hidden` and `view.solo`).
- **Owns:** `extensions/git/server/refs.ts`, `ui/GitSidebar.tsx`, `ui/sidebar/`, their tests.
- **Needs:** `repos.read`, `versionsOf`, `view`, `setView`.
- **Gives:** the data `refs`; `selectRef(name)` for other UI files.
- **Tests:** the refs parser (a gone upstream, a branch in another worktree, an annotated tag, 300 refs); the tree build; the filter; UI tests for each section; `test/smoke/git-sidebar.spec.ts`.
- **Accept:** a fixture with 130 local and 140 remote branches renders in under 100 ms, and the filter answers each key press with no lag.

### G1.4 Commit list and graph

- **Scope:** `log.ts`, `log-worker.ts`, and `lanes.ts`: the log stream, the lanes, the snapshots, the log query from `view.log`, `view.hidden`, and `view.solo`, `logRows`, `logFind`, and the search by message, author, and ID. `CommitList.tsx`: the virtual list, the columns, the ref labels with the compact form, the to-push and to-pull look, the stash rows, the two layouts, the selection, Space, Ctrl+0, the copy keys, the filter bar, and the view menu. `Graph.tsx`: the row cell from `edges`. `SearchBar.tsx`.
- **Owns:** `extensions/git/server/log.ts`, `log-worker.ts`, `lanes.ts`, `ui/CommitList.tsx`, `ui/Graph.tsx`, `ui/SearchBar.tsx`, their tests.
- **Needs:** `repos.stream`, `versionsOf`, `refs` (for the labels), `view`.
- **Gives:** the data `log`, `searchHits`; the actions `logRows`, `logFind`, `search`, `cancelJob`; `showCommit(sha)` for other UI files.
- **Tests:** `lanes.ts` on fixture histories (a line, a merge, an octopus merge, crossing branches, two roots), with the edges as a snapshot; the stream parser on a subject with odd characters; a 50,000 commit fixture: first rows in under 1 s, the whole log in under 5 s, and the engine server answers a ping in under 50 ms all the time; a new snapshot keeps the selection; `test/smoke/git-commit-list.spec.ts`.
- **Accept:** screenshots of the graph of a fixture with merges next to the same history in the Fork app style of the first screenshot. A scroll through 50,000 rows shows no empty row for longer than 100 ms.

### G1.5 Diff view

- **Scope:** the shared diff view in `ui/src/diff/` from the `FileDiff` of `diff-review`: the unified and the side by side layouts, word marks, syntax colors with the highlighter of the chat, white space symbols, change marks, wrap, the line numbers, the marks next to the scroll bar, next and previous change, the find bar, the line menu, and a window of lines for a big file. `diff-review` uses it through `api.DiffView` with `lineSlot` and `gutter`, with no change of its behavior.
- **Owns:** `ui/src/diff/`, `extensions/diff-review/ui.tsx`, their tests.
- **Needs:** `DiffViewProps` of G1.0.
- **Gives:** `api.DiffView`.
- **Tests:** every test of `extensions/diff-review` passes with no change of its expectations; the side by side pairing of removed and added lines; the word marks; a 20,000 line diff renders in under 200 ms; reduced motion; `test/smoke/diff-pane.spec.ts` (the existing one) and `test/smoke/git-diff-view.spec.ts`.
- **Accept:** screenshots of both layouts, with and without syntax colors, and of the Diff pane before and after, which must look the same.

### G1.6 Details pane, file views, and read-only Local Changes

- **Scope:** `commit.ts`: `commitDetails`, `changedFiles`, `fileDiff` for each `DiffSpec`, `tree`, `fileText`, `saveFile`, the LFS pointer rule, and the limits. `blob.ts`: the `GET /git-blob` route with the three request checks. `Details.tsx` with its three tabs, `FileList.tsx` (List, Tree, Combined, virtual), `FileTree.tsx`, `ImageDiff.tsx` (the four modes), `LargeView.tsx`, the diff toolbar (layout, whole file, context, white space, wrap), the S1 file menu, and `LocalChanges.tsx` as the read-only view of S1.
- **Owns:** `extensions/git/server/commit.ts`, `server/src/git/blob.ts`, `extensions/git/ui/Details.tsx`, `FileList.tsx`, `FileTree.tsx`, `ImageDiff.tsx`, `LargeView.tsx`, `LocalChanges.tsx`, their tests.
- **Needs:** `repos.read`, `api.DiffView` (the stub is enough to start), `status`, `showCommit`.
- **Gives:** the actions `commitDetails`, `changedFiles`, `fileDiff`, `tree`, `fileText`, `saveFile`; `repos.blobUrl`.
- **Tests:** a commit with 4,000 files lists in under 1 s; a renamed file; a merge commit; a root commit; a binary file; an LFS pointer with and without its object; a cut diff; the blob route refuses a path outside the Repo and a request with no token; each image mode; `test/smoke/git-details.spec.ts`.
- **Accept:** screenshots of the three tabs, the Large view, the four image modes, and an LFS row. A test proves that no `git-lfs` process starts.

### G1.7 Ways in, the open page, Quick Launch, and the S1 toolbar

- **Scope:** `offers.ts` and `fork-app.ts`: the Projects that are git repositories, their worktrees, and the Repo tabs of the Fork app, read with care from `%LOCALAPPDATA%\Fork\settings.json`. `OpenPage.tsx`. `QuickLaunch.tsx` with the S1 rows. The S1 toolbar buttons: Quick Launch, the Repo box, Open in, and Console. Console opens a Terminal Tab in the Repo folder with `api.openTerminalTab`. Each way in of [Place](spec/v1/git.md#place): the Git Module, the branch of the chat header, the Project menu, the Session menu, the two window keys, and `/git`. `startWaysIn(api)` of `ui/OpenPage.tsx` registers the code of `open`, `local-changes`, `open-session`, and `open-folder`, which then wins over the plain code of G1.0. The Tab label (`PageState.name`). The sentences of `window.md` (Pages, Top Module, Project menu, the clicks of the status line) and `settings-and-keys.md` (the key map, with the "Git page" key context) that [Changed decisions](spec/v1/git.md#changed-decisions) names.
- **Owns:** `extensions/git/server/offers.ts`, `fork-app.ts`, `ui/OpenPage.tsx`, `QuickLaunch.tsx`, `ui/toolbar/s1.tsx`, `ui/src/App.tsx`, `server/src/app.ts`, `ui/src/chat/ChatView.tsx`, `ui/src/Sidebar.tsx`, `ui/src/sessionMenu.ts`, `ui/src/fileMenu.ts`, `extensions/status-line/ui.tsx`, `docs/spec/v1/window.md`, `docs/spec/v1/settings-and-keys.md`, their tests.
- **Needs:** `openRepo`, `tabs`, `refs`, `selectRef`, `showCommit`.
- **Gives:** the data `offers`; the commands `git.open`, `git.local-changes`, `git.open-session`, and `git.open-folder` with their behavior.
- **Tests:** a fixture `settings.json` of the Fork app in the `LOCALAPPDATA` of the test instance gives its rows, and a broken or missing file gives none; the file is never written (its time stamp stays); with the Extension off, the Git Module opens the Uncommitted diff; the Console opens a Terminal Tab in the worktree folder, and a locked Tab keeps its page; `test/smoke/git-ways-in.spec.ts`.
- **Accept:** each way in opens the right Repo and view. The first open shows the offers with their sources.

**Slice 1 passes when** the user can open the Repos of the Fork app and of his Projects, read the graph, the refs, each commit, each diff, and the working tree, and no action of the page writes to a Repo.

### Join of slice 1

The join merged G1.1 to G1.7 and G3.0 with G4.0. What a later package must know:

- **Contract additions of the packages:** `LogRow.onHead`; the data `searches`; the actions `logMore`, `forgetSearch`, `showRepo` (`page`, `repo`: a visible page claims its Repo every 15 s, and a claim ends after 45 s), and `sessionFolder` (`sessionId`; gives `folder`).
- **Selection:** one form in `PageState`: `commit` and `commits` (see the table above). `PageState.compare` and the `a..b` form of `commit` are gone. `targetOf(page, head)` of `ui/Details.tsx` gives the commit or the pair that the Details pane and the Large view show.
- **Refresh:** the watch of each shown Repo goes through `repos.watch` in `server/refresh.ts`. A read of the Repo bumps the refs version and calls `changed('refs')` and `changed('log')` when the refs stamp changed, and `changed('status')` when the status changed. The `refs` reader reads again when the version changed. `setView` with `log`, `hidden`, or `solo` calls `git.log.update(repo)`. The `refresh` action (F5) also makes a new log snapshot.
- **Ref patterns:** `view.hidden` and `view.solo` hold full ref names or folder patterns that end in `/*`. `HEAD` in `solo` is the current branch. Ctrl+Shift+A toggles `view.log.activeBranch` (code in `CommitList.tsx`).
- **Diff keys:** `DiffBody` of `ui/FileList.tsx` puts each `api.DiffView` in a host with `data-diff-host` and keeps its `controls`. `useDiffKeys()` (in `Page.tsx`) runs `next-change`, `previous-change`, and, with the focus in a diff, `find` on the diff that has the focus, else on the first diff that shows in the region or the Large view.
- **Details pane:** it shows only in the All Commits view of an open Repo. `setDetailsCollapsed()` and `useDetailsCollapsed()` of `Details.tsx` hold the collapse.
- **Runner:** `RunRequest.bytes` of `server/src/git/runner.ts` gives the output as a `Buffer` in `bytes`. The blob route reads a blob at a commit or in the index with `git cat-file blob`. `repos.read` of an Extension still gives text, so `saveFile` of `commit.ts` keeps its `git diff --binary` decode.
- **Calls added for later slices:** the stash rows of the Git sidebar call `ui/stash/actions.tsx` (double-click, F2, Delete, the menu). The commit list opens `commitMenu`. The Git sidebar calls `checkoutRef` on a double-click of a branch or a tag, adds `submoduleMenu`, `customCommandsMenu`, and the gear items, and shows `GitHubSections`. The file menus of the Details pane and of Local Changes add `laterFileMenu` of `FileList.tsx` (the diff tool, File history, Blame, the LFS items, and the custom commands). Local Changes shows `ConflictsList`. The `tabs` reader sets `signIn` from `git.autoFetch.signIn`. An item whose stub runs no code has `off: 'Comes with a later build of the Git page'`: the package that builds it removes the `off`.
- **Calls that wait:** `CommitBox.tsx` (slice 2) must call `pushAfterCommit`, `ClaudeMessageButton`, and `openFixupCommit`; `Banner.tsx` must show `BisectBar`; `QuickLaunch.tsx` must list the S3 and S4 commands (G3.2); the ref label menus of the commit list wait for G3.3, because `ui/sidebar/menus.ts` has no menu for a label yet; the drop of a ref (`dropRefMenu`, `moveBranchToFolder`) waits for a drag in the Git sidebar (G3.3); `compareToLocal` needs a way to tell the Details pane to show a `commit-to-worktree` diff (G3.5); the route `POST /git-helper` waits for a handler in `server/src/git/helper.ts` (G3.1).

## Slice 2: Local Changes

G2.0 goes first. G2.1 to G2.5 then run in parallel.

### G2.0 Contracts of slice 2

- **Scope:** `schemas/s2.ts`, the stubs of the slice, the S2 commands, keys, and settings, Extension table steps 5 and 6, `CoreServices.recycleBin`, the confirm dialog (`ui/confirm.tsx`: a title, the list of what is lost, a named confirm button, the focus on Cancel), and `repos.run` as a thin form: a queue for each worktree over the `gitResult` of today, with `expect`.
- **Owns:** the first-package files, `extensions/git/server/ops/queue.ts`.
- **Needs:** slice 1.
- **Gives:** the contracts of slice 2; `git.queue.runOperation(repo, start)` (`server/ops/queue.ts`: it runs `repos.run` in the folder of the Repo, refreshes the Repo, and gives `{ operation }`) and `confirm(plan)` with the texts of `plans` (`ui/confirm.tsx`) for the other packages.
- **Thin form of the operation lane:** `server/src/git/operations.ts` (`createOperations()`) gives `run`, `cancel`, `operations`, `subscribeOperations`, and `locks`. `services.ts` spreads them over `createRepos()`. It runs the steps with `gitResult` in the engine server, one operation at a time for each worktree, checks `expect` first, and keeps the views in memory. A step `input` goes to a temp file when an argument has `{input}`, else to stdin. Cancel stops only an operation that waits.
- **Tests:** two operations of one worktree run in order; `expect.head` stops an operation after a commit from outside; the confirm dialog keeps the focus on Cancel.
- **Accept:** `npm run check` passes with the stubs.

### G2.1 Operation lane and the Activity log

- **Scope:** the operation lane of `runner.ts` through the Session host, with `env` on `spawn-command` next to its `keep` field, the `commandEnv` flag next to `keptCommands` in the status answer, and the run in the engine server when the Session host is older. `operations.ts`: the `git_operations` migration (the next free core number at the merge), the record, the attach after a restart, the result "unknown", the progress parser (`Receiving objects: 45%`, the LFS lines), the failure kinds from the text of git, the `locked` retries, `removeLock` with the process helper, and the rows for the Quit bar and the Full restart notice. `Activity.tsx`: the Operation line and the Activity log.
- **Owns:** `server/src/git/runner.ts`, `operations.ts`, `server/src/migrations.ts`, `protocol/src/pipe.ts`, `host/src/host.ts`, `server/src/host-link.ts`, `server/src/shutdown.ts`, `extensions/git/ui/Activity.tsx`, `extensions/git/server/ops/activity.ts`, their tests.
- **Needs:** the `GitOperation*` types; `repoLocks`.
- **Gives:** the real `repos.run`, `repos.cancel`, `repos.operations`, `repoLocks`; the data `operations`; the actions `removeLock`, `lockPlan`. `Activity.tsx` gives `ActivityLog` (`Page.tsx` shows it) and `OperationLine`, which wraps the Repo box in `Toolbar.tsx`.
- **Tests:** an operation continues over a restart of the engine server of a test instance, and its result arrives; Cancel stops a fixture script with its child; a held `index.lock` gives `locked` after 3 tries; a fresh lock offers no removal; an older Session host (a test host without `commandEnv`) runs the operation in the engine server; the Quit bar lists a running operation.
- **Accept:** the overseer starts a slow fixture operation, runs `npm run restart -- server` in the test instance, and sees the operation end with its output.

### G2.2 Status lists and file actions

- **Scope:** the Local Changes lists with every S2 row of [Local Changes](spec/v1/git.md#local-changes) up to the commit box: stage and unstage files (keys, double-click, drag, the header buttons), discard files with the plan and the Recycle Bin for untracked files, the file menu, ignore, stop tracking, "Hide untracked files", "Show ignored files", and the large file mark.
- **Owns:** `extensions/git/server/ops/index.ts`, `ui/LocalChanges.tsx`, `ui/FileList.tsx`, `ui/changes/`, their tests.
- **Needs:** `runOperation`, `confirm`, `recycleBin`, `status`.
- **Gives:** the data `changesView`; the actions `stage`, `unstage`, `discard`, `discardPlan`, `ignore`, `untrack`, `setChangesView`. `LocalChanges.tsx` shows the `CommitBox` of G2.4 under the lists, and its diff takes `useLineActions` of G2.3. Enter on a list is a second code of the command `next-hit`.
- **Tests:** each action on a fixture Repo, with the fake Recycle Bin helper; a path with spaces, with non-ASCII letters, and a rename; 3,000 files stage in one command; a discard never runs with no confirm (a UI test); `test/smoke/git-local-changes.spec.ts`.
- **Accept:** a stage of one file shows in under 300 ms. A discard names each file, and an untracked file is in the bin folder of the test.

### G2.3 Stage, unstage, and discard of hunks and lines

- **Scope:** the line selection of `api.DiffView` (`ui/src/diff/select.ts`: a click, Shift, a drag, the hunk buttons). `ops/lines.ts`: the patch from the lines that the user saw, `git apply --cached`, the reverse for unstage, the apply to the working tree for discard, the `stamp` check, files with CRLF, a file with no line end at its end, a new file, and a deleted file.
- **Owns:** `ui/src/diff/select.ts`, `extensions/git/server/ops/lines.ts`, `ui/changes/lines.tsx`, their tests.
- **Needs:** `runOperation`, `fileDiff`, `api.DiffView`.
- **Gives:** the action `applyLines`; `useLineActions(region, target)` of `ui/changes/lines.tsx`, which gives `selection` and `hunkActions` for `api.DiffView`.
- **Tests:** a table of 40 cases (first line, last line, lines next to each other, only removed lines, only added lines, CRLF, no line end, a new file, mixed hunks): after the stage, `git diff --cached` equals the selection, and the working tree did not change; a file that changed after the read gives `stale`; discard of lines asks first.
- **Accept:** the overseer stages single lines of a fixture file and compares with the Fork app on the same file.

### G2.4 Commit box

- **Scope:** every commit box row of [Local Changes](spec/v1/git.md#local-changes): the subject with its limits, the description with the guide and the wrap, Commit, Amend with its warning, the recent messages, the draft, the template, the `prepare-commit-msg` text, "Skip the hooks", the co-author completion, the spell check, the detached HEAD note, and the hook output.
- **Owns:** `extensions/git/server/ops/commit.ts`, `ui/CommitBox.tsx`, their tests.
- **Needs:** `runOperation`, `status`, `repo`.
- **Gives:** the data `commitBox`; the actions `setDraft`, `commit`.
- **Tests:** a commit with a message of many lines and odd characters (through a file, never the command line); an amend; a failed hook shows its output and keeps the message; `expect.head` stops a commit after a commit from outside; the draft comes back after a restart; `test/smoke/git-commit.spec.ts`.
- **Accept:** screenshots of the subject at 49, 60, and 75 characters, and of the guide line.

### G2.5 Git stashes

- **Scope:** every S2 row of [Git stashes](spec/v1/git.md#git-stashes): the Save stash dialog, stash some files, the snapshot, apply with the staged state, rename, drop, the Stash button with its list, and the keys.
- **Owns:** `extensions/git/server/ops/stash.ts`, `ui/stash/`, `ui/toolbar/stash.tsx`, their tests. The stash rows of the Git sidebar (double-click, F2, Delete, the menu) call `ui/stash/actions.tsx`. The sidebar is a file of G1.3, so the overseer adds those calls at the merge, or gives G2.5 that change.
- **Needs:** `runOperation`, `confirm`, `refs`.
- **Gives:** the actions `stashSave`, `stashApply`, `stashDrop`, `stashRename`.
- **Tests:** each action on a fixture Repo; a stash with untracked files; an apply with a conflict keeps the stash; a rename keeps the changes and the order; a drop of two stashes drops the right ones; `test/smoke/git-stash.spec.ts`.
- **Accept:** a drop names each stash with its file count.

**Slice 2 passes when** the user can make a commit from single lines, amend it, discard changes, and use Git stashes, while a Session commits in the same Repo, and no step loses work with no confirm.

## Slice 3: Branches, tags, remotes, merge, rebase, patches, worktrees

G3.0 goes first. G3.1 to G3.5 then run in parallel.

### G3.0 Contracts of slice 3

- **Scope:** `schemas/s3.ts`, the stubs, the S3 commands, keys, and settings. The shared dialog parts in `ui/dialog/`: the frame with the command line, the branch picker with a filter, the "uncommitted changes" choice, the forecast line, the "A Session runs in this folder" note, and the progress view of a dialog that waits for its operation. The toolbar buttons of S3 as stubs. The remote fixture in `makeRepo`.
- **Owns:** the first-package files, `extensions/git/ui/dialog/`.
- **Needs:** slice 2.
- **Gives:** the contracts of slice 3; the dialog parts.
  - `ui/dialog/host.tsx`: `openDialog(render(close))` opens a dialog from any menu, command, or button, and `DialogHost` in `Page.tsx` shows it. So no package of slice 3 or 4 changes `Page.tsx` for a dialog.
  - `ui/dialog/GitDialog.tsx`: the frame of a dialog that runs one operation: the fields, the command line, "The Repo changed", the Session note (`sessions`), the confirm button as `api.BusyButton`, the progress with Cancel while the operation runs, and the failure with the last lines of git. It closes when the operation is done.
  - `ui/dialog/parts.tsx`: `CommandLine`, `BranchPicker` (a filter box and the list of local branches, remote branches, and tags), `ChangesChoicePicker` (keep, stash and reapply, or discard; it shows only with uncommitted changes), `ForecastLine` (`forecast` with "Checking for conflicts..."), `SessionNote`, `RepoChangedNote`, `OperationProgress`, `OperationFailure`, `useSettingChoice(api, name)` (a dialog choice that starts at its setting and writes it back), and `useMemoryChoice(api, key, fallback)` (a choice in `dialogMemory`).
  - `ui/dialog/plans.ts`: the confirm texts of slices 3 and 4 (`plans3`, `plans4`) for `confirm()` of G2.0. `ui/dialog/texts.ts`: the wait texts and the failure texts.
  - The toolbar order: Quick Launch, Fetch, Pull, Push, Stash, Branch, the Repo box, Open in, Console, and, from S4, Workspace and the GitHub bell. `ToolbarButton` takes `badge` and `onArrow`.
  - `makeRepo` takes `remote: { ahead, behind }` (commits that are only local, and commits that only a second clone pushed, fetched) and `conflicts: string[]` (branches that conflict with `main` in one file).
- **Calls that the overseer adds at the merge of slice 3,** because the file belongs to a package of slice 1 or 2: `CommitBox.tsx` calls `pushAfterCommit(region)` of `ui/remote/actions.tsx` for "Commit and push", for the command `commit-push`, and after each commit while `pushOnCommit` is on; `LocalChanges.tsx` shows `ConflictsList` of `ui/merge/Conflicts.tsx`; `CommitList.tsx` opens `commitMenu(region, shas)` of `ui/commit-menu.ts` and the ref label menus of `ui/sidebar/menus.ts`; `GitSidebar.tsx` opens the menus of `ui/sidebar/menus.ts`, calls `checkoutRef` on a double-click, and calls `dropRefMenu` and `moveBranchToFolder` on a drop; `Details.tsx` shows the `commit-to-worktree` diff for `compareToLocal`; `server/src/app.ts` routes `POST /git-helper` to `helper.ts`; the `tabs` reader of `repos.ts` sets `signIn` from `git.autoFetch.signIn(repo)`.
- **Tests:** the schema test only (the rule "test less" of 2026-11-14).
- **Accept:** `npm run check` passes with the stubs.

### G3.1 Git helper and prompts

- **Scope:** `git-helper.cs` and its compile in the build, as the other C# helpers. `helper.ts`: the `POST /git-helper` route, the one-time token of an operation, the kinds `askpass`, `editor`, and `sequence`, the planned todo list and messages of `GitOperationStart.plan`, the failure at once for an automatic operation. The environment of the operation lane (`GIT_ASKPASS`, `SSH_ASKPASS`, `GIT_EDITOR`, `GIT_SEQUENCE_EDITOR`, `GCM_INTERACTIVE`). `Prompts.tsx`: the dialog for a password and for a message.
- **Owns:** `server/src/git/helper.ts`, `git-helper.cs`, `protocol/src/builds.ts`, `tools/build.ts`, `extensions/git/ui/Prompts.tsx`, their tests.
- **Needs:** the operation lane of G2.1.
- **Gives:** `repos.prompts`, `repos.answer`; the data `prompts` with its dialog.
- **Tests:** a test server on 127.0.0.1 that answers 401 makes git ask for a user name: the prompt reaches the dialog, and the answer reaches git; a wrong token gets 403; an automatic operation fails with no prompt; a `git commit` with no message opens the message dialog, and Cancel stops the commit; the build test compiles the helper.
- **Accept:** no test opens a window of Git Credential Manager. The helper starts in under 150 ms.

### G3.2 Fetch, pull, push, clone, and remotes

- **Scope:** the Fetch, Pull, Push, Clone, and Initialize dialogs, the quick forms, the automatic fetch with the "Sign in needed" mark, the badges, push of tags, the remotes menu, "Test connection", the web links, "Create a pull request", "Commit and push", "Trust this folder" for an unsafe repository, and the Quick Launch commands of S3.
- **Owns:** `extensions/git/server/ops/remote.ts`, `auto-fetch.ts`, `web.ts`, `ui/remote/`, `ui/toolbar/remote.tsx`, `ui/QuickLaunch.tsx`, their tests.
- **Needs:** `runOperation`, the dialog parts, the prompts of G3.1 (a stub is enough to start).
- **Gives:** the actions of the G3.2 row.
- **Tests:** each dialog against a folder remote: a refused push, a force push with its confirm and `--force-with-lease`, a prune, a pull with a rebase, a pull into a branch that is not checked out, an atomic push of two branches; the automatic fetch never runs while a fetch runs and never on an event; the link patterns of the five hosts; `test/smoke/git-remote.spec.ts`.
- **Accept:** the progress of a clone of a fixture with 20,000 commits shows in the Operation line, and Cancel removes the half-made folder.

### G3.3 Branch and tag actions

- **Scope:** every row of [Branches, tags, and remotes](spec/v1/git.md#branches-tags-and-remotes) for checkout, new branch, rename, delete, track, fast-forward, compare, copy, quick checkout, the tag actions, "Select stale local branches", the Delete and F2 keys, the double-click, and the drag of a branch on a folder. The menus of the Git sidebar and of a ref label.
- **Owns:** `extensions/git/server/ops/branch.ts`, `tag.ts`, `ui/branch/`, `ui/sidebar/menus.ts`, their tests.
- **Needs:** `runOperation`, `confirm`, the dialog parts.
- **Gives:** the actions of the G3.3 row.
- **Tests:** each action; a checkout with changes in each of the three ways; a branch that another worktree has; a delete of a branch that is not merged names its commits; a name that git refuses; `test/smoke/git-branch.spec.ts`.
- **Accept:** each menu of the screenshots of the Fork app has its items.

### G3.4 Merge, rebase, cherry-pick, revert, reset, and in-progress states

- **Scope:** the Merge and Rebase dialogs with the forecast, cherry-pick, revert, reset with its plan, "Undo the last commit", "Checkout commit", the drag of a branch on a branch, the banner of each S3 state with Continue, Skip, and Abort, the Conflicts list with "Resolve with" and "Mark as resolved", and the commit menu of S3.
- **Owns:** `extensions/git/server/ops/merge.ts`, `rebase.ts`, `pick.ts`, `reset.ts`, `progress.ts`, `ui/merge/`, `ui/Banner.tsx`, `ui/commit-menu.ts`, their tests.
- **Needs:** `runOperation`, `confirm`, the dialog parts, `repo.state`, the prompts of G3.1.
- **Gives:** the actions of the G3.4 row.
- **Tests:** each merge kind; a merge with a conflict, then resolve and commit; a rebase with a conflict, then continue, skip, and abort; a cherry-pick of three commits; a revert of a merge commit; each reset mode, with the plan of a hard reset; the forecast says "conflicts" before a merge that has them; a state that a terminal started shows its banner; `test/smoke/git-merge.spec.ts`.
- **Accept:** a hard reset names the files and the commits that go.

### G3.5 Patches, worktrees, and file resets

- **Scope:** every row of [Patches](spec/v1/git.md#patches) and the S3 rows of [Worktrees](spec/v1/git.md#worktrees), "Compare to Local Changes", "Reset file to this commit", "Copy as patch" in the diff menu, and the drop of a patch file on the page.
- **Owns:** `extensions/git/server/ops/patch.ts`, `worktree.ts`, `ui/patch/`, `ui/worktree/`, their tests.
- **Needs:** `runOperation`, `confirm`, the dialog parts.
- **Gives:** the actions of the G3.5 row.
- **Tests:** a patch of a commit, of a range, of a stash, and of the working tree applies on a clean copy; a patch that does not apply says so before the run; Ctrl+V with a patch opens the dialog, and with other text it does nothing; a new worktree opens as a Repo tab; a remove of a worktree with changes asks with the count; `test/smoke/git-patch-worktree.spec.ts`.
- **Accept:** a worktree of the fixture shows in the Git sidebar and in the worktree list of the New Session page.

**Slice 3 passes when** the user can do a day of work with no other git client: fetch, pull, branch, merge, rebase, push, and fix a conflict by taking one side.

## Slice 4: Interactive rebase, conflict resolver, blame, file history, LFS, submodules, and the rest

G4.0 goes first. G4.1 to G4.8 then run in parallel.

### G4.0 Contracts of slice 4

- **Scope:** `schemas/s4.ts`, the stubs, the S4 commands, keys, and settings, Extension table steps 7 to 9, and `CoreServices.programs`.
- **Owns:** the first-package files, `server/src/programs.ts`.
- **Needs:** slice 3.
- **Gives:** the contracts of slice 4.
  - `CoreServices.programs` in `server/src/programs.ts`: `start` goes through the Session host (`hostProgram`), and `start` with `wait` runs in the engine server and gives the exit code (for the external merge tool). The command `rider` is the Rider of the General settings. `read` runs only `gh`, at most 2 at a time, with a 30 s limit, 4 MiB, the whole tree stopped at the limit, and `GH_PROMPT_DISABLED=1`. It has its own limit, not the read lane of `runner.ts`: `runner.ts` belongs to G1.1 and G2.1. A later package can move it into the runner.
  - `CoreServices.claude` as a stub in `server/src/claude-ask.ts`, which G4.8 owns. So G4.8 changes no contract file.
  - The S4 settings on the Settings page, with editors for the lists `externalDiffTools`, `externalMergeTools`, and `repoSourceFolders` (`null`: the home folder of the user, so no user name is in the code). An external tool has `name`, `program`, and `args`, with `${local}`, `${remote}`, `${base}`, `${merged}`, and `${name}` in `args`.
  - The S4 commands: Ctrl+D, Ctrl+G, and the row keys P, R, E, S, F, and D of the interactive rebase, and a command with no key for each S4 entry of Quick Launch.
  - The Workspace button and the GitHub bell as stubs in the toolbar.
  - One stub for each UI file of the slice: `ui/rebase/actions.tsx`, `ui/merger/actions.tsx`, `ui/blame/actions.tsx`, `ui/history/actions.tsx`, `ui/lfs/actions.tsx`, `ui/submodule/actions.tsx`, `ui/bisect/actions.tsx` with `BisectBar.tsx`, `ui/flow/actions.tsx`, `ui/commands/actions.tsx`, `ui/repo-settings/actions.tsx`, `ui/workspace/` (`WorkspaceButton.tsx`, `actions.tsx`), `ui/manager/actions.tsx`, `ui/github/` (`GitHubBell.tsx`, `Sections.tsx`, `avatar.ts`), `ui/stats/actions.tsx`, and `ui/claude/actions.tsx`. The menus of slice 3 (`commit-menu.ts`, `ui/sidebar/menus.ts`, `BranchButton.tsx`) can call them at once.
- **Calls that the overseer adds at the merge of slice 4,** because the file belongs to an earlier package: `CommitBox.tsx` shows `ClaudeMessageButton` and "Commit as a fixup of..." (`openFixupCommit`); `GitSidebar.tsx` shows `GitHubSections`, the submodule menu, and the gear items (Repository settings, Repository statistics, the `.gitignore` templates, and the custom commands for the repository); `Banner.tsx` shows `BisectBar` during a bisect; the file menus of `Details.tsx` and `LocalChanges.tsx` add the diff tool, File history, Blame, the LFS items, and the custom commands for files; `QuickLaunch.tsx` lists the S4 commands.
- **Tests:** the schema test only (the rule "test less" of 2026-11-14).
- **Accept:** `npm run check` passes with the stubs.

### G4.1 Interactive rebase

- **Scope:** all of [Interactive rebase](spec/v1/git.md#interactive-rebase): the dialog, the plan through the helper, the backup branch, the quick actions, the fixup commit, the root, and the drag in the commit list.
- **Owns:** `extensions/git/server/ops/interactive.ts`, `ui/rebase/`, their tests.
- **Needs:** the helper of G3.1, the banner of G3.4.
- **Tests:** a plan with each action and a new order gives the expected history; a reword and a squash use the planned messages, and no prompt opens; an Edit step stops and continues; a conflict in the middle; the backup branch; `expect` stops a plan after a commit from outside; `test/smoke/git-interactive-rebase.spec.ts`.
- **Accept:** screenshots of the dialog with 12 rows and each action.

### G4.2 Conflict resolver

- **Scope:** all of [Conflict resolver](spec/v1/git.md#conflict-resolver): the two layouts, the picks by line, the typed result, the marks, the other file kinds, the undo, and the external merge tool.
- **Owns:** `extensions/git/server/ops/conflict.ts`, `ui/merger/`, their tests.
- **Needs:** the Conflicts list of G3.4, `api.DiffView` parts, `programs`.
- **Tests:** a file with three conflicts resolves by picks and by typing; "both" in each order; a CRLF file; an image and an LFS file pick a side; "Reset to the conflict"; a fake merge tool that ends with 0 and with 1.
- **Accept:** screenshots of both layouts.

### G4.3 Blame and file history

- **Scope:** all of [Blame and file history](spec/v1/git.md#blame-and-file-history).
- **Owns:** `extensions/git/server/blame.ts`, `history.ts`, `ui/blame/`, `ui/history/`, their tests.
- **Needs:** `repos.stream`, `LargeView`, `api.DiffView`.
- **Tests:** the blame parser; a file with 20,000 lines shows its first lines before the read ends; a history across a rename; the history of lines; a folder history; `test/smoke/git-blame-history.spec.ts`.
- **Accept:** screenshots of both views with the time line.

### G4.4 Git LFS and submodules

- **Scope:** all of [Submodules and Git LFS](spec/v1/git.md#submodules-and-git-lfs), the "Download" of the diff view, and the large file mark with "Track with Git LFS".
- **Owns:** `extensions/git/server/ops/lfs.ts`, `submodule.ts`, `ui/lfs/`, `ui/submodule/`, their tests.
- **Needs:** `runOperation`, `confirm`.
- **Tests:** against a fixture with a folder remote and Git LFS: track, fetch, pull, prune with its confirm; the lock list from fixture output of `git lfs locks --json`; each submodule action; the commits of a submodule diff. A test that needs `git-lfs` skips with a notice when it is not installed.
- **Accept:** no read of the page starts `git-lfs` (the test of G1.6 still passes).

### G4.5 Graph extras, search, and bisect

- **Scope:** the S4 rows of [Commit list](spec/v1/git.md#commit-list): collapse and expand of merges with the hover graph, lost commits, the highlights, the search by path and by diff content with its progress, and bisect with its banner and marks.
- **Owns:** `extensions/git/server/log.ts`, `log-worker.ts`, `lanes.ts`, `graph-extras.ts`, `ops/bisect.ts`, `ui/CommitList.tsx`, `ui/Graph.tsx`, `ui/SearchBar.tsx`, `ui/bisect/`, their tests.
- **Needs:** the log of G1.4, the banner of G3.4.
- **Tests:** the lanes with a folded merge; a lost commit after a hard reset shows with the reflog on; a search in diffs gives its hits in parts, and Cancel stops git; a bisect of a fixture finds the bad commit.
- **Accept:** a search in diffs on a 50,000 commit fixture shows its first hit while git still runs.

### G4.6 Git flow, Lean branching, custom commands, external tools, and Repository settings

- **Scope:** Git flow and Lean branching of [Branches, tags, and remotes](spec/v1/git.md#branches-tags-and-remotes), all of [Custom commands](spec/v1/git.md#custom-commands), the external diff and merge tool settings with Rider as the first diff tool, the `.gitignore` templates, and the Repository settings dialog.
- **Owns:** `extensions/git/server/ops/flow.ts`, `lean.ts`, `commands.ts`, `tools.ts`, `repo-settings.ts`, `ui/flow/`, `ui/commands/`, `ui/repo-settings/`, their tests.
- **Needs:** `runOperation`, `programs`.
- **Tests:** each Git flow step gives the branches and merges of `git flow`; Lean branching sync and finish; a custom command of each kind with each value; a shared command runs only after its consent; a changed shared command asks again.
- **Accept:** a custom command with a dialog shows in the menu of a commit and runs with its values.

### G4.7 Workspaces, Repository manager, Repo tab marks, and GitHub

- **Scope:** workspaces (the first ones from the Fork app), the Repository manager, Rename, Color, and "Move to workspace" of a Repo tab, the GitHub rows through `gh`, and the avatars from the web.
- **Owns:** `extensions/git/server/workspaces.ts`, `scan.ts`, `github.ts`, `repos.ts`, `ui/RepoTabs.tsx`, `ui/workspace/`, `ui/manager/`, `ui/github/`, their tests.
- **Needs:** `programs.read` (for `gh`).
- **Tests:** a workspace switch closes and opens the right Repo tabs; the scan of a fixture folder tree stops at the depth; with no `gh` (a fake that fails), every GitHub row hides; the avatar setting is off by default, and no request goes out.
- **Accept:** the two workspaces of the Fork app show after the first start.

### G4.8 Statistics and Claude

- **Scope:** Repository statistics, "Commit message from Claude" with `CoreServices.claude`, and "Review with Claude".
- **Owns:** `extensions/git/server/stats.ts`, `claude.ts`, `server/src/claude-ask.ts`, `ui/stats/`, `ui/claude/`, their tests.
- **Needs:** the commit box of G2.4, the fake Engine for the tests.
- **Tests:** the counts of a fixture history; the Claude run uses the fake Engine, never plan tokens; Cancel stops the run; no transcript appears in the Claude folder of the test instance.
- **Accept:** the review opens the New Session page with the folder and the Prompt.

**Slice 4 passes when** each row of [Git page](spec/v1/git.md) that names a slice is built, and each row of its "Check before coding" table has a test or a changed sentence.

## Migrations and table steps

| Number | Statement | Package |
|---|---|---|
| The next free core migration number at the merge of G2.1 | `CREATE TABLE git_operations (id TEXT PRIMARY KEY, folder TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, command TEXT NOT NULL, automatic INTEGER NOT NULL DEFAULT 0, started INTEGER NOT NULL, ended INTEGER, state TEXT NOT NULL, failure TEXT, code INTEGER, output TEXT NOT NULL DEFAULT '')` | G2.1 |
| Extension step 1 | `CREATE TABLE ext_git_repos (repo TEXT PRIMARY KEY, path TEXT NOT NULL, common TEXT, position INTEGER NOT NULL DEFAULT 0, open INTEGER NOT NULL DEFAULT 1, closed_at INTEGER, name TEXT, color TEXT, workspace TEXT, view TEXT, used_at INTEGER)` | G1.0 |
| Extension step 2 | `CREATE TABLE ext_git_commons (common TEXT PRIMARY KEY, state TEXT)` | G1.0 |
| Extension step 3 | `CREATE TABLE ext_git_state (name TEXT PRIMARY KEY, value TEXT)` | G1.0 |
| Extension step 4 | `CREATE TABLE ext_git_searches (repo TEXT NOT NULL, kind TEXT NOT NULL, query TEXT NOT NULL, used_at INTEGER NOT NULL, PRIMARY KEY (repo, kind, query))` | G1.0 |
| Extension step 5 | `CREATE TABLE ext_git_messages (common TEXT NOT NULL, message TEXT NOT NULL, used_at INTEGER NOT NULL, PRIMARY KEY (common, message))` | G2.0 |
| Extension step 6 | `CREATE TABLE ext_git_drafts (repo TEXT PRIMARY KEY, subject TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', amend INTEGER NOT NULL DEFAULT 0)` | G2.0 |
| Extension step 7 | `CREATE TABLE ext_git_commands (id TEXT PRIMARY KEY, common TEXT, position INTEGER NOT NULL, record TEXT NOT NULL)` | G4.0 |
| Extension step 8 | `CREATE TABLE ext_git_workspaces (name TEXT PRIMARY KEY, position INTEGER NOT NULL, repos TEXT NOT NULL, active TEXT)` | G4.0 |
| Extension step 9 | `CREATE TABLE ext_git_shared_commands (common TEXT NOT NULL, hash TEXT NOT NULL, allowed_at INTEGER NOT NULL, PRIMARY KEY (common, hash))` | G4.0 |

- The core migration numbers must be consecutive, and a test checks it. The core is at 57 at the start of the Git page, so G2.1 takes the number that is free when it merges.
- No table has a `session_id` column, so no table goes into `sessionTables`.
- The Extension steps are the `tables` list of the `git` Extension, in `extensions/git/server/tables.ts`. Only a first package adds a step, at the end.

## Order and risks for the overseer

- **Order of a slice:** merge the first package, then start the others from that commit. Merge them in any order. Run `npm run check` and `npm run smoke` on the merged slice, then apply.
- **Other branches:** `ui/src/App.tsx`, `server/src/app.ts`, and `ui/src/extensions.tsx` also change on the `feature/r5-*` branches. Start G1.0 and G1.7 from a `master` that has those branches.
- **The sortable header** comes from `feature/r5-stats`. If it is not on `master` when G2.1 starts, the Activity log uses a plain header, and a later package changes it.
- **The Session host change** of G2.1 applies only at a Full restart. Until then, operations run in the engine server, and the Activity log says so.
- **Real Repos:** the first run of slice 1 on a real Repo is a run of the user, not of an agent. Slice 1 writes nothing, so it is the safe first run.
