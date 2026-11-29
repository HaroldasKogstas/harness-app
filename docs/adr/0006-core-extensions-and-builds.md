# The Harness is a small core with Extensions, and it runs from numbered builds

Item 6 says that Claude will change the Harness very often, and the Self-editing constraint says that this happens from Sessions inside the Harness. So the code is a small core plus Extensions. An Extension is one folder per feature area, and it plugs in through one contract, `extension-api`. That contract is also the Later plugin API. The Harness runs from numbered build folders that never change. `npm run apply` switches to a new build only when its checks pass and the build starts. Otherwise the last good build runs again, and the core alone can still start and continue a Session and roll back.

## Considered Options

- **One folder per part (`server/`, `ui/`) with lists of Modules and pages:** this is simpler at first. But one feature spreads over 3 folders (server, messages, UI), and the Later plugin API becomes a second contract.
- **One npm package per Extension:** each one needs its own `package.json` and build config, for no gain. Extensions are plain folders.
- **A file watcher that rebuilds and restarts on each save:** an agent edits many files in a row, so a watcher restarts on half-done code.
- **Run from the source tree, or Vite hot reload in the daily window:** a broken edit then breaks the window that holds the Session that must fix it ([ADR 0002](./0002-session-host.md)).
- **Only `master` builds can run:** this is safer, but you cannot try a change before the merge. The Builds list shows the branch of each build instead.
- **All messages in the `protocol` package, as [ADR 0003](./0003-harness-stack.md) said:** a new Extension then must edit the core. So each Extension defines its own message schemas.
- **pnpm:** it saves about 0.7 GB per worktree through hard links, but it is one more tool. npm stays.
- **GitHub CI:** the checks run on this PC before each merge and push.

## Consequences

- **Packages** (npm workspaces):
  - `protocol`: the core messages, their schemas, and the envelope for the data and actions of Extensions.
  - `extension-api`: the contract for Extensions.
  - `host`: the Session host.
  - `server`: the engine server core.
  - `ui`: the UI shell.
  - `window`: the Electron shell and its rescue page.
  - Next to them: `extensions/<name>/` (`ui.tsx`, `server.ts`, `shared.ts`, tests), `tools/` (build, apply, fake Engine, fixture tool), and `test/` (fixtures, smoke tests).
- **Core:** the core is what you need to start and continue a Session, and to roll back, with every Extension off. That is Tabs, the Sidebar, the chat view with a plain view of each message kind, the Prompt box, permission prompts and questions, the New Session page, the terminal pane, and the Settings page with the Builds list. The core owns the processes, the stores, and the Session state.
- **Extensions:** they hold all other features: every status line and Session rail Module, Search, Stats, Storage, the Fork tree, the Inbox and its sounds, rich tool cards, diff review, and export and import. The data under Search and Stats is core, because the core owns the stores: the search index and the one search call, the usage record, and the Limit readings with their `/usage` run. Only the Search page and the Stats page are Extensions. So Find in page, the 5-hour and Weekly Modules, and the Inbox work also while those Extensions are off.
- **What an Extension adds:** its UI half adds Modules (in the Sidebar, the Session rail, the status line, or the summary area of the New Session page, where the Stats summary goes), pages (with a Sidebar button that can show a count), chat renderers, commands (a slash name, a Session menu item, or keys), actions on the New Session page, a settings section, a pane beside the chat, a chat header item, a Turn-end item, and a tray item. Its server half adds named data (for one Session or for all), actions that its UI half calls, and its own side store tables. This is the full v1 list: diff review ([How does the Harness show what a Session changed?](https://github.com/HaroldasKogstas/Harness/issues/26)) needs the pane, the chat header item, and the Turn-end item, the Inbox ([Which events show in the Inbox and play a sound?](https://github.com/HaroldasKogstas/Harness/issues/21)) needs the tray item and the side store table, and Import Session ([How do Session export and import work?](https://github.com/HaroldasKogstas/Harness/issues/23)) needs the New Session page action. After v1, a new kind joins the contract only when two Extensions need it. The user confirmed this list and the core data above on 2026-10-30, while the v1 spec was written ([Code layout](../spec/v1/architecture.md#code-layout)).
- **Server half:** it runs in the engine server, through an async API. So a Later move into a worker thread needs no change to the Extension.
- **Off switch:** each Extension has an on/off key in `settings.json`. The Settings page lists the Extensions with a switch, and the Later plugin manager builds on this list.
- **Later plugin API** (the "Plugin and panel API" of the v1 cut): the engine server loads user Extensions from a folder at run time. Built-in Extensions come from a list that the build makes.
- **Messages:** each Extension defines the schemas of its data and actions in its `shared.ts`. The engine server checks every message against its schema, as in ADR 0003.
- **Import rules:** `npm run check` enforces them. An Extension imports only `extension-api` and its own files, never another Extension. The core never imports an Extension. UI code and server code never import each other. `host` imports only `protocol`.
- **Error isolation:** each Module, page, and chat renderer renders in its own error boundary, and each server call of an Extension is guarded. A broken Extension shows an error in its own place, and the rest of the Harness keeps working.
- **No fixed paths:** the Claude folder, the Harness data folder, the port, and the pipe name come from one config. So tests and a test instance never touch the real Sessions. One variable, `HARNESS_DATA_DIR`, moves the data folder, and the `settings.json` in that folder gives the port, the pipe name, and the Claude folder ([Which settings and keyboard shortcuts does the Harness have?](https://github.com/HaroldasKogstas/Harness/issues/32)).
- **What outlives a build only adds:** side store tables and columns (ADR 0003), `settings.json` keys, and the messages of the Session host pipe. Each part ignores what it does not know. So the last good build, and a running Session host with older code, still work after any new build.
- **Build:** `npm run build` makes `%LOCALAPPDATA%\Harness\builds\<n>\` and never changes it again. The folder holds the bundled code of all parts and `build.json`: the branch, the commit, a flag for uncommitted changes, and the versions of Node, Electron, the SDK, and the Engine. The build also fills `runtime\` and `engines\` (ADR 0003). One file names the current build and the last good build. The Harness keeps the last 10 builds and every build that a process still runs. Any branch or worktree can build.
- **Harness.exe:** there is no installer. The Electron app is in `%LOCALAPPDATA%\Harness\window\`, with a Start menu shortcut. A new window shell replaces it while the window shell process is stopped. A closed window only hides in the tray ([ADR 0008](./0008-tray-and-lifecycle.md)).
- **Apply:** `npm run apply` runs `npm run check`, builds, and asks the Session host to switch. It waits and prints the result: the new build runs, or the error, the log tail, and the build that runs again. It does the smallest restart that the change needs:
  - A UI change reloads the window.
  - An engine server change restarts the engine server. The Engines keep running (ADR 0002).
  - A window shell change stops the window shell process and starts the new one.
  - A Session host change waits for a full restart when no Session is busy. The command returns at once, so the turn that ran it can end.
  - Tabs and Drafts survive each step.
- **Good build:** the engine server answers, and the window shows the UI shell, in time. Otherwise the Session host starts the last good build again. This makes the ready rule of ADR 0002 stricter.
- **Rescue page:** if the UI fails later, the window shows its own page with Roll back and Retry. This page is not part of the UI build, so a bad edit never locks the user out.
- **Builds list:** the Settings page lists the builds (number, branch, commit, time, good or failed), with Apply and Roll back.
- **Session host requests:** Apply, Roll back, Restart (the engine server, the window, or all parts: a full restart with the Session host, as in ADR 0002), and Status. The Builds list, `npm run apply`, and the tray ([How do the parts of the Harness start and stop?](https://github.com/HaroldasKogstas/Harness/issues/31)) use them. The Session host runs them one at a time.
- **No file watcher and no hot reload.**
- **Tests:**
  - `npm run check` runs strict TypeScript, the import rules, and all fast tests (Vitest). A failed check stops `apply`.
  - Core tests go through the interface of each big core part, with fixture files and temp folders: the transcript reader, the Session list, the side store, the usage record, search, and the Session host.
  - Engine driver tests use a fake Engine that replays recorded runs through `spawnClaudeCodeProcess`. No test in the default suite uses tokens.
  - UI tests render Modules, pages, and chat renderers from message fixtures.
  - A few Playwright smoke tests run a full test instance: its own data folder, port, and pipe, fixture transcripts, and the fake Engine. They also give Claude screenshots of a UI change.
  - A live suite with the real Engine on a scratch Project runs only on an SDK bump, and only when the user asks.
  - Each bug fix comes with a test that fails before the fix.
- **Fixtures:** a tool copies a real transcript into `test/fixtures/`. It replaces all the text and keeps the structure, because transcripts can hold secrets and the repo is on GitHub.
- **Merge gate:** `npm run check` and the smoke tests pass before each merge into `master`. A git pre-push hook also runs `npm run check`.
- **Recipes:** `CLAUDE.md` gets a short map of the layout and these rules. Project skills in `.claude/skills/` hold the recipes: `harness-dev-loop` (check, build, apply, verify, merge, push) and `add-extension` (a Module, a page, a renderer, data, an action).
- **Worktrees:** each worktree runs its own `npm install`, about 0.7 GB and 1 minute.
- **Words:** "Module" is only the UI block of `GLOSSARY.md`. A unit of feature code is an Extension. In design talk, a unit of code in the `codebase-design` sense is a "code module".
- **Libraries:** the build picks them, as ADR 0003 says. This ADR names only Vitest and Playwright, for the test approach.
