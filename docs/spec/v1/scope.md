# Scope

This file tells where the spec specifies each v1 feature. It also holds the complete Later list, the skip list, and the rows of the v1 cut that later tickets changed. The cut itself is [`docs/v1-cut.md`](../../v1-cut.md) ([#11](https://github.com/HaroldasKogstas/Harness/issues/11)). Where the cut and a later ticket differ, the spec holds the later decision. The feature names are the row names of the [feature-match list](https://github.com/HaroldasKogstas/Harness/blob/research/claude-code-parity/docs/research/claude-code-parity.md), so some of them keep the words of Claude Code.

## v1 features

v1 has every item of the first wishlist of the user on the map, plus the Claude Code features that daily work needs: chat, permissions, models, the Prompt box, Sessions, Forks, and rewind. A free feature runs in the Engine, and the Harness only shows its output in the chat. Each costly feature has a cheap form in v1. `DISABLE_TELEMETRY` stays on, so the features that need feature flags get no Harness UI ([Skip list](#skip-list)).

### Brief items

| Item | Feature | Cut | Spec sections |
|---|---|---|---|
| 1 | Status line | v1. The Harness draws all 22 widgets of the user's ccstatusline in 10 Modules. No ccstatusline runs. | [Status line](window.md#status-line) |
| 2 | Sidebar of all Sessions, with Session states, Origin, Marks, and Sessions per Project | v1 | [Sidebar](window.md#sidebar), [Session list and Projects](sessions.md#session-list-and-projects), [Session states](sessions.md#session-states), [Origin and Device](sessions.md#origin-and-device), [Marks](sessions.md#marks) |
| 3 | Tabs | v1 | [Tabs](window.md#tabs) |
| 4 | Search of all Sessions | v1 | [Search page](search-and-stats.md#search-page), [Search index](search-and-stats.md#search-index) |
| 5 | Forks and the Fork tree | v1 | [Forks and rewinds](sessions.md#forks-and-rewinds), [Fork tree](sessions.md#fork-tree) |
| 6 | Easy to edit | v1 | [Code layout](architecture.md#code-layout), [Builds and apply](architecture.md#builds-and-apply), [Tests](architecture.md#tests) |
| 7 | Private GitHub repo, push each change | Done. `HaroldasKogstas/Harness` is on GitHub, and `CLAUDE.md` holds the git rule. | The merge gate: [Tests](architecture.md#tests) |
| 8 | Up-arrow history that keeps the Draft | v1 | [Prompt box](session-view.md#prompt-box) |
| 9 | Animated agent view | Later | [Later list](#later-list) |
| 10 | Usage stats | v1, cheap forms only | [Stats page](search-and-stats.md#stats-page), [Usage record](search-and-stats.md#usage-record), [Limits](search-and-stats.md#limits). Disk use: [Delete and the Storage page](sessions.md#delete-and-the-storage-page). |
| 11 | Session rail | v1 | [Session rail](window.md#session-rail) |
| 12 | All Claude Code features | Per feature | [Claude Code features](#claude-code-features) |
| 13 | Visual style | v1: H12 "Graphite" | [Style](window.md#style) |
| 14 | Previews of pasted files | v1 | [Prompt box](session-view.md#prompt-box), [Chat view](session-view.md#chat-view) |
| 15 | Sidebar sort, groups, and Flairs | v1 | [Sidebar](window.md#sidebar), [Session list and Projects](sessions.md#session-list-and-projects) |
| 16 | Multi-device and Android | Built after v1, in 0.6.0. The rest is Later. | [Devices](devices.md), [Device link](device-link.md), [Devices UI](devices-ui.md), [Remote window](remote-window.md), [Phone layout](phone-ui.md), [Android app](android-app.md), [Later list](#other-devices-item-16) |
| 17 | Export and import | v1: a Markdown export and a Session bundle | [Export and import](sessions.md#export-and-import) |
| 18 | Tab and Session names | v1 | [Tabs](window.md#tabs), [Session names](sessions.md#session-names), [Status line](window.md#status-line) |
| 19 | Event list | v1, as the Inbox | [Inbox events](inbox.md#inbox-events), [Inbox page](inbox.md#inbox-page) |
| 20 | Alert sounds from the user's audio files | v1 | [Alerts](inbox.md#alerts), [Sound sets](inbox.md#sound-sets) |
| 20 | Trained TTS voice | Later | [Later list](#later-list) |
| 21 | Cost audit | Done | [Costly forms](#costly-forms) |
| 22 | Survey of other harnesses | Done | [Survey additions](#survey-additions) |

Sources: [v1 cut](../../v1-cut.md), [#8](https://github.com/HaroldasKogstas/Harness/issues/8), [#9](https://github.com/HaroldasKogstas/Harness/issues/9), [#11](https://github.com/HaroldasKogstas/Harness/issues/11), [#15](https://github.com/HaroldasKogstas/Harness/issues/15), [#20](https://github.com/HaroldasKogstas/Harness/issues/20), [#23](https://github.com/HaroldasKogstas/Harness/issues/23).

### Survey additions

These additions of the harness survey are in v1.

| Feature | Cut | Spec sections |
|---|---|---|
| Keep Sessions past the 30-day cleanup | Done: `cleanupPeriodDays` is 36500 on this PC. The side store holds no copy of a transcript. | [Session store](sessions.md#session-store), [Stores and files](architecture.md#stores-and-files) |
| Live state of every Session | v1 | [Live state](sessions.md#live-state), [Session states](sessions.md#session-states) |
| Needs-you inbox: filters, click-to-jump notifications, a state dot on each Tab | v1, as the Inbox | [Inbox page](inbox.md#inbox-page), [Alerts](inbox.md#alerts), [Tabs](window.md#tabs) |
| Diff review with line comments, and the changes since the Session started | v1 | [Diff pane](session-view.md#diff-pane) |
| Limits first: 5-hour and weekly use, reset times, burn forecast | v1 | [Limits](search-and-stats.md#limits), [Stats page](search-and-stats.md#stats-page), [Status line](window.md#status-line) |
| Forks that handle files | v1: the same folder or a new worktree. No Fork restores code ([Changes to the v1 cut](#changes-to-the-v1-cut)). | [Forks and rewinds](sessions.md#forks-and-rewinds) |
| Worktree per Session, opt-in | v1 | [New Session page](window.md#new-session-page) |
| Prompt box extras: Queue, steer, stash, Draft recall, history search | v1 | [Prompt box](session-view.md#prompt-box) |
| Terminal pane | v1 | [Terminal pane](session-view.md#terminal-pane) |

"One event intake through HTTP hooks" is not a feature. The Harness adds no hooks: the Sidebar and the Inbox read Session state ([ADR 0011](../../adr/0011-alerts-without-hooks.md)).

Sources: [#8](https://github.com/HaroldasKogstas/Harness/issues/8), [#11](https://github.com/HaroldasKogstas/Harness/issues/11), [#18](https://github.com/HaroldasKogstas/Harness/issues/18), [#21](https://github.com/HaroldasKogstas/Harness/issues/21), [harness survey](https://github.com/HaroldasKogstas/Harness/blob/research/harness-survey/docs/research/harness-survey.md).

### Costly forms

v1 builds the cheap form of each costly feature (item 21).

| Feature | Cheap form in v1 | Spec section |
|---|---|---|
| Status line (item 1) | The Harness draws every widget from its own data, and it updates the data for the visible Tab only. No ccstatusline runs. | [Status line](window.md#status-line) |
| Disk use (item 10) | A full walk of each Project folder on Refresh and once a day, plus a walk of the changed folders at each turn end. The size of the Session files of each Project updates live. | [Delete and the Storage page](sessions.md#delete-and-the-storage-page) |
| Network use (item 10) | None. Network use is skipped for good. | [Skip list](#skip-list) |
| Animation (items 9 and 13) | Animate only when a state changes, with `transform` and `opacity`. Nothing runs all the time. | [Style](window.md#style) |
| Titles (items 2 and 18) | Claude Code's own titles. A new Harness Session gets the AI title of the Engine from its first Prompt: one small Haiku call. | [Session names](sessions.md#session-names) |
| Trained TTS voice (item 20) | Later. Pre-recorded sounds are in v1. | [Sound sets](inbox.md#sound-sets) |

Sources: [#9](https://github.com/HaroldasKogstas/Harness/issues/9), [#11](https://github.com/HaroldasKogstas/Harness/issues/11), [#13](https://github.com/HaroldasKogstas/Harness/issues/13), [#16](https://github.com/HaroldasKogstas/Harness/issues/16), [#20](https://github.com/HaroldasKogstas/Harness/issues/20), [#22](https://github.com/HaroldasKogstas/Harness/issues/22), [cost audit](https://github.com/HaroldasKogstas/Harness/blob/research/feature-costs/docs/research/feature-costs.md).

### Claude Code features

The rows follow the 34 groups of the v1 cut. A feature marked "free" runs in the Engine, and the [Chat view](session-view.md#chat-view) shows its output.

| Group | v1 features | Spec sections |
|---|---|---|
| 1. Input and prompt box | Send and interrupt, Steer mid-turn, Message queue, Multiline input, Prompt history, History search, Draft safety, @ file mentions, Attachments, Large paste chips, Shell mode (`!`), Slash menu, Spell check, Hidden-character guard | [Prompt box](session-view.md#prompt-box). The previews in sent Prompts: [Chat view](session-view.md#chat-view). The `!` command processes: [Session host](architecture.md#session-host). The spell check switch: [Settings](settings-and-keys.md#settings). The keys: [Key map](settings-and-keys.md#key-map). |
| 2. Permissions and permission modes | Manual mode (`default`), Accept edits mode, Plan mode, Auto mode, Bypass permissions mode, Mode picker, Permission prompt, Permission rules (free), Working folders, Protected and critical paths (free), Folder trust, Auto mode setup | The modes and the Mode picker: [Prompt box](session-view.md#prompt-box), [New Session page](window.md#new-session-page). Permission prompt: [Chat view](session-view.md#chat-view). The stored grants: [Restarts and reattach](architecture.md#restarts-and-reattach). Working folders: [New Session page](window.md#new-session-page); `/add-dir`: [Engine](architecture.md#engine). Folder trust: [Engine](architecture.md#engine); its question at the first send: [New Session page](window.md#new-session-page), [Prompt box](session-view.md#prompt-box). Auto mode setup (a dialog run): [Terminal pane](session-view.md#terminal-pane). |
| 3. Planning | Plan approval, Plan-based title (free) | Plan approval (the plan card): [Chat view](session-view.md#chat-view). Plan-based title: [Session names](sessions.md#session-names). |
| 4. Models and responses | Model picker, Effort level, Fast mode, Extended thinking, Fallback model (free), 1M context (free), Reply language (free), Switch on a flagged message | Model picker, Effort level, and Fast mode: [Prompt box](session-view.md#prompt-box), [New Session page](window.md#new-session-page). "fast" in the Model Module: [Status line](window.md#status-line). Extended thinking has no Harness switch, because the effort level covers it ([Prompt box](session-view.md#prompt-box)). The thinking, the free features, and the notice of a model switch: [Chat view](session-view.md#chat-view). |
| 5. Slash commands, free | `/agents`, `/artifact-capabilities`, `/artifact-diagramming`, `/autofix-pr`, `/batch`, `/claude-api`, `/claude-in-chrome`, `/code-review`, `/compact`, `/dataviz`, `/debug`, `/deep-research`, `/design`, `/design consent` and `/design revoke`, `/design-login`, `/design-sync`, `/desktop`, `/doctor`, `/fewer-permission-prompts`, `/heapdump`, `/init`, `/insights`, `/list-agents`, `/plugin-authoring`, `/recap`, `/reload-plugins`, `/reload-skills`, `/review`, `/run`, `/run-skill-generator`, `/schedule`, `/security-review`, `/simplify`, `/slides`, `/statusline`, `/ultrareview`, `/update-config`, `/verify`, `/workflow-authoring`, your own commands | [Chat view](session-view.md#chat-view). The slash menu that lists them: [Prompt box](session-view.md#prompt-box). |
| 5. Slash commands, Harness UI | `/add-dir`, `/background`, `/branch`, `/clear`, `/config`, `/context`, `/copy`, `/cost`, `/diff`, `/effort`, `/exit`, `/export`, `/fast`, `/fork`, `/goal`, `/help`, `/loop`, `/mcp`, `/model`, `/plan`, `/rate-limit-options`, `/rename`, `/resume`, `/rewind`, `/stats`, `/status`, `/stop`, `/storage`, `/subtask`, `/tasks`, `/usage` | Each command has one row in the slash command table of the [Prompt box](session-view.md#prompt-box). The targets: `/effort`, `/fast`, `/help`, `/model`, `/plan`: [Prompt box](session-view.md#prompt-box). `/add-dir`: [Engine](architecture.md#engine). `/background`, `/clear`, `/exit`: [Tabs](window.md#tabs). `/stop`: [Idle Engines](architecture.md#idle-engines). `/branch`, `/fork`, `/rewind`: [Forks and rewinds](sessions.md#forks-and-rewinds). `/rename`: [Session names](sessions.md#session-names). `/resume`: [Sidebar](window.md#sidebar). `/context`, `/loop`, `/mcp`, `/tasks`: [Session rail](window.md#session-rail). `/copy`, `/goal`, `/rate-limit-options`, `/subtask`: [Chat view](session-view.md#chat-view). `/diff`: [Diff pane](session-view.md#diff-pane). `/config`: [Settings page](settings-and-keys.md#settings-page). `/status` (the Claude Code section): [Settings](settings-and-keys.md#settings). `/export`: [Export and import](sessions.md#export-and-import). `/cost`, `/stats`, `/usage`: [Stats page](search-and-stats.md#stats-page). `/storage`: [Delete and the Storage page](sessions.md#delete-and-the-storage-page). |
| 5. Slash commands, terminal pane | `/auto-mode-setup`, `/login`, `/logout` | [Terminal pane](session-view.md#terminal-pane). The `/login` and `/logout` buttons of the Claude Code section: [Settings](settings-and-keys.md#settings). |
| 6. Shell commands and launch options | Background Session commands, Supervisor service, Account commands, Updates, `claude doctor`, `claude mcp ...`, `claude plugin ...`, `claude ultrareview`, Launch options (the core set) | Background Session commands: [Live state](sessions.md#live-state), [Sidebar](window.md#sidebar). Supervisor service: [Session host](architecture.md#session-host). Account commands: [Engine](architecture.md#engine), [Terminal pane](session-view.md#terminal-pane). Updates: [Engine](architecture.md#engine), [Version notice](architecture.md#version-notice). The `claude` subcommands run in a shell of the [Terminal pane](session-view.md#terminal-pane). Launch options: [New Session page](window.md#new-session-page). |
| 7. Subagents and parallel work | Subagents, Background subagents, Forked subagents, Agent view, Background Sessions, Dynamic workflows, Cross-session messaging | Subagents, workflows, and messages from other Sessions: [Chat view](session-view.md#chat-view). Background subagents and workflows: [Session rail](window.md#session-rail). Agent view: [Sidebar](window.md#sidebar). Background Sessions: [Tabs](window.md#tabs), [Idle Engines](architecture.md#idle-engines). |
| 8. Hooks | Hook events (free), Hook types (free), Hook output in the chat | [Chat view](session-view.md#chat-view) |
| 9. MCP and connectors | MCP servers (free), Server list (`/mcp`): status, reconnect, enable, disable, Elicitation, MCP prompts as commands, Tool search (free) | Server list: [Session rail](window.md#session-rail). Elicitation (the MCP form in the question card frame): [Chat view](session-view.md#chat-view), [Inbox events](inbox.md#inbox-events). MCP prompts: [Prompt box](session-view.md#prompt-box). MCP servers and Tool search: [Chat view](session-view.md#chat-view). |
| 10. Skills | Skills (free), Bundled skills (free) | [Chat view](session-view.md#chat-view). The slash menu: [Prompt box](session-view.md#prompt-box). |
| 11. Plugins and mods | Plugins (free), Code intelligence (LSP) (free), Mod hooks (free) | [Chat view](session-view.md#chat-view) |
| 12. Settings | Setting scopes, Settings screen, Model and responses (through the pickers), Permission settings (through the mode picker), Git and attribution (free), Hooks and automation (free), Updates and versioning, Environment variables, Config files (free) | Setting scopes: [Settings stores](settings-and-keys.md#settings-stores). Settings screen: [Settings page](settings-and-keys.md#settings-page). The pickers, which change only the Session and save no default: [Prompt box](session-view.md#prompt-box). Updates and versioning, and Environment variables (the clean environment): [Engine](architecture.md#engine). The free groups: [Chat view](session-view.md#chat-view). |
| 13. Memory and instructions | CLAUDE.md files, Rules folder, AGENTS.md, Auto memory (all free) | [Chat view](session-view.md#chat-view). The memory files in the Context Module: [Session rail](window.md#session-rail). |
| 14. Context and compaction | Context meter, Auto-compaction, Prompt cache handling, Resume cost warning | Context meter: [Status line](window.md#status-line), [Session rail](window.md#session-rail). Auto-compaction (the compaction marker): [Chat view](session-view.md#chat-view). Prompt cache handling (the cache note of the model menu) and Resume cost warning: [Prompt box](session-view.md#prompt-box). |
| 15. Sessions | Session store, Resume and continue, Names and titles, Branch and fork, Export, Delete Session data, Open in the Claude app, Transcript retention (done) | Session store: [Session store](sessions.md#session-store), [Transcript reader](sessions.md#transcript-reader). Resume and continue: [Sidebar](window.md#sidebar). Names and titles: [Session names](sessions.md#session-names). Branch and fork: [Forks and rewinds](sessions.md#forks-and-rewinds). Export: [Export and import](sessions.md#export-and-import). Delete Session data: [Delete and the Storage page](sessions.md#delete-and-the-storage-page). Open in the Claude app: [Open in the Claude app](search-and-stats.md#open-in-the-claude-app). Transcript retention: [Stores and files](architecture.md#stores-and-files). |
| 16. Rewind and checkpoints | Checkpoints (free), Rewind menu | [Forks and rewinds](sessions.md#forks-and-rewinds) |
| 17. Background tasks | Background commands, Tasks panel, Monitor tool, Hand-off on restart (free) | Tasks panel (the Background tasks Module): [Session rail](window.md#session-rail). Background commands and Monitor events: [Chat view](session-view.md#chat-view), [Session rail](window.md#session-rail). Hand-off on restart: [Restarts and reattach](architecture.md#restarts-and-reattach). |
| 18. Notifications | App notifications (no taskbar flash), Alert only when away, Notification hook (free) | App notifications and Alert only when away: [Alerts](inbox.md#alerts). Notification hook: [Chat view](session-view.md#chat-view). Only the two sound hooks of the user go: [Alerts](inbox.md#alerts). |
| 19. Worktrees and environments | Worktree Sessions, Worktree tools (free) | Worktree Sessions: [New Session page](window.md#new-session-page). Worktree tools: [Chat view](session-view.md#chat-view). The worktree in the Environment Module: [Session rail](window.md#session-rail). |
| 20. Previews and the Browser pane | None | - |
| 21. IDE integration (Rider) | Rider terminal Sessions, Open in editor (with Rider) | Rider terminal Sessions: [Origin and Device](sessions.md#origin-and-device). Open in editor: [Path menu](window.md#path-menu). Open in Rider, for a diff: [Diff pane](session-view.md#diff-pane). |
| 22. Remote Control and other devices | None | - |
| 23. App layout and panes | Session rail, Panes (chat, diff, and terminal), Window restore, Terminal pane, Path menu, Diff view, Transcript views, New Session page, Prompt row, Keyboard shortcuts, Find in page, Sleep recovery, Storage page | Session rail: [Session rail](window.md#session-rail). Panes: [Window layout](window.md#window-layout). Window restore: [Startup and tray](architecture.md#startup-and-tray), [Tabs](window.md#tabs). Terminal pane: [Terminal pane](session-view.md#terminal-pane). Path menu: [Path menu](window.md#path-menu). Diff view: [Diff pane](session-view.md#diff-pane). Transcript views and Find in page: [Chat view](session-view.md#chat-view). New Session page: [New Session page](window.md#new-session-page). Prompt row: [Prompt box](session-view.md#prompt-box). Keyboard shortcuts: [Key map](settings-and-keys.md#key-map). Sleep recovery: [Restarts and reattach](architecture.md#restarts-and-reattach), [Cut-off turns](architecture.md#cut-off-turns). Storage page: [Delete and the Storage page](sessions.md#delete-and-the-storage-page). |
| 24. Sidebar | Session states, Group and sort, Sections and Pinned (Pinned only), Archive (no auto-archive), Read and unread, Rename and delete, Nested rows, Load more, CLI Sessions in the list | [Sidebar](window.md#sidebar). The data: [Session states](sessions.md#session-states), [Marks](sessions.md#marks), [Session list and Projects](sessions.md#session-list-and-projects), [Session names](sessions.md#session-names), [Delete and the Storage page](sessions.md#delete-and-the-storage-page). The menu items: [Session menu](window.md#session-menu). |
| 25. Chat view | Markdown replies, Thinking, Tool rows, Inline diffs, Live command output, Task list, Question cards, Images, Turn footer, Spinner, Compaction marker, Notices and errors, Issue and PR links, Messages from other Sessions, Special tool cards, Artifacts (link cards), Footer (no PR badge), Startup screen | [Chat view](session-view.md#chat-view). Startup screen: [New Session page](window.md#new-session-page). |
| 26. Git and pull requests | Attribution (free) | [Chat view](session-view.md#chat-view) |
| 27. Usage and limits | Usage screen, Usage ring and usage page, Limit wait and auto-continue, Rate-limit options, Insights report (free) | Usage screen (`/usage`, `/cost`) and the usage page: [Stats page](search-and-stats.md#stats-page), [Limits](search-and-stats.md#limits). The Limit indicator in place of the usage ring: [Status line](window.md#status-line). Limit wait and auto-continue: [Limits](search-and-stats.md#limits), [Prompt box](session-view.md#prompt-box), [Inbox events](inbox.md#inbox-events). Rate-limit options (the Limit notice): [Chat view](session-view.md#chat-view), [Limits](search-and-stats.md#limits). Insights report: [Chat view](session-view.md#chat-view). |
| 28. Scheduling and automation | Loop, Session timers, Cloud scheduled tasks (free), Goal | Loop: [Session rail](window.md#session-rail), [Inbox events](inbox.md#inbox-events). Session timers and Cloud scheduled tasks: [Chat view](session-view.md#chat-view). Goal: [Chat view](session-view.md#chat-view), [Inbox events](inbox.md#inbox-events). |
| 29. Cloud Sessions | None | - |
| 30. Chrome and computer use | None | - |
| 31. Display and accessibility | Themes (one dark theme), Reduced motion, Prose width | Themes: [Style](window.md#style). Reduced motion and Prose width: [Settings](settings-and-keys.md#settings). |
| 32. Account, updates, and diagnostics | Sign-in, Engine version and updates, Setup checkup (free), Debug logs (free) | Sign-in: [Engine](architecture.md#engine), the Claude Code section of [Settings](settings-and-keys.md#settings), [Terminal pane](session-view.md#terminal-pane). Engine version and updates: [Engine](architecture.md#engine), [Version notice](architecture.md#version-notice). Setup checkup and Debug logs: [Chat view](session-view.md#chat-view). |
| 33. Enterprise and other providers | None | - |
| 34. Built-in tools | All 11 rows. The chat draws every tool call. | [Chat view](session-view.md#chat-view) |

Sources: [v1 cut](../../v1-cut.md), [#7](https://github.com/HaroldasKogstas/Harness/issues/7), [#11](https://github.com/HaroldasKogstas/Harness/issues/11), [feature-match list](https://github.com/HaroldasKogstas/Harness/blob/research/claude-code-parity/docs/research/claude-code-parity.md).

## Later list

Every Later item is built after v1 and before daily use. The next map charts the Later work from this list. Each row names its source, and the area file whose Later seams tell what v1 keeps for the item. "Cut N" is group N of the Claude Code features in the [v1 cut](../../v1-cut.md). "Cut survey" is its table of survey additions. "Map" is the Out of scope list of [Map: Harness v1 spec](https://github.com/HaroldasKogstas/Harness/issues/1).

### Other devices (item 16)

| Item | Source | Seam |
|---|---|---|
| Multi-device and Android: watch a Session and type into it live from another PC or an Android phone. Leads: the Remote Control of Claude Code with the Claude Android app, or the Harness UI over Tailscale. Built in 0.6.0, over Tailscale: pairing, shares, remote Tabs, the Sessions of the other PCs in the Sidebar, Prompts and Drafts across Devices, Search across Devices, a copy of the settings of another PC, the phone layout, and the Android app ([Devices](devices.md), [Device link](device-link.md), [Devices UI](devices-ui.md), [Remote window](remote-window.md), [Phone layout](phone-ui.md), [Android app](android-app.md)). | Map; brief item 16; [#8](https://github.com/HaroldasKogstas/Harness/issues/8) | [architecture](architecture.md#later-seams), [sessions](sessions.md#later-seams), [window](window.md#later-seams), [search and stats](search-and-stats.md#later-seams) |
| Remote Control for all Sessions at their start, a QR code, the same claude.ai Session again after an Engine restart, `claude remote-control` (server mode), Hide Sessions from devices, Mobile app. Built before v1 ends: `/remote-control [name]` and `/rc` in the Prompt box, with the Remote chip in the Prompt row ([Remote Control](session-view.md#remote-control)). | Cut 5, 6, 22; [#11](https://github.com/HaroldasKogstas/Harness/issues/11) point 2; [ADR 0001](../../adr/0001-agent-sdk-engine.md) | [architecture](architecture.md#later-seams) |
| The SDK test of the Rider IDE link: `CLAUDE_CODE_AUTO_CONNECT_IDE=true` or `--ide` (look for `mcp__ide__getDiagnostics` in `init.tools`). Run it when the Later map plans this item. The Remote Control test ran on 2026-12-11: `/remote-control` is a terminal command of Engine 2.1.322, and the control request `remote_control` works. On Engine 2.1.322, claude.ai showed no earlier messages. A probe on Engine 2.1.341 showed them, and the Harness ships Engine 2.1.346 (SDK 0.3.346). | [#10](https://github.com/HaroldasKogstas/Harness/issues/10) point 10; [#24](https://github.com/HaroldasKogstas/Harness/issues/24); [ADR 0001](../../adr/0001-agent-sdk-engine.md) | [architecture](architecture.md#later-seams) |
| Phone push alerts. Built in 0.6.0: the Android app shows the Alerts of the paired PCs with a long poll, while its switch "Alerts on this phone" is on ([Android app](android-app.md#alerts)). A PC plays the Alerts of the other PCs ([Device link](device-link.md#alerts-from-the-other-pcs)). | Cut survey; cut 18; [#11](https://github.com/HaroldasKogstas/Harness/issues/11) point 5; [#21](https://github.com/HaroldasKogstas/Harness/issues/21) | [inbox](inbox.md#later-seams), [architecture](architecture.md#later-seams) |
| The Remote Control switch in the Environment Module | [#20](https://github.com/HaroldasKogstas/Harness/issues/20) | [window](window.md#later-seams) |
| A "This PC / All my PCs" switch for Usage and Cost: the Stats summed over the paired Devices. Not built in 0.6.0. | [#22](https://github.com/HaroldasKogstas/Harness/issues/22) point 13 | [search and stats](search-and-stats.md#later-seams) |
| An import that adds the new Turns of a bundle to a Session that is already there, to move a Session between PCs and back | [#23](https://github.com/HaroldasKogstas/Harness/issues/23) | [sessions](sessions.md#later-seams) |
| Move a Session to the Device where you sit. In 0.6.0, a Session runs on the Device that holds its Project files, and the other Devices control it in a remote Tab. | The user (2026-12-21) | [Devices](devices.md) |
| A live sync of the settings between Devices. Built after 0.8.1: a change of a setting of the work goes to each paired PC ([Same on all PCs](settings-and-keys.md#same-on-all-pcs)). | The user (2026-12-21) | [Settings and keys](settings-and-keys.md) |
| A sync of the plugins between Devices | The user (2026-12-21) | [Devices](devices.md) |
| Sessions that run on the phone itself, in a Project on the phone, that the PCs see | The user (2026-12-21) | [Android app](android-app.md) |
| The Alerts of the other Devices in the list of the Inbox page. In 0.6.0, they play as Alerts and notifications only. | The user (2026-12-21) | [Device link](device-link.md#alerts-from-the-other-pcs) |

### Windows and panes

| Item | Source | Seam |
|---|---|---|
| Split view: two Tabs side by side | Cut 23; [#12](https://github.com/HaroldasKogstas/Harness/issues/12) point 33 | [window](window.md#later-seams), [architecture](architecture.md#later-seams) |
| Pop-out windows: a Tab in its own window, with its own Tab row. A Session stays in one Tab at most across all windows. | Cut 23; [#12](https://github.com/HaroldasKogstas/Harness/issues/12) point 33 | [window](window.md#later-seams), [sessions](sessions.md#later-seams), [architecture](architecture.md#later-seams) |
| Panes: browser, file, plan, tasks, and subagent | Cut 23; [#20](https://github.com/HaroldasKogstas/Harness/issues/20) (tasks); [#26](https://github.com/HaroldasKogstas/Harness/issues/26) (the pane kind); [#28](https://github.com/HaroldasKogstas/Harness/issues/28) (subagent) | [session view](session-view.md#later-seams), [window](window.md#later-seams), [architecture](architecture.md#later-seams) |
| File pane, and File comments in it | Cut 23; [#26](https://github.com/HaroldasKogstas/Harness/issues/26) | [session view](session-view.md#later-seams) |
| Theme picker (`/theme`) | Cut 5, 31; [#13](https://github.com/HaroldasKogstas/Harness/issues/13) | [window](window.md#later-seams), [settings and keys](settings-and-keys.md#later-seams), [architecture](architecture.md#later-seams) |
| Session color (`/color`), as a Tab color | Cut 5, 15 | [window](window.md#later-seams) |
| Customize page: connectors, skills, and plugins in one place | Cut 23 | [window](window.md#later-seams) |
| Keep awake while Claude works | Cut 23; [ADR 0008](../../adr/0008-tray-and-lifecycle.md) | [architecture](architecture.md#later-seams) |
| Animated agent view: the running agents, their subagents, what they do, their tokens, and their context (item 9). References: Pixel Agents (MIT) and agent-flow (Apache-2.0). Animate only when a state changes, and pause while the view is hidden. | Map; brief item 9; [#8](https://github.com/HaroldasKogstas/Harness/issues/8); [#9](https://github.com/HaroldasKogstas/Harness/issues/9) | [window](window.md#later-seams), [architecture](architecture.md#later-seams) |

### Sidebar, status line, and Session rail

| Item | Source | Seam |
|---|---|---|
| Your own Sections. A Section is one more Module of the Sidebar. | Cut 24; [#16](https://github.com/HaroldasKogstas/Harness/issues/16) | [window](window.md#later-seams) |
| Scheduled section | Cut 24; [#16](https://github.com/HaroldasKogstas/Harness/issues/16) | [window](window.md#later-seams) |
| Servers Module, with the Browser pane | [#20](https://github.com/HaroldasKogstas/Harness/issues/20) | [window](window.md#later-seams) |
| Saved local environments, also in the Environment Module | Cut 19; [#20](https://github.com/HaroldasKogstas/Harness/issues/20) | [window](window.md#later-seams) |
| Modules from user Extensions, through the plugin API | [#15](https://github.com/HaroldasKogstas/Harness/issues/15); [#20](https://github.com/HaroldasKogstas/Harness/issues/20) | [window](window.md#later-seams), [architecture](architecture.md#later-seams) |
| The `/workflows` panel: watch, pause, resume, and save workflows | Cut 5, 7 | [session view](session-view.md#later-seams) |
| The "next in" time of loop rows in the Background tasks Module. The SDK stream gives no next-run time. It needs a Stop hook that reads `session_crons`, and a cron parser. | [#145](https://github.com/HaroldasKogstas/Harness/issues/145) | [window](window.md#session-rail) |

### New Session page and launch options

| Item | Source | Seam |
|---|---|---|
| Session presets: model, mode, MCP set, and first Prompt. They use the actions of the New Session page. | Cut survey; [ADR 0006](../../adr/0006-core-extensions-and-builds.md) | [window](window.md#later-seams), [architecture](architecture.md#later-seams) |
| Launch options: the flags outside the core set | Cut 6 | [window](window.md#later-seams), [architecture](architecture.md#later-seams) |
| Troubleshooting modes: `--safe-mode`, `--debug`, and `--restricted`. The Harness never passes `--bare`. | Cut 6; [#10](https://github.com/HaroldasKogstas/Harness/issues/10) | [window](window.md#later-seams), [architecture](architecture.md#later-seams) |
| A choice of the branch prefix and the names of new worktrees. v1 uses one rule: `claude/<name>`, from the first Prompt, or from the Session name for a Fork. | Cut 19 | [window](window.md#later-seams) |

### Chat view and Prompt box

| Item | Source | Seam |
|---|---|---|
| Inline widgets | Cut 25; [#28](https://github.com/HaroldasKogstas/Harness/issues/28) | [session view](session-view.md#later-seams) |
| Chapters | Cut 23; [#28](https://github.com/HaroldasKogstas/Harness/issues/28) | [session view](session-view.md#later-seams) |
| Plan box and turn recap | Cut 23; [#28](https://github.com/HaroldasKogstas/Harness/issues/28) | [session view](session-view.md#later-seams) |
| Plan pane and plan files | Cut 3 | [session view](session-view.md#later-seams) |
| Message navigator. It is also a good place to pick a fork point. | Cut survey; [#18](https://github.com/HaroldasKogstas/Harness/issues/18); [#28](https://github.com/HaroldasKogstas/Harness/issues/28) | [session view](session-view.md#later-seams) |
| The PR badge in the footer | Cut 25; [#28](https://github.com/HaroldasKogstas/Harness/issues/28) | [session view](session-view.md#later-seams) |
| Side chat (`/btw`) | Cut survey; cut 5, 23 | [session view](session-view.md#later-seams) |
| @ agent and @ Session mentions. They use the one search call of the engine server. | Cut 1; [#17](https://github.com/HaroldasKogstas/Harness/issues/17) point 22; [#19](https://github.com/HaroldasKogstas/Harness/issues/19) point 29 | [session view](session-view.md#later-seams), [search and stats](search-and-stats.md#later-seams) |
| Pull context from another Session, with @ Session mentions | Cut survey | [session view](session-view.md#later-seams), [search and stats](search-and-stats.md#later-seams) |
| Image annotation | Cut 1 | [session view](session-view.md#later-seams) |
| The `/focus` view | Cut 5 | [session view](session-view.md#later-seams) |
| Session recap: the automatic one. `/recap` is in v1. | Cut 15 | [session view](session-view.md#later-seams) |
| Suggested task cards | Cut 7 | [session view](session-view.md#later-seams) |
| Claude's own access to the terminal pane: read it, and run commands in it | Cut 23; [#27](https://github.com/HaroldasKogstas/Harness/issues/27) point 13 | [session view](session-view.md#later-seams), [architecture](architecture.md#later-seams) |

### Diffs, git, and pull requests

| Item | Source | Seam |
|---|---|---|
| Code review card: "Walk through in diff", "Fix this one", "Apply fixes" | Cut 23; [#26](https://github.com/HaroldasKogstas/Harness/issues/26) | [session view](session-view.md#later-seams) |
| Diff in the IDE, through the IDE link | Cut 21; [#26](https://github.com/HaroldasKogstas/Harness/issues/26) | [session view](session-view.md#later-seams), [architecture](architecture.md#later-seams) |
| PR status, Auto-fix, Merge when ready, Create PR, Sync with base branch | Cut 26 | [window](window.md#later-seams) |
| A Changes Module with PR rows, with the PR tools | [#20](https://github.com/HaroldasKogstas/Harness/issues/20); [#26](https://github.com/HaroldasKogstas/Harness/issues/26) | [window](window.md#later-seams), [session view](session-view.md#later-seams) |
| Auto-archive, with the PR tools: archive a Session when its PR closes, or after some idle days, as the Claude app does | Cut 24; [#16](https://github.com/HaroldasKogstas/Harness/issues/16) point 14 | [sessions](sessions.md#later-seams), [window](window.md#later-seams) |

### Sessions and Forks

| Item | Source | Seam |
|---|---|---|
| Missing folder recovery: a Fork of a Session into another folder, with `forkSession()` | Cut 15; [#18](https://github.com/HaroldasKogstas/Harness/issues/18) | [sessions](sessions.md#later-seams) |
| Nested Sessions: child Sessions that the Harness starts. The Fork tree shows them with no change. | Cut 7; [#18](https://github.com/HaroldasKogstas/Harness/issues/18) | [sessions](sessions.md#later-seams), [window](window.md#later-seams) |
| Partial summarize | Cut 16; [#18](https://github.com/HaroldasKogstas/Harness/issues/18) | [sessions](sessions.md#later-seams) |
| Rewind past `/clear` | Cut 16; [#18](https://github.com/HaroldasKogstas/Harness/issues/18) | [sessions](sessions.md#later-seams) |
| `/cd`: move a Session to another folder | Cut 5 | [sessions](sessions.md#later-seams) |
| Worktree cleanup, from the record of the worktrees that the Harness makes | Cut 19; [#30](https://github.com/HaroldasKogstas/Harness/issues/30); [ADR 0010](../../adr/0010-deletes-by-hand-to-the-recycle-bin.md) | [sessions](sessions.md#later-seams) |
| The Project purge (`claude purge`) | Cut 6, 15; [#30](https://github.com/HaroldasKogstas/Harness/issues/30) | [sessions](sessions.md#later-seams) |

### Editors, settings, and keys

Until the Later map rebuilds these dialogs, they run in the [Terminal pane](session-view.md#terminal-pane) as dialog runs.

| Item | Source | Seam |
|---|---|---|
| Rules editor (`/permissions`) | Cut 2, 5 | [session view](session-view.md#later-seams) |
| `/hooks` browser | Cut 5, 8 | [session view](session-view.md#later-seams) |
| Memory editor (`/memory`), and Instruction-file choice | Cut 5, 13 | [session view](session-view.md#later-seams), [settings and keys](settings-and-keys.md#later-seams) |
| Skill list (`/skills`) | Cut 5, 10 | [session view](session-view.md#later-seams) |
| Plugin manager, Marketplaces, and Plugin suggestions (`/plugin`) | Cut 5, 11 | [session view](session-view.md#later-seams), [settings and keys](settings-and-keys.md#later-seams) |
| Output styles (`/output-style`). The setting still works. | Cut 4, 5 | [settings and keys](settings-and-keys.md#later-seams) |
| Editors of the Engine settings: Memory and context; Interface and terminal; Plugins and skills; MCP; Agents, sessions, worktrees; Remote, desktop, notifications; Privacy and telemetry; Global config. In v1 the Harness reads the Engine settings and never writes them. | Cut 12; cut survey; [#32](https://github.com/HaroldasKogstas/Harness/issues/32) point 1 | [settings and keys](settings-and-keys.md#later-seams), [session view](session-view.md#later-seams), [architecture](architecture.md#later-seams) |
| Sign in and Sign out, rebuilt in the Harness. Until then, they run `claude auth login` and `claude auth logout` in a Terminal. | Cut rule 4; [#11](https://github.com/HaroldasKogstas/Harness/issues/11) point 3 | [session view](session-view.md#later-seams) |
| Environment variables editor | Cut 19 | [settings and keys](settings-and-keys.md#later-seams) |
| Rebinding, a keys file (`/keybindings`), and a key editor | Cut 5, 31; [#17](https://github.com/HaroldasKogstas/Harness/issues/17); [#32](https://github.com/HaroldasKogstas/Harness/issues/32) point 11 | [settings and keys](settings-and-keys.md#later-seams), [architecture](architecture.md#later-seams) |
| Command palette. Ctrl+Q stays free for it, and it uses the one search call. | Cut survey; cut 23; [#19](https://github.com/HaroldasKogstas/Harness/issues/19) point 29; [#32](https://github.com/HaroldasKogstas/Harness/issues/32) | [settings and keys](settings-and-keys.md#later-seams), [search and stats](search-and-stats.md#later-seams), [window](window.md#later-seams), [architecture](architecture.md#later-seams) |

### MCP, IDE, browser, and Chrome

| Item | Source | Seam |
|---|---|---|
| claude.ai connectors: a switch for each connector in each Session. The connectors still load in v1. | Cut 9 | [window](window.md#later-seams) |
| MCP sign-in, rebuilt in the Harness. Until then, Sign in runs `claude mcp login <server>` in a Terminal. | Cut 9; [#27](https://github.com/HaroldasKogstas/Harness/issues/27) point 14 | [session view](session-view.md#later-seams) |
| MCP resources: an @ mention of a server resource | Cut 9 | [session view](session-view.md#later-seams) |
| MCP Apps widgets in the chat | Cut 9 | [session view](session-view.md#later-seams) |
| Chat-app servers: the servers of `claude_desktop_config.json`, passed with `--mcp-config` | Cut 9 | [architecture](architecture.md#later-seams) |
| Channels | Cut 9 | [architecture](architecture.md#later-seams) |
| IDE connection (`/ide`), Selection context, IDE diagnostics. Until then, the Terminal fallback runs `/ide`. | Cut 5, 21; [#10](https://github.com/HaroldasKogstas/Harness/issues/10); [#24](https://github.com/HaroldasKogstas/Harness/issues/24) | [architecture](architecture.md#later-seams) |
| Browser pane preview, Dev server preview, Auto-verify, Element pick and page capture, File preview | Cut survey; cut 20 | [architecture](architecture.md#later-seams) |
| Claude in Chrome (`/chrome`) | Cut 5, 30 | [architecture](architecture.md#later-seams) |

### Stats, Inbox, and voice

| Item | Source | Seam |
|---|---|---|
| Usage per skill, subagent, and MCP server | Cut survey; [#22](https://github.com/HaroldasKogstas/Harness/issues/22) point 13 | [search and stats](search-and-stats.md#later-seams) |
| Trained TTS voice for Alerts: it says the Project and what the Session needs (item 20). Leads: zero-shot cloning from a short clip, or a trained Piper voice. Render each line one time per Project and event kind, then play the files. | Map; brief item 20; [#8](https://github.com/HaroldasKogstas/Harness/issues/8); [#9](https://github.com/HaroldasKogstas/Harness/issues/9); [#21](https://github.com/HaroldasKogstas/Harness/issues/21) | [inbox](inbox.md#later-seams), [architecture](architecture.md#later-seams) |

### Scheduling, plugins, and app tools

| Item | Source | Seam |
|---|---|---|
| Scheduled and recurring Sessions, and Local scheduled tasks | Cut survey; cut 28 | [architecture](architecture.md#later-seams) |
| Plugin and panel API: the engine server loads user Extensions from a folder at run time, through `extension-api`. A manager of user Extensions builds on the Extensions list of the Settings page. | Cut survey; [#15](https://github.com/HaroldasKogstas/Harness/issues/15); [ADR 0006](../../adr/0006-core-extensions-and-builds.md) | [architecture](architecture.md#later-seams), [settings and keys](settings-and-keys.md#later-seams) |
| The server half of each Extension in a worker thread | [ADR 0006](../../adr/0006-core-extensions-and-builds.md) | [architecture](architecture.md#later-seams) |
| Work across app Sessions, and App tools for Claude: a Harness MCP server | Cut 7, 23; [ADR 0003](../../adr/0003-harness-stack.md) | [architecture](architecture.md#later-seams), [search and stats](search-and-stats.md#later-seams) |

Sources: [Map: Harness v1 spec](https://github.com/HaroldasKogstas/Harness/issues/1), [v1 cut](../../v1-cut.md), [#8](https://github.com/HaroldasKogstas/Harness/issues/8), [#10](https://github.com/HaroldasKogstas/Harness/issues/10), [#12](https://github.com/HaroldasKogstas/Harness/issues/12), [#16](https://github.com/HaroldasKogstas/Harness/issues/16), [#18](https://github.com/HaroldasKogstas/Harness/issues/18), [#20](https://github.com/HaroldasKogstas/Harness/issues/20), [#21](https://github.com/HaroldasKogstas/Harness/issues/21), [#22](https://github.com/HaroldasKogstas/Harness/issues/22), [#23](https://github.com/HaroldasKogstas/Harness/issues/23), [#26](https://github.com/HaroldasKogstas/Harness/issues/26), [#27](https://github.com/HaroldasKogstas/Harness/issues/27), [#28](https://github.com/HaroldasKogstas/Harness/issues/28), [#30](https://github.com/HaroldasKogstas/Harness/issues/30), [#32](https://github.com/HaroldasKogstas/Harness/issues/32), [ADR 0001](../../adr/0001-agent-sdk-engine.md), [ADR 0003](../../adr/0003-harness-stack.md), [ADR 0006](../../adr/0006-core-extensions-and-builds.md), [ADR 0008](../../adr/0008-tray-and-lifecycle.md), [ADR 0010](../../adr/0010-deletes-by-hand-to-the-recycle-bin.md).

## Skip list

The Harness does not build these features. The groups follow the v1 cut.

### Skipped survey additions

| Feature | Reason |
|---|---|
| Backup copies of transcripts | `cleanupPeriodDays` is 36500, so Claude Code keeps every transcript. |
| Error and friction report | `/insights` does it. |
| OpenTelemetry receiver | It is for org dashboards, and telemetry stays off. |
| Recent edits with restore | A rewind restores code, and the diff of Rider undoes single changes. |
| Best-of-N | N times the tokens, and Unity worktrees are costly. |
| Kanban board | GitHub Issues already plan the work. |
| Other coding agents | The user works with Claude Code. |
| Multiplayer, cloud sandboxes, containers | One user, and everything stays local. |

### Skipped costly forms

| Costly form | Reason |
|---|---|
| `bunx -y ccstatusline@latest` for each open Session every 10 s | 3–5% of one CPU core for each open Session, and one npm registry call per run |
| A live scan of the disk use of all Projects | 1.5 million files, 22 s |
| Network use per Session | No source has it without admin rights, and an estimate from tokens adds nothing. It is skipped for good, not Later. |
| Animation that runs all the time | It redraws at the display refresh rate. |
| A new model-made title on each turn | Tokens on each turn |
| A model call that writes the voice text of each Alert | Tokens on each Alert. The trained voice itself is Later. |

### Skipped Claude Code features

| Group | Feature | Reason |
|---|---|---|
| 1 | Readline edit keys | A Windows text box has its own edit keys. |
| 1 | Vim editor mode | Not used, and big editor work |
| 1 | External editor | The Prompt box is a full editor. Ctrl+G on a plan card edits the plan in the card. |
| 1 | Emoji codes | The Windows emoji panel (Win+.) does it. |
| 1 | Voice dictation | Not asked for. Windows voice typing (Win+H) does it. |
| 1 | Prompt suggestions | The user turned them off. |
| 2 | dontAsk mode | It is for unattended scripts and CI. |
| 2 | Sandboxed Bash | The sandbox does not run on native Windows. |
| 4 | Advisor | It needs feature flags. |
| 5 | `/advisor`, `/skill-doctor` | They need feature flags. |
| 5 | `/artifacts` | claude.ai lists the artifacts, and the link cards of the chat open them there. |
| 5 | `/bug`, `/feedback` | Feedback is off (`DISABLE_FEEDBACK_COMMAND`). |
| 5 | `/import` | It imports the config of other coding agents, and it needs feature flags. |
| 5 | `/install-github-app` | A one-time setup. Run it once in a Terminal. |
| 5 | `/install-slack-app` | Slack is not in the work of the user. |
| 5 | `/mobile` | A one-time install link |
| 5 | `/passes` | A referral offer |
| 5 | `/powerup` | A tour of the terminal UI |
| 5 | `/privacy-settings` | Change them on claude.ai. |
| 5 | `/radio` | Not a work feature |
| 5 | `/release-notes` | The online changelog covers it. |
| 5 | `/remote-env`, `/teleport`, `/web-setup` | Cloud Sessions are skipped. |
| 5 | `/sandbox` | The sandbox does not run on native Windows. |
| 5 | `/scroll-speed`, `/terminal-setup`, `/tui` | Terminal-only |
| 5 | `/setup-bedrock`, `/setup-vertex` | The Harness uses only the subscription login. |
| 5 | `/stickers` | Merchandise |
| 5 | `/team-onboarding` | A team feature, and the user works alone. |
| 5 | `/upgrade`, `/usage-credits` | Links to claude.ai billing |
| 5 | `/voice` | Voice dictation is skipped. |
| 5 | `/pr-comments`, `/ultraplan`, `/vim` | Claude Code removed them. Nothing to build. |
| 6 | `claude import` | The same as `/import` |
| 6 | `claude gateway`, `self-hosted-runner` | Enterprise only |
| 6 | Scripting mode | Engine plumbing that the Harness uses inside, not a user feature |
| 7 | Agent teams | Experimental. The Claude app skips it, and workflows cover the use. |
| 9 | Claude Code as a server | `claude mcp serve` needs no Harness UI. |
| 10 | Synced claude.ai skills | They need feature flags. |
| 11 | Mod drawing | It needs a full mod render host. The Harness is already the user's own UI, and mod hooks still run. |
| 11 | "You should know" mod | It needs feature flags, and it draws through mods. |
| 11 | Plugin evals | A tool for plugin authors that runs in a terminal |
| 12 | Sandbox settings | The sandbox does not run on native Windows. |
| 12 | Authentication and providers | API keys and cloud providers break the subscription-only rule. |
| 12 | Tools | Admin switches for panes of the Claude app |
| 12 | Enterprise and managed | Org admin only |
| 14 | Idle compaction | It needs feature flags. |
| 18 | Terminal alerts | Terminal-only. The Harness uses Windows notifications. |
| 19 | tmux worktrees | No tmux on Windows |
| 19 | SSH Sessions | v1 runs on one PC. |
| 19 | WSL Sessions | The Unity and Rider work is native Windows. |
| 20 | Outside sites in the pane | Claude in Chrome already browses with the user's logins, and the safety layer is big to rebuild. |
| 20 | iOS Simulator pane | macOS only |
| 21 | Plugin shortcuts | They need a Rider plugin of the Harness. |
| 22 | Trusted Devices | Team and Enterprise only |
| 22 | Dispatch | A Cowork feature. Its Sessions still land in the Session store. |
| 22 | Projects | Cloud-coordinated. claude.ai and the Claude app have it. |
| 25 | Spinner tips | Tips for features that the user knows |
| 26 | GitHub, GitLab, and Slack apps | They run outside the Session UI. |
| 27 | OpenTelemetry | It is for org dashboards, and telemetry stays off. |
| 28 | Deep links | No runbook or dashboard links to a Session today. |
| 29 | Cloud Sessions, Teleport, Continue in cloud, Cloud environment setup | They are not in the local Session store. claude.ai/code shows them. |
| 29 | Self-hosted environments | Enterprise only |
| 30 | Computer use (app) | Safe screen control is a big rebuild. |
| 30 | Computer use (CLI) | macOS only |
| 31 | Screen reader mode | Not asked for. Plain HTML gives basic support. |
| 31 | Fullscreen renderer | Terminal-only |
| 32 | Feedback | Feedback is off. |
| 32 | Privacy settings | Change them on claude.ai. |
| 33 | Managed settings, Org controls | One user, with no org |
| 33 | Cloud providers and gateways, API-key login | The Harness uses only the subscription login. |
| 33 | Network config | Not needed on a home PC. The environment variables still work. |
| 33 | Org deployment | Org only |

`DISABLE_TELEMETRY` stays on, and no setting separates it from the feature flags. So these features get no Harness UI: the advisor, idle compaction, synced claude.ai skills and plugins, `/import`, `/skill-doctor`, the "You should know" mod, MCP tasks, and artifact comments.

### Skips from later decisions

| Feature | Reason | Source |
|---|---|---|
| Add to Desktop of the old searcher | The Harness never writes the private store of the Claude app. Open in the Claude app replaces it. | [#19](https://github.com/HaroldasKogstas/Harness/issues/19) point 21 |
| OR, regex, wildcards, and saved searches | Search keeps the syntax of the old searcher. | [#19](https://github.com/HaroldasKogstas/Harness/issues/19) point 3 |
| Grouping of the Sidebar by date or by state | By Project and None are enough. | [#16](https://github.com/HaroldasKogstas/Harness/issues/16) point 8 |
| A Tab name apart from the Session name | The Tab shows the Session name, so every place shows one name. | [#12](https://github.com/HaroldasKogstas/Harness/issues/12) point 3 |
| A usage ring in the prompt row | The 5-hour and Weekly Modules of the status line show the Limits at all times. | [#20](https://github.com/HaroldasKogstas/Harness/issues/20) point 5 |
| A resize of the Session rail | As in the Claude app | [#20](https://github.com/HaroldasKogstas/Harness/issues/20) point 12 |
| A Fork with the code of its fork point | Only the checkpoint files of Claude Code hold that code, and they miss Bash and subagent edits. A rewind restores code. | [#18](https://github.com/HaroldasKogstas/Harness/issues/18) point 12 |
| Side-by-side diffs | Rider shows the diffs side by side. | [#26](https://github.com/HaroldasKogstas/Harness/issues/26) point 13 |
| An undo button in the Diff pane | The diff of Rider undoes single changes, and a Diff comment can ask Claude to undo one. | [#26](https://github.com/HaroldasKogstas/Harness/issues/26) point 30 |
| A drop of a bundle on the Sidebar, and an `/import` command | Import Session is on the New Session page. Claude Code uses the name `/import` for the config of other coding agents. | [#23](https://github.com/HaroldasKogstas/Harness/issues/23) point 17 |
| An automatic cleanup of Sessions | Never, in v1 or Later. `cleanupPeriodDays` is 36,500 on purpose, and each Delete starts with a click. | [#30](https://github.com/HaroldasKogstas/Harness/issues/30) point 7 |
| A permanent delete, or a trash folder of the Harness | The Recycle Bin is the undo. | [#30](https://github.com/HaroldasKogstas/Harness/issues/30) point 13 |
| An export step before a Delete | The Recycle Bin is the undo. | [#30](https://github.com/HaroldasKogstas/Harness/issues/30) point 19 |
| A Delete of a part of a Session, such as its images or tool output | A stripped Session is no longer a normal Claude Code Session. | [#30](https://github.com/HaroldasKogstas/Harness/issues/30) point 25 |
| A cleanup of caches | The caches of Claude Code are under 10 MB, and the Claude app manages its own. | [#30](https://github.com/HaroldasKogstas/Harness/issues/30) point 3 |
| Taskbar flash | The sound, the notification, and the taskbar dot are enough. | [#21](https://github.com/HaroldasKogstas/Harness/issues/21) point 25 |
| A global hotkey | The tray icon, a notification click, and a second start of `Harness.exe` show the window. | [#32](https://github.com/HaroldasKogstas/Harness/issues/32) point 11 |
| A reload key, and full screen | The window has no Electron default menu, and the tray has Restart. | [#32](https://github.com/HaroldasKogstas/Harness/issues/32) point 11 |
| Keys for the Inbox, Stats, Storage, and Fork tree pages | The Sidebar buttons and the slash commands open them. | [#32](https://github.com/HaroldasKogstas/Harness/issues/32) point 12 |
| A switch for extended thinking (Alt+T) | Current models think by themselves, and the effort level covers it. | [Prompt box](session-view.md#prompt-box) |
| A purchase or upgrade action at a Limit | The Limit notice links to the usage page of claude.ai. | [Chat view](session-view.md#chat-view) |

Sources: [v1 cut](../../v1-cut.md), [#7](https://github.com/HaroldasKogstas/Harness/issues/7), [#8](https://github.com/HaroldasKogstas/Harness/issues/8), [#9](https://github.com/HaroldasKogstas/Harness/issues/9), [#11](https://github.com/HaroldasKogstas/Harness/issues/11), [#22](https://github.com/HaroldasKogstas/Harness/issues/22), [ADR 0010](../../adr/0010-deletes-by-hand-to-the-recycle-bin.md), [feature-match list](https://github.com/HaroldasKogstas/Harness/blob/research/claude-code-parity/docs/research/claude-code-parity.md).

## Changes to the v1 cut

Later tickets and the spec changed these rows of the [v1 cut](../../v1-cut.md). The spec holds the new decision, and the area files specify each one in full. "The user (2026-10-30)" marks an answer that the user gave while the spec was written.

| Row of the v1 cut | The v1 cut says | Now | Source |
|---|---|---|---|
| Costly forms: Status line (item 1) | If a widget cannot match, a pinned ccstatusline runs for the visible Tab only. | No ccstatusline runs. Every widget has Harness data, so the fallback has no use. The ccstatusline config does not drive the grid, and the colors come from H12. | [#20](https://github.com/HaroldasKogstas/Harness/issues/20) point 4 |
| Status line (item 1), line 3 | Usable context percent: 80% of the window. | Usable = the context length ÷ the point where auto-compaction starts (`getContextUsage()`, `autoCompactThreshold`). With no Engine, the Harness uses the last point that it saw for that model. With auto-compaction off, the point is the window. | [#20](https://github.com/HaroldasKogstas/Harness/issues/20) point 9 |
| Status line (item 1), line 4 | The Session clock comes from the time of the first message. | The Session clock is the time that Claude worked: the sum of the turn times. Only CLI transcripts have `turn_duration` lines. For the other Sessions, a turn time runs from the first line of the turn to its last assistant line with `stop_reason: "end_turn"` or `"stop_sequence"`. | [#20](https://github.com/HaroldasKogstas/Harness/issues/20) point 7, and its comment of 2026-10-30 from [#21](https://github.com/HaroldasKogstas/Harness/issues/21) |
| Costly forms: Disk use (item 10) | On request, or once a day. | Two sizes for each Project. The full folder: a walk on Refresh, and once a day when the last walk is more than 24 hours old. While a Session runs, a watcher notes the changed folders, and the Harness measures them again at each turn end. The size of the Session files of the Project updates live. | [#22](https://github.com/HaroldasKogstas/Harness/issues/22) point 11 |
| Survey additions: Forks that handle files | Shared files, a code rewind, or a new worktree. | The same folder, on the files as they are now (the default, also for Unity Projects), or a new worktree (git Projects only). A Fork never restores code. A rewind restores code. | [#18](https://github.com/HaroldasKogstas/Harness/issues/18) points 10–12, [ADR 0004](../../adr/0004-forks-and-rewinds.md) |
| Survey additions: Worktree per Session; group 19: Branch prefix and names | The worktree is v1, on the New Session page. Branch prefix and names are Later. | A new worktree goes in `<repo>\.claude\worktrees\<name>` on the branch `claude/<name>`, as the Claude app makes them. `<name>` is a short form of the first Prompt plus 6 hex characters. The worktree starts from the checked-out commit of the picked folder, with no uncommitted changes and no ignored files. "Fork into a new worktree" uses the same rule, but it copies the uncommitted changes and the new files. For a Fork, `<name>` is a short form of the Fork's Session name plus 6 hex characters. A choice of the prefix and the names stays Later. | The user (2026-10-30); [New Session page](window.md#new-session-page) |
| Rule 4; groups 5, 6, and 32: `/login`, `/logout`, `/mcp`, Account commands, Sign-in | The dialogs run in the terminal pane, through the CLI or its `claude` subcommands. `/mcp` signs in in the terminal pane. | Sign in, Sign out, and MCP Sign in run `claude auth login`, `claude auth logout`, and `claude mcp login <server>`, each in its own Terminal. They make no Session, and the Terminal closes by itself on success. This holds for the slash menu and for the buttons of the Claude Code section of the Settings page. MCP Sign in is no longer the `/mcp` dialog. The other dialogs, Claude Code's own `/config` too, are dialog runs, which the Sidebar and search hide. | [#27](https://github.com/HaroldasKogstas/Harness/issues/27) points 14 and 15, [#20](https://github.com/HaroldasKogstas/Harness/issues/20) comment of 2026-10-29, the user (2026-10-30); [Terminal pane](session-view.md#terminal-pane) |
| Group 2: Folder trust | v1, with no rule. The SDK skips the trust dialog of Claude Code. | Before the first Engine in a Project whose folder has project settings (`.claude/settings.json` or `.claude/settings.local.json`) or `.mcp.json`, the Harness asks one time: Trust or Cancel. It does not ask when the trust record of Claude Code in `~/.claude.json` (read only) already trusts the folder or its main repo folder, or when the side store already trusts the Project. All worktrees of a repo share the answer. Cancel starts no Engine, and the Prompt stays in the Draft. | The user (2026-10-30); [Engine](architecture.md#engine) |
| Group 4: Extended thinking | v1. The feature-match row: Alt+T turns it on or off on older models. | No Harness switch. Current models think by themselves, and the effort level covers it. The chat shows the thinking. | [Prompt box](session-view.md#prompt-box) |
| Groups 5 and 12: `/config`, Settings screen | `/config` opens the Harness settings. The engine keys go to the terminal pane or to `/update-config`. | `/config`, the gear in the Sidebar, and Ctrl+Alt+S open the Settings page. Claude Code's own `/config` is a button in its Claude Code section, and it runs as a dialog run. The Harness reads the Engine settings and never writes them in v1. | [#32](https://github.com/HaroldasKogstas/Harness/issues/32) points 1, 4, and 5; [#27](https://github.com/HaroldasKogstas/Harness/issues/27) point 15 |
| Group 5: `/exit` | Close the Tab or stop the Session. | `/exit` closes the Tab and stops the Engine at once. If a turn runs, it asks first. | [#12](https://github.com/HaroldasKogstas/Harness/issues/12) point 21 |
| Group 5: `/stop` | v1, Harness UI. In Claude Code, it stops the attached background Session. | `/stop` stops the Engine of the Session at once, and it asks first while a turn runs. The Tab stays. | [Prompt box](session-view.md#prompt-box), [Idle Engines](architecture.md#idle-engines) |
| Group 6: Supervisor service | The restart ticket decides its use. | The Harness does not use the supervisor of Claude Code. Its own Session host holds every Engine and Terminal, so Sessions survive a restart of the engine server. | [#25](https://github.com/HaroldasKogstas/Harness/issues/25), [ADR 0002](../../adr/0002-session-host.md) |
| Group 12: Model and responses, Permission settings | v1, through the pickers. | The model, effort, and mode pickers and `/model <name>` change only the Session (SDK `setModel()`, `setPermissionMode()`, and the effort call). They save no default, because the Harness never writes Engine settings in v1. | [Prompt box](session-view.md#prompt-box) |
| Group 18: Alert only when away | v1. The feature-match row: no alert for the Session that you look at. | An Alert stays quiet only while you see its Session: it shows in the active Tab of a focused Harness window, and you are not Away. The sound also plays while you work in another Tab. The Windows notification shows only when no Harness window is focused, or when you are Away. | [#21](https://github.com/HaroldasKogstas/Harness/issues/21) points 17 to 20 |
| Group 21: the MCP Server of Rider | The engine ticket can still add it to v1 if the user upgrades Rider. | v1 has no Harness work for it. After an upgrade to Rider 2025.2 or later, the MCP Server of Rider joins as plain config. | [#10](https://github.com/HaroldasKogstas/Harness/issues/10) point 9, [ADR 0001](../../adr/0001-agent-sdk-engine.md) |
| Group 21: Diff in the IDE | Later | Part of it is in v1: "Open in Rider" on each file of the Diff pane runs `rider64.exe diff <left> <right>`, with no IDE link. The diff through the IDE link stays Later. | [#26](https://github.com/HaroldasKogstas/Harness/issues/26) points 27 and 28 |
| Group 23: Prompt row | v1. The feature-match row has a usage ring and a `+` menu. | The prompt row has the permission mode, the model, the effort, the attach button, and Send, which changes to Stop while Claude works. It has no usage ring. | [#17](https://github.com/HaroldasKogstas/Harness/issues/17) point 29, [#20](https://github.com/HaroldasKogstas/Harness/issues/20) point 5 |
| Group 24: Archive | v1. The feature-match row also archives a Session when its PR closes, or after some idle days. | v1 has no auto-archive. Auto-archive is Later, with the PR tools. | [#16](https://github.com/HaroldasKogstas/Harness/issues/16) point 14; [Later list](#later-list) |
| Group 25: Startup screen | The Harness home. | The New Session page. Each new Tab shows it, and so does a Tab whose Session is gone and that has no history. It has the options and the Prompt box on top, and the Stats summary below. | [#12](https://github.com/HaroldasKogstas/Harness/issues/12) point 13 |
| Group 27: Usage ring and usage page | v1 | No usage ring. The 5-hour and Weekly Modules of the status line are the Limit indicator that is always on screen. The Stats page is the usage page. | [#20](https://github.com/HaroldasKogstas/Harness/issues/20) point 5, [#22](https://github.com/HaroldasKogstas/Harness/issues/22) point 1 |
| Group 27: Rate-limit options | v1. The feature-match row: wait, buy usage credits, or upgrade. | When a Limit stops a Harness Session, the chat notice offers Wait (the default: the Queue goes out at the reset) and a link to the usage page of claude.ai. The Harness has no purchase or upgrade action. | [Chat view](session-view.md#chat-view) |

Sources: [v1 cut](../../v1-cut.md), [#10](https://github.com/HaroldasKogstas/Harness/issues/10), [#12](https://github.com/HaroldasKogstas/Harness/issues/12), [#16](https://github.com/HaroldasKogstas/Harness/issues/16), [#17](https://github.com/HaroldasKogstas/Harness/issues/17), [#18](https://github.com/HaroldasKogstas/Harness/issues/18), [#20](https://github.com/HaroldasKogstas/Harness/issues/20), [#21](https://github.com/HaroldasKogstas/Harness/issues/21), [#22](https://github.com/HaroldasKogstas/Harness/issues/22), [#25](https://github.com/HaroldasKogstas/Harness/issues/25), [#26](https://github.com/HaroldasKogstas/Harness/issues/26), [#27](https://github.com/HaroldasKogstas/Harness/issues/27), [#32](https://github.com/HaroldasKogstas/Harness/issues/32), [ADR 0001](../../adr/0001-agent-sdk-engine.md), [ADR 0002](../../adr/0002-session-host.md), [ADR 0004](../../adr/0004-forks-and-rewinds.md).
