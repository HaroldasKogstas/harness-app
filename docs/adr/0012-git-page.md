# The Git page runs the system git through one guarded runner, and its features are an Extension

The Harness gets a Git page with the features of the Fork app ([Git page](../spec/v1/git.md)). The page is the `git` Extension. The core adds only what an Extension must not do itself: it starts every git process, it watches the Repos, it paces each refresh, and it carries the prompts of git. Git reads run in the engine server. Each command that writes to a Repo or talks to a remote is a Git operation, and it runs in the Session host, as a `!` command does. So a restart of the engine server stops no commit, rebase, or push. No Git read can write a file that a watch reports, and the runner limits the git processes of the whole engine server. So the read storm of 2026-11-10 (commit `f94c92e`) cannot come back through the Git page.

## Considered Options

- **A git library (isomorphic-git, libgit2 through nodegit):** no process starts. But none of them runs the Git LFS filters, the hooks, the credential helper, and the config of the user as the system git does. The user's main Repo depends on all four. The git facts service already uses the system `git`.
- **All git code in the core:** one place for all rules. But the core is what you need to start and continue a Session ([ADR 0006](./0006-core-extensions-and-builds.md)), and a git client is not part of that. A broken Git page must never stop the chat.
- **All git code in the Extension, with its own process starts:** the Extension needs no core change. But then each Extension that runs git needs its own limits, and the 2026-11-10 incident shows that one missing limit stalls the PC. The engine server Job (200 processes, 8 GiB) is the last guard, not the design.
- **One recursive file watch on the Repo folder with a filter, as `watchGit` has:** it is one watch. But it gets every event of `.git`, and a new git feature that writes there needs a new filter rule. Narrow watches on named state files get no such event at all.
- **No watch, only a timer:** it cannot loop. But the page then shows a commit of a Session up to one timer step late, and a short step costs git processes all day. The timer stays only as the fallback.
- **Git operations in the engine server:** less code. But `npm run apply` restarts the engine server many times a day. A stopped `git rebase` leaves a half-done state, and a stopped index write leaves `index.lock`, which also blocks the git of each Session in that Repo.
- **A Node script as the helper for prompts and editors:** it is TypeScript. But `GIT_ASKPASS` and `SSH_ASKPASS` must be a program file, and the Windows OpenSSH does not start a script. A small `.exe` works for git, Git Credential Manager, and both ssh programs. The build already compiles three C# helpers.
- **Graph lanes in the UI, in a Web Worker:** the server sends less. But the UI then needs the whole history, and a UI reload computes it again. A worker thread of the engine server keeps the lanes, and the UI asks only for the rows that show.
- **The Harness keeps git passwords and tokens:** Fork has accounts with tokens. The Harness never reads, stores, or passes a token ([v1 spec](../spec/v1.md)). Git Credential Manager and the ssh agent keep them.

## Consequences

### Where the code lives

- **The `git` Extension** (`extensions/git/`) holds every feature: the page, its regions, its dialogs, its keys, its settings, the parsers of git output, the commit graph, and the list of Git operations with their arguments. Its server half starts no process. `npm run check` refuses `node:child_process` in `extensions/`.
- **The core** (`server/src/git/`) holds the parts that guard the PC and that more than one Extension uses: the guarded runner, the Repo watch with its pace, the record of Git operations, the git helper with its route, and the blob route. The git facts service, the git diffs, and the worktree code call git only through the runner.
- **The core service `repos`** of the contract gives these parts to Extensions: `read`, `stream`, `run`, `cancel`, `operations`, `watch`, `prompts`, `answer`, and `blobUrl`. The `git` service (facts, watch, diff) stays as it is for the status line and the Diff pane.
- **The contract grows** by what the page needs and what other Extensions can use too: named data for one key (a third scope next to "one Session" and "all"), a page state in `openPage`, a key context for a page, a guard that says when a key row applies, the settings of the Extension in its server half, a menu at the pointer, a dialog frame, a resize edge, the shared diff view, and a Terminal Tab for a folder. The wait line, the spinner, the form controls, and the sortable header were already in the contract. The build plan names the package of each one ([Git build plan](../git-build-plan.md)).
- **Off switch:** with the `git` Extension off, the Git button, its keys, and its commands go. The Git Module of the status line opens the Uncommitted diff again.

### The guarded runner

One code module, `server/src/git/runner.ts`, starts every git process of the Harness. It has two lanes.

| | Read lane | Operation lane |
|---|---|---|
| What runs | A git command that changes nothing: status, log, for-each-ref, diff, show, cat-file, blame | A command that writes to a Repo or talks to a remote: add, commit, checkout, stash, fetch, pull, push, merge, rebase, LFS |
| Process | A child of the engine server, in its Job | A command of the Session host (`spawn-command`), outside the engine server Job |
| At a time | 6 in the engine server, 3 for one Repo | One for each worktree, one network operation for each repository, 4 in all |
| Same read twice | The calls during a read share one read after it, as `oneRunAtATime` does | Does not apply. Each operation runs once, in the order of the queue. |
| Queue | 64 reads for one Repo. A background read gives way to a read that the user waits for. When the queue is full, the oldest background read fails with `busy`. | The queue of the worktree. The Activity log shows what each operation waits for. |
| Time limit | By kind: 10 s for a config or rev-parse read, 30 s for status, refs, diff, and blob, 120 s for log, blame, and file history, 10 min for a search in diffs | 10 min for a local operation. A network operation has no limit, the Activity log says "No output for 5 minutes" after that time, and 6 hours end it. |
| At the limit or a cancel | Windows ends the Job of the read with all its processes, also with one that git starts in that moment (`server/src/process-tree.ts`) | The Session host stops the whole tree of the command |
| Output | Kept in memory up to a limit by kind (4 MiB for a diff, 20 MiB for a blob). Over the limit, the read stops and the result says "cut". A log and a search give their output in parts. | Sent in parts to the Activity log. The record keeps the last 200 KB. |
| An engine server restart | The read ends. The UI asks again. | The operation continues. The new engine server attaches to it and reads its result. |

- **Environment of both lanes:** the environment of the engine server with no `GIT_*` variable, then `GIT_TERMINAL_PROMPT=0` and `LC_ALL=C`. So git never waits for a key press that nobody can give, and its errors have one language.
- **Read lane, always:** `GIT_OPTIONAL_LOCKS=0`, `GCM_INTERACTIVE=never`, and the config values `core.fsmonitor=false`, `diff.autoRefreshIndex=false`, `core.quotepath=off`, and the four empty `filter.lfs.*` values. A diff read adds `--no-ext-diff --no-textconv`. So a read takes no `index.lock`, writes no index, starts no `git-lfs`, no fsmonitor daemon, no diff driver, and no sign-in window.
- **Operation lane, always:** `GIT_ASKPASS`, `SSH_ASKPASS` (with `SSH_ASKPASS_REQUIRE=force`), `GIT_EDITOR`, and `GIT_SEQUENCE_EDITOR` point at the git helper. `GCM_INTERACTIVE` is `auto` for an operation that the user started and `never` for an automatic fetch. The LFS filters stay on, because an operation must write real files. `GIT_LFS_FORCE_PROGRESS=1` makes `git-lfs` write its progress with no terminal, so a long LFS upload or download shows its percent, not "No output for 5 minutes".
- **The Session host** gets one new field, `env`, on `spawn-command`, next to its `keep` field, and it says in its status answer that it knows the field. An older Session host does not know it. Then the runner starts the operation in the engine server, and the Activity log says that a restart of the engine server stops the operation until the next Full restart.
- **Record:** the core table `git_operations` (a core migration of G2.1, with the next free number) keeps each operation: its ID, Repo, kind, title, command line, start, end, exit code, and output tail. A new engine server attaches to each operation that still runs. An operation that ended while no engine server ran gets the result "unknown", and its Repo refreshes.
- **Preconditions:** an operation can name the HEAD commit, the branch, and the index entries that the user saw. The runner checks them right before the start, inside the queue of the worktree. If one differs, the operation does not start and the result says what moved.
- **Locks:** when git fails on `index.lock` or on a ref lock, the result is `locked`. A short index operation (stage, unstage, discard) tries 3 times in 1.5 s first. The page offers to remove an `index.lock` only when the file is older than 10 s and the process helper finds no git process for that worktree.
- **Quit and Full restart:** a running operation shows in the Quit bar and in the Full restart notice, as a `!` command does.

### Refresh

- **What the page reads:** the Repo state (HEAD, upstream, counts, in-progress state), the status lists, the refs, and the log. Each has a version number. The server bumps the number when a read gives a new result, and the UI reads again what it shows.
- **The Repo watch** (`server/src/git/repo-watch.ts`) gives flags, not file names: `tree`, `index`, `head`, `refs`, and `state`.
  - `tree` comes from one recursive watch on the worktree folder. It drops every event under `.git`, under `.claude\worktrees`, and under `Library`, `Temp`, `Logs`, and `obj` of a Unity Project.
  - The other flags come from narrow watches: the git folder of the worktree, not recursive, for `HEAD`, `index`, `ORIG_HEAD`, `FETCH_HEAD`, `MERGE_HEAD`, `CHERRY_PICK_HEAD`, `REVERT_HEAD`, `BISECT_LOG`, `rebase-merge`, `rebase-apply`, and `sequencer`; the common git folder, not recursive, for `packed-refs`; `refs`, recursive; and `logs\refs`, not recursive, for `stash`. A name with `.lock` at its end counts as the name without it.
  - No watch is recursive on `.git`. So no watch gets an event from `objects`, `lfs`, `logs` (other than the stash log), or the folder of another worktree.
- **The pace** (`server/src/git/pace.ts`) owns the timing. The Extension gives it one refresh function for each Repo. The pace calls it with the flags that came in, never twice at a time for one Repo.
  - A refresh starts 300 ms after the last event, and at most 2 s after the first one.
  - The next event-driven refresh starts no sooner than 2 s, or 4 times the duration of the last refresh, after that refresh ended. The largest gap is 60 s.
  - When 3 event-driven refreshes in a row give the same result as before, the gap doubles each time, up to 60 s. A new result or an action of the user sets the gap back.
  - An event of a file that did not change a result before also sets the gap back. The pace remembers the files whose events gave the same result, and in a folder with 5 of them it takes each file as one of them. So a build that writes into an ignored folder makes the gap longer, and a commit, a stage, or a change of a source file in that time is still read after at most 2 s.
  - A refresh that the user asks for (F5, a click, the end of an own operation) starts at once, but it still waits for the one that runs.
  - Only a Repo that a visible Git page shows gets event-driven refreshes. The other open Repo tabs get one status read every 60 s (the `statusRefreshSeconds` setting) while a Git page shows. While no Git page shows, the page starts no git process at all.
  - A watch that fails closes. The 60 s read is the fallback, and the watch starts again after 30 s.

### Why the refresh cannot loop

The 2026-11-10 loop had four parts: a watch saw the writes of a git read, each event started a read, nothing limited the reads at a time, and no read ended. The Git page breaks each part on its own, so one broken guard does not bring the loop back.

1. **No read writes what a watch reports.** The watched names are the list above. With `GIT_OPTIONAL_LOCKS=0` and `diff.autoRefreshIndex=false`, `git status` and `git diff` do not write `index`. With the LFS filters off, no `git-lfs` process runs, so nothing writes `.git\lfs`, and no watch covers that folder. With `core.fsmonitor=false`, no daemon starts. `log`, `for-each-ref`, `cat-file`, `show`, `blame`, `stash list`, and `worktree list` write nothing. A read runs no hook. A test starts each read of the page in a Repo with an LFS file and a watch, and it fails when one watch event comes.
2. **An event does not start a read. It sets a flag.** The pace starts at most one refresh for each Repo at a time, with the gaps above. If a read did write a watched file, the result of the next refresh would be the same as before, and the gap would double to 60 s. The worst case is then one refresh of one Repo each minute.
3. **The runner limits the processes.** At most 6 git reads run in the engine server at a time, whatever asks for them. A seventh waits or fails with `busy`. The 2026-11-10 count of about 10,000 processes is not possible.
4. **Each read ends.** Each read has a time limit by kind, and the limit stops its whole process tree.
5. **Operations do not refresh in a loop either.** An operation writes watched files, and that starts one refresh. A refresh never starts an operation: the automatic fetch runs on a timer, never on an event.
6. **The Job is the last guard.** The engine server Job still stops at 200 processes and 8 GiB.

### Sessions in the same Repo

- **`index.lock`:** a read never takes it, so the page never blocks the git of a Session. An operation that meets the lock of a Session fails fast with `locked`, and the page says so.
- **HEAD moves:** the `head` and `refs` flags refresh the page. An operation that was prepared on the old HEAD stops at its precondition.
- **The working tree changes:** the `tree` flag refreshes the status. A stage or a discard of a hunk or of lines carries the text of the lines that the user saw. The server builds the patch from the diff of that moment, and it refuses when those lines are no longer there.

### Commit graph

1. `git log` runs in the read lane as a stream, with one record for each commit: the ID, the parents, the author, the dates, the subject, and whether a body follows. The order, the refs to show, and the filters are the log query of the Repo. The largest count is the `maxCommits` setting (50,000).
2. A worker thread of the server half (`extensions/git/server/log-worker.ts`) parses the stream and gives each commit its lane: the column of its node, its color, and the lines that cross its row. It keeps the result as a log snapshot with an ID. The engine server keeps at most 2 snapshots for a Repo and 6 in all.
3. The named data `log` holds only the head of the snapshot: its ID, the count so far, and whether the read is done. So the list can show the first rows while the rest still loads.
4. The UI draws a virtual list with rows of one height. It asks for the rows of the visible window with the action `logRows`, 200 at a time, and it keeps what it got for the snapshot.
5. A change of the refs makes a new snapshot. The UI keeps its selection and its scroll place by commit ID.
6. Measured on a large Unity Repo (about 3,000 commits, more than 200 branches and tags): the log read takes 82 ms and gives about 0.6 MB. A change count for each commit is not part of the log: `--shortstat` for 400 commits took 13.5 s there.

### Data between the engine server and the UI

- All data and actions are in `extensions/git/shared.ts`, with their schemas. The field lists are in the [Git build plan](../git-build-plan.md#contracts).
- **Named data** changes by itself and stays small: `tabs`, `offers`, `operations`, and `prompts` for all Repos; `repo`, `refs`, `status`, and `log` for one Repo (the key is the Repo ID). The engine server sends a value only when it differs from the last one.
- **Actions** answer one question or start one operation: `logRows`, `commitDetails`, `fileDiff`, `tree`, `fileText`, `search`, and one action for each Git operation.
- **Bytes** do not go over the WebSocket. The route `GET /git-blob` gives the bytes of a file at a commit, in the index, or in the LFS store, for image diffs and for "Save as". It follows the three request checks, it reads through the read lane, and it never starts `git-lfs`: it reads the LFS object file itself.
- **Long work** needs no new message kind. An operation is a row of `operations` with its progress and its output tail, and the action `cancelOperation` stops it. A long read (a search in diffs, a blame) is an action that answers with a job ID, and its parts come as named data for that key.

### Store

- **Core:** `git_operations` (a core migration of G2.1). It has no `session_id` column.
- **Extension tables** (`ext_git_*`): the open and the closed Repo tabs with the view state of each Repo; the state that all worktrees of a repository share (pinned and hidden refs, the recent commit messages, the local custom commands); the recent searches; and the workspaces.
- **Settings:** the values of `settings.json` under `extensionSettings.git`. The defaults are the values that the user has in the Fork app.
- **Page state:** the Tab keeps the Repo and the view of its Git page. So Back, Forward, and a restart bring them back.
- The Harness writes nothing into a Repo but what git writes, and it never changes the files of the Fork app. It reads `%LOCALAPPDATA%\Fork\settings.json` to offer the Repo tabs of the Fork app.

### Credentials and prompts

- **No secret in the Harness:** the Harness keeps no password, token, or key. The credential helper of the user (Git Credential Manager on this PC) and the ssh agent keep them.
- **Git Credential Manager** shows its own sign-in window when it needs one, only for an operation that the user started. An automatic fetch runs with `GCM_INTERACTIVE=never`. When it needs a sign-in, it fails without a window, and the Repo tab shows "Sign in needed" until a fetch by hand works.
- **Other prompts** (a password with no credential helper, the passphrase of an ssh key, the question about a new host key) reach the git helper. The page shows the text of git with the operation that asks. The answer goes to git and stays nowhere.
- **Hooks** run as git runs them. Their output goes to the Activity log.

### The git helper

- **One program**, `server\git-helper.exe`, from `server/src/git/git-helper.cs`, compiled as the other C# helpers. Git starts it as the askpass program, the editor, and the sequence editor.
- **Link:** the runner gives each operation a one-time token and the address of the route `POST /git-helper` in two environment variables. The helper sends its kind (`askpass`, `editor`, `sequence`), its argument (the prompt text or the path of the file), and the token. It waits for the answer, prints it or exits with the code that the answer names, and ends. The token dies with the operation. A request with no live token gets 403.
- **Interactive rebase:** the dialog gives the whole todo list and each new message to the server before the operation starts. When git starts the helper as the sequence editor, the server writes the todo list into the file of git, and the helper exits with 0. When git starts it as the editor for a reword or a squash, the server writes the planned message. No dialog opens in the middle of the rebase.
- **A message that the page did not plan** (a merge commit after a conflict, `rebase --continue`) becomes a prompt of the kind `editor`. The page shows the text in a dialog, and the operation waits. Cancel there ends the editor with a nonzero code, and git stops as it does for an empty message.
- **No answer:** when the UI is not connected, a prompt waits. When the operation is automatic, the helper fails at once. So no automatic work ever waits for a person.
