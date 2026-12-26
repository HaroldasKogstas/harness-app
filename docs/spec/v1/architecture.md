# Architecture and lifecycle

This file states how the Harness is built and how its parts run. It covers the parts and their processes, the Engine, the Session host, restarts, reattach, and cut-off turns, the engine server, request security, the stores and files, the code layout with its Extensions, the builds, the tests, and the lifecycle from the start to a Quit. The other area files state what each feature does. This file states where each feature runs and how it survives a restart.

## Parts

The Harness has four parts. All four are TypeScript, with shared types across the parts. Three parts are processes: the window shell, the Session host, and the engine server. The UI runs in the page of the window shell.

The Self-editing constraint sets this shape. You change the Harness from Sessions inside it, and a reload or a restart of the Harness must never kill or lose a running Session. So a small Session host holds every process of a Session, and the other parts can restart while the Sessions continue.

| Part | Runtime | Package | Started by | What it does |
|---|---|---|---|---|
| Window shell | Electron 45, or a later supported major | `window` | You (the Start menu shortcut or `Harness.exe`), or autostart at Windows sign-in | It shows the window and the tray icon. It starts the Session host. It sets the token cookie and loads the UI from the engine server. It shows Windows notifications, and the native open and save dialogs, for the UI. It gives the UI the path of a dropped file. It copies and saves an image for the image menus. It has its own Starting page and rescue page, and it keeps the window file. It holds no other logic. |
| UI | React, Vite, TypeScript, and Tailwind CSS, in the page of the window shell | `ui`, and the UI half of each Extension | The window shell loads it from the engine server. | It draws all that you see. It plays the Alert sounds. It keeps running while the window is hidden. |
| Session host | Node 26 LTS | `host` | The window shell, outside its own process tree | It holds the engine server, every Engine, every Terminal, and every `!` command. |
| Engine server | Node 26 LTS | `server`, and the server half of each Extension | The Session host | It drives the Engines through the Agent SDK. It serves the UI. It owns the stores and the Session state. |

The Session host holds these child processes for the engine server:

| Child process | What it is |
|---|---|
| Engine | One `claude.exe` from `engines\<version>\`, which the Agent SDK in the engine server drives over stdio |
| Terminal | One shell or Claude Code CLI in a PTY, for the terminal pane |
| `!` command | One shell command from the Prompt box |

The engine server starts helper processes of its own: the Recycle Bin helper, for each Delete ([Recycle Bin helper](#recycle-bin-helper)), the folder size helper, for each walk of the Storage page and for the watch of each Project in which a Session runs ([Folder size helper](#folder-size-helper)), the system sampler, while a system Module shows ([System sampler](#system-sampler)), and the Admin helper, while a Session or a New Session form has Admin mode on ([Admin helper](#admin-helper)).

The parts use these links:

| From | To | Link |
|---|---|---|
| UI | Engine server | HTTP and one WebSocket on `127.0.0.1:<port>`, with the token cookie |
| Window shell, engine server, `npm run apply`, and `npm run restart` | Session host | The named pipe. The first message of each client holds the token. |
| UI | Window shell | One preload bridge, which the preload script of the window shell gives the page. It carries the tray state, the Windows notifications, show and hide of the window, the native open and save dialogs, the path of a dropped file, Copy image and Save image, the Away state, the Autostart entry, a play call for the sound fallback of the Alerts, and the window buttons and the zoom, and whether the window shows (not hidden and not minimized). The preload script also gives the sign of life of the page ([Frozen page](#frozen-page)). It carries nothing else. |
| Scripts | Engine server | HTTP, with the token in a header |

- **Client only:** the window holds no Session, and closing it stops no Session ([Startup and tray](#startup-and-tray)). The UI keeps no state that must outlive a reload, because the engine server sends the full state each time that the UI connects.
- **No bridge needed:** the UI also works without the bridge, as in a browser. So the Later phone UI needs no change to the UI.
- **Builds:** each part runs from a build in `builds\<n>\`, never from the source tree that Sessions edit ([Builds and apply](#builds-and-apply)).
- **Runtime:** the Session host and the engine server run on Node, not on Bun, because node-pty input fails on Bun. npm is the package manager.
- **Local:** the Harness uses no cloud service. The only network call of the Harness parts is the daily version check ([Version notice](#version-notice)). The Engines talk to Anthropic as Claude Code does.
- **One PC:** v1 runs on one Windows 11 PC, with one window.

Sources: [#14](https://github.com/HaroldasKogstas/Harness/issues/14), [#25](https://github.com/HaroldasKogstas/Harness/issues/25), [#31](https://github.com/HaroldasKogstas/Harness/issues/31), [ADR 0002](../../adr/0002-session-host.md), [ADR 0003](../../adr/0003-harness-stack.md), [ADR 0008](../../adr/0008-tray-and-lifecycle.md), [GLOSSARY.md](../../../GLOSSARY.md) (Parts).

## Engine

### The Agent SDK

The engine server runs each Harness Session through the TypeScript Agent SDK (`@anthropic-ai/claude-agent-sdk`), with one Engine process per Session, as the Claude app does. The SDK gives the structured messages that the chat view needs, it runs on the plan login, and Anthropic updates it when the stream-json protocol changes. Features that work only in a terminal run in the terminal pane.

- **Binary:** the Engine is the `claude.exe` that the SDK bundles (package `@anthropic-ai/claude-agent-sdk-win32-x64`, 299 MB), not the installed `claude`. The build copies it into `engines\<Claude Code version>\` ([Builds and apply](#builds-and-apply)). The engine server gives that path to the SDK as `pathToClaudeCodeExecutable`.
- **Version pair:** the SDK version fixes the Engine version, so each pair is a tested pair. An Engine update is an SDK version bump. [#29](https://github.com/HaroldasKogstas/Harness/issues/29) tested SDK 0.3.312 with Engine 2.1.312 on Node 26.13.0. The Harness ships SDK 0.3.355 with Engine 2.1.355.
- **Version display:** the Environment Module of the Session rail shows the Engine version while an Engine runs ([Session rail](window.md#session-rail)). The Claude Code section of the Settings page shows it too ([Settings page](settings-and-keys.md#settings-page)).
- **CLI runs:** the CLI runs that the Harness starts use the same `claude.exe`: the Terminal fallback, dialog runs, subcommands such as `claude auth login`, and helper commands such as `claude agents --json`. So the CLI and the Engine always have the same version. A `claude` that you type in a shell comes from your PATH.
- **Not in the SDK:** agent teams (skipped, [Skip list](scope.md#skip-list)), the dialog commands of the terminal, such as `/plugin` (dialog runs, [Terminal pane](session-view.md#terminal-pane)), the statusLine command (the Harness draws the status line, [Status line](window.md#status-line)), and the browser sign-in of MCP servers (`claude mcp login` in a Terminal). The SDK streams no status line input, so the Harness builds that data itself.

### Login

- **Credential:** the saved `claude auth login`. The Harness never reads, stores, or passes a token. It never uses `claude setup-token`, and it never passes `--bare`, because `--bare` never reads the plan login. The monthly API credits of Max are not a fallback, because the Harness must then hold an API key.
- **Hard lines:** the Harness never calls the API with the token, never fakes the client identity, and serves no other person.
- **Login guard:** before the first Prompt of each Engine, the engine server checks the login. `accountInfo()` must show the plan login (the `initialize` result also gives `account.subscriptionType`, such as "Claude Max") and no API key source. The Engine sends `system/init` only after it gets the first Prompt, so `system/init` is a second check: it must show `apiKeySource: none`. An API key in the settings that the Engine loads (an `apiKeyHelper`, or an `env` key such as `ANTHROPIC_API_KEY`) turns off the plan login: `accountInfo()` then shows that key source and no `subscriptionType`. So the first check stops such a Session before its Prompt goes out ([#177](https://github.com/HaroldasKogstas/Harness/issues/177)). If a check fails, the engine server stops the Session and shows why. The live Turn ends at once with the stop, as it does each time an Engine ends, so the chat view shows no Working timer and Esc does not ask to stop. The Prompt goes back into the Draft of the Session. The Prompt never reached the model, so the Session has no transcript: the next Send starts the Engine as a new Session with the same ID (`--session-id`), not with `--resume`, which fails with "No conversation found". The stop is an Error event in the Inbox ([Inbox events](inbox.md#inbox-events)). Its notice offers Sign in, which runs `claude auth login` in a Terminal ([Sign in](session-view.md#sign-in)). A Turn that fails later because the sign-in ran out gets a Sign-in notice in the chat view ([Sign in](session-view.md#sign-in)).

### Folder trust

- **When it asks:** before the Harness starts the first Engine in a Project whose folder has project settings (`.claude/settings.json` or `.claude/settings.local.json`) or project MCP servers (`.mcp.json`), it asks one time: Trust or Cancel.
- **When it does not ask:** Claude Code's own record in `~/.claude.json` already trusts the folder or its main repo folder, or the side store already trusts the Project. The Harness reads `~/.claude.json` and never writes it.
- **Per Project:** the answer is for the Project, so all worktrees of one repo share it. The side store keeps it.
- **Cancel:** no Engine starts, and the Prompt stays in the Draft.
- **Allow rules:** while its own record does not trust the folder, Claude Code drops the allow rules of `.claude/settings.json`, and also those of `.claude/settings.local.json` when git tracks that file. "Always allow" writes to `.claude/settings.local.json`, which git normally ignores, so its rules work in the next Session too. Your Trust answer covers the rules of both files, but it does not change the record of Claude Code. So at each Engine start in a Project that only the Harness trusts, the engine server gives the allow rules of both files to the Engine as `allowedTools`. A deny rule and an ask rule still win, and Claude Code still drops a very wide rule, such as `Bash(*)`, in auto mode. With no Trust answer, the Harness gives no rule.
- **Place:** the question shows where the first Prompt goes out: on the New Session page, or at the Prompt box of a Session ([New Session page](window.md#new-session-page), [Prompt box](session-view.md#prompt-box)).

### Clean environment

- Each child process gets your own environment, as a new terminal gets it. The Session host makes this environment ([Environment](#environment)).
- The environment holds none of these variables:
  - the variables of a parent Claude Code process: `CLAUDE_CODE_ENTRYPOINT`, `CLAUDECODE`, the Session ID, and the messaging socket;
  - `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, and `CLAUDE_CODE_OAUTH_TOKEN`, because they outrank the plan login.
- Reason: a Claude app Session passes `CLAUDE_CODE_ENTRYPOINT=claude-desktop` to the processes that it starts. The SDK keeps an inherited value, and the Engine sends it to Anthropic in its User-Agent. Without this rule, a Harness that starts from a Session tells Anthropic that its Sessions are the Claude app.
- **Entrypoint:** it stays `sdk-ts`, which the SDK sets when the variable is absent. The value `cli` fakes the client. So Harness Sessions are not in the CLI `/resume` picker, but `claude --resume <id>` opens them. The side store marks the Sessions that the Harness started ([Origin and Device](sessions.md#origin-and-device)).
- **Claude folder:** when the Claude folder setting is not `~/.claude`, the Session host sets `CLAUDE_CONFIG_DIR` to it for each Engine, Terminal fallback, dialog run, and CLI subcommand that the Harness starts, after it cleans the environment. The engine server does the same for the processes that it starts itself, such as `claude agents --json`. So no Claude Code process of the Harness reads or writes the other Claude folder ([Hand-edit settings](settings-and-keys.md#hand-edit-settings)). The clean environment never passes on a `CLAUDE_CONFIG_DIR` of the parent process. A Fork, a rename, and an import copy set it in the engine server only for their SDK call, one call at a time.

### Engine start

The engine server starts each Engine through `query()` of the SDK, with these options:

| Option or variable | Value |
|---|---|
| `pathToClaudeCodeExecutable` | `engines\<version>\claude.exe`: the Engine of the current build |
| `spawnClaudeCodeProcess` | A function that asks the Session host to start the Engine, or to attach to the running Engine after an engine server restart ([Restarts and reattach](#restarts-and-reattach)). The SDK gives it `command`, `args`, `cwd`, `env`, and `signal`. It returns `stdin`, `stdout`, `kill()`, and the `exit` and `error` events. |
| `cwd` | The folder where the Session runs: the folder of its last `relocated` line, else its start folder. A Fork into a new worktree and an imported Session use the folder that the side store records ([Session list and Projects](sessions.md#session-list-and-projects)). |
| `resume` | The Session ID, for a Session that has a transcript |
| Model, effort, `permissionMode`, `additionalDirectories`, and launch flags | The stored launch options of the Session. A new Session gets them from the New Session page ([New Session page](window.md#new-session-page)). The model and the effort are those of the last reply of the transcript, unless you picked one in the Harness after the request of that reply ([Prompt row](session-view.md#prompt-row)). |
| `title` | The name from the New Session page, if you set one. The Engine then makes no AI title ([Session names](sessions.md#session-names)). |
| `enableFileCheckpointing` | On for every Engine, so that "Restore code" can call `rewindFiles()` ([Forks and rewinds](sessions.md#forks-and-rewinds)) |
| `canUseTool` | It gives each permission prompt and question to the UI ([Chat view](session-view.md#chat-view)). |
| `askWhenAutoModeCannotCheck` | On. When the safety check of auto mode cannot judge a call (the check does not run for the Session, or it gives no verdict, as in an outage), the Engine asks you through `canUseTool` with `autoModeUnchecked`. Without it, the Engine refuses the call, and from Engine 2.1.337 the Turn ends with `is_error`. An allow of such a call is for that call only ([Chat view](session-view.md#chat-view)). |
| `settingSources` | `user`, `project`, and `local`, as in the CLI. So your Claude Code settings, hooks, plugins, skills, and MCP servers load. |
| `includePartialMessages` | On, for the reply in progress and the output tokens of a running Turn |
| `systemPrompt` | Not set. So the Engine uses the minimal default system prompt of the SDK, not the `claude_code` preset. |
| `extraArgs` `append-system-prompt` | The file link text, while the setting "Tell Claude how to name a file" is on ([Settings](settings-and-keys.md#sections-and-settings)). The Engine adds it after its system prompt, so the default prompt does not change. The text: "You run inside the Harness, a desktop app for Claude Code Sessions. The Harness turns a file path in your reply into a link that the user can click, when the file or folder exists. When you name a file or a folder for the user, write its full real path, or a path relative to the working directory, in an inline code span of its own. Do not shorten the path, and do not put a placeholder or an environment variable such as %TEMP% in it." Only the Engines of the Harness get it. A Session in the CLI or in the Claude app does not. The Engine records the system prompt of a Session at its first request and sends that record again on each resume, until a compaction. So a Session that started before the text, or with the setting off, gets the change only after its next compaction, and the prompt cache of a resume stays valid. Where the account does not record the system prompt, the first Turn after a change reads no cached prompt. |
| `plugins`, `pluginDelivery` | The Harness plugin (`plugin\` of the build, `plugin/` of the repo when the engine server runs from source), while the setting "Harness commands for Claude" is on ([Harness commands](#harness-commands)). `pluginDelivery` is `initialize`: the SDK sends the plugin list in the initialize request and starts the Engine with `--await-initialize`, so the command line does not grow. `initializationResult().plugins_applied` reports `true` when the Engine loaded it. |
| `mcpServers` `harness` | The in-process MCP server of the Harness tools for this Session, while the same setting is on ([Harness commands](#harness-commands)) |
| `HARNESS_NEWEST_MODELS` | The path of `newest-models.json` in the data folder, for the hook of the Harness plugin, while the same setting is on ([Newest models](#newest-models)) |
| `CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS` | `1`, so that the Engine sends `session_state_changed` (`idle`, `running`, `requires_action`) |
| `CLAUDE_CODE_RESUME_INTERRUPTED_TURN`, `CLAUDE_CODE_RESUME_INTERRUPTED_TURN_MAX_AGE_MS` | Only by the rule of [Cut-off turns](#cut-off-turns) |

### Harness commands

The Harness gives each of its Engines commands and tools that act on the Harness. They ship in each build, so a new PC needs nothing in its Claude folder. The setting "Harness commands for Claude" (default on) turns them off: an Engine then starts with neither the plugin nor the tools. An Engine that runs keeps what it started with.

**The Harness plugin.** The folder `plugin/` of the repo is a Claude Code plugin with the name `harness`. The build copies it to `plugin\` of the build. The Engine names its skills `harness:<name>`, and the slash menu lists them with their hints. A query after the colon finds them too (`/crew`).

| Skill | Hint | What it does |
|---|---|---|
| `harness:new-session` | `[Project or folder] [task]` | Writes a first Prompt that stands alone, calls `new_session`, and answers with the link of each new Session |
| `harness:find-session` | `[what to find]` | Calls `find_sessions`, reads around the hits, and answers with links `harness://session/<Session ID>?at=<uuid>` ([Session links](session-view.md#chat-view)) |
| `harness:overseer` | none | The role of the overseer of a task, in a few lines: subagents do the work, and the overseer plans, briefs, checks, and answers for the end result. The directive line `/overseer` gives the same text ([Directive lines](#directive-lines)). |
| `harness:harness-overseer` | `[subagent model] [minimum effort]` | The method of an overseer of a batch of work: plan, briefs, build agents in their own worktrees, merge, verify, gate, report, and handoff. The defaults are `opus` and `high`. Only the user starts it. |
| `harness:budget` | none | The rules of a usage budget: how to read it, how to pace the work, what to do when the usage runs too fast, and what to do near the cap. The engine server gives the same text with each budget ([Directive lines](#directive-lines)), and an agent loads the skill again after a compaction. |
| `harness:crew` | `[subagent model] [minimum effort] [subagent count: 1\|2\|3\|4\|5\|6\|8\|10]` | The lead of a crew of subagents: it splits the request, gives the parts to subagents with the model and at least the effort, checks their results, and gives one answer. The count is what the user wants: the lead uses fewer or more when the request needs it, and says why. The defaults are `opus`, `high`, and a count that the lead chooses. Only the user starts it. |

**The Harness tools.** The engine server gives each Engine its own in-process MCP server `harness` (`createSdkMcpServer` of the SDK). So a tool knows the Session that calls it. The tools live in one code module (`server/src/agent-tools.ts`). Each tool answers with short plain text, and a refusal says what to do. The tools `list_devices`, `read_session`, and `send_prompt`, and the reach of all tools over the PCs of the user, are in [Agents on each PC](agents-on-devices.md). An Engine reads the list of the tools at its start. So after a restart of the engine server, such as an update, the engine server tells each Engine that still runs that the list changed (`tools/list_changed`). The Engine then has the new tools at its next step, and its prompt cache stays valid.

| Tool | Input | What it does |
|---|---|---|
| `new_session` | `prompt` (needed), `folder` (a folder path, or a Project name with the lookup of `/move`; default: the folder of the calling Session), `name`, `model`, `effort`, `permissionMode`, `worktree`, `openTab` (default true) | Starts a Session through the start path of the New Session form, with its defaults. With `worktree`, it makes a new worktree as the form does. With `openTab`, the new Session gets a Tab next to the Tab of the calling Session, in its window. The Tab never takes the focus or the active place. The tool returns when the Session starts, with the Session ID, the name, the folder, the transcript path, and the link. It does not wait for the reply. A Start command of the Project runs at the same time, as for a Fork into a worktree. |
| `find_sessions` | `query`, `role` (`user`, `assistant`, `both`), `project`, `sessionId`, `limit` (default 20, at most 50) | Finds the Sessions that hold all the words through the search index (the query form of the Search page: words, "a phrase", `-word`), then reads their transcripts for the messages that hold all the words. Each hit gives the time, the Project, the Session ID, the Session name, the role, the `uuid`, and the text near the match. The Sessions come in the Match order of the Search page, the best first ([Results](search-and-stats.md#results)), and the reads stop when the hits reach the limit. One Session gives at most a quarter of the hits, and in a Session the newest hit comes first. A plain word also matches its other forms ([Query](search-and-stats.md#query)). With `sessionId`, it reads one Session, oldest first; with no query, each message in order. It reads at most 200 Sessions for one call. It only reads. |
| `keep_warm` | `action` (`on`, `off`, `status`; default `on`), `hours`, `minutes`, `sessionId` (default: the calling Session) | Keep warm, as `/keep-warm` ([Keep warm](session-view.md#keep-warm)). The defaults are the settings. |
| `keep_going` | `action` (`on`, `off`, `status`), `sessionId` (default: the calling Session) | Keep going, as `/keep-going` ([Keep going](session-view.md#keep-going)). The harness-overseer skill turns it on at its start and off at its end. |
| `budget` | `action` (`status`, `done`; default `status`), `sessionId` (default: the calling Session) | The budget of a Session ([Directive lines](#directive-lines)). `status` shows each limit with its start, aim, cap, and spend, the time, the 5-hour limit, and the budget lines for the Prompt of a new overseer: they hold what is left of the budget. `done` ends the budget. |
| `move_session` | `target` (a Project name or a folder path), `sessionId` (default: the calling Session) | Move to Project, as `/move` ([Move to Project](sessions.md#move-to-project)). It finds the target with the lookup of `/move`, checks the move now, and runs it when the Session is idle the next time. So the calling Session moves when its Turn ends, and the answer says so. A refusal of the lookup or of the check is the answer. |
| `run_as_admin` | `command` (at most 8,000 characters), `reason`, `shell` (`powershell`, `cmd`; default `powershell`), `sessionId` (a Session on another PC; default: this PC; [Administrator commands on another PC](agents-on-devices.md#administrator-commands-on-another-pc)), `cwd` (default: the folder of the Session), `timeoutSeconds` (default 120, at most 600) | Runs a command with administrator rights through the [Admin helper](#admin-helper), while the user has [Admin mode](session-view.md#admin-mode) on. It answers with the exit code, the time, the output, and the errors, and it says how many processes of the command still run. |
| `screen_prompts` | None | Lists the dialog windows on the screen: an ID, the program, the title, the text, and the names of the buttons. It needs Admin mode. |
| `press_prompt` | `id`, `button` | Presses one button of a listed dialog, with no move of the mouse and no change of the focus. It needs Admin mode. |

The safety rules of `new_session`:

- The permission mode of the new Session is never wider than the mode of the calling Session. From narrow to wide: `plan`, `dontAsk`, `default`, `acceptEdits`, `auto`, `bypassPermissions`. A wider mode becomes the mode of the calling Session.
- A Session that `new_session` started cannot start a Session. The side store keeps the mark (`tool_sessions`), so it holds over a restart.
- At most 10 Sessions that `new_session` started work at one time. One more gets a refusal that names the limit.
- A folder that is not trusted gets a refusal: the user opens it one time himself ([Folder trust](#folder-trust)).

`list_devices`, `find_sessions`, `read_session`, `keep_warm`, `keep_going`, and `budget` never ask for permission. `run_as_admin`, `screen_prompts`, and `press_prompt` do not ask either: they work only while the user has Admin mode on for the Session. `new_session`, `send_prompt`, and `move_session` go through the permission rules of the mode of the Session, as each tool. Its permission card shows the folder in its title and the Prompt in its input.

After an engine server restart, the new engine server attaches to the running Engine with a new MCP server instance of the same name. The SDK initializes that instance on the attach, and the Engine lists the tools again.

- **Launch options and grants:** the side store keeps them for each Session: the model, the effort, the permission mode, the extra folders, the launch flags, and the "Allow for this Session" grants. A resume restores none of them, so each new Engine gets them from the side store. A Fork copies them from its source ([Forks and rewinds](sessions.md#forks-and-rewinds)). An imported Session gets the New Session defaults and no grants ([Export and import](sessions.md#export-and-import)).
- **Changes in a Session:** a change in a running Session updates its stored launch options: a picker of the Prompt row, `/model`, `/add-dir`, and a change that you make in the Terminal fallback ([Prompt box](session-view.md#prompt-box), [Terminal pane](session-view.md#terminal-pane)). Such a change saves no default, because the Harness never writes Engine settings in v1.
- **Grants:** the "always allow" rules that the SDK suggests have `destination: localSettings`. For "Allow for this Session", the engine server changes the destination to `session`, and the side store keeps the grant. Each new Engine of the Session gets the kept grants as `allowedTools` rules, such as `Bash(git push:*)`.
- **One owner:** the engine server runs at most one SDK `query()` for each Session ID. The Session host holds at most one Engine for each Session.
- **When an Engine starts:** only when its Session needs one. That is the next Prompt, a turn that continues by itself, "Open here anyway" ([Open elsewhere](sessions.md#open-elsewhere)), a "Restore conversation" rewind (`resume` with `resumeSessionAt`), and a restart on a new Engine version. Opening a Session, the Session rail, and search start no Engine. Before the first Engine of a Project, [Folder trust](#folder-trust) can ask first.
- **Short Engines:** the `/usage` run of the core is an Engine too. It is not a Session, it writes no transcript, and it ends after its reply ([Limits](search-and-stats.md#limits)). Its ID starts with `usage-`. The Session host ends it when its engine server goes, and a new engine server never reattaches to it.

### Directive lines

A directive line is a line of a Prompt that starts with `/` and the name of a directive. Spaces before it are allowed. The user writes such lines to give the agent a role, limits for its subagents, and a usage budget. The Engine does not know these names: the engine server reads the lines when it sends the Prompt (`protocol/src/directives.ts` holds the table of the names, the parser, and the note).

| Line | What it means |
|---|---|
| `/overseer` | The agent is the overseer of the task. It gets the text of the skill `harness:overseer`. |
| `/weekly <aim>/<cap>` | A budget of the Weekly limit. A plain number is a count of points from the reading at the send: `20/30` at 42% gives the aim 62% and the cap 72%. A number with `@` is a mark: `@62/@72`. The two forms mix (`20/@72`). One number is the cap, and the aim is 3/4 of it. A `%` after a number changes nothing. |
| `/weekly-fable <aim>/<cap>` | The same for the Weekly limit, Fable. |
| `/by <time>` | The time to aim for: a time of the clock (`09:00` is the next 09:00), `tomorrow 09:00`, a day with a time (`2026-01-31 09:00`), or a span from the send (`12h`, `90m`, `1h30m`, `2d`). |
| `/sub-min <model> <effort>`, `/sub-max <model> <effort>` | The least and the top effort of the subagents on that model, inclusive. |
| `/min-agents <count>`, `/max-agents <count>` | The fewest and the most subagents at one time. |
| `/overseer-min <model> <effort>`, `/overseer-max <model> <effort>` | The least and the top effort of a new overseer on that model, for a handoff. The Session keeps its own model and effort. |

- **Ranges:** each `-min` and `-max` line counts only for the model that it names. A side with no line is open: `/sub-min opus high` alone allows `high`, `xhigh`, and `max` on `opus`. Lines for a second model allow that model too. A model with no line is not allowed. Of two lines of the same kind for one model, and of two budget or count lines of the same kind, the last one holds.
- **Models:** a family name, such as `opus`, means the newest model of the family ([Newest models](#newest-models)).
- **The note:** when a Prompt has a directive line, the engine server adds a note to the text that the Engine gets, in a `<harness-directives>` block. The note says what each line means: the role text, the allowed models and efforts, the counts, how to hand the task to a new overseer with `new_session`, and the budget with its marks and its rules (the text of the skill `harness:budget`). The note goes after the text of the user. When the Prompt starts with a directive line, the note goes before the text, so that the Engine does not read the line as a command. Each path of a Prompt adds the note: a send, a queued Prompt, and the first Prompt of `new_session`. The transcript reader takes the note out, so the chat, the Queue, and the Prompt history show the Prompt as the user wrote it.
- **A line with a fault:** a line that the parser cannot read has no effect. The note tells the agent to name it to the user, and a notice in the window names it and the form that the line must have.
- **The budget:** a Prompt with a `/weekly`, `/weekly-fable`, or `/by` line sets the budget of its Session, in place of an older one. The side store keeps it (`budgets`), so it holds over a restart, and an app rewind moves it to the new Session ID. A notice in the window shows the marks.
  - **Start:** the start of a limit is its reading at the send, when that reading is at most 10 minutes old. Else the start is the next reading. An `@` mark at or below the start sets no budget for that limit, and the note and the notice say so.
  - **Spend:** the spend is the rise of the limit from the start. The limit counts the usage of all Sessions of the user, so the budget does too. A reading below the highest reading changes nothing. After a reset of the limit, the spend counts on: the rise in the new window adds to the spend before the reset, so a reset gives no new budget.
  - **Readings:** while a budget is set and its Session worked in the last 15 minutes, the `/usage` run of the core runs each 5 minutes, also when no window shows and when the user is away ([Limits](search-and-stats.md#limits)).
  - **Messages:** the engine server sends the Session a message when the spend of a limit reaches half of the aim, the aim, half of the room between the aim and the cap (when that room is at least 2 points), and a mark shortly before the cap: 1.5 points, or 7% of the cap when that is more. The last message tells the agent to stop. With a time, one message comes at half of the time and one at the time. Each message comes one time, and of the steps that a limit reached, only the highest. A message holds the state of the whole budget and the 5-hour limit. While a Turn runs, the message goes into the Turn at the next tool call. Else it starts a Turn. A message waits while the Session does not work: no Engine, or an idle Session with no background task and with Keep going off.
  - **End:** the budget ends when the agent calls `budget` with `done`, when a new Prompt sets a new budget, or when its Session did not work for 24 hours.
- **Handoff:** `budget` shows the budget lines for the Prompt of a new overseer, with the points that are left (`/weekly 11/21`) and the time as a day with a time. So a Session that `new_session` starts with these lines goes on with the same budget, from its own first reading.

### Newest models

A family name, such as `opus`, means the newest model of the family that the account has and that the Engine can run. This holds for each subagent that starts with a family name, so also for `/sub-min`, `/sub-max`, `harness:crew`, and `harness:harness-overseer`. It also holds for the `model` of `new_session`, so also for `/overseer-min` and `/overseer-max`.

- **Reason:** each version of Claude Code has a fixed model for a family name: Engine 2.1.346 started `opus` subagents on Opus 5.5, also after Opus 5.6 came out. And when the main model is of the same family, Claude Code gives the subagent the version of the main model: a Session on Opus 5.5 started `opus` subagents on Opus 5.5 with Engine 2.1.355 too.
- **Source:** Claude Code keeps the models of the account in `cache\model-catalog\` of the Claude folder. The engine server takes the newest `*-cc.json` there, and never writes to that folder. It leaves out a model that is disabled, and a model whose `min_claude_code_version` is above the version of the Engine. It reads the file when it reads the announced models ([Prompt row](session-view.md#prompt-row)). When the Engine itself has a newer model for the family name, that model wins, so an old file never holds a family back. With no file, the Engine decides.
- **Subagents:** the engine server writes the result to `newest-models.json`, for example `{"opus":"claude-opus-5-6"}`. The Harness plugin has a hook on the start of a subagent (`agent.spawn`, in `plugin/hooks/newest-models.ts`). It runs in the Engine, reads the file at each start, and gives the Engine the full model ID. So an Engine that runs gets a new model too. A subagent keeps its model when it gets a second message. A fork, a subagent with no model in its call, and a subagent with a full model ID stay as they are. When the hook fails, the Engine decides.
- **Not this way:** a `PreToolUse` hook cannot do it, because the Agent tool takes only family names there. `ANTHROPIC_DEFAULT_OPUS_MODEL` does not change a subagent of the same family as the main model.
- **Cost:** the hook takes about 16 MB of memory in each Engine.

### Transcripts

- The Harness reads the JSONL transcripts itself, in one code module that skips unknown lines ([Transcript reader](sessions.md#transcript-reader)). Reason: the SDK readers give only the main message chain, and they cannot read only the new bytes of a growing file. The search index, the live tail, the stats, the diffs, and the Fork tree need more.
- Writes to a transcript go through the SDK: `forkSession` for a Fork, and `renameSession` for a rename. The Engine writes the rest. An import writes new transcript files itself, because the SDK has no import function. It only adds files ([Export and import](sessions.md#export-and-import)).

### Terminal fallback, other programs, and Rider

- **Terminal fallback:** any Session can move to the terminal pane and back. This one path covers the paused SDK credit plan, the full Rider link (`/ide`), and Remote Control until the Later map ([Terminal pane](session-view.md#terminal-pane)).
- **Open elsewhere:** the Harness never writes to a Session that another program has open. It lets go of its own Engine when another program opens the Session ([Open elsewhere](sessions.md#open-elsewhere)). For that rule, the Session host owns only the processes that it started itself: Engines and Terminal fallback CLIs.
- **Rider:** v1 needs no Harness work. After an upgrade to Rider 2025.2 or later, the MCP Server of Rider joins as one more MCP server in your Claude Code settings, with no Harness code. This PC has Rider 2025.1.5.

Sources: [#2](https://github.com/HaroldasKogstas/Harness/issues/2), [#3](https://github.com/HaroldasKogstas/Harness/issues/3), [#10](https://github.com/HaroldasKogstas/Harness/issues/10), [#24](https://github.com/HaroldasKogstas/Harness/issues/24), [#29](https://github.com/HaroldasKogstas/Harness/issues/29), [#16](https://github.com/HaroldasKogstas/Harness/issues/16) (point 24), [#18](https://github.com/HaroldasKogstas/Harness/issues/18) (For other tickets), [#21](https://github.com/HaroldasKogstas/Harness/issues/21#issuecomment-6511543143) (Facts for the checks), [ADR 0001](../../adr/0001-agent-sdk-engine.md), [ADR 0002](../../adr/0002-session-host.md), [ADR 0004](../../adr/0004-forks-and-rewinds.md), [v1 cut](../../v1-cut.md) (Folder trust), [interface.md](https://github.com/HaroldasKogstas/Harness/blob/research/interface/docs/research/interface.md), [subscription.md](https://github.com/HaroldasKogstas/Harness/blob/research/subscription/docs/research/subscription.md), [sdk-links.md](https://github.com/HaroldasKogstas/Harness/blob/research/sdk-links/docs/research/sdk-links.md).

## Session host

The Session host is the small Harness process that holds the processes of every Session, so that they outlive a restart of the engine server. It has the least code of all parts, and it changes rarely. It runs on Node 26 LTS from `runtime\node-<version>\`.

The Harness does not use the background supervisor of Claude Code (`claude --bg` with `claude attach`). That path gives terminal bytes only, so it has no chat view.

### What it holds

| Process | Rule |
|---|---|
| Engine server | One. The Session host starts it in a kill-on-close Job. After a crash, it ends the processes that are left in that Job, and then it starts the engine server again at once. |
| Engines | Every Engine: at most one for each Session, and the short `/usage` run. Each new Engine gets the stored launch options and grants of its Session ([Engine start](#engine-start)). |
| Terminals | Each Terminal of the terminal pane, in a PTY through node-pty: shells, dialog runs, Terminal fallback CLIs, and CLI subcommands |
| `!` commands | Each `!` command of the Prompt box, in the folder where the Session runs, in the shell of the `defaultShell` Engine setting. So an engine server restart does not stop it ([Prompt box](session-view.md#prompt-box)). |

- **Helpers:** the engine server runs short helper commands itself, because no Session needs them after an engine server restart: git and `claude agents --json`. A crash of the engine server ends each process that is still in its Job.
- **Limits of the engine server Job:** Windows stops a runaway of the engine server, so a bug cannot stall the PC. The Job of the engine server allows at most 200 active processes, and at most 8 GiB of commit for all its processes together. The engine server and its helpers count. The Engines, the Terminals, the `!` commands, and the programs for you do not count, because the Session host starts them outside this Job. Only this Job has the limits, and it keeps them after a planned exit. The Session host logs `server-job` with the two limits each time it makes this Job. At the process limit, a new helper does not start: a git call gives null, and a C# helper or `claude agents --json` gives an error. At the memory limit, an allocation fails, and the engine server can end. Then the crash rules apply ([Crashes](#crashes)). The two limits are constants in `protocol/src/jobs.ts`, with no setting.
- **Explorer windows:** each Show in Explorer and each open of a folder (the Path menu, the file menu of the chat view, the Turn files, the file cards, the Session menu, the Project menu, the Git page) goes on one path. The engine server checks the path and makes one request: select a file, or open a folder. It sends the request to the window that asked. The window shell checks the path again and starts the Explorer window helper (`explorer-window.exe`, the sixth C# helper, in the `server` folder of the current build). The window shell has the front, because you just clicked in it, so its child can bring a window to the front; a program that the Session host starts cannot. The helper starts Explorer minimized, finds the new window by its title or by the folder path in the Shell windows list (at most 6 s), waits until Explorer shows the window (at most 2 s), and gives its size. Reason: Explorer makes the window hidden first and shows it minimized 0.1 to 0.9 s later, so a hidden window that the helper placed ended minimized. The window shell centers the window on the pointer, on the screen under the pointer, inside the work area of that screen, with the same size in DIP. A window with no real size (Explorer starts it minimized) gets 1100 x 750 DIP. A window that is larger than the work area shrinks to it. Then the helper restores the window there and brings it to the front. For at most 2 s, it checks the window again until it stays as wanted for 0.6 s, and it places it again when Explorer changed it (Explorer can reset the restore place of a new window about 0.1 s after the first place). It reports the real end state: `front` is true only for a window that shows, is not minimized, and is the foreground window. A result that is not the wanted one goes to the window log as `explorer-not-placed`, and a helper that ends with an error code as `explorer-helper-ended`. A window that was open before and that Explorer uses again moves there too. Explorer is never stopped. With no helper in the build, the window shell starts Explorer itself, with no place. In a test instance, the helper puts the minimized window on the display of the test window, does not restore it and does not activate it, and the window log gets the place that the pointer rule gives.
- **Programs for you:** the engine server asks the Session host over the pipe to start a program that opens a window for you: `rider64.exe` (Open in Rider, Open in editor), `explorer.exe` (Open of a file in its app), and `claude --desktop --resume`. The Session host starts it detached, outside every Job and outside the child list, with the environment that the engine server gives, and it answers with the start error or the error of a nonzero exit code. So the window stays open after a crash of the engine server and after the Session host ends. When the Session host gives no answer in 15 s, for example a Session host of an older build that waits for its Full restart, the action gives an error.
- **Errors:** the Session host logs an error that no code handles, with its stack, and it keeps running, because its end would end every Engine. A log file that it cannot open or write stops nothing. The engine server does the same after it reports ready. Before that, an error ends it, and the crash rules apply ([Crashes](#crashes)). The window shell also logs an error that no code handles in its main process, with its stack, to the window log, and it keeps running with no error box, because nothing starts a window shell again ([Crashes](#crashes)): its end would stop the tray and the Alerts. A start error keeps its own path: an error box, or stderr in a test instance. The window shell writes each console error and each uncaught error of the UI to the window log: one line with the time, the message (at most 2000 characters), and the place in the code, at most 50 lines in a minute, so a loop cannot fill the disk.
- **The link closes:** when the link to the engine server closes, every child keeps running. A child ends only at a stop request, a Full restart, or a Quit.
- **The Session host ends:** every child ends with it. So a Full restart ends every Engine, Terminal, and `!` command.
- **Child list:** the Session host keeps a child list in the data folder, `child-list.json`, with the PID and the start time of each Engine, Terminal, and `!` command process. A new Session host ends each listed process that still runs, before it starts the engine server. So no orphan Engine writes a transcript next to a new one.
- **The window shell:** it does not end with the Session host. When the Session host starts the window shell, at a switch or at a restart of the window, it starts it detached. So a crash of the Session host cannot end the window shell, which must start the new Session host.
- **Ownership:** for the open-elsewhere rule, the Session host owns only the processes that it started itself: Engines and Terminal fallback CLIs. A `claude` that you start in a shell of the terminal pane is not one of them ([Open elsewhere](sessions.md#open-elsewhere)).

### Pipe

- The Session host listens only on a named pipe. The pipe name is a hand-edit setting in `settings.json`, with the default `\\.\pipe\harness-<user SID>`, so two Windows accounts never share a name ([Settings](settings-and-keys.md#settings)). A new pipe name applies at the next Full restart ([Settings page](settings-and-keys.md#settings-page)). The Session host never listens on TCP.
- Its clients are the engine server, the window shell, `npm run apply`, and `npm run restart`. Each client sends the token in its first pipe message ([Request security](#request-security)).
- **One copy:** a second Session host sees that the pipe is in use, and it exits.
- **Only adds:** the pipe messages only add over time, and each side ignores what it does not know. So a running Session host with older code works with each new build ([Migrations](#migrations)).

### Environment

- At each start of a child, the Session host reads your environment fresh from Windows, as a new terminal gets it: it reads the user and system environment keys of the registry, and it expands them, as Explorer does. It reads them again only when the last read is 10 s old or more, so a burst of starts reads them once. Then it removes the variables of [Clean environment](#clean-environment). Then it adds only the variables that the engine server names for that child. For an Engine, these are the variables that the SDK sets, such as `CLAUDE_CODE_ENTRYPOINT=sdk-ts`, and the variables of [Engine start](#engine-start).
- This applies to each Engine, Terminal, `!` command, and engine server.
- So a Session that restarts the Harness passes none of its variables, and a PATH change after the Session host started reaches new children.

### Output

- The Session host keeps the output of each child in a buffer while no engine server reads it.
- **Engines:** whole lines. When the buffer is full, the oldest lines go. The engine server then fills the gap from the transcript, and `initialize` brings back the pending permission prompts and questions ([Restarts and reattach](#restarts-and-reattach)).
- **Console hosts:** Windows starts a hidden `conhost.exe` for each Terminal, and it can stay after the shell ends. So the Session host ends it with the shell. It ends only a console host that is its own child and that the shell of the Terminal uses, never its own console host. A console program gets 5 seconds to end after the close of its Terminal, and then Windows ends it. After 6 seconds the Session host ends each console program that still uses the console host of that Terminal, and Quit and a Full restart wait for this. A program that joins the console after the close never hears of it, such as the second `bash.exe` of Git Bash that starts at that moment. When only such programs are left and the shell is gone, the Session host ends them at once. It also ends a child of a closing program that Windows made and that never ran: its processor cycles stay the same for 1 s, and its parent is gone. It holds that console host open until then, so a reused process ID never names another program. A program with its own window stays.
- **Terminals:** the recent output, so that a window reload or an engine server restart shows each Terminal as it was. [Terminal pane](session-view.md#terminal-pane) gives the 5,000 lines and the saved output.
- **Incognito Sessions:** the Session host keeps the lines of the Engine and the facts of the engine server for each [incognito Session](sessions.md#incognito-session) in memory, with a size limit. It never writes them, and its log names no ID of one. So a new engine server finds the Session again.
- **Whole lines:** the Session host sends only whole lines of the Engine stream, in each direction. So an Engine never gets half a line from an engine server that died, and a new engine server never gets the end of a line that the old one read.

### Duties

| Duty | Asked by | What the Session host does |
|---|---|---|
| Start an Engine | `spawnClaudeCodeProcess` in the engine server | It starts `claude.exe` with the arguments, the folder, and the environment, and it holds stdin and stdout. It refuses a second Engine for one Session. |
| Attach | `spawnClaudeCodeProcess` in a new engine server | It links the new engine server to the running Engine of the Session, and it sends the buffered output first. |
| Start a Terminal | The engine server | It starts a shell or a CLI in a PTY. |
| Terminal input and size | The engine server | It passes the keys to the PTY, and it changes the size of the PTY. |
| Start a `!` command | The engine server | It runs the command, and it streams the output. |
| Stop | The engine server | It ends one Engine, Terminal, or `!` command. |
| List | The engine server | It gives each running child: its kind, its Session, its PID and start time, its Engine version, and, for a shell, whether it runs a command (it has a child process). |
| Save Terminal output | The Session host itself | It writes the output of each Terminal into the data folder every minute and at a planned restart. |

### Lifecycle requests

| Request | Sent by | What it does |
|---|---|---|
| Apply | `npm run apply`, the Builds list | It switches to a build, with the smallest restart ([Builds and apply](#builds-and-apply)). |
| Roll back | The Builds list, the tray, the rescue page | It switches back to the last good build. |
| Restart | The tray, the Builds list, the rescue page (Retry), `npm run restart` | It restarts the engine server, the window, or all parts. A restart of all parts is a Full restart. |
| Status | `npm run apply`, the tray, the Builds list | It gives the current build, the last good build, and the state of each part. |
| Quit | The tray | It stops every part ([Quit and shutdown](#quit-and-shutdown)). |

- The Session host runs these requests one at a time. So a Quit or a Full restart that comes while an apply waits starts when the apply has its result.
- **Busy:** only the engine server knows which Sessions are busy, so the Session host keeps the least code. A request that waits for busy Sessions gets the list from the engine server ([Quit and shutdown](#quit-and-shutdown)).
- **Restart of the window:** the Session host stops the window shell process and starts it again. Each window comes back as it was: hidden, minimized, behind your other windows with no focus, or in front.
- **Restart from a Session:** a UI button and a command that a Session can run both ask the Session host for a restart. So a new engine server is never a child of a Session. Reason: Claude Code can kill the process tree of a Bash call. The command is `npm run restart -- <server|window|all>`, a pipe client in `tools/`. It sends the Restart request, prints the result, and returns at once. `all` is a Full restart, with its usual wait. With no engine server, the window asks you first ([No engine server](#no-engine-server)), and the command says so. With no window either, nothing restarts, and the command says what to do.

Sources: [#25](https://github.com/HaroldasKogstas/Harness/issues/25), [#29](https://github.com/HaroldasKogstas/Harness/issues/29), [#15](https://github.com/HaroldasKogstas/Harness/issues/15) (point 13), [#17](https://github.com/HaroldasKogstas/Harness/issues/17) (Changes to other decisions), [#27](https://github.com/HaroldasKogstas/Harness/issues/27), [#31](https://github.com/HaroldasKogstas/Harness/issues/31), [ADR 0002](../../adr/0002-session-host.md), [ADR 0003](../../adr/0003-harness-stack.md), [ADR 0006](../../adr/0006-core-extensions-and-builds.md), [ADR 0008](../../adr/0008-tray-and-lifecycle.md), [stack-facts-local.md](https://github.com/HaroldasKogstas/Harness/blob/research/stack/docs/research/stack-facts-local.md) (named pipes, node-pty).

## Restarts and reattach

| What restarts | Engines, Terminals, and `!` commands | The window | Sessions |
|---|---|---|---|
| The window: a reload or a restart | They keep running. | It reconnects and gets the full state. | Nothing is lost. |
| The engine server: an apply, a crash, or Restart in the tray | They keep running in the Session host. | It tries again each 250 ms, so a usual restart takes about 1.5 s and shows nothing. After 2 s it shows "Reconnecting" in a box that floats under the Tab strip, so nothing moves ([Window layout](window.md#window-layout)). Send is off, and the last state stays. | The new engine server reattaches to each Engine. Turns, pending permission prompts and questions, queued Prompts, and background tasks continue. |
| All parts: a Full restart | They end. | It starts again. | The cut-off rule applies ([Cut-off turns](#cut-off-turns)). |

### Window reload or restart

- The window is a client only. It reconnects and gets the full state from the engine server: the Tabs, the live states, the pending permission prompts and questions, and the reply in progress.
- Drafts survive, because the engine server keeps them in the side store ([Prompt box](session-view.md#prompt-box)).

### Engine server restart

- **Engines continue:** the Engines, the Terminals, and the `!` commands keep running in the Session host.
- **No close at the end:** the old engine server stops no Engine, and it closes no Engine stdin. Reason: when a `query()` closes, the SDK closes stdin and aborts its `signal` about 2 s later, and then the Engine ends.
- **Reattach:** for each running Engine, the new engine server calls `query()` with the stored options and a `spawnClaudeCodeProcess` that asks the Session host to attach, not to start ([Duties](#duties)). The first `initialize` of the new `query()` returns the pending permission prompts and questions (`pending_permission_requests`). Then the SDK gives each one to `canUseTool` again, with the same tool call ID. An open MCP form is in the list `pending_elicitation_requests` of the same answer. The SDK does not read that list, so `hostSpawner` gives each form of it to the SDK as a new request line. An Engine that sends no such list keeps no form.
- **The Turn that runs** keeps its start time, its tokens, and the name of the tool that runs: the new engine server takes them from the transcript. A reply that began before the restart starts with "…", because the transcript gets a text only at its end. The whole text shows as soon as the transcript has it.
- **No `reinitialize()`:** the new engine server does not call it. That call is for a gap in the pipe while one engine server runs.
- **Background tasks:** a snapshot of the background tasks follows each `initialize` reply. A background task that ends starts its turn as usual.
- **Missed output:** it comes from the buffer of the Session host, or from the transcript when the buffer overflowed. A permission prompt that the buffer dropped still comes back through `initialize`. Stream-only events (partial text, task progress, and state changes) are lost, so the engine server rebuilds the live state.
- **Queue:** a queued Prompt that reached the Engine still runs. When the last sent Prompt did not reach a running Engine, the new engine server sends it again. The transcript tells whether it did: a line with the ID of the Prompt, or the `enqueue` line that the Engine writes for a Prompt that you send while a turn runs. That line has no ID, so its time and its text count. The queued Prompts that did not reach it stay in the side store, and the engine server gives them to the Engine after the reattach.
- **Missed events:** the events that the engine server missed come from the transcripts when it is back. Old ones do not alert ([Inbox events](inbox.md#inbox-events)).
- **Tested** in [#29](https://github.com/HaroldasKogstas/Harness/issues/29) on Node 26.13.0, SDK 0.3.312, and Engine 2.1.312: a running tool call, a permission prompt, an `AskUserQuestion` question, a queued Prompt, a background task, a dropped buffer (0 bytes), and an older Engine (2.1.310). The test killed the engine server with TerminateProcess, as in a crash.

### Full restart

- **What it is:** a restart of every Harness part, the Session host too. It ends every Engine, every Terminal, and every `!` command.
- **Causes:** a switch to a new Session host build, Full restart in the tray, a Quit and the next start, a crash of the Session host, and a Windows sign-out, shutdown, or restart.
- **Planned:** a planned Full restart waits until no Session is busy, and it stops idle Engines at once. During the wait, a chat keeps the reason of an Engine that stopped by itself, and a Session that waits for a Limit still goes on at the reset. A Session is also busy while its Engine still holds a queued Prompt at the end of a turn, until the turn of that Prompt starts, the Engine reports idle, or 60 seconds pass. A pending permission prompt or question does not block it: that tool never ran, so the turn continues after the restart, and Claude asks again. Until the wait ends, you can still answer the card. At the end of the wait, the engine server stops the Engines that wait for you and the busy ones, and it keeps their turn records, so the cut-off rule applies to them. "Restart now" cuts the busy Sessions. It also waits for a CLI turn in a Terminal fallback, but not for a shell command or a `!` command: its notice lists the Terminals and the `!` commands that run a command, and you confirm one time. A Terminal runs a command when its shell has a child process ([Terminal pane](session-view.md#terminal-pane)). [Quit and shutdown](#quit-and-shutdown) has the wait.
- **Steps:** the Session host stops the Engines, the Terminals, the `!` commands, and the engine server, and then it exits. The window shell starts again, and it starts the Session host of the current build.
- **After it:** the cut-off rule applies ([Cut-off turns](#cut-off-turns)). The Terminals come back with their saved output and a new shell ([Terminal pane](session-view.md#terminal-pane)). The queued Prompts that the Engine did not take come back in the Queue. Drafts survive.

### Launch

- The window shell starts the Session host if it does not run, and the Session host starts the engine server ([Startup and tray](#startup-and-tray)).
- The Tabs come back. No Engine starts until its Session needs one, except for a turn that continues by itself.

### Resume gaps

- A resume does not restore the permission mode on the SDK path, the extra folders, the launch flags, the background tasks, or the "Allow for this Session" grants. [#29](https://github.com/HaroldasKogstas/Harness/issues/29) saw the permission mode go back to `default`, and the extra folder and the grant go away.
- So each new Engine gets the stored permission mode, extra folders, launch flags, and grants ([Engine start](#engine-start)).
- The queued Prompts that the Engine did not take come back in the Queue. A background task does not come back.

### Engine version bump

- Each Engine version runs from its own folder, `engines\<version>\`, as in the Claude app, because Windows locks a running exe.
- After a build with a new SDK, the new engine server reattaches to the busy Engines of the old version. Each one restarts on the new version when it goes idle. Idle Engines restart at once.
- Until a busy Engine goes idle, the new SDK drives an old Engine. #29 tested SDK 0.3.312 on a pending permission prompt of Engine 2.1.310, which SDK 0.3.310 had started. If that reattach fails, the cut-off rule applies.

### Sleep

- In sleep, the Engines pause and keep running. A turn that fails because of the sleep follows the cut-off rule. Keep awake is Later ([Later seams](#later-seams)).

Sources: [#25](https://github.com/HaroldasKogstas/Harness/issues/25), [#29](https://github.com/HaroldasKogstas/Harness/issues/29), [#14](https://github.com/HaroldasKogstas/Harness/issues/14) (For #29), [#17](https://github.com/HaroldasKogstas/Harness/issues/17), [ADR 0002](../../adr/0002-session-host.md), [ADR 0008](../../adr/0008-tray-and-lifecycle.md), [reattach prototype](https://github.com/HaroldasKogstas/Harness/tree/prototype/reattach/prototypes/reattach), [GLOSSARY.md](../../../GLOSSARY.md) (Reattach, Full restart).

## Cut-off turns

A cut-off turn is a turn that stopped before its end because its Engine ended or the PC slept, as at a Full restart or a crash. A stop that you ask for (Esc) is not a cut-off.

- **Record:** for each Harness Session, the engine server keeps in the side store whether a turn runs, and the state of each open tool call: it waits for permission or for an answer, or it runs. Reason: the transcript does not show whether a cut tool call ran or only waited.
- **Rule:** a cut-off turn continues by itself when the side store shows no running tool call for the Session, and the cut is less than 1 hour old. Else a Continue banner shows ([Chat view](session-view.md#chat-view)). Reasons: a half-run tool must not run again without you, and after 1 hour the prompt cache is cold, so the turn costs a full read of the context.
- **Continue by itself:** the engine server starts an Engine with `resume`, `CLAUDE_CODE_RESUME_INTERRUPTED_TURN=1`, and `CLAUDE_CODE_RESUME_INTERRUPTED_TURN_MAX_AGE_MS=3600000`, with no Prompt. The result has `resume_reason: interrupted_turn`. A cut-off turn that continues by itself makes no Inbox event.
- **Why the record:** with that variable, the Engine continues every cut-off turn, also one with a running tool. It puts a hidden user message, "Continue from where you left off.", in place of the unanswered tool call, and that call becomes a side path. Then Claude makes the call again, with a new ID. An allow rule lets that call run again with no permission prompt. So the engine server sets the variable only when the side store shows no running tool call.
- **Waits:** a tool call that only waited for permission or for an answer did not run. So that turn continues by itself, and Claude asks again with a new permission prompt or question.
- **Continue banner:** the Session is Needs you, and the cut is an Error event in the Inbox ([Session states](sessions.md#session-states), [Inbox events](inbox.md#inbox-events)). Continue starts an Engine with `resume` and `CLAUDE_CODE_RESUME_INTERRUPTED_TURN=1`, with a max age that covers the cut. A new Prompt also clears the banner.
- **An Engine that ends by itself:** when an Engine ends during a turn with no Full restart, the turn does not continue by itself. The Continue banner shows, so an Engine that ends again cannot loop.
- **Terminal fallback:** for a CLI in a Terminal fallback, the Harness has only the registry state from before the cut. It sets the variable only when the CLI waited for you at the cut (`waiting`). Else the Continue banner shows. If the CLI cannot continue a cut-off turn by itself, you continue it in the CLI ([Terminal pane](session-view.md#terminal-pane)).
- **Windows restart:** after a forced restart, a cut-off turn that does not continue by itself shows as Needs you ([Quit and shutdown](#quit-and-shutdown)).
- **Fixed in v1:** the 1-hour limit. A Session can change it in the code ([Settings](settings-and-keys.md#settings)).

[#29](https://github.com/HaroldasKogstas/Harness/issues/29) tested the three cases with a 1-hour max age. With no tool running, Claude wrote the whole reply again. With a running tool, Claude asked to run the same command again, and the test denied it, so the command ran one time. With a pending permission prompt, Claude asked again with a new permission prompt, and the tool ran after the answer.

Sources: [#25](https://github.com/HaroldasKogstas/Harness/issues/25) (point 5), [#29](https://github.com/HaroldasKogstas/Harness/issues/29) (point 8), [#21](https://github.com/HaroldasKogstas/Harness/issues/21) (point 9), [#27](https://github.com/HaroldasKogstas/Harness/issues/27) (Check before coding), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (point 10), [ADR 0002](../../adr/0002-session-host.md) (Cut-off turn), [ADR 0008](../../adr/0008-tray-and-lifecycle.md), [GLOSSARY.md](../../../GLOSSARY.md) (Cut-off turn).

## Idle Engines

- **Rule:** an Engine stops when its Session is idle and no Tab shows it, after 15 minutes. Idle means no turn, no pending permission prompt or question, no background task, and no side question in flight. The same rule holds for an Engine that the sweep starts again for an update or for a new Auto-compact window. It also holds for each stop of a Full restart, a Quit, or the wait for a new Session host. A Session also counts as busy while the Engine says that it runs (`session_state_changed`), and for 60 seconds after a background task ends while no turn runs, because the Engine then starts a turn by itself for the task report. After the engine server attaches to an Engine again, it does not judge that Engine until the Engine tells its background tasks (the Engine sends them after the repeated `initialize` request), or for 30 seconds. So an update never stops an Engine whose background command or subagent started before the restart. The wait of a Full restart or a Quit also checks the Sessions again every 5 seconds, so a busy time that ends with no event of the Engine does not hold it.
- **Shown:** a Tab that holds the Session shows it, also while the Tab shows another page in front ([Tabs](window.md#tabs)).
- **Cost:** each Engine uses 151 to 415 MB, plus about 90 MB of MCP servers.
- **After the stop:** the conversation stays in the transcript. The next Prompt starts a new Engine with `resume` and the stored launch options and grants. A Session with no transcript in any Project folder of the Claude folder (its first Prompt never reached the model) starts with `sessionId` in place of `resume`, so it keeps its ID, its Tab, and its name. A resume within 1 hour reads from the prompt cache. After 1 hour, the resume cost warning shows before the next Prompt ([Prompt box](session-view.md#prompt-box)). MCP server state, such as an open browser, is lost.
- **An Engine that ends by itself:** when an Engine exits or crashes while its Session is idle, the Session works as after an idle stop: the Prompt box stays open, and the next Prompt starts a new Engine with `resume`. When it ends while a background task runs, the task ends with it, so the chat says so, and the Inbox gets an Error event. When an Engine ends during a turn, the cut-off rule applies ([Cut-off turns](#cut-off-turns)). A Prompt whose Engine ends at its start goes back into the Draft, also when it came from the Queue. The chat shows the error with the last error line of the Engine, and no Continue banner. When the folder of the Session is gone, the chat names the folder and the way to go on: "Move to Project", or for a Claude app Session a Fork, which runs in the folder of the Project. A queued Prompt that an ended Engine held, and did not read, stays in the Queue. Only your next Prompt starts an Engine again, so an Engine that ends at each start never loops.
- **Other stops:** `/exit` closes the Tab and stops the Engine at once, and it asks first while a turn runs ([Tabs](window.md#tabs)). `/stop` stops the Engine at once, it asks first while a turn runs, and the Tab stays. They ask in a local notice with one button ("Stop and close" or "Stop the Engine"), never in a native dialog ([Prompt box](session-view.md#prompt-box)). The queued Prompts go back into the Draft, so none of them goes out later by surprise. A turn that one of these stops ended is no cut-off: the Session is Idle, and the Inbox gets no Error event. The let-go rule stops an Engine at the end of its turn ([Open elsewhere](sessions.md#open-elsewhere)). The move to the Terminal fallback stops the Engine first ([Terminal pane](session-view.md#terminal-pane)).
- **Processes:** an idle stop ends the Engine and its child processes. A program that the Engine opened in its own window, such as an editor, stays open. A cut ends all processes that the Engine started.
- **Terminals:** a shell Terminal that runs no command follows the same 15 minutes ([Terminal pane](session-view.md#terminal-pane)).
- **Fixed in v1:** 15 minutes. A Session can change it in the code ([Settings](settings-and-keys.md#settings)).

Sources: [#25](https://github.com/HaroldasKogstas/Harness/issues/25) (point 7), [#9](https://github.com/HaroldasKogstas/Harness/issues/9), [#12](https://github.com/HaroldasKogstas/Harness/issues/12) (points 6, 16, and 21), [#27](https://github.com/HaroldasKogstas/Harness/issues/27) (point 31), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (point 10), [ADR 0002](../../adr/0002-session-host.md) (Idle Engines).

## Engine server

- **Process:** one process on Node 26 LTS, from `runtime\node-<version>\`. The Session host starts it. It drives the Engines and serves the window.
- **Listener:** it serves the UI build and one WebSocket on 127.0.0.1, on one fixed port. The port is 47800 by default, a hand-edit setting in `settings.json` ([Settings](settings-and-keys.md#settings)). A new port and a new Claude folder apply at the next engine server restart ([Settings page](settings-and-keys.md#settings-page)). The window shell reads the port from `settings.json` again before each reconnect, so a new port applies to the window at that restart too.
- **Snapshot and events:** when the UI connects, it gets a full snapshot, then live events.
- **Messages:** `protocol` defines the core messages and the envelope for the data and actions of Extensions. Each Extension defines its own schemas ([Code layout](#code-layout)). The engine server checks each message against its schema.
- **Worker threads:** heavy jobs run in worker threads. One worker thread owns the search index: its build, its updates, and its queries ([Search index](search-and-stats.md#search-index)). When that worker thread stops, the engine server starts it again after 5 s, and the wait doubles at each stop until a build completes. The first-start usage backfill, export and import, and the Delete run in worker threads too.
- **Session models:** the model of a Session comes from one shared cache on the main thread. The cache reads only the new bytes of a file, in chunks with a turn of the event loop between them, so no read holds the event loop for long ([Transcript reader](sessions.md#transcript-reader)). The search worker thread keeps its own models for at most 200 MiB of transcript bytes.
- **Side store:** the engine server is the only writer of the side store ([Stores and files](#stores-and-files)).
- **`settings.json`:** it watches the file and checks it against the settings schema. After a bad edit, it keeps the last good values and shows a notice ([Settings stores](settings-and-keys.md#settings-stores)).
- **Busy:** only the engine server knows which Sessions are busy. A Session is busy while Claude works on a turn, or while a background task runs. A pending permission prompt or question alone does not make it busy. For a Terminal fallback, the state of the CLI comes from the registry. [Session states](sessions.md#session-states) gives the rule for each kind of Session.
- **No state in memory only:** the side store keeps the Queue (the Prompts that the Engine did not take yet), the Drafts, the Tabs, the launch options and grants of each Session, and the running turns and open tool calls. So no restart loses them.
- **Its Session host:** the engine server stops when it loses its Session host.

### What it reads

| Source | How | Owner |
|---|---|---|
| The transcripts in `projects` of the Claude folder | One recursive file watcher. New lines reach the readers in about 1 s, and a stat pass catches missed events. | [Transcript reader](sessions.md#transcript-reader) |
| The session registry, `sessions\<pid>.json` of the Claude folder | A folder watcher. `claude agents --json` is the fallback when a registry file does not parse, and a cross-check once a minute. | [Live state](sessions.md#live-state) |
| The Claude app files: `lastFocusedAt`, `lastTurnEdgeAt` (an optional signal), the links of Forks, rewinds, and child Sessions, and `plan-usage-history.json` (one time, at the first start) | Read only. Each field turns off alone if its format changes. | [Session store](sessions.md#session-store), [Usage record](search-and-stats.md#usage-record) |
| `history.jsonl` of the Claude folder | Read only | [Prompt box](session-view.md#prompt-box) |
| Claude Code's `settings.json`: the Engine settings | Read only in v1 | [Settings stores](settings-and-keys.md#settings-stores) |
| The Engines | The Agent SDK | [Engine](#engine) |

- **Tolerant readers:** each undocumented format has one tolerant reader. It skips unknown fields, and it shows a notice when the format changes. The notice is a Harness event in the Inbox ([Inbox events](inbox.md#inbox-events)). If an app file is missing or changes, only that signal turns off.
- **Never written:** the Harness never writes the registry, `history.jsonl`, or the Claude app files.
- **No hooks:** the Harness adds no hook to `~/.claude/settings.json` ([ADR 0011](../../adr/0011-alerts-without-hooks.md)). So an engine server restart leaves no hook gap.

### Recycle Bin helper

- **What it is:** a small helper process in C#, built on the .NET Framework that ships with Windows, so it needs no new toolchain. The engine server starts it for each Delete, and it moves the Session files to the Recycle Bin ([Delete and the Storage page](sessions.md#delete-and-the-storage-page)).
- **How it moves files:** it uses the Windows Shell file operation (`IFileOperation`) with the recycle flag, and a progress sink. In `PreDeleteItem`, the sink stops each item whose flags lack `TSF_DELETE_RECYCLE_IF_POSSIBLE`, because Windows would delete that item for good. So no file ever skips the Recycle Bin. The Delete then keeps that Session and tells you.
- **What stays in the engine server:** the order of the Delete (the transcript moves last) and the fresh check of each Session at the moment of the Delete.
- **No window shell:** the Delete uses neither Electron's `shell.trashItem` nor the bridge of the window shell.

### Admin helper

- **What it is:** a small program in C#, `server\admin-helper.exe` of the build, built as the Recycle Bin helper is, but as a program with no console, so no window can flash. It gives [Admin mode](session-view.md#admin-mode) its administrator rights.
- **`ask`:** the engine server starts it with normal rights. It starts itself with the verb `runas`, and Windows asks the user. It ends with the code 0 for a Yes and 1223 for a No. It first leaves the Job of the engine server, so a crash of the engine server does not end the helper. It gives Windows the window in front as the parent, so the question opens in front of the Harness.
- **`serve`:** the program with administrator rights. It gets the name of a pipe, the process ID of the Session host, and the path of the key file.
- **The pipe:** the engine server listens, and the helper connects. The helper never listens, so no program can send it a command. The name of the pipe is random for each start. The helper connects with the impersonation level Anonymous, so the other end cannot take its rights.
- **The check:** the helper takes the process ID of the other end from Windows. It goes on only when the parent of that process is its Session host, and it holds a handle to the Session host, so a reused ID does not pass. Then both sides prove a random key of 32 bytes with HMAC-SHA256 over a random number of each side. The key itself never goes into a command line. An unproved connection gets 5 seconds and 4 KB.
- **The key file:** `admin.json` of the data folder, with rights only for this user. It holds the name of the pipe, the key, the process ID of the Session host, the build of the helper, the forms with the mode, and the last command of each Session. After a restart of the engine server, the new one reads it and opens the same pipe again, and the helper connects again. The engine server deletes the file when the helper ends, and at its start when the file belongs to no Harness of the last 10 minutes. While the helper waits for a Harness, it ends when the file is gone.
- **The handover to a new Session host** (a Full restart, or a Quit and a start):
  1. Right before the Session host stops, the engine server makes a new key, writes it into the key file with the time, and gives it to the helper through the proved pipe. That is the only time when a key goes through the pipe.
  2. The helper then waits at most 10 minutes. It takes one new Session host: a process that started after this message, that runs `runtime\node-<version>\node.exe` of its own data folder with only `builds\<n>\host\main.js` of that folder, and whose child runs `builds\<n>\server\main.js` in the same way and holds the other end of the pipe. The helper reads the real paths from Windows, so a link to another folder does not pass.
  3. The new engine server proves the new key. From then on, the helper is bound to the new Session host, and the old key opens nothing.
  4. With no handover, the helper ends when its Session host ends.
- **What an attacker gains and loses:** the attacker is a program that runs as you with no administrator rights. It can read the key file and write into the data folder, before and after this change. So while the mode is on, it could always reach the helper, for example through a changed build. Better than before: the key changes with each handover, so an old copy of the file is worth nothing, only one Session host in 10 minutes gets the helper, and a helper that waits ends when the key file is gone. Worse than before: the rights live longer, and for up to 10 minutes after a Quit no Harness shows them.
- **Versions:** the helper and the engine server tell their version of the pipe with the proof. The helper can be of an older build than the engine server, because it lives through an update. An engine server knows its own version and the one before it. For another version, it ends the helper, and the Sessions show "ended". The Harness keeps the build of the helper while it runs ([Build](#build)).
- **A command over a restart:** after the proof, the helper first names the commands that still run and gives each result that no engine server took, and then says that it is ready. The engine server confirms each result, and the helper keeps it until then.
- **One command at a time for each Session**, hidden, with no keyboard input, in a Job object of its own. At the time limit, at a stop of the Turn, and when the mode turns off, Windows stops each process of the Job. When a command ends by itself, a process that it started and left behind goes on: an installer often hands its work to a second process.
- **The output:** UTF-8 (else the OEM code page), with the first and the last 50 KB of each stream and a note in the middle.
- **Dialogs:** the helper reads the windows with UI Automation. A dialog is a window of the class `#32770`, a window with a dialog frame or a fixed size, a window that blocks its owner, or a window of an installer. It looks at most at 500 elements of a window and waits at most 20 seconds. Before a press, it reads the window again: a window with another title or other buttons gets no press. A native button gets the message that its own click sends, so the focus stays.
- **Tests never ask Windows:** when `HARNESS_DATA_DIR` is set, `ask` refuses, and the engine server does not start it. `HARNESS_TEST_ADMIN=serve` then starts `serve` with normal rights and the same protocol, outside the Job as the real one (`serve-out`), and `refuse` plays a No. The real app starts no helper that has no administrator rights.

### Folder size helper

- **What it is:** a small helper process in C#, built as the Recycle Bin helper is. The engine server starts it for each walk of the Storage page ([Disk use](sessions.md#disk-use)). It starts one more with `--watch` for each Project in which a Session runs.
- **How it watches:** it watches the folders of the Project and keeps the set of the changed folders, with no folder of a skipped part. At a turn end, the engine server asks for the set, and a new set starts. Each file event costs the main thread of `fs.watch` about 0.7 ms on Windows, so this watch does not run in the engine server.
- **How it walks:** it lists each folder with `FindFirstFileExW`, which gives the size of each file, so it opens no file. It walks through no junction or symlink. It gives the own size of each folder, and one size for each skipped folder and for each worktree in it.
- **Priority:** a background walk runs in background mode and in the Idle priority class, so other work gets the CPU and the disk first. A Refresh walks at normal priority.
- **End:** it runs in the Job of the engine server. A crash or a restart of the engine server ends it, and the Storage page keeps the sizes of the last walk.

### System sampler

- **What it is:** a small helper process in C#, `server\system-stats.exe` of the build, built as the Recycle Bin helper is. It reads the numbers of the PC and prints one sample as one JSON line each second. The `system-monitor` Extension shows them ([System monitor](window.md#system-monitor)).
- **Sources:** it needs no admin rights, installs nothing, shows no window, and loads no driver. The CPU, the memory lists, the paging file, the disks, the GPU engines, and the GPU memory come from the performance counters through PDH (`% Processor Utility`, `% Processor Performance`, `GPU Engine`, `GPU Adapter Memory`, `PhysicalDisk`). The commit charge, the pools, and the counts of processes, threads, and handles come from `GetPerformanceInfo`. The five processes with the most CPU and memory come from one list of all processes (`NtQuerySystemInformation`) every 5 s, grouped by name. The GPUs come from DXGI, their temperature and fan speed from `D3DKMTQueryAdapterInfo`, as in the Task Manager. The network adapters come from `GetIfEntry2`, with their names and IPv4 addresses from the adapter list every 30 s. The model and the kind of each disk come from `IOCTL_STORAGE_QUERY_PROPERTY`, and the volumes from the drive list every 30 s.
- **NVIDIA:** for an NVIDIA GPU with `nvidia-smi.exe` in the System32 folder, the sampler starts `nvidia-smi` one time in its loop mode (every 2 s) for the fan, the power, and the clocks. It runs in a Job of the sampler that ends it with the sampler.
- **CPU temperature:** Windows gives none without a driver. The sampler reads the WMI namespace of LibreHardwareMonitor or OpenHardwareMonitor while one of them runs, else the Thermal Zone counters when they give a value from 5 to 120 °C. Else a sample has no CPU temperature.
- **Missing parts:** a source that the PC does not have gives no field, and a source that fails one time gives no field in that sample. The sampler keeps running.
- **Cost:** it runs at the Below normal priority. On the PC of the user (32 logical processors), it uses about 0.8% of one logical processor at one sample each second. At two samples each second it used 1.2%, so the interval is 1 s.
- **End:** it ends when its standard input closes, so it ends with the engine server. The engine server starts it only while an Extension listens to the `system` core service, and it stops it 10 s after the last listener leaves.

### System core service

- **What it gives:** `api.core.system` gives the newest sample with the last error (`state()`), the history of a list of series (`history()`), and a call at each new sample (`subscribe()`).
- **Runs:** the first listener starts the sampler. When the sampler ends by itself, the engine server starts it again after 1 s, 5 s, 15 s, and 60 s. After 5 ends in 10 minutes, it stops trying and shows the error, until all listeners leave and one comes again.
- **History:** the engine server keeps the last 60 minutes of each series in memory: the total CPU use and the use of each logical processor, the RAM in use, the use and the dedicated memory of each GPU, the received and sent rates of each adapter and of all hardware adapters, and the active time and the rates of each disk and of all disks. A history call gives the series in buckets, each the mean of its samples. A bucket is a whole number of seconds long, and a call gives not more buckets than it asks for. A restart of the engine server loses the history.
- **Listening:** the `system-monitor` Extension listens while a UI reads its data, with a lease of 6 s that each read renews. So the sampler runs only while a system Module shows in a window, and one sampler serves all windows.

Sources: [#14](https://github.com/HaroldasKogstas/Harness/issues/14) (points 6, 9 to 11), [#5](https://github.com/HaroldasKogstas/Harness/issues/5), [#9](https://github.com/HaroldasKogstas/Harness/issues/9), [#19](https://github.com/HaroldasKogstas/Harness/issues/19) (point 27), [#21](https://github.com/HaroldasKogstas/Harness/issues/21), [#23](https://github.com/HaroldasKogstas/Harness/issues/23) (point 32), [#30](https://github.com/HaroldasKogstas/Harness/issues/30) (Check before coding), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (point 6), [ADR 0002](../../adr/0002-session-host.md), [ADR 0003](../../adr/0003-harness-stack.md), [ADR 0008](../../adr/0008-tray-and-lifecycle.md), [ADR 0010](../../adr/0010-deletes-by-hand-to-the-recycle-bin.md), [ADR 0011](../../adr/0011-alerts-without-hooks.md), [GLOSSARY.md](../../../GLOSSARY.md) (Busy).

## Request security

The Harness defends against web pages and other Windows accounts. It trusts your own processes, because they can already run Claude Code.

### Checks

- **Listeners:** the Session host listens only on a named pipe, and the engine server only on 127.0.0.1.
- **Three checks:** every HTTP request and every WebSocket upgrade must pass all three:
  - **Host** must be `127.0.0.1:<port>` or `localhost:<port>`. This stops DNS rebinding.
  - **Origin**, if present, must be exactly the Harness origin, `http://127.0.0.1:<port>`. Any other value, `null` too, gets 403.
  - **Token:** 256 random bits, in the token file in the data folder, which only you can read. No Engine gets the data folder as an extra folder ([Stores and files](#stores-and-files)).
- **Token paths:** the window shell gives the token to the window as an HttpOnly cookie before it loads the UI. Hooks and scripts send it in a header. A client of the Session host sends it in its first pipe message.
- **GET:** GET routes change nothing, because a cross-site GET carries no Origin.
- **Browsers:** Chrome asks before a public site reaches localhost (WebSockets since Chrome 147). But it does not ask for a top-level form POST, and other browsers differ. So the checks stay.

### Untrusted Session text

The chat view shows tool output, web pages, and file content. A script that comes in there would control every Session. So:

- Markdown renders with no raw HTML, through a sanitizer.
- A strict Content Security Policy allows scripts only from the Harness origin, with no inline script, no eval, and no framing of the UI.
- The sandbox and the context isolation of Electron stay on, with no Node in the page. The bridge of the window shell gives the page only the calls of [Parts](#parts).
- The window loads only the Harness origin. Links open in the default browser.
- Electron stays on a supported major.
- An import runs nothing from a bundle, and it checks each path in the zip ([Export and import](sessions.md#export-and-import)).
- **File paths in Session text:** the engine server never opens a UNC path, a device path, or a path with no drive letter that comes from a transcript or a bundle. Such a path can make Windows send your login hash to another PC. A tool output file opens only from the `tool-results` folder of the Session, of its older app-rewind transcripts, or of its Fork source, by its file name. Open and Show in Explorer take only a drive-letter path that exists and holds no quote or control character. `explorer.exe` splits its arguments at a comma, so for a path with a comma they open the nearest folder above it that has no comma in its path. Open checks the file type on the real name of the file.
- **Chat files:** `GET /chat-file?session=<id>&path=<path>&v=<file time>` sends a file of the disk only when a reply of that Session sent it, links it, or names it as a file reference ([Layout](session-view.md#layout)), compared by the full path, so a `..` path that the reply does not name gets 404. It sends no folder, no file over 50 MB (413), and no UNC or device path. `v` only makes a new URL when the file changes. Another PC gets its read-only copy of a file from this route too ([Network paths](devices.md#network-paths)).
- **Media parts:** `/attachment`, `/chat-file`, `/tool-media`, `/tool-file`, and `/prompt-media` send the length of the file and answer a `Range` header with `206`, so the audio player knows the length of a file and can seek.
- **Path previews:** `GET /path-preview?path=<path as typed>` sends a picture file (`png`, `jpg`, `jpeg`, `gif`, `webp`, `bmp`, `avif`) that a path in a Prompt names ([Attachments and previews](session-view.md#attachments-and-previews)). The engine server expands `%NAME%`, `$env:NAME`, `~`, and the Git Bash forms as for a file link. It refuses each path that is not on a drive letter, a UNC path, a device path, a value of a variable that is a UNC path, and a path with a `:` after the drive (an NTFS stream), before it reads the disk. The one exception is a [network path](devices.md#network-paths) of a paired PC. With `&device=<Device ID>`, the path is a path of that PC, and the engine server reads it through its shared folder. It sends no folder, no other file type, and no file over 50 MB (413), with the token rule of the other routes. The answer names the full path in `X-Harness-Path`, for the file menu. The window asks again before it uses a kept copy (an ETag from the size and the time of the last change), so a file that changes gets its new preview.
- **Routes of the window shell:** `GET /window-facts` gives the wait of a Quit with the busy Sessions, and the last sample of the system sampler. `POST /shutdown-now` and `POST /shutdown-cancel` answer the question of the window shell when the page is frozen. They take no body.
- **Keep going route:** `POST /keep-going` is the one route that takes a body. It takes a JSON body of at most 4 KB with the action, the optional Session ID, the process ID of the tool, and the Engine process ID of its environment, and it has the same token and Host checks as each other route ([Keep going](session-view.md#keep-going)).
- **Route errors:** an HTTP route that fails answers 500 and writes to the server log. It never stops the engine server. A WebSocket request whose work fails writes to the server log too, and the UI still gets its answer: the error, or an empty result.

Sources: [#14](https://github.com/HaroldasKogstas/Harness/issues/14) (points 7 and 8), [#6](https://github.com/HaroldasKogstas/Harness/issues/6), [ADR 0003](../../adr/0003-harness-stack.md) (Request security, Untrusted Session text), [stack-facts-web.md](https://github.com/HaroldasKogstas/Harness/blob/research/stack/docs/research/stack-facts-web.md) (Origin and Chrome Local Network Access).

## Stores and files

### The data folder

All Harness data is in `%LOCALAPPDATA%\Harness`, the data folder. The variable `HARNESS_DATA_DIR` moves it, for a test instance, and then its `settings.json` must give the port, the pipe name, and the Claude folder ([Tests](#tests)). The paths below are in the data folder, and every spec file uses these names. Harness data holds no Session files. The settings live in 5 stores, by the rule of [Settings stores](settings-and-keys.md#settings-stores).

| Path | What it holds | Written by | Rules |
|---|---|---|---|
| `settings.json` | The settings that you changed, and the 3 hand-edit settings: the port, the pipe name, and the Claude folder | The Settings page through the engine server, or you and a Session by hand | The engine server watches and checks it ([Settings stores](settings-and-keys.md#settings-stores)). |
| `side-store.db`, with its `-wal` and `-shm` files | The side store | The engine server only | [Side store](#side-store) |
| `side-store-copies\` | A copy of the side store before each migration | The engine server | The newest 5 |
| `search-index.db` | The search index: SQLite FTS5 with the trigram tokenizer | The engine server, in a worker thread | It is its own file. The Harness can delete and rebuild it at any time ([Search index](search-and-stats.md#search-index)). |
| `admin.json` | The pipe name and the key of the Admin helper, while it runs, with the forms that have Admin mode and the last command of each Session | The engine server | Until the helper ends, also over a restart. Only you can read it ([Admin helper](#admin-helper)). |
| `token` | The token: 256 random bits | The Session host, when the file is missing | Only you can read it ([Request security](#request-security)). |
| `child-list.json` | The PID and the start time of each Engine, Terminal, and `!` command process | The Session host, at each start and end of a child | A new Session host ends each listed process that still runs ([Session host](#session-host)). |
| `newest-models.json` | The newest model of each family name | The engine server, at its start and at each change | The hook of the Harness plugin reads it ([Newest models](#newest-models)). |
| `window-state.json` | The window file: the size, the position, and the maximized state of the main window, and two first-start flags | The window shell | [Startup and tray](#startup-and-tray) |
| `windows.json` | The bounds of each extra window and of each preset window, and the records that "Harness - Git.lnk" and "Harness.lnk" were written | The window shell | [Windows](window.md#windows). An older build does not read it, so it never drops its keys. |
| `shortcuts\` | Only in a test instance: the shortcuts of window presets, in place of the Desktop | The window shell | [Window presets](window.md#window-presets) |
| `builds\<n>\` | One build: the bundled code of all parts, and `build.json` | `npm run build` | It never changes. The Harness keeps the last 10, and each build that a process runs ([Builds and apply](#builds-and-apply)). |
| `builds\current.json` | The current build and the last good build | The Session host | [Builds and apply](#builds-and-apply) |
| `builds\running.json` | The builds in use: the build of the Session host, the build that the engine server runs from, and the build whose UI the engine server shows | The Session host, at a UI-only apply and at each start of the engine server | The keep rules keep the builds that it names. |
| `builds\applies.json` | The result of each Apply and Roll back: the build, good or failed, the build that runs, the error, the log tail, and the time | The Session host, after each request, with a temp file and a rename | The last 20. A failed write never stops an apply. A missing or broken file reads as no results. The Builds list reads it for "good or failed" ([Builds list](#builds-list)). |
| `runtime\node-<version>\` | A copy of `node.exe` | `npm run build` | It goes when no process runs from it and no kept build names it. |
| `engines\<Claude Code version>\` | A copy of `claude.exe` | `npm run build`, when the folder is missing | It goes when no Engine and no Terminal runs from it and no kept build names it. |
| `window\` | The Electron app (`Harness.exe`) with the window shell | The switch to a new window shell ([Builds and apply](#builds-and-apply)) | The Start menu shortcut and the autostart entry point here. |
| `logs\` | The logs of the parts. An Engine gets its own log file at its first line on stderr. | Each part | 14 days |
| `terminal-output\` | The saved output of each Terminal | The Session host, every minute and at a planned restart | [Terminal pane](session-view.md#terminal-pane) |
| `incognito\<Tab ID>\` | The folder of one incognito Session: the Claude folder, the temp folder, and the attached files of its Engine | The Engine, and the engine server | It goes away with the Session. The Session host removes each one at its end and at its start ([Incognito Session](sessions.md#incognito-session)). |
| `attachments\<Session ID>\` | Copies of the files that you paste or attach in a Prompt box, one subfolder for each Session. A Draft of the New Session page uses `attachments\new-<Tab ID>\`, and the first send moves it to the folder of the new Session. | The engine server, when you paste or attach | A copy stays while a Draft, the stash, the Queue, the Prompt history, or a transcript of its Session names it. The copies of a deleted Session go 30 days after the Delete, with its other rows. An Engine can get its own Session subfolder as an extra folder, but never the data folder, because the data folder holds the token file ([Prompt box](session-view.md#prompt-box)). |
| `tmp\diff\` | Read-only temp copies for the diffs in Rider | The engine server | It is emptied at each start ([Diff pane](session-view.md#diff-pane)). |
| `tmp\usage\` | An empty folder, the folder of the `/usage` run | The engine server | It stays empty. No Engine gets it or the data folder as an extra folder ([Limit readings](search-and-stats.md#limit-readings)). |

### Full drive

- **Before it is full:** each minute, the engine server reads the free space of the drives of the Claude folder and of the data folder. Below 1 GB, each window shows a bar that stays: the drive, what a full drive costs you, and "Free some space now". The Inbox gets one Harness event. The bar goes away when 1.5 GB are free.
- **When Claude Code lost lines:** an Engine that could not write the transcript says so when it ends (`session_writes_lost`). The Session gets a notice, and the Inbox gets a Harness event: the last part of the Session is not saved, and Claude does not know it when the Session goes on.

### Side store

The side store is one SQLite file, opened through `node:sqlite` in WAL mode. A checkpoint cuts its WAL file to at most 4 MiB. A write does not wait until the disk has it (`synchronous = NORMAL`): the wait took 1.4 ms for each write, and it stopped the engine server. A crash of the Harness loses no write. A power cut can lose the writes of the last seconds, and the file stays whole. Only the engine server writes it. It holds no copy of a transcript, because `cleanupPeriodDays` is 36500 on this PC, so Claude Code keeps every transcript. The owner section of each row says what it keeps and why.

| Data | For each | What it holds | Owner |
|---|---|---|---|
| Harness Sessions | Session | The Sessions that the Harness started, also a `claude` that a Terminal starts | [Origin and Device](sessions.md#origin-and-device) |
| Origin and Device | Session | The Origin, from the process check when it found Rider or the Harness, and the PC name. Both are recorded when the Harness first sees the Session. | [Origin and Device](sessions.md#origin-and-device) |
| Import record | Imported Session | The import time, the file name, the size, and the target folder, with the Origin, the Device, and the link of the manifest | [Export and import](sessions.md#export-and-import) |
| Session folder | Fork into a new worktree, imported Session | The folder where the Session runs | [Session list and Projects](sessions.md#session-list-and-projects) |
| Marks | Session, Project | Pinned, Unimportant, and Archived | [Marks](sessions.md#marks) |
| Seen state | Session | The time when you last saw it, and the read, unread, and completed marks | [Session states](sessions.md#session-states) |
| Accepted process | Session | The process that "Open here anyway" accepted: its PID and start time | [Open elsewhere](sessions.md#open-elsewhere) |
| Fork links | Fork | The source, the fork point, and the last copied message. Also the links from the manifests of imported bundles. | [Forks and rewinds](sessions.md#forks-and-rewinds) |
| Rewind point | Session | The rewind point, until the next Prompt writes it | [Forks and rewinds](sessions.md#forks-and-rewinds) |
| Worktrees | Worktree that the Harness made | Its path, its branch, its Session, and the time | [Delete and the Storage page](sessions.md#delete-and-the-storage-page) |
| Disk use | Project | The sizes of the last walk, and its time | [Delete and the Storage page](sessions.md#delete-and-the-storage-page) |
| Launch options and grants | Session | The model, the effort, the permission mode, the extra folders, the launch flags, and the "Allow for this Session" grants | [Engine start](#engine-start) |
| Folder trust | Project | Your Trust answer for the Project, shared by all its worktrees | [Folder trust](#folder-trust) |
| Running turns | Harness Session | Whether a turn runs, and the state of each open tool call: it waits, or it runs | [Cut-off turns](#cut-off-turns) |
| Queue | Session | The Prompts that the Engine did not take yet, in order | [Prompt box](session-view.md#prompt-box) |
| Drafts | Session, and the New Session page of each Tab | The text, the attachments, the paste chips, the cursor, and the time of the last text change | [Prompt box](session-view.md#prompt-box), [Prompts page](search-and-stats.md#prompts-page) |
| Stash | Session | One stashed Draft | [Prompt box](session-view.md#prompt-box) |
| Prompt history | Harness Session, Project | The Prompts of Harness Sessions as you sent them, and the newest 500 unsent drafts of each Project | [Prompt box](session-view.md#prompt-box) |
| Sent Prompts | Prompt that the engine server sent | The SDK message `uuid`, the Session ID, and the time. The engine server writes the row before the Prompt goes to the Engine. The transcript reader marks these lines of `sdk-ts` transcripts as Prompts. | [Transcript reader](sessions.md#transcript-reader) |
| Tabs | Window | The Tab row, the active Tab, and for each Tab its Session, its page with the page state, and its history (50 steps). The last 25 closed Tabs of each window, each with its Tab group and index. | [Tabs](window.md#tabs) |
| Scroll position | Session | The place of the chat view in the Session | [Tabs](window.md#tabs) |
| Transcript view | Session that you switched | Normal, Thinking, or Verbose | [Chat view](session-view.md#chat-view) |
| Diff pane | Session | Open or closed, the width, and the diff | [Diff pane](session-view.md#diff-pane) |
| Diff comments | Session | The unsent Diff comments | [Diff pane](session-view.md#diff-pane) |
| Terminals | Session, window | The shell, the folder, and the name of each Terminal, and whether the pane is open. One pane height and one fill state for all Sessions. | [Terminal pane](session-view.md#terminal-pane) |
| Dialog runs | Dialog run | Its Session ID, so that the Sidebar and search hide it | [Terminal pane](session-view.md#terminal-pane) |
| Session rail | Window | Whether the rail shows, the collapsed rail Modules, the rail parts that are on, and the height of each rail part that you set | [Session rail](window.md#session-rail) |
| Background tasks | Running task | Its start time, because the SDK sends none | [Session rail](window.md#session-rail) |
| Context points | Model, Session | The last auto-compaction point that the Harness saw for each model, and the last point and window that the Engine reported for each Session | [Status line](window.md#status-line) |
| Auto-compact windows | Session | The Auto-compact window of a Session that has a value of its own | [Auto-compact window](session-view.md#auto-compact-window) |
| Fallback rows | Session | The last context window that `getContextUsage()` reported, and the MCP servers that you turned off, if the checks of the window need them | [Check before coding](window.md#check-before-coding) |
| Sidebar | Project, window | The drag orders of the Pinned Module and of the Projects, the "Show more" state, the collapsed Projects, and the open folds | [Sidebar](window.md#sidebar) |
| Page state | Page | The last filters of the Inbox, Fork tree, Storage, and Stats pages. The last scope, filters, and sort of the Search page. | [Inbox page](inbox.md#inbox-page), [Fork tree](sessions.md#fork-tree), [Delete and the Storage page](sessions.md#delete-and-the-storage-page), [Stats page](search-and-stats.md#stats-page), [Search page](search-and-stats.md#search-page) |
| Export folder | Window | The last folder of an export | [Export and import](sessions.md#export-and-import) |
| Usage record | Reply, Prompt, Turn, Limit reading, Session | The facts of every stat: the replies with their PC, tool call names, and lines; the Prompts; the Turns with their work time; the compactions; the API errors; the Limit readings; and a row for each Session with its name. So a Delete changes no stat. | [Usage record](search-and-stats.md#usage-record) |
| Inbox events | Event | The events of the last 30 days, with their open or closed state and their read state | [Inbox events](inbox.md#inbox-events) |
| Mute | Window | Mute sounds, and its end time | [Alerts](inbox.md#alerts) |
| Version check | Harness | The time of the last check, and the versions that it reported | [Version notice](#version-notice) |
| Read points | Transcript and Subagent file | The size, the read point, and the tool calls with no result yet. Also the projects folders that had their first start. | [Transcript reader](sessions.md#transcript-reader) |
| Migrations | Side store | The number of the last migration | [Migrations](#migrations) |

- **After a Delete:** the rows of a deleted Session stay 30 days, so a Session that you restore from the Recycle Bin comes back with its Marks. Then they go. Its usage rows and its Fork links stay. The Inbox hides the events of a deleted Session at the Delete, but their rows stay 30 days as the other rows, so a restore from the Recycle Bin brings them back.
- **App rewinds:** when the Claude app rewinds a Session, the side store moves the rows of the old transcript ID to the new ID ([Forks and rewinds](sessions.md#forks-and-rewinds)). The side store code module keeps one list of the tables that hold rows per Session, and the move and the Delete use it. When both IDs have a row with one key, the row of the old ID wins. The engine server moves its own state of the Session too: the Terminals with their saved output, the pane state, and the CLI process of a Terminal fallback.
- **Extension tables:** an Extension can own tables in the side store, such as the Inbox events. They follow the rules of [Migrations](#migrations).

### Harness data rules

These rules run by themselves. Only a Delete of Sessions needs your click ([ADR 0010](../../adr/0010-deletes-by-hand-to-the-recycle-bin.md)).

| Part | Rule |
|---|---|
| Builds | The last 10, plus each build that a process runs |
| Engine and Node copies | The Harness removes a copy when no process runs from it and no kept build names it. So a Roll back always finds the Engine of its build. |
| Side store copies | The newest 5 |
| Logs | 14 days |
| Search index | It compacts in the background after a Delete. |
| Side store rows, saved Terminal output, and `attachments\` copies of a deleted Session | 30 days. Its usage rows and Fork links stay. |
| Inbox events | 30 days ([Inbox page](inbox.md#inbox-page)) |
| `tmp\diff\` | Emptied at each start |

- **Display:** the Storage page shows the size of each part: the side store, the search index, the builds, the Engine and Node copies, the Terminal output, the attachments, and the logs. It has no delete buttons for them. "Rebuild index" is on the Settings page ([Delete and the Storage page](sessions.md#delete-and-the-storage-page)).
- **No caches:** the Harness cleans no caches of Claude Code or of the Claude app.

### Migrations

- **Numbered:** the side store migrations are numbered, and they only add tables and columns. A later build can drop what no kept build reads.
- **Copy first:** the engine server copies the side store file before each migration, into `side-store-copies\`, and it keeps the newest 5 copies.
- **Damaged file:** when SQLite cannot open the side store because the file is damaged, the engine server moves the file into `side-store-copies\` (`damaged-<time>.db`) and starts with the newest copy, or with a new side store when there is no good copy. A Harness event in the Inbox says it. A side store file that is gone while copies exist comes back in the same way. Damage that shows only later, in one table, gives the rescue page, which says what to do.
- **Reason:** when a new build fails, the Session host starts the last good build again, and that older build must still open the side store.
- **Only adds:** what outlives a build only adds: side store tables and columns, `settings.json` keys, and the messages of the Session host pipe. Each part ignores what it does not know. So the last good build, and a running Session host with older code, still work after any new build.
- **Search index:** it has no migrations. A build that cannot read the index file builds a new one ([Search index](search-and-stats.md#search-index)).

### Files outside the data folder

| Place | The Harness reads | The Harness writes |
|---|---|---|
| The transcripts and Session folders in `~/.claude/projects` | Yes | Through the Engines, `forkSession`, and `renameSession`. An import adds files. A Delete moves whole Sessions to the Recycle Bin ([Delete and the Storage page](sessions.md#delete-and-the-storage-page)). |
| The other Session files: `file-history`, `session-env`, `tasks`, `debug`, `uploads`, and `%TEMP%\claude\<project>\<id>` | Their sizes | Only a Delete, which moves them to the Recycle Bin |
| The session registry, `~/.claude/sessions` | Yes | Never |
| `~/.claude/history.jsonl` | Yes | Never |
| Claude Code's settings, `~/.claude/settings.json` | The Engine settings | Never in v1 |
| `~/.claude.json` | The trust record of Claude Code for folders ([Folder trust](#folder-trust)) | Never |
| `~/.claude/sounds` | The sound sets ([Sound sets](inbox.md#sound-sets)) | Only a missing subfolder of an Alert kind, when you click Open folder |
| The Claude app files in `%LOCALAPPDATA%\Claude-Data` | `lastFocusedAt`, `lastTurnEdgeAt`, the links, and `plan-usage-history.json` | Never |
| The Project folders | Git, sizes, the project settings for Folder trust, and the files of @ mentions | Through the Engines, the Terminals, and the `!` commands. The worktrees that the Harness makes, and the line `.claude/worktrees/` in `.git/info/exclude` of the repo when it is missing ([New Session page](window.md#new-session-page)). |
| `%TEMP%\harness-opened` | - | The read-only copies of files of another PC ([Network paths](devices.md#network-paths)) |
| The Start menu shortcut | - | The window shell |
| The Windows startup entry | Yes | The window shell, for the Autostart switch |

Sources: [#14](https://github.com/HaroldasKogstas/Harness/issues/14) (points 9, 10, and 12), [#12](https://github.com/HaroldasKogstas/Harness/issues/12) (point 27), [#16](https://github.com/HaroldasKogstas/Harness/issues/16) (points 15 to 19), [#17](https://github.com/HaroldasKogstas/Harness/issues/17) (points 10 and 25, For the build), [#18](https://github.com/HaroldasKogstas/Harness/issues/18) (point 23), [#19](https://github.com/HaroldasKogstas/Harness/issues/19) (point 28), [#20](https://github.com/HaroldasKogstas/Harness/issues/20) (points 9 and 17), [#21](https://github.com/HaroldasKogstas/Harness/issues/21) (points 22 and 33), [#22](https://github.com/HaroldasKogstas/Harness/issues/22) (points 5 and 11), [#23](https://github.com/HaroldasKogstas/Harness/issues/23) (points 24 and 25), [#26](https://github.com/HaroldasKogstas/Harness/issues/26) (point 24, For the build), [#27](https://github.com/HaroldasKogstas/Harness/issues/27) (point 15, For the build), [#29](https://github.com/HaroldasKogstas/Harness/issues/29) (points 8 and 9), [#30](https://github.com/HaroldasKogstas/Harness/issues/30) (points 17, 21, 22, and 24), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (points 1, 6, 7, and 9), [ADR 0003](../../adr/0003-harness-stack.md) (Side store, Migrations, Harness data), [ADR 0004](../../adr/0004-forks-and-rewinds.md), [ADR 0006](../../adr/0006-core-extensions-and-builds.md), [ADR 0010](../../adr/0010-deletes-by-hand-to-the-recycle-bin.md), [GLOSSARY.md](../../../GLOSSARY.md) (Side store, Harness data, Session files).

## Code layout

The Harness code is a small core plus Extensions. An Extension is one folder per feature area. It plugs in through one contract, `extension-api`, which is also the Later plugin API. Item 6 and the Self-editing constraint set this: Claude changes the Harness often, from Sessions inside it, so a broken feature must stay in its own place.

### Packages

The Harness code uses npm workspaces:

| Package | What it holds |
|---|---|
| `protocol` | The core messages, their schemas, and the envelope for the data and actions of Extensions |
| `extension-api` | The contract for Extensions |
| `host` | The Session host |
| `server` | The engine server core |
| `ui` | The UI shell |
| `window` | The Electron shell, with its Starting page and its rescue page |

Next to the packages:

- `extensions/<name>/`: `ui.tsx`, `server.ts`, `shared.ts`, and the tests of the Extension.
- `tools/`: the build, apply, restart, the fake Engine, and the fixture tool.
- `test/`: the fixtures and the smoke tests.

Words: an **Extension** is a unit of feature code. "Plugin" is Claude Code's word. "Module" is only the UI block of [GLOSSARY.md](../../../GLOSSARY.md). In design talk, a unit of code in the `codebase-design` sense is a "code module".

### Core

The core is what you need to start and continue a Session, and to roll back, with every Extension off. The core owns the processes, the stores, and the Session state.

| Part | What is core |
|---|---|
| Window shell and Session host | All of them |
| UI | Tabs. The Sidebar, with its rows, Marks, Flairs, and the Session menu. The chat view, with a plain view of each kind of message: the Turn with its Work line and reply, the Prompt with its files, one line for each tool call with its raw output, thinking, notices, compaction, fork marks, side paths, the Queue, and the permission, question, and plan cards. Find in page. The Prompt box. Permission prompts and questions. The New Session page. The terminal pane, with dialog runs and the Terminal fallback. The Settings page, with the Builds list and the Extension switches. The frames of the status line and the Session rail. |
| Engine server | The Engine drivers, the login guard, and Folder trust. The transcript reader and the watchers. The Session list, the Session states, and the seen rule. Forks, rewinds, and renames. The core Delete, with the Recycle Bin helper. The import write. The search index and the one search call. The usage record, and the Limit readings with the `/usage` run. The side store and `settings.json`. The version check. |

- **Pages and data:** only the Search page and the Stats page (with its summary, `/stats`, `/usage`, and `/cost`) are Extensions. The data under them is core. So Find in page, the 5-hour and Weekly Modules, and the Inbox work also while the Search or the Stats Extension is off.

### Extensions in v1

| Extension | What it holds | Contract kinds | Owner |
|---|---|---|---|
| `status-line` | The 10 Modules of the status line | Module, command | [Status line](window.md#status-line) |
| `session-rail` | The 5 Modules of the Session rail | Module, command | [Session rail](window.md#session-rail) |
| `search` | The Search page | Page, command | [Search page](search-and-stats.md#search-page) |
| `prompts` | The Prompts page | Page, command | [Prompts page](search-and-stats.md#prompts-page) |
| `stats` | The Stats page, the Stats summary of the New Session page, and the views of `/stats`, `/usage`, and `/cost` | Page, Module, command, settings section | [Stats page](search-and-stats.md#stats-page) |
| `storage` | The Storage page and `/storage` | Page, command | [Delete and the Storage page](sessions.md#delete-and-the-storage-page) |
| `fork-tree` | The Fork tree page and "Show in Fork tree" | Page, command | [Fork tree](sessions.md#fork-tree) |
| `inbox` | The Inbox page, the Alerts, the sound sets, and Mute | Page, command, settings section, tray item, side store table | [Inbox page](inbox.md#inbox-page), [Alerts](inbox.md#alerts) |
| `tool-cards` | The rich chat renderers: inline diffs, Subagent lanes, the thumbnails of tool images, the web sources, and the special tool cards | Chat renderer | [Chat view](session-view.md#chat-view) |
| `diff-review` | The Diff pane, the diff chip, the counts at a Turn end, Diff comments, Open in Rider, and `/diff` | Pane, chat header item, Turn-end item, command | [Diff pane](session-view.md#diff-pane) |
| `export-import` | Export (the Session menu and `/export`) and Import Session | Command, New Session page action | [Export and import](sessions.md#export-and-import) |
| `agents` | The Agents page with its Flow and Radar views, and the Flow and Radar rail parts | Page, rail part | [Agents page](window.md#agents-page) |
| `lot-map` | The Map rail part: a live map of the work of the Session, ported from lot-map (MIT, `LICENSE-lot-map.txt`) | Rail part | [Map](window.md#map) |
| `admin-rights` | The Module "Admin rights" of the rail: the Sessions that have administrator rights now | Module | [Admin mode](session-view.md#admin-mode) |
| `flame-chart` | The Timeline rail part: the Turn timeline, with the wait for the model, the model time, the tool calls, and the Subagents of one Turn on a time axis | Rail part | [Timeline](window.md#timeline) |
| `whip` | The Whip button, the whip, and its messages | Chat header item, settings section | [Whip](session-view.md#whip) |

- **Off switch:** each Extension has an on/off key in `settings.json`. All are on by default. The Extensions section of the Settings page lists them with a switch ([Settings page](settings-and-keys.md#settings-page)). An Extension that is off hides its Modules, pages, items, and settings section. A switch change reloads the window, and it also restarts the engine server when the Extension has a server half, by the restart rule of [Settings page](settings-and-keys.md#settings-page).
- **Core controls:** a core control that runs a command of an Extension, such as the files chip of the Work line, which opens a Turn diff, hides while that Extension is off.

### Contract kinds

The UI half of an Extension adds:

| Kind | What it adds | v1 users |
|---|---|---|
| Module | A Module in one of 4 places: the Sidebar, the Session rail, the status line, or the summary area of the New Session page. The Stats summary is Modules in that summary area. There is no separate block kind. | `status-line`, `session-rail`, `stats` |
| Page | A page that a Tab shows in place of its Session, with its button in the top Module of the Sidebar. The button can show a count, also with the Sessions of the other PCs whose state passes a test, and it can have a preview: a popup that a right-click, Shift+F10, or the Menu key on the button opens. | `search`, `stats`, `storage`, `fork-tree`, `inbox` |
| Chat renderer | A rich view of one kind of message or tool call. If it fails or is off, the plain view of the core shows. | `tool-cards` |
| Command | A slash name, a Session menu item, or keys: a row of the key map, with its context ([Key map](settings-and-keys.md#key-map)). The core and other Extensions run a command by its name. | Most Extensions |
| New Session page action | An action on the New Session page | `export-import` (Import Session) |
| Settings section | A section of the Settings page | `git`, `inbox`, `pulse-line`, `stats`, `status-line`, `system-monitor`, `whip` |
| Pane | A pane beside the chat | `diff-review` (the Diff pane) |
| Rail part | A part of the Session rail with its own toggle, next to Info | `lot-map` (the Map), `flame-chart` (the Timeline), `agents` (Flow and Radar) |
| Chat header item | An item in the chat header | `diff-review` (the diff chip), `whip` (the Whip button) |
| Turn-end item | An item at the end of a Turn | `diff-review` (the `3 files +40 −2` link) |
| Tray item | An item of the tray menu and a mark on the tray icon, which the window shell shows | `inbox` (Mute sounds and the mute mark) |

A settings section reads and writes the settings of its own Extension, which `settings.json` keeps under `extensionSettings.<extension>.<name>` ([Settings page](settings-and-keys.md#settings-page)).

The server half of an Extension adds:

| Kind | What it adds | v1 users |
|---|---|---|
| Named data | Data for one Session or for all Sessions, which its UI half reads | Most Extensions |
| Action | An action that its UI half calls | Most Extensions |
| Side store table | Its own tables, by the rules of [Migrations](#migrations) | `inbox` (the Inbox events) |

The UI half can also read the named data and call the actions of the same Extension on another PC, over the channel ([Pages of all PCs](devices-ui.md#pages-of-all-pcs)). An answer has one of three states: `asking`, `ok` with the value, or `missing` with the reason. The core checks each value with the schema of this PC. So a new field in a schema is optional, and a value of an older version that does not fit gives "runs an older Harness". A watch on another PC asks for patches (`patches` in `ext-watch`): the first `ext-data` holds the whole value, and each later one holds only what changed (`protocol/src/patch.ts`). Named data must not hold the time of the read, because then each read gives another value.

Through the same contract, the core gives each Extension:

- the Session list, the Session states, and the live events of all Sessions, with the Turn ends;
- the output events of the main agent of each Session that runs in the Harness (`core.output`): the Turn start (`session_state_changed` to `running`), a new message, the characters of each streamed text, thinking, or tool input part, the exact output tokens of a message with its thinking tokens, the tool call that runs, the start and the end of each thinking block, and the Turn end;
- the transcript reader, the search call, the usage record, and the Limit readings;
- the sent Prompts and the Drafts of all Projects, one record for each Prompt and for each Draft text (`core.prompts`, [Prompts page](search-and-stats.md#prompts-page));
- the numbers of the PC and their history (`core.system`, [System core service](#system-core-service));
- the core actions: open a Session or a page, Fork, rewind, rename, Delete, and the import write;
- the Harness events: a new version, a failed build, a crash, a bad `settings.json` edit, and a changed file format;
- Windows notifications, the native open and save dialogs, and the path of a dropped file, through the window shell, and the Away state;
- a worker thread for a heavy job, with progress.

### Rules

- **The v1 list:** the tables above are the full v1 list of kinds, and ADR 0006 takes this list. After v1, a new kind joins the contract only when two Extensions need it.
- **Server half:** it runs in the engine server, through an async API. So a Later move into a worker thread needs no change to the Extension. A server half whose setup does not end in 30 s fails to start, and its Modules show the error.
- **Messages:** each Extension defines the schemas of its data and actions in its `shared.ts`. The engine server checks every message against its schema.
- **Data reads:** a change of named data reads it again for each watcher. The read starts at once when the last read of that watcher started 0.2 s ago or more. Else it starts when those 0.2 s end, and the changes until then make one read. Only one read runs for a watcher at a time. A change during a read makes one more read after it, so the watcher gets the newest value. A read that gives the same value as the last one sends nothing. A watcher on another PC has a gap of 1 s in place of 0.2 s.
- **Import rules** (`npm run check` enforces them): an Extension imports only `extension-api` and its own files, never another Extension. The core never imports an Extension. UI code and server code never import each other. `host` imports only `protocol`.
- **Error isolation:** each Module, page, and chat renderer renders in its own error boundary, and each server call of an Extension is guarded. A broken Extension shows an error in its own place, and the rest of the Harness keeps working.
- **No fixed paths:** the Claude folder, the data folder, the port, and the pipe name come from one place. `HARNESS_DATA_DIR` moves the data folder, and the `settings.json` in that folder must give the port, the pipe name, and the Claude folder ([Tests](#tests), [Settings](settings-and-keys.md#settings)). So tests and a test instance never touch the real Sessions.
- **No console windows** (`npm run check` enforces it): each process start in the repo gives `windowsHide: true`. The Session host and the window shell have no console. So a console program that they start with no `windowsHide` gets a new console, and Windows opens a window of the default terminal on the main screen for a moment. The exceptions have a name and a reason in `tools/check-processes.ts`: a GUI program (`Harness.exe`, `explorer.exe`), which a hidden start hides, and a command-line tool that gives its own console to its child, so that Ctrl+C reaches the child. node-pty starts a console list agent when a Terminal ends, so the build gives that start `windowsHide: true` in its copy of node-pty.
- **Only adds:** what outlives a build only adds ([Migrations](#migrations)).
- **Built-in list:** the build makes the list of built-in Extensions. The Later plugin API loads user Extensions from a folder at run time ([Later seams](#later-seams)).
- **Libraries:** the build picks the libraries inside each part. This spec names React, Vite, Tailwind CSS, node-pty, Vitest, and Playwright. The theme colors are CSS variables ([Style](window.md#style)).

Sources: [#15](https://github.com/HaroldasKogstas/Harness/issues/15) (points 1 to 9), [#21](https://github.com/HaroldasKogstas/Harness/issues/21) (For the build), [#23](https://github.com/HaroldasKogstas/Harness/issues/23) (point 27), [#26](https://github.com/HaroldasKogstas/Harness/issues/26) (For the build), [#28](https://github.com/HaroldasKogstas/Harness/issues/28) (Core and Extensions), [#30](https://github.com/HaroldasKogstas/Harness/issues/30), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (points 5, 6, and 11), [ADR 0006](../../adr/0006-core-extensions-and-builds.md), [ADR 0003](../../adr/0003-harness-stack.md), [GLOSSARY.md](../../../GLOSSARY.md) (Extension, Module).

## Builds and apply

- **App package check:** `npm run build`, `npm start`, `npm run apply`, and `npm run update` first check whether their process runs inside an app package (`tasklist /apps` lists the process). A shell of the Claude desktop app runs inside its MSIX package, and Windows puts the data folder of each process of that shell into the folder of the package. Inside a package, the command changes nothing and stops with exit code 1. Its text names the package, tells you to use a normal terminal, and gives a WMI command that starts the command outside the package with no window. A test instance (`HARNESS_DATA_DIR` set) skips the check.

### Build

- `npm run build` makes `builds\<n>\`, and it never changes that folder again. The folder holds the bundled code of all parts and `build.json`: the branch, the commit, a flag for uncommitted changes, the folder of the source checkout, and the versions of Node, Electron, the SDK, and the Engine.
- The build also fills `runtime\` and `engines\`. It copies the `node.exe` that runs the build into `runtime\node-<version>\`. It copies `claude.exe` from `@anthropic-ai/claude-agent-sdk-win32-x64` into `engines\<Claude Code version>\`. It copies an exe only if that folder has no copy of it.
- `builds\current.json` names the current build and the last good build. When the file is broken, for example after a power cut, the build of the last apply is the current build, else the newest build. The Harness writes this file and `settings.json` through to the disk before it replaces the old file, because Windows can give back a file of zeros after a power cut.
- The Harness keeps the last 10 builds, and every build that a process still runs, also the Admin helper.
- Any branch or worktree can build. The Builds list shows the branch of each build.
- **Two builds at the same time:** a build holds the lock file `builds\publish.lock` while it takes its number and publishes: the Node and Engine copies, `current.json`, `window\`, and the keep rules. So the build that publishes last has the highest number, and `current.json` and `window\` name it. A build waits up to 60 s for the lock. It takes over a lock whose process is gone.
- **Recycle Bin helper, folder size helper, system sampler, and Admin helper:** the build compiles them with the C# compiler of the .NET Framework that ships with Windows, so the build needs no new toolchain. They go into the build folder ([Recycle Bin helper](#recycle-bin-helper), [Folder size helper](#folder-size-helper), [System sampler](#system-sampler), [Admin helper](#admin-helper)).
- **SDK bundle:** the SDK docs tell bundlers to import `@anthropic-ai/claude-agent-sdk/core` (SDK 0.3.282 or later), which takes `zod` and `@modelcontextprotocol/sdk` from the install. The engine server always passes `pathToClaudeCodeExecutable`, so the bundle needs no lookup of the SDK binary.
- **Node:** before the first build, upgrade the installed Node from 24.12 to 26.
- **npm:** npm stays. Each worktree runs its own `npm install`, about 0.7 GB and 1 minute.

### Harness.exe

- There is no installer. The Electron app is in `window\`, with a Start menu shortcut.
- A new window shell replaces the app in `window\` (`resources\app`) while the window shell process is stopped.
- **Electron copy:** `window\stamp.json` records the Electron version, the icon, and the version info of `Harness.exe`. When one of them differs, a build for `npm run apply` or `npm run update` stages a stamped Electron copy in `window-stages\<n>\`. A stage counts as a window change while its stamp differs from `window\stamp.json`, also when only the Session host changed. At the window switch, and at Restart > Window and a Full restart while the stage of the current build waits, the Session host stops the window shell, swaps the whole `window\` for the stage, with the app of the build in it, and starts the window shell. If the swap fails, the old `window\` stays. Each build deletes the older stages. `npm run build` replaces `window\` itself when the window shell does not run.
- The Start menu shortcut and the autostart entry point to `window\` ([Startup and tray](#startup-and-tray)).

### Apply

- `npm run apply` runs `npm run check`, builds, and asks the Session host to switch. It waits and prints the result: the new build runs, or the error, the log tail, and the build that runs again.
- It does the smallest restart that the change needs:

| Change | Restart |
|---|---|
| UI | The window reloads as soon as you do not type, click, scroll, or move the pointer in it for 3 seconds and no menu or dialog is open, at the latest after 20 seconds, and a window on another Device at the latest after 10 minutes (`ui/src/remote/newPage.ts`). What you do in a Tab of another PC counts too: its frame tells the window at most one time each second that you type or that a menu is open there. The Drafts are saved just before. What you typed into a dialog, such as the merge view of the Git page, does not outlive the reload. |
| Engine server | The engine server restarts. The Engines keep running ([Restarts and reattach](#restarts-and-reattach)). |
| Window shell | The window shell waits for the same quiet moment, at most 20 seconds (`window/src/leaving.ts`). Each page gives it what it keeps only for its own window: the caret, the half answers of a card, the open Side chat with its text, and the filter text of the Sidebar. The new window shell gives these values to its pages one time. A Full restart hands them over too, with no wait. Then its process stops, `window\` gets the new app (or the whole staged Electron copy), and the new window shell starts. Each window comes back as it was: hidden, minimized, behind, or in front. |
| Session host | A Full restart, when no Session is busy. The command returns at once, so the turn that ran it can end. It names the Sessions that the restart waits for. |

- **Tabs and Drafts** survive each step.
- **UI:** the engine server shows the UI of its own build. A UI-only apply tells it the build of the new UI. So a build that `npm run build` makes current changes nothing in a Harness that runs.
- **Build in use:** the Session host remembers the build of the engine server. At its start, that is its own build. Only an apply, a roll back, an update, or a Full restart changes it. A Restart of the engine server and a restart after a crash start the engine server of the build in use, not the build that `current.json` names. So a build that `npm run build` makes current never mixes with the parts that run.
- **What an apply compares:** the Session host compares the new build with the parts that run: the engine server with its build, the UI with the build that shows, and the window shell with the app in `window\`. It does not compare with `current.json`, because `npm run build` can make a build current that never ran. An apply of the build that runs keeps the last good build.
- **Window that stays:** the Session host waits at most 30 s for the window shell to close. After that, the apply fails and rolls back, so a Quit never waits behind it. When that window closes later, the Session host starts the window shell again.
- **While it waits:** `current.json` names the new build as the current build, and the build that ran before it as the last good build. So a crash of the Session host or a PC shutdown in the wait leaves a build to fall back to, if the Session host of the new build does not start after it. While Windows ends the session, the window shell does not fall back ([Windows sign-out, shutdown, and restart](#windows-sign-out-shutdown-and-restart)). `npm run apply` changes `current.json` itself only when no Session host runs.
- **Session host change:** the switch waits. The Session host starts the Full restart by itself at the first moment when no Session is busy and you did not type, click, scroll, or move the pointer in a window of the Harness for 15 seconds, also not in a Tab of another PC, so it never closes the window under your hands. `npm run apply`, `npm run update`, and Settings > Updates name the Sessions that it waits for, and Settings opens them with a click. If a Terminal runs a command then, the restart waits for your one confirm ([Quit and shutdown](#quit-and-shutdown)). The Session host compares its own code with the applied build, and it asks each new engine server for this wait again, so a restart of the engine server does not lose it.
- **New versions:** a new SDK (and so a new Engine), Electron, or Node version arrives as a normal build. A new Node version reaches the Session host at the next Full restart.
- **Any branch** can apply.
- **No file watcher and no hot reload.** Reasons: an agent edits many files in a row, so a watcher restarts on half-done code. And a window that runs from the source tree breaks with a bad edit, while it holds the Session that must fix it.

### Update

- **Channel:** the update target is `origin/release` when the remote `origin` has the branch `release`. Else it is `origin/master`. The check asks the remote for `release` (`git ls-remote`) and fetches it by name, so a clone with one branch or a shallow clone also follows it. The private repo has no `release` branch, so the Harness of the owner follows `origin/master`. The public repo has `release`, so each clone of it follows `origin/release`. The owner publishes a snapshot to `main` of the public repo first (`npm run public -- --push`), and moves `release` to it later (`npm run public -- --release`). So a public clone gets only a snapshot that the owner released. Each release has a new release number, the tag `v<number>`, and a GitHub Release with the section of that number in `CHANGELOG.md` as its notes.
- `npm run update` works in the source checkout of the current build. It refuses when a tracked file has changes that the Harness did not make, and it names the files and says how to undo the change. A file that is not tracked never blocks it. A `package-lock.json` that npm wrote again never blocks it: another npm version can rewrite the file, so the update puts back the committed file before the fast-forward and after its `npm install`. `npm run phrases` commits only on `master`, so it never puts a commit into a public clone. With the target `origin/master`, it also refuses when the checkout is not on `master` or cannot fast-forward. With the target `origin/release`, the checkout can be on any branch (`main` after a plain clone, `release` after `git clone --branch release`). It refuses when the checkout is ahead of `origin/release` ("This version is newer than the release") or has commits that `release` does not have. Then it fast-forwards the branch of the checkout to the target (`git merge --ff-only`). When git refuses because of a file, the result shows the text of git.
- After the fast-forward, it runs `npm install` only when `package-lock.json` changed or `node_modules` does not match it (for example, after a merge by hand), and `node node_modules/electron/install.js` when the Electron binary of `node_modules` is missing or is not the version of the package. Then it does what `npm run apply` does, without `npm run check`: the target passed its merge gate. When no Harness runs, it builds, makes the build current, and stops.
- **Automatic checks:** two settings of Settings > Updates control the checks of the Session host. "Check for updates" is Every 24 hours (the default), Every week, Every month, or Never. A periodic check runs when the time since the last check is longer than the period. The time of the last check is in the state file, so it holds over a restart. After a failed check (for example, no network), the next check comes after 1 hour. "Check at startup" (on by default) runs one check when the Session host starts, also with Never. A Full restart, and the restart of the Session host after an update or `npm run apply`, is not a start: the Session host marks the restart in the state file before it stops, and the new Session host reads the mark. The Session host reads the two settings from `settings.json` each minute, so a change applies with no restart.
- **Update mark:** a check runs `git fetch` in the source checkout. When the target has commits that the current build does not have, the tray icon has an update mark, the tray menu has Update Harness, and the logo becomes the Update button ([Window parts](window.md#window-parts)). A test instance never checks by itself. A check does not start while a check runs.
- **Git:** git never asks for credentials (`GIT_TERMINAL_PROMPT=0`, `GCM_INTERACTIVE=never`). A git call that runs for 5 minutes ends with its process tree, and it fails.
- **Update Harness:** the Session host runs `npm run update`, so the update outlives the restart of the window shell. One update runs at a time. While it runs, the tray item shows "Updating…" and is off. If a step fails, the running build stays.
- **Updates section:** Settings > Updates shows the two settings of the automatic checks, the version that runs and where updates come from (the branch and the repo of the remote, such as "the master branch of demo-owner/demo-harness"). For a channel that is not `release`, one more line says that the update brings the commits of that branch that the version that runs does not have yet, such as commits that a Session pushed and did not apply. Check for updates asks the Session host for a check now. While it runs, the section shows a wait. Then it shows "You have the newest version", the new version with its date and its number of changes and the link What's new, "This version is newer than the release branch", or the error of the check. It shows the time of the last check. Update now is on only when an update is ready. While the update runs, its busy text names the step: download, packages, build, or switch. The section shows the result of the last update: one line when it worked, the last lines of the output when it failed.
- **Version:** a version is the release number of its commit with the short commit and its date: "Harness 0.3.0 (abc1234 from <date>)". The release number is `version` of the root `package.json` of that commit (`git show <commit>:package.json`). A commit with no release number, such as an older snapshot, shows only the short commit and its date. When both versions have a release number, the new version shows both numbers: "Harness 0.3.0 → 0.4.0". When the remote of the channel is a GitHub address, the link What's new next to the new version opens `CHANGELOG.md` of the channel branch on GitHub in the browser. With another remote, there is no link.
- **State:** `builds\update.json` holds the update state: ready or not, running or not, the time of the last check, the result of the last update, and the channel, the version that runs, the new version, the error of the check, the step that runs, and the restart mark. The newer fields are optional, so an older build reads the file of a newer build, and the other way.
- **Result:** "Updated to build N", or the failed step with the log tail, is a Harness event in the Inbox, and a click on it opens Settings > Updates.
- **What's new:** before Update Harness starts, the Session host writes the version that runs (its commit and its release number) to `builds\whats-new.json`. When the update ends well, it adds the number of the new build. When the update fails, it deletes the file. An older Session host writes no such file: then the new engine server, when it starts in the switch step of the update, writes the file from the version in `update.json` (the version that runs before the update, with its release number) and the current build. Each build has `CHANGELOG.md` of its commit in its folder and the release number in `build.json`, so the changes come from the new build. When the update has ended well and the new build is current, the window shows the dialog "What's new in Harness <new version>": the bullet lines of each changelog section after the old version, up to the new version, newest first. With more than one section, each section has a heading with its version and date. The groups New, Changed, and Fixed show as small labels. The first sentence of each line has the text color, and the rest of the line is muted, so you can scan a long list. A long list scrolls inside the dialog. The link "Full changelog on GitHub" opens the What's new address of the channel in the browser. Close deletes the file, so the dialog shows once, also after more restarts of the window. When no section is after the old version (for example, two commits with the same version), or another build is current (a roll back), no dialog shows. When the old build has no release number, the dialog shows only the section of the new version. `npm run apply` and a build by hand show no dialog.

### Good build

- A build is good when the engine server answers and the window shows the UI shell, in time. Else the Session host starts the last good build again and shows the error. The failed build is a Harness event in the Inbox, and a click on it opens the Builds list ([Inbox events](inbox.md#inbox-events)).
- The Engines stay alive, so the Session that made the change can fix it.
- **Session host build:** if a new Session host ends without an answer, the window shell starts it one more time. If it ends again, the window shell starts the Session host of the last good build. The build changes and counts as failed only when the last good build answers. So a bad moment of the PC, such as a full disk, never marks a good build as failed. A Session host that starts slowly is not a failed build: while its process runs, the window shell waits for it, for at most 60 s. After that, the window shell logs it and shows the rescue page, and it does not change the build by itself. Retry ends that process and starts the Session host again. Roll back ends it and starts the Session host of the last good build.
- **Rescue page:** if the UI, the engine server, or the Session host fails later or at the start, the window shows its own rescue page: "The window did not load" or "The Harness stopped", the error with the name of the failed part, Retry, and Roll back with the number of the last good build. With no older good build, it has no Roll back. A click shows the Starting page while the part starts. For a port that another program uses and for a full disk, the page says it in plain words. The page is part of the window shell, not of the UI build, so a bad edit never locks you out.
- **Roll back:** it switches to the last good build, with the same smallest restart. It needs the Engine and the Node copy of that build, so the Harness keeps both while a kept build names them.

### Builds list

- The Settings page lists the builds: the number, the branch, the commit, the time, and good or failed, with Apply and Roll back ([Settings page](settings-and-keys.md#settings-page)).
- It also has the Update button of the tray, with the time of the last check and the last update result ([Update](#update)).
- **List sort:** each column of the Builds list sorts ([Lists](window.md#lists)).

### Recipes

- `CLAUDE.md` gets a short map of the layout and these rules.
- The project skills in `.claude/skills/` hold the recipes: `harness-dev-loop` (check, build, apply, verify, merge, push) and `add-extension` (a Module, a page, a renderer, data, an action).

Sources: [#15](https://github.com/HaroldasKogstas/Harness/issues/15) (points 10 to 13, 17, and 18), [#14](https://github.com/HaroldasKogstas/Harness/issues/14) (points 4 and 5), [#25](https://github.com/HaroldasKogstas/Harness/issues/25) (point 3), [#31](https://github.com/HaroldasKogstas/Harness/issues/31) (points 7 and 12), [ADR 0006](../../adr/0006-core-extensions-and-builds.md), [ADR 0003](../../adr/0003-harness-stack.md) (Node copies, Engine packaging), [ADR 0002](../../adr/0002-session-host.md) (Failed start), [stack-facts-web.md](https://github.com/HaroldasKogstas/Harness/blob/research/stack/docs/research/stack-facts-web.md) (Agent SDK).

## Tests

- **`npm run check`:** strict TypeScript, the import rules, the style rules, the process rule ([No console windows](#code-layout)), and all fast tests (Vitest). A failed check stops `apply`.
- **Core tests:** they go through the interface of each big core part, with fixture files and temp folders: the transcript reader, the Session list, the side store, the usage record, search, and the Session host.
- **Engine driver tests:** a fake Engine replays recorded runs through `spawnClaudeCodeProcess`. No test of the default suite uses tokens.
- **UI tests:** they render Modules, pages, and chat renderers from message fixtures.
- **Smoke tests:** a few Playwright tests run a full test instance, with its own data folder (`HARNESS_DATA_DIR`), port, and pipe, fixture transcripts in its own Claude folder, and the fake Engine. They also give Claude screenshots of a UI change.
- **Test instance:** when `HARNESS_DATA_DIR` is set, the `settings.json` in that folder must give the port, the pipe name, and the Claude folder. If one is missing, the Harness stops with an error. So a test instance never touches the real Sessions or the real Session host.
- **Live suite:** the real Engine on a scratch Project. It runs only on an SDK bump, and only when you ask. At its end, each test removes its scratch folders and their Session folders in `~/.claude/projects`. It finds each Session folder by the exact path of its scratch folder, and only inside its own `mkdtemp` folder, so it never removes your Sessions.
- **Bug fixes:** each bug fix comes with a test that fails before the fix.
- **Fixtures:** a tool copies a real transcript into `test/fixtures/`. It replaces all the text and keeps the structure, because transcripts can hold secrets and the Harness code is on GitHub.
- **Real Sessions:** tests never change `~/.claude/projects` or the Claude app files. They read them or work on copies.
- **Merge gate:** `npm run check` and the smoke tests pass before each merge into `master`. A git pre-push hook also runs `npm run check`. There is no GitHub CI.

Sources: [#15](https://github.com/HaroldasKogstas/Harness/issues/15) (points 14 to 16), [ADR 0006](../../adr/0006-core-extensions-and-builds.md) (Tests, Fixtures, Merge gate), [CLAUDE.md](../../../CLAUDE.md) (Real Session data).

## Startup and tray

### Start

1. **One copy:** the window shell takes the single-instance lock of Electron. A second start of `Harness.exe` shows the running windows, and then it exits. A second start with `--window=<preset>` hands the argument to the running window shell, which opens the window of that preset ([Window presets](window.md#window-presets)). A first start with `--window=<preset>` starts as with `--hidden`, and opens the preset window when the UI of the main window is ready.
2. **Starting page:** the window shell shows its own "Starting" page until the engine server reports ready. Like the rescue page, it is not part of the UI build. Its [Glyph water](window.md#glyph-water) is a script of the window build, from the same code module as the UI. If the engine server fails before it reports ready ([Crashes](#crashes)), the window shell shows the rescue page.
3. **Session host:** the window shell reads the port and the pipe name from `settings.json`, and it connects to the pipe of the Session host. If no Session host runs, the window shell starts one outside its own process tree, for example through Task Scheduler or WMI. Reason: Claude Code can kill the process tree of a Bash call, for example at a timeout or when a CLI Session ends, and a Session can start `Harness.exe` while no Harness runs. The window shell itself can die with that tree, because it is only a client.
4. **Engine server:** the Session host makes the token file if it is missing, and it starts the engine server of the current build ([Builds and apply](#builds-and-apply)).
5. **UI:** when the engine server reports ready, the window shell sets the token cookie and loads the UI from `http://127.0.0.1:<port>`. When the engine server does not answer that load, the window shows the Starting page and loads the UI again each second, for at most 30 s.
6. **Window restore:** the window shell reads the window file, and it shows the main window with its size, position, and maximized state. When the display of the window is gone, the window opens in the middle of the main display with its size and its maximized state. A hidden start keeps a maximized window hidden: the window maximizes when it shows. A window that no display shows any more comes to the main display when you open it.
7. **Tabs:** the Tabs come back. No Engine starts, except for a cut-off turn that continues by itself.
8. **Extra windows:** the engine server keeps the list of extra windows with their Tabs. The UI of the main window hands the list to the window shell, and the window shell opens each extra window with its bounds from `windows.json`. At a hidden start, the extra windows stay hidden until you open the Harness ([Windows](window.md#windows)).

- **No menu:** the window shell has no Electron default menu, so it has no reload key (the tray has Restart) and no full screen. Ctrl+Alt+I opens DevTools. There is no global hotkey. The tray icon, a click on a Windows notification, and a second start of `Harness.exe` show the window ([Key map](settings-and-keys.md#key-map)).
- **Shortcut:** the Start menu shortcut has an AppUserModelID and a ToastActivatorCLSID, because Windows shows notifications only for an app with them. At each start, the window shell calls `app.setAppUserModelId()` and `app.setToastActivatorCLSID()` with the same fixed values, because the default CLSID is new on each run. The window shell writes the shortcut when it is missing ([Alerts](inbox.md#alerts)). It also writes "Harness.lnk" to the Desktop one time, with the same AppUserModelID and no ToastActivatorCLSID ([Window presets](window.md#window-presets)).

### Autostart

- It is on by default. A switch on the Settings page turns it off, and so does Startup apps in Task Manager. The Windows startup entry is the only store of this setting, so the two always agree ([Settings](settings-and-keys.md#settings)). The window shell writes the entry through `app.setLoginItemSettings` (the Run key, with `path` and `args`).
- **First start:** the first start of the window shell makes the entry, and the window file records this. So the Harness never turns autostart on again after you turned it off.
- **At sign-in:** the window shell starts with the window hidden. It starts the Session host, and the Session host starts the engine server. The Tabs come back in the hidden UI.
- **CLI Sessions:** autostart also lets the engine server see each CLI Session that you start while the Harness runs, for the Rider Origin and the Device ([Origin and Device](sessions.md#origin-and-device)).

### Close and hide

- The X button and Alt+F4 hide the main window. The window shell and the UI keep running, and the window shows again at once. On an extra window, they close it, and its Tabs go to the closed Tabs ([Windows](window.md#windows)).
- Minimize goes to the taskbar.
- The first close shows one Windows notification: the Harness still runs in the tray, and Quit is in the tray menu. The window file records that it showed.
- The hidden UI keeps running, so the tray, the sounds, and the Windows notifications work. The window uses `backgroundThrottling: false`, so a hidden page does not slow down. Its live drawings and its CSS animations stop while it is hidden or minimized ([Motion](window.md#motion)).

### Tray icon

- The Harness icon has a dot when a Session shows as running (it is Running, or its background tasks run after its main turn ended: [Busy](sessions.md#busy)), and an orange dot when a Session needs you. It uses the Session states of the Sidebar, for every Session in the Sidebar, CLI and Claude app Sessions too ([Session states](sessions.md#session-states)).
- **Running dot:** the live core (`#ff5a36`), in a live halo (`#f2392b`) that breathes in the rhythm of the breathing dot of the live look ([Motion](window.md#motion)). The tray icon and the taskbar icon are pixel frames, so they do not follow the Running dot animation. The Taskbar animation setting chooses their pulse ([Settings](settings-and-keys.md#settings)): the breathing dot (the default), Ripple (a ring grows out of the core and fades), Morph (a square turns, becomes a dot, and becomes a square again), Heartbeat (the core beats two times and sends out a halo, then rests), or None (a still dot). Each look has the period and the easing of the Running dot look with the same name: Breathing dot 1.6 s, Ripple 2 s, Morph 2.6 s, Heartbeat 1.6 s. One painter in `protocol` (`taskbar-icon.ts`) paints the frames, 10 frames each second, with smooth edges on the dot, so a change smaller than one pixel shows. The window shell and the preview of the Settings page use the same painter. The window shell paints the frames of a look one time and keeps them. A timer aims at the time of each frame and shows the frame of the time since its start, so a late tick does not slow the look. Reason: a Node interval of 33 ms ticks only each 47 ms on Windows (the timer step is 15.6 ms). The timer runs only while the tray icon or the taskbar icon shows the running dot, and it stops when no Session runs. The tray icon shows the same frame as the taskbar icon at each tick. When the Windows animation setting is off, the window shell shows one static frame and runs no timer. It reads the setting at each change of the tray facts and at each frame. Reason for 10 frames: on 2026-11-16, the Windows 11 taskbar showed at most about 13 icon changes each second, also when the window shell set 33 or 71 icons each second. Each change costs `explorer.exe` CPU: about 0.8% of one core for each change each second, so 30 frames cost about 25% of one core and showed no more frames. At 10 frames, `explorer.exe` used about 6% of one core more, the window shell about 1.5%, and the taskbar showed each frame 100 ms apart.
- **Taskbar icon:** while a Session runs, the window icon itself is the App icon of the window with the running dot, so the taskbar button shows it. The window shell writes each frame as an `.ico` file with the sizes 16, 20, 24, 32, and 48 px to `tmp\taskbar\` of the data folder, the first time that an App icon and a look need it, so Windows takes the exact size for each display scale. While no Session runs, it writes no frame. When no Session runs, the window icon is the plain App icon again. The animation has one timer for all windows: each window shows the same frame of its own App icon. A change of the App icon of a window shows the frame of the current tick at once, so the animation does not start again. Reason: the running dot was an overlay icon first. Windows 11 draws an overlay at its real size only on taskbar buttons of the normal size. On a taskbar with small buttons (a full taskbar, for example on a narrow display), it draws each overlay as a small gray dot, and each overlay change starts the pop-in of that dot again. So the dot flashed 5 times each second there (user feedback, 2026-11-16). The window icon shows at each button size.
- **Needs-you dot:** a solid orange disc (`#f5733b`) of the full dot size, which never moves. So it differs from the running dot in color, in shape, and in motion.
- The tooltip gives the counts, for example "Harness: 2 running, 1 needs you".
- A left-click shows the main window, and each extra window that did not show since a hidden start.
- **App icons:** a set of icons on the same tile, in the same colors: "Harness" with the H, and "Git" with the diamond of the Git logo in the gradient, with its branch (three dots and their lines) in the dark of the tile (user feedback, 2026-11-23). The painter draws the H for each size in whole pixels. It draws the diamond with smooth edges, and it puts the lines and dots of the branch on whole pixels. The logo at the top left of a Git window is the gradient square of the H logo, with the diamond in the dark color in place of the H. The build writes each App icon as an `.ico` file (16 to 256 px) to `icons\` of its window part, and the window shell copies each file to `icons\` of the data folder at start, with the first 8 characters of the SHA-256 of its content in its name (`git-<hash>.ico`). Shortcuts and windows use the files of the data folder, so the place of a file does not change with a build that keeps the icon. A changed icon gets a new file, and the window shell gives it to each recorded shortcut. Reason: Windows caches an icon by its path, not by its content, so an icon file that changes at the same path keeps its old picture in the taskbar, in Explorer, and in other apps (user feedback, 2026-11-23). An older file stays, so a shortcut that you moved keeps its icon. The tray icon and `Harness.exe` keep the Harness icon. A later page or preset adds its icon to the set (`protocol/src/app-icons.ts`).
- **The App icon of a window:** the icon of the page in the focused Tab of the window, when that page names one (the `icon` of a page spec), else the icon of the window preset of the window, else the Harness icon. The window shows it in the taskbar, in Alt+Tab, and in the logo at the top left. So the Git page shows the Git icon also in the main window. The UI of each window tells the window shell its icon.
- **More windows:** the taskbar icon and the taskbar badge show on each window of the Harness, so each taskbar button shows them. The main UI is the only source of the tray state: the window shell ignores the tray state from the UI of an extra window.
- While sounds are muted, the icon has a mute mark ([Alerts](inbox.md#alerts)).
- When an update is ready, or while it runs, the icon has an update mark ([Update](#update)).
- **Taskbar badge:** the taskbar button shows a small round badge as an overlay at its bottom right corner, as the unread badge of Discord does. It has two looks, so that the user sees from the taskbar what waits for him (user feedback, 2026-12-09):
  - **Needs you:** while a Session needs you ([Needs you](sessions.md#needs-you-by-kind)), a red disc (`#e6554f`, the `--red` of the app) with a white "!". It wins over the unread count. Its description is "1 needs you" or "N need you".
  - **Unread:** else, while the number below is more than 0, a round copy of the Harness icon with the number: a ring in the gradient of the icon (`#e3343c` at the top left to `#f5733b` at the bottom right), the dark fill of the icon (`#151515`), and the number in the same gradient. A dark gap of at least 1 px is between the number and the ring. This is the look of the count bubble before the Needs you badge came: the user wants to keep it (user feedback, 2026-12-10). Above 9 it shows "9+". Its description is "N unread". The number is the number of Sessions with unread Alert events, plus each unread Limit event, the same number as on the Inbox button ([Inbox page](inbox.md#inbox-page)).
  - With no Session that needs you and 0 unread, the button has no overlay. A Session that only runs puts no overlay on the button: the running dot is on the taskbar icon.
  - A thin dark outline (`#151515`) around the disc or the ring keeps it apart from the icon under it and from a light or a dark taskbar. The window shell paints the badge with smooth edges at 16, 20, 24, and 32 px (the display scales 100%, 125%, 150%, and 200%). The ring width, the outline, and the pixel font are set by hand for each size: a bold 5 by 7 font at 16 px, a bold 6 by 8 font at 20 px, a bold 6 by 10 font at 24 px, and the bold 5 by 7 font at double size at 32 px. The font has 2 px stems, so the glyph reads thick. "9+" is too wide for the bold font at 16 and 20 px: there it uses a 4 by 7 font at 16 px and the bold 5 by 7 font at 20 px. On a taskbar with small buttons, Windows shows each overlay as a small gray dot. The tray icon keeps its dots, because a 16 px icon is too small for a glyph. The taskbar button never flashes.

### Tray menu

| Item | What it does |
|---|---|
| Open Harness | It shows the main window, and each extra window that did not show since a hidden start. |
| New window | It opens an extra window with one Tab with the New Session page ([Windows](window.md#windows)). |
| The Sessions that need you, up to 5 | A click opens the Session as a Sidebar click does ([Tabs](window.md#tabs)), and brings the window that shows it to the front: the window whose Tab holds the Session, else the main window. |
| Mute sounds | It mutes the sounds until you turn them on, or turns them on ([Alerts](inbox.md#alerts)). |
| Restart | "Harness (Sessions keep running)" restarts the engine server. "Window" restarts the window. |
| Roll back | It switches to the last good build. |
| Update Harness | Only when an update is ready, from `origin/release` or `origin/master` ([Update](#update)). It gets the new version, builds, and switches to the new build. It shows "Updating…" while it runs. Settings > Updates has the same action as Update now. |
| Full restart | It restarts all parts, after the wait of [Quit and shutdown](#quit-and-shutdown). |
| Quit Harness | It stops every part ([Quit and shutdown](#quit-and-shutdown)). |

- Restart, Roll back, Update Harness, and Full restart are Session host requests, and Full restart is its Restart of all parts. Quit is one more Session host request ([Lifecycle requests](#lifecycle-requests)).
- The menu belongs to the window shell, so it works when a bad UI build shows a blank page. The hidden UI gives the window shell the counts, the list, and the mute mark through the bridge.
- The tray menu has no Settings item.

### Alerts

- The hidden UI plays the sounds and asks the window shell to show Windows notifications, with the same code as for a visible window. Only the UI of the main window runs the Extension backgrounds, so each sound and each notification happens one time, also with more windows. A window background of an Extension runs in the UI of each window: the Inbox uses one to give the Mute state to the Mute button of each window.
- A click on a Windows notification opens the Session as a Sidebar click does, and brings the window that shows it to the front: the window whose Tab holds the Session, else the main window. `Notification.handleActivation()` gets a click after a restart.
- [Alerts](inbox.md#alerts) decides which events alert, and when.

Sources: [#31](https://github.com/HaroldasKogstas/Harness/issues/31) (points 1 to 5 and 11), [#21](https://github.com/HaroldasKogstas/Harness/issues/21) (points 22 and 25, Facts for the checks), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (points 1, 4, and 11), [#16](https://github.com/HaroldasKogstas/Harness/issues/16) (For #31), [ADR 0008](../../adr/0008-tray-and-lifecycle.md), [ADR 0006](../../adr/0006-core-extensions-and-builds.md) (Harness.exe).

## Quit and shutdown

### Quit

1. **Wait:** a Quit waits until no Session is busy. It stops idle Engines at once.
2. **Bar:** while it waits, the window shows, with a bar of the busy Sessions and what keeps each one busy: a turn, a background task such as a dev server, or a CLI turn in a Terminal fallback. The bar has "Quit now" and "Cancel" ([Window layout](window.md#window-layout)).
3. **Quit now:** it cuts the busy Sessions. A background task, such as a dev server, never ends by itself, so the bar shows it.
4. **Queue:** new Prompts stay in the Queue and are not sent, so the wait can end. The Engine gets none of them, also not for after its tool calls. They go out after the next start: at the start, the engine server sends the Queue of each idle Session that is not in a Limit wait, through the open-elsewhere guard and Folder trust. Cancel sends them at once in the same way ([Prompt box](session-view.md#prompt-box)).
5. **Commands:** a Quit does not wait for a shell command in a Terminal, or for a `!` command. The bar lists the Terminals and the `!` commands that run a command, and you confirm one time ([Terminal pane](session-view.md#terminal-pane)).
6. **Stop:** then the Session host stops the Engines, the Terminals, the `!` commands, and the engine server. The window shell stops last.
7. **Next start:** the cut-off rule applies to the turns that "Quit now" cut, and to the turns that waited for you. The engine server applies it after the first read of the session registry, and it checks the open-elsewhere guard again just before it continues a turn. So a turn that you continued in a CLI while the Harness was down gets the Continue banner, not a second Engine. A Limit wait of a Harness Session comes back too, and the Session continues at the reset. Each Terminal comes back with its saved output and a new shell when its pane shows.
8. **Frozen page:** when the window does not show the bar within 3 s, the window shell asks: "Quit now?", with the count of the Sessions at work, "Quit now", and "Cancel". This also applies to a Full restart from the tray. A frozen page cannot hold the end of the window shell: the window shell ends itself 3 s after the other parts stopped ([Frozen page](#frozen-page)).

### Full restart

- A Full restart from the tray uses the same wait and the same bar, with "Restart now" and "Cancel". Then it starts every part again ([Restarts and reattach](#restarts-and-reattach)).
- Before it starts, its notice lists the Terminals and the `!` commands that run a command, and you confirm one time.
- A switch to a new Session host build follows [Builds and apply](#builds-and-apply).
- **Quiet Full restart:** the Full restart that an apply starts by itself has no bar, and it can wait for hours for another busy Session. It does not pause a Queue: a new Prompt goes out as always, and the Queue of a Session goes out at the end of its Turn. A Session whose Queue holds a Prompt that goes out by itself (not one that waits for a Limit) counts as busy, so the wait neither stops its Engine nor ends while the Prompt goes out. It does not wait for [Admin mode](session-view.md#admin-mode), because the helper goes on to the new Session host. A Quit and a Full restart with its bar keep the Queue rule of [Quit](#quit).

### No engine server

- Only the engine server knows which Sessions are busy. While it is down, a Quit from the tray asks first: "Quit now? The Harness cannot see which Sessions are busy".
- The same question comes for a Full restart, also when `npm run restart -- all` asks for it.
- While it is down, a Windows shutdown is not delayed.

### Windows sign-out, shutdown, and restart

- Windows ends every process of the user. The Session host, the engine server, and the Engines cannot delay this: Node does not get the sign-out and shutdown events of Windows, so a Node process just ends. A window can delay it (`query-session-end`).
- So while a Session is busy, the window shows without the focus and delays the end, and Windows shows its list of apps that prevent shutdown. You pick "Shut down anyway" or "Cancel".
- Windows ends the Session host and the Engines when it asks, also while the window delays the end. So after "Cancel", the Sessions are cut off, and the cut-off rule applies.
- While Windows ends the session, it starts no new process. So the window shell does not start a Session host then: it waits for your Cancel (`WM_ENDSESSION`), for at most 15 s. After a Cancel, it starts the Session host at once. The window shell does not fall back to the last good build for a Session host that does not start then (for 2 minutes after the ask). It shows the rescue page, and Retry starts the Session host of the current build.
- Windows cannot tell a shutdown from a restart.
- A forced restart, such as a Windows Update restart after its deadline, cannot be delayed.
- At the next start, the cut-off rule applies. A cut-off turn that does not continue by itself shows as Needs you.

Sources: [#31](https://github.com/HaroldasKogstas/Harness/issues/31) (points 6 to 9), [#27](https://github.com/HaroldasKogstas/Harness/issues/27) (points 29 and 30), [#25](https://github.com/HaroldasKogstas/Harness/issues/25) (point 4), [ADR 0008](../../adr/0008-tray-and-lifecycle.md) (Quit, Full restart, No engine server, Windows sign-out), [ADR 0002](../../adr/0002-session-host.md) (Full restart), [GLOSSARY.md](../../../GLOSSARY.md) (Busy, Quit).

## Crashes

Each part restarts its child.

| Part that crashes | Who sees it | What happens |
|---|---|---|
| Engine server | The Session host | It ends the processes that the engine server left in its Job, and it starts the engine server of the build in use again at once. The Engines keep running, and the new engine server reattaches. The roll back rules apply to a new build ([Builds and apply](#builds-and-apply)). |
| Session host | The window shell, when the named pipe closes | It starts a new Session host after 0.5 s, so that it sees a Windows shutdown first. The new Session host first ends each process of the child list that still runs ([Session host](#session-host)). This is an unplanned Full restart: every Engine has stopped, and the cut-off rule applies. The engine server stops when it loses its Session host. Each window keeps its page, and the page connects again by itself, so the text that you type stays. When the new engine server has another build, the page loads itself again as soon as nobody types. |
| UI page | The window shell | It reloads the page. After 3 crashes of an extra window in 5 minutes, it waits 30 s before each reload of that window. |
| Graphics process of the window | The window shell | Chromium starts a new one at once, and the page draws all its canvases again. The window log gets a `child-process-gone` line with the kind, the reason, and the exit code. |
| Window shell | Nothing | The Sessions keep running, but the tray and the Alerts stop until you start the Harness again. |
| Engine | The engine server | The turn shows the Continue banner, and the Inbox gets an Error event ([Cut-off turns](#cut-off-turns)). |

- **Crash loop:** after 3 crashes of one part in 5 minutes, the restarts of that part stop. The window shows its rescue page with the error, the log, Retry, and Roll back.
- **Events:** each crash and restart of a part is a Harness event in the Inbox. It says what the crash means for you ("The Harness crashed and restarted. Your Sessions kept running."), and a click on it opens the log ([Inbox events](inbox.md#inbox-events)).

### Priority

Agents, builds, and tests can use all processors of the PC. So the parts of the Harness that you see run with the priority "Above normal" of Windows: the window shell with each page of its windows, the engine server, and the Session host. They use little, so nothing else gets slower. The programs that they start, such as an Engine, a Terminal, and git, have the normal priority. Chromium gives a page that it takes for hidden the lowest priority, and a page then stands still for seconds on a busy PC. The window shell turns that off (`disable-renderer-backgrounding`), and it looks at the priority of its pages one time each second and when a page loads, so the first draw after a start has it too.

### Frozen page

A page can stop with no crash: a loop holds it, or it waits for the graphics process. The window shell asks each page for a sign of life one time each second. The preload script answers, and it says whether a frame came since the last answer. While DevTools is open, the window shell does not look.

1. **Log:** after 5 s with no answer, the window log gets a `page-frozen` line, and one more each 30 s. It holds the cause, the JavaScript stack, each process of the app with its processor time and its memory, the load and the free memory of the PC and of the graphics card from the last sample, and the names of the parts in view. It holds no text of a chat. The causes are:
   - `works`: the page uses more than 20 % of a processor core. The stack names the function.
   - `waits`: the page uses less. It waits outside of JavaScript, so there is no stack.
   - `no-frame`: the page answers, but it gets no frame for 5 s while its window shows and you are not Away. The picture of the window stands still. A window behind other windows, and a window in a move, in a size change, under an open menu, or under a file dialog, still gets all its frames. A minimized window gets 1 frame in a second, and the window shell does not look at the frames of a window that is hidden, minimized, or on a locked PC.
2. **New graphics process:** for `waits` and `no-frame` in a window that shows, the window shell ends the graphics process of the app. Chromium starts a new one, and the window goes on about 7 s after the freeze began. It does this at most 2 times in 10 minutes, because after 3 ends in a short time Chromium draws without the graphics card until the next start of the window shell. When the processors of the PC are at 95 % or more, a page that `waits` can wait for its turn. So the window shell does not end the graphics process at the first report of a fault, only at the next one, 30 s later.
3. **Offer:** after 15 s with no answer, a dialog of Windows opens on that window when it has the focus: "The Harness window does not respond. Your Sessions go on." A frozen window without the focus asks nothing, because a dialog takes the focus of your other work. It asks when you click on it. Its buttons are "Reload the window" and "Wait". After "Wait", it asks again after 30 s. At the moment when the page answers again, the dialog closes, and the log gets `page-back` with the seconds. A window that is hidden reloads with no question after 30 s.
4. **Reload:** the window shell ends the page, and the rules of a UI page that crashes apply. The window comes back at the same Tab with the same Draft.
5. **Close:** the × of an extra window with a frozen page hides it at once, and the main window closes it.
6. **Quit:** a frozen page does not hold it ([Quit](#quit)).

Sources: [#31](https://github.com/HaroldasKogstas/Harness/issues/31) (point 10), [#21](https://github.com/HaroldasKogstas/Harness/issues/21) (points 6 and 9), [ADR 0008](../../adr/0008-tray-and-lifecycle.md) (Crashes), [ADR 0006](../../adr/0006-core-extensions-and-builds.md) (Rescue page).

## Version notice

- **Check:** the engine server checks once a day for a new Agent SDK (and so a new Engine), Electron, or Node 26 version. It reads the npm registry for `@anthropic-ai/claude-agent-sdk` and `electron`, and the Node release list (`https://nodejs.org/dist/index.json`) for Node 26.
- **Notice:** each new version makes one Harness event in the Inbox. A click on it opens the changelog of that version. It never alerts ([Inbox events](inbox.md#inbox-events)).
- **Store:** the side store keeps the time of the last check and the versions that it reported.
- **Nothing changes by itself:** a Session bumps the version, and it arrives as a normal build ([Builds and apply](#builds-and-apply)). Reason: each SDK bump can change the SDK API, so a Session must build and test it.
- **Display:** the Engine version shows in the Session rail and on the Settings page ([Engine](#engine)).

Sources: [#31](https://github.com/HaroldasKogstas/Harness/issues/31) (point 13), [#21](https://github.com/HaroldasKogstas/Harness/issues/21) (point 6, For #31), [ADR 0008](../../adr/0008-tray-and-lifecycle.md) (Version notice, Considered Options).

## Later seams

| Later item | What v1 keeps |
|---|---|
| Plugin and panel API, and a manager of user Extensions | `extension-api` is the plugin API. The build makes the list of built-in Extensions. Later, the engine server loads user Extensions from a folder at run time, and React loads their UI code from the engine server. Each Extension already has an off switch, its own error boundaries, and guarded server calls. The Extensions section of the Settings page is the base of the manager of user Extensions. Claude Code's own `/plugin` manager is another thing. |
| Modules from user Extensions | The Module kind of the contract, and the free slots of the status line and the Session rail |
| The server half of an Extension in a worker thread | The server half already runs through an async API. |
| Phone and other PCs (item 16) | The engine server serves the UI over HTTP and a WebSocket, not over Electron IPC, and the UI works without the bridge of the window shell. A second listener on the Tailscale address, with a paired token, adds the access. The side store records the Device of each Session, and each usage row stores its PC. |
| Remote Control and phone push (item 16) | The Terminal fallback runs `/remote-control` until then. The skipped SDK test (a `/remote-control` Prompt, or `remoteControlAtStartup`) runs when the Later map plans it. The SDK `/bridge` export stays out, because it needs your OAuth token. |
| The IDE link: `/ide`, selection context, IDE diagnostics, and the diff in the IDE | The Terminal fallback runs `/ide` until then. The skipped SDK test (`CLAUDE_CODE_AUTO_CONNECT_IDE=true` or `--ide`, then `mcp__ide__getDiagnostics` in `init.tools`) runs when the Later map plans it. After an upgrade to Rider 2025.2 or later, the MCP Server of Rider joins with no Harness code. |
| Browser pane, and the panes for files, plans, tasks, and Subagents | The pane kind of the contract. The Browser pane is an Electron `WebContentsView` in its own session, so its pages never get the token cookie. `webContents.debugger` gives element pick and page capture. |
| Claude in Chrome (`/chrome`) | It is Engine work, and the Engines load your Claude Code settings and MCP servers. Until the Later map, the Terminal fallback runs `/chrome`. |
| Chat-app servers (`--mcp-config`) and Channels | Both start through launch flags of the Engine. The side store keeps the launch flags of each Session, and each new Engine gets them. |
| More launch flags | The side store keeps the launch flags of each Session, and each new Engine gets them. |
| Pop-out windows and split view | More Electron windows on the same engine server. The rule of one Session, one Tab holds across all windows. |
| Harness MCP server, app tools for Claude, work across app Sessions, and Claude's own access to the terminal pane | An MCP route on the engine server. Each Engine gets the token in its MCP config. The one search call serves it too ([Search index](search-and-stats.md#search-index)). |
| Local scheduled Sessions | The Session host and the engine server already run with no window, and autostart starts them at sign-in. |
| Editors, command palette, keybindings file, and theme picker | UI and file work only. The key map is one table with a context on each row, and Extensions add rows to it. The theme is CSS variables. |
| Animated agent view and the trained TTS voice | A canvas in the UI. A local voice process starts in the Session host, as any other child process. |
| Keep awake | v1 has the sleep rule: the Engines pause, and a turn that fails follows the cut-off rule. |
| Session presets | The New Session page action kind of the contract |
| A hook, if a Later feature adds one | An `http` hook to the engine server, with the token in a header (the value needs `allowedEnvVars`) and a short `timeout`, because the default is 600 s. A refused connection is a non-blocking error, so the restart gap of the engine server does no harm. |

Sources: [ADR 0003](../../adr/0003-harness-stack.md) (Later-ready, Left to other tickets), [ADR 0006](../../adr/0006-core-extensions-and-builds.md) (Later plugin API, Server half), [ADR 0001](../../adr/0001-agent-sdk-engine.md) (Not tested), [ADR 0008](../../adr/0008-tray-and-lifecycle.md) (Sleep), [#10](https://github.com/HaroldasKogstas/Harness/issues/10) (points 8 to 10), [#24](https://github.com/HaroldasKogstas/Harness/issues/24), [#26](https://github.com/HaroldasKogstas/Harness/issues/26) (For the build), [v1 cut](../../v1-cut.md), [sdk-links.md](https://github.com/HaroldasKogstas/Harness/blob/research/sdk-links/docs/research/sdk-links.md).

## Check before coding

| Fact to check | If it fails |
|---|---|
| FTS5 with the `trigram` tokenizer (`trigram case_sensitive 0` for the search index) in `node:sqlite` on Node 26. It passes on Node 24.12, in WAL mode. | The search index file alone uses a maintained SQLite package for Node that bundles its own SQLite with FTS5, such as `better-sqlite3`. The side store stays on `node:sqlite` ([Search index](search-and-stats.md#search-index)). |
| `node:sqlite` and node-pty on Node 26 itself. Both pass on Node 24.12: node-pty spawn, input, resize, and kill. | The Session host and the engine server run on Node 24 LTS (24.15 or later) until a fix. |
| node-pty 1.1.0 prints `AttachConsole failed` at each `kill()`. 1.1.0 and 1.2.0-beta both kept 7 more pipe handles after 8 spawns. The Session host runs for a long time, so check that the count stops growing. | Try 1.2.0-beta, which also stops the message. If the count still grows, v1 accepts it: about 1 handle per spawn, and each Full restart starts a new Session host. |
| The reattach cases that #29 did not test: an Engine more than 2 versions older than the SDK, an older SDK on a newer Engine after a Roll back, SDK hooks, MCP servers, or Subagents during a reattach, and `request_user_dialog` dialogs. | The cut-off rule applies. |
| A cut-off turn older than 1 hour. | The Continue banner shows. |
| PC sleep. | A turn that fails because of the sleep follows the cut-off rule. |
| The environment that the Session host reads fresh from Windows: it reads the user and system environment keys of the registry, and it expands them, as Explorer does. #29 used its own environment minus the Claude variables. | The Session host uses its own environment minus the variables of [Clean environment](#clean-environment), as #29 did. |
| The exact names of the Session ID and messaging socket variables that a Claude Code process passes to its children. | The fresh environment holds none of them. |
| Whether the SDK puts `CLAUDE_CODE_ENTRYPOINT=sdk-ts` into the `env` that it gives `spawnClaudeCodeProcess`. | The engine server names `CLAUDE_CODE_ENTRYPOINT=sdk-ts` for each Engine itself. |
| Whether SDK Sessions offer `AskUserQuestion` without `CLAUDE_CODE_ENABLE_ASK_USER_QUESTION_TOOL=true`. The #29 prototype set it. | Set it for each Engine. |
| How a new Engine gets the stored "Allow for this Session" grants. #29 saw them go away after a resume. | The engine server answers `canUseTool` itself for a tool call that a stored grant allows. |
| Whether each child of the Session host ends when the Session host ends, also at a crash or a TerminateProcess. On Windows, Node ends each child of `child_process.spawn` with its parent, unless the child is detached. node-pty does not start its processes through Node. | The child list: a new Session host ends each listed process that still runs, before it starts the engine server ([Session host](#session-host)). |
| The shutdown delay through `query-session-end` from a hidden window, and the text that Windows shows. | Windows ends the Harness with no delay, as at a forced restart, and the cut-off rule applies at the next start. |
| The start of the Session host outside the process tree of the window shell. | Task Scheduler and WMI are the two ways. If one fails, use the other. |
| Windows notifications through the Start menu shortcut, with no installer. | v1 ships with no Windows notifications. The sounds, the tray dot, and the Inbox still call you ([Alerts](inbox.md#alerts)). |
| Sounds after a hide of several hours. Test it on the Electron of the build before the Inbox is built. | If Chromium throttles the hidden page, the window shell plays the sounds in a small hidden window of its own, with `backgroundThrottling: false`. The UI still decides each Alert, so the Harness keeps one alert path ([Alerts](inbox.md#alerts)). |
| The memory use of the hidden UI. The UI page of the Claude app used 589 MB on this PC. | Measure it, and v1 accepts it. The Later map can take up the tray-only option of [ADR 0008](../../adr/0008-tray-and-lifecycle.md). |
| That the progress sink of the Recycle Bin helper stops exactly the items whose flags lack `TSF_DELETE_RECYCLE_IF_POSSIBLE` in `PreDeleteItem`, and no other item ([Recycle Bin helper](#recycle-bin-helper)). | Until the check passes, the Delete moves no file. If the sink cannot do it, the helper checks each file before the move instead: its drive has a Recycle Bin, that bin does not delete at once, and the file is smaller than the largest size of the bin. A Session with a file that fails the check stays ([Delete and the Storage page](sessions.md#delete-and-the-storage-page)). |
| The field name of the trust record of Claude Code in `~/.claude.json` ([Folder trust](#folder-trust)). | The Harness asks one time for each Project with project settings, and the side store keeps the answer. |

Sources: [ADR 0002](../../adr/0002-session-host.md) (Not tested), [ADR 0003](../../adr/0003-harness-stack.md) (Not tested), [ADR 0008](../../adr/0008-tray-and-lifecycle.md) (Not tested), [#29](https://github.com/HaroldasKogstas/Harness/issues/29) (points 9 and 10), [#27](https://github.com/HaroldasKogstas/Harness/issues/27) (Check before coding), [#30](https://github.com/HaroldasKogstas/Harness/issues/30) (Check before coding), [#31](https://github.com/HaroldasKogstas/Harness/issues/31) (point 14), [stack-facts-local.md](https://github.com/HaroldasKogstas/Harness/blob/research/stack/docs/research/stack-facts-local.md), [reattach prototype](https://github.com/HaroldasKogstas/Harness/tree/prototype/reattach/prototypes/reattach).
