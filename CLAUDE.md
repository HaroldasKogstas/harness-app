# Harness

A personal app that runs and manages Claude Code Sessions in one place. Tickets and the spec cite the items of the first wishlist of the user by number ("item 12"): the item table in `docs/spec/v1/scope.md` lists them. Name things with the terms in `GLOSSARY.md`.

## Current phase: build v1

The v1 spec is done: `docs/spec/v1.md` is the overview and index, and `docs/spec/v1/` holds the area files. It closed the map [Map: Harness v1 spec](https://github.com/HaroldasKogstas/Harness/issues/1).

1. **Now:** build v1 slice by slice from the tracking issue [Build: Harness v1](https://github.com/HaroldasKogstas/Harness/issues/33). Before you build or pick a slice, read its build rules and its build order: they say how to work a slice and which slice is next. v1 is built when every slice is closed.
2. **After v1 is built and tested:** chart the Later map with the `run-wayfinder` skill, from the Later list in `docs/spec/v1/scope.md`. The user wants every Later item built before daily use.

- **Before a product or architecture decision**, read the standing constraints in `docs/spec/v1.md` and the area file of the topic. The spec is the record: where an older ticket or ADR differs, the spec holds the later decision.

## Code layout

npm workspaces, all TypeScript, except the Recycle Bin helper, the process helper, the folder size helper, the git helper, the system sampler, and the Explorer window helper in C#. The tests run the `.ts` files directly on Node 26. The Harness runs only from a numbered build: `npm run build` bundles each part with rolldown (Vite for `ui`) into `builds\<n>\` of the data folder. It compiles the six helpers with the C# compiler of the .NET Framework that ships with Windows, into `server\recycle-bin.exe`, `server\processes.exe`, `server\folder-sizes.exe`, `server\git-helper.exe`, `server\system-stats.exe`, and `server\explorer-window.exe` of the build.

| Folder | What it holds |
|---|---|
| `protocol/` | The core messages and their schemas, the chat view model types (`chat.ts`), the type of the preload bridge, the pipe messages, the config code module (`config.ts`: data folder, port, pipe name, Claude folder), the settings schema (`settings.ts`, with the zoom steps), the Tab state (`tabs.ts`), the Tab groups and their split layout (`tab-groups.ts`: the pure rules of split, move, close, resize, and restore), the launch options of a new Session (`launch.ts`), the builds code module (`builds.ts`: `build.json`, `current.json`, the start command of a part, the paths of the C# helpers and their compile, the keep rules, and the apply record `applies.json`), the clean environment of a child process (`environment.ts`), the file replace that retries a rename that Windows refuses for a moment (`files.ts`), the search query (`search.ts`: the kinds of the Search scope, the query schema, and the query parser), the key map (`keys.ts`: the one table of keys, the key match by physical key, the conflict check, and the Terminal routing call), the pipe client (`pipe-client.ts`: the hello with the token of the token file, the wait for `server-ready`, and the token compare), the line splitter, and the log |
| `extension-api/` | The contract for Extensions |
| `host/` | The Session host, with its child list (`child-list.ts`) |
| `server/` | The engine server core: HTTP and WebSocket, the engine driver, the pipe link to the Session host, the side store (`side-store.ts`, `migrations.ts`), the Tab store with the history of each Tab (`tabs.ts`), the collapsed and "Show more" state of the Sidebar Projects (`project-views.ts`), the Harness Sessions of this run (`engines.ts`), the New Session defaults and launch options (`new-sessions.ts`, `engine-defaults.ts`, `launch-store.ts`), the worktree of a new Session and its record (`worktrees.ts`), Folder trust (`trust.ts`), the one Fork action on `forkSession()` with the Fork links (`fork.ts`), the one rename action on `renameSession()` (`rename.ts`), the move of a Session to another Project (`moves.ts`), the rewind targets and the rewind point of each Session (`rewind.ts`), the Session menu actions that run a program (`session-actions.ts`: Open in the Claude app, Show in Explorer), the `settings.json` watcher, the Builds list and its watcher (`builds.ts`), the transcript reader with its watcher and line events (`transcript/`), the Session list (`sessions/`, with the worker thread of its full reads, the links of each Session, and the names that the Harness makes with a short model call in `made-names.ts`), the Claude app data (`app-data/`: the place lookup and the app record reader with its watcher), the session registry (`registry/`: the tolerant reader with its folder watcher, the live check and the parent walk through the process helper `processes.cs`, and `claude agents --json` as the fallback and the cross-check), the Harness events (`harness-events.ts`), the open-elsewhere rule with the processes that Open here anyway accepted (`elsewhere.ts`), the Session states (`states/`: one state for each Session from its Engine, or from the registry, the transcript tail, and the app record; the seen rule with Unread, Away, and the read and completed marks in `states/seen.ts`), the Marks of Sessions and Projects (`marks.ts`), the usage record (`usage/`), the context data of each Session with the auto-compaction point of each model (`context.ts`), the search index and the search call (`search/`, with the worker thread that owns `search-index.db` and runs the queries), the chat view model and the live chat of each open chat view (`chat/`), the Recycle Bin helper (`recycle-bin.cs`) with the code module that runs it (`recycle-bin.ts`), the folder size helper of the Storage walks (`folder-sizes.cs`) with the code module that runs it (`folder-sizes.ts`), the git code (`git/`: the guarded runner with its read lane (`runner.ts`) and its operation lane with the record of operations (`operations.ts`), the Repo watch and its pace (`repo-watch.ts`, `pace.ts`), the `repos` core service for Extensions (`repos-service.ts`), the blob route (`blob.ts`), and the git helper for the prompts and the editors of git (`git-helper.cs`, `helper.ts`); every git process of the Harness starts through the runner), the Start command and the settings of a Project (`start-commands.ts`, `project-settings.ts`), the Terminal Tabs (`terminal-tabs.ts`), the Keep going switch that wakes an idle Session (`keep-going.ts`), a short Claude run with no Session (`claude-ask.ts`), the run of an allowed program such as `gh` (`programs.ts`), the output rate of each Engine for the `output` core service (`output.ts`), and the system sampler of the CPU, memory, GPU, network, and disk numbers (`system-stats.cs`) with the `system` core service that runs it and keeps 60 minutes of history (`system/`) |
| `ui/` | The UI shell: React, Vite, and Tailwind CSS. `keys.tsx` holds the key dispatcher, the key parts, and the key hint. `TabStrip.tsx` holds the Tab strip and the ▾ Tab list. `TabGroups.tsx` holds the split view of the Tab groups: their places, the drop preview, and the dividers. `Sidebar.tsx` holds the Pinned, Project, and Archived Modules, the folds, and the Session rows with their Flairs, `sidebarView.ts` the sorts and the filter rule, `SidebarFilter.tsx` the filter field, `ViewMenu.tsx` the view menu, `StateDot.tsx` the state dots, and `SessionMenu.tsx` with `sessionMenu.ts` the Session menu, the Tab menu, the Project menu, and Info, and `MoveDialog.tsx` the Move to Project dialog. `chat/` holds the chat view: its rows, the Markdown renderer, the snippet of text with its Wrap and Line numbers toggles (`Snippet.tsx`), and the chat link of the WebSocket. `SettingsPage.tsx` holds the Settings page: its sections, the filter box, the changed marks, and the Keys and Builds sections. Shared parts that the core UI and the Extensions both use: the form controls (`controls.tsx`; the style check refuses a native select, radio, checkbox, range, or date input), the wait and the busy button (`Wait.tsx`), the one Spinner with the library of animations (`Spinner.tsx`), the sortable column header and the sort menu (`sortable.tsx`), the dialog frame (`Dialog.tsx`), and the diff view (`diff/`). `TerminalTab.tsx` holds the Terminal Tab. `GlyphWater.tsx` holds the glyph water background of the New Session form, and `impulse.ts` the glow impulse of a part that becomes active. |
| `window/` | The Electron shell, its preload bridge (`preload.ts`), its Starting page, the restore of the saved bounds from the window file (`placement.ts`), the dev-only window switch with the dev-only clipboard file (`dev-windows.ts`), the start of the Session host outside the process tree of the window shell (`host-start.ts`), the tray icon images (`tray-icon.ts`), the Away state from `powerMonitor` (`away.ts`), and the Explorer window helper (`explorer-window.cs`) with the code module that runs it and places the Explorer window (`explorer.ts`) |
| `extensions/` | The built-in Extensions, one folder each: `shared.ts`, `server.ts`, `ui.tsx`, and tests. The build makes their list. The `add-extension` skill holds the recipe. The Git page is the `git` Extension, with its own `server/`, `ui/`, and `schemas/` folders: its spec is `docs/spec/v1/git.md`, and its architecture is `docs/adr/0012-git-page.md`. |
| `tools/` | `check.ts`, the import rules, the build tool, the fake Engine, the fake Recycle Bin helper, the fixture tool, and the public copy tool (`public.ts`) |
| `test/` | Fixtures, test helpers, the sample Extensions, the Playwright smoke tests, and the live suite |

## Side store and settings

- A slice adds its tables and columns as the next numbered migration in `server/src/migrations.ts`. A migration only adds: `CREATE TABLE`, `CREATE INDEX`, or `ALTER TABLE ... ADD COLUMN`. A new column has a default or allows NULL.
- A table that holds rows per Session goes into `sessionTables` in `server/src/side-store.ts`. An app rewind moves the rows of each listed table to the new Session ID, and the Delete cleanup reads the same list. A test fails when a table with a `session_id` column is not in the list.
- An older build must work on a newer side store. So a query names its columns, and a row write uses `INSERT ... ON CONFLICT DO UPDATE` with only its own columns, never `INSERT OR REPLACE`.
- A slice adds its settings keys, with their defaults, to the schema in `protocol/src/settings.ts`. `settings.json` holds only the values that you changed.

## Commands

- `npm run build`: make the next numbered build, with its Node and Engine copies, and make it the current build. If the window shell does not run, the build also puts its window shell into `window\`. A Harness that runs keeps its build until `npm run quit`.
- `npm start`: start `window\Harness.exe` of the data folder. It runs the current build. Its first start writes the Start menu shortcut.
- `npm run quit`: stop the Engines, the engine server, and the Session host at once, and then the window shell. A closed window hides to the tray and stops nothing.
- `npm run apply`: check, build, and switch the running Harness to the new build with the smallest restart. A bad build rolls back to the last good build. A Session inside the Harness uses it to run its own change; the `harness-dev-loop` skill holds the recipe.
- `npm run restart -- <server|window|all>`: ask the Session host to restart the engine server (the Engines keep running), the window shell, or all parts, and return at once. `all` is a Full restart: it waits until no Session is busy, and the window shows the busy Sessions.
- `npm run keep-going -- <on|off|status> [--session <id>]`: set or read the Keep going switch of a Session of the Harness that runs. With no `--session`, it finds the Session of the Engine that the command runs in. While the switch is on, the Harness sends a Prompt to the Session after 10 idle minutes, also after a Full restart. A Session that does long work with nobody at the PC turns it on at its start and off at its end.
- `npm run phrases`: make the Activity phrases of this PC the default list of the repo. It reads `activityPhrases` of the `settings.json` of the data folder (it honors `HARNESS_DATA_DIR`), writes the list to `protocol/src/activity-phrases.ts`, and commits only that file. With `-- --push` it also pushes. It stops when the list is the same, or when the file has other changes. The app has no button for it.
- `npm run check`: strict TypeScript, the import rules, and all Vitest tests. The git pre-push hook runs it.
- `npm run smoke`: the Playwright smoke tests. Each runs a test instance on the fake Engine, from a build in the data folder of the test instance. One run at a time on this PC: a second run waits for the lock `harness-smoke.lock` in `%TEMP%` (`tools/smoke-lock.ts`), a dev-time measure while v1 is built.
- `npm run test:live`: the real Engine on a scratch Project in `%TEMP%`. It uses plan tokens, so run it only when the user asks. It records the run for `npm run fixture`. It also runs the Recycle Bin test.
- `npm run test:live -- recycle-bin`: only the real Recycle Bin helper. It uses no tokens. It moves temp files to the real Recycle Bin, finds them there through the Shell, and restores them. It needs one free drive letter for a `subst` drive. Never point the helper at a real file.
- `npm run check` never moves a file to the real Recycle Bin: the build test gives the real helper an empty list. Tests of the engine server use the fake helper (`tools/fake-recycle-bin.ts`), which moves files into a bin folder of the test.
- `npm run fixture -- <file.jsonl> <path in test/fixtures>`: copy a transcript or a recorded run, with all text and each ID replaced.
- `npm run public`: scan the tracked files of `master` and make a preview commit of the public copy, on the local ref `refs/public/preview`. With `-- --push` it pushes the commit to the public repo and records it on `refs/public/main`: push only when the user asks, because a pushed commit stays public. [Public copy](#public-copy) gives its rules.
- Merge gate: `npm run check` and `npm run smoke` pass before each merge into `master`.

## Test instances

- `test/helpers/instance.ts` makes a test instance: its own `HARNESS_DATA_DIR`, with a `settings.json` that gives `port`, `pipeName`, and `claudeFolder`. It never uses port 47800 or 8765.
- A test instance also has its own `LOCALAPPDATA`, `APPDATA`, and `TEMP` (`instance.env`). While `HARNESS_DATA_DIR` is set, the Session host gives these three to the engine server, so the engine server never reads the real Claude app data. Put fixture app records in `<LOCALAPPDATA>\Claude-Data\claude_<id>\claude-code-sessions\<accountUuid>\<orgUuid>\`. A test instance with its own Claude folder also has its own home folder (`USERPROFILE` and `HOME`), so the engine server never reads the real home folder or the real global git config. A test of the Git page uses fixture Repos (`test/helpers/git-repo.ts`) with a remote that is a folder on this PC, never a real Repo and never a real remote.
- `instance.build()` runs `npm run build` into the data folder of the test instance, and `launchWindow` starts `window\Harness.exe` from there. The `APPDATA` of the test instance keeps its Start menu shortcut out of the real Start menu.
- `launchWindow` sets `HARNESS_DEV_WINDOWS_OFF_PRIMARY=1`, a dev-only switch while v1 is built: the window opens on a display that is not the primary display, stays inside the work area of that display (a larger size or a move to another display is undone), shows inactive and cannot be activated (`focusable: false`: no taskbar button, no Alt+Tab entry, and Windows never gives it the keyboard focus of the user), opens DevTools in an inactive window there, writes a start error to stderr, not to a dialog, and makes no tray icon and no Windows notification (the tray state goes to the window log). It also sets `HARNESS_TEST_NO_AWAY=1`: the window shell never reads the idle state of the PC, so a test window is never Away while you are away from the PC. It also sets `HARNESS_DEV_SOUND_FILE` and `HARNESS_DEV_NOTIFY_FILE`: each Alert sound and each Windows notification goes to `dev-sounds.txt` or `dev-notifications.txt` of the data folder, never to the speakers or the Windows notification center. It also sets `HARNESS_DEV_CLIPBOARD_FILE`: each copy goes to `dev-clipboard.txt` of the data folder, never to the real clipboard (read it with `clipboardText()`). A test instance (`HARNESS_DATA_DIR` set) never writes the autostart entry. #190 removes the dev-only switches.
- `HARNESS_ENGINE` points the engine server at another Engine. The fake Engine (`tools/fake-engine.ts`) replays `fake-engine-run.jsonl` from the Claude folder of the test instance, and it writes the transcript of the run there. For `agents --json`, it prints `fake-agents.json` of that Claude folder (else `[]`), and it deletes the registry files of ended processes, as the real start-up does.
- In a smoke test, close the window with `launchWindow(...).close()`. It quits the Session host before Electron, because the detached Session host holds the standard handles of the window.

## Real Session data

`~/.claude/projects` and the Claude app's data folders hold the user's real Sessions. In research and tests, read them or work on copies, so they stay unchanged.

Run `claude agents --json` only on a copy of the session registry, through `CLAUDE_CONFIG_DIR`: its start-up can rewrite `~/.claude.json` and delete registry files.

## Public copy

The repo has a public copy. `npm run public` gives it the tracked files of `master` as one commit, with no history of this repo. So each tracked file of `master` is public.

- **Made-up data:** each name, path, and text in a tracked file is made up, or it is about the Harness. Write `C:\work\demo`, a Project such as `demo-game`, and a Prompt such as "Fix the build". The user name, the paths of this PC, and the names and texts of the real Projects, Sessions, branches, and Prompts of the user stay private.
- **The scan:** `npm run public` stops when a tracked file holds a term of the deny list, a key, or the ID of a real Session, and it names the file and the line. Replace the data in that file. The deny list is `deny` in `public.json` of the data folder, with the public repo (`remote`) and the author of the commits (`name`, `email`).
- **Private:** the history, the issues, and the `research/*` and `prototype/*` branches. They can hold real data.
- **Publish:** features go only into this repo. The public repo gets one snapshot commit for each publish, in a Session that the user starts for it. The `publish-public-copy` skill holds the recipe.

## Git

- Work on a feature branch. When the change is done, merge it into `master` and push to `origin`. A PR is optional.
- `research/<name>` branches hold research findings. They stay unmerged.

## Agent skills

### Issue tracker

Issues live in GitHub Issues for `HaroldasKogstas/Harness` (`gh` CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

In `GLOSSARY.md`, **Module** is a UI block. So when `codebase-design` says "module" for a unit of code, say "code module". A unit of feature code is an **Extension** (`docs/adr/0006-core-extensions-and-builds.md`).
