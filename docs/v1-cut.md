# v1 cut

This is the answer to [What does v1 include, skip, and defer?](https://github.com/HaroldasKogstas/Harness/issues/11), decided on 2026-10-29. It marks each feature of the brief, of the feature-match list (item 12), and of the harness survey (item 22) as one of these:

- **v1**: in the v1 spec. It is built first.
- **Later**: on the Later map. It is built after v1 and before daily use.
- **Skip**: not built.

Totals for the 420 Claude Code features: v1 245, Later 93, skip 82. One more row lists commands that Claude Code removed.

Later tickets changed some rows of this list. The v1 spec lists each change in [Changes to the v1 cut](spec/v1/scope.md#changes-to-the-v1-cut), and the spec wins where the two differ.

## Rules

1. **v1** has every brief item on the map, plus the Claude Code features that daily work needs: chat, permissions, models, the prompt box, Sessions, Forks, and rewind.
2. **Later** has the other Claude Code features that need Harness UI.
3. **Free features** (the engine runs them) are in v1 at no cost. The chat shows their output.
4. **Terminal pane:** v1 has a terminal pane in the Session's Project. The dialogs that v1 does not rebuild run there, through the Claude Code CLI or its `claude` subcommands, until the Later map rebuilds them.
5. **Telemetry stays off.** `DISABLE_TELEMETRY` also turns off feature flags, and no setting separates the two. So the features that need flags get no Harness UI: the advisor, idle compaction, synced claude.ai skills and plugins, `/import`, `/skill-doctor`, the "You should know" mod, MCP tasks, and artifact comments.
6. **Costly forms are skipped.** Each one has a cheap form in v1. See [Costly forms](#costly-forms-item-21).
7. **Changes to the research suggestions:** Remote Control server mode moves from skip to Later (item 16). Prompt suggestions move from keep to skip, because you turned them off. Phone push and the rest of Remote Control move to Later (item 16).

## New tickets

- [How does the Harness show what a Session changed?](https://github.com/HaroldasKogstas/Harness/issues/26): diff review.
- [How does the terminal pane work?](https://github.com/HaroldasKogstas/Harness/issues/27): the terminal pane.
- [How does the chat view show each kind of message?](https://github.com/HaroldasKogstas/Harness/issues/28): the chat view, out of the map's "Not yet specified".

## Brief items

| Item | Feature | Cut | Ticket |
|---|---|---|---|
| 1 | Status line | v1. The Harness draws all 22 widgets of your ccstatusline. See [Status line](#status-line-item-1). | [What do the status line and Session rail show?](https://github.com/HaroldasKogstas/Harness/issues/20) |
| 2 | Sidebar of all Sessions | v1 | [How does the Sidebar group, sort, and mark Sessions?](https://github.com/HaroldasKogstas/Harness/issues/16) |
| 3 | Tabs | v1 | [How do Tabs work?](https://github.com/HaroldasKogstas/Harness/issues/12) |
| 4 | Search of all Sessions | v1 | [How does Harness search work?](https://github.com/HaroldasKogstas/Harness/issues/19) |
| 5 | Forks and the Fork tree | v1 | [How do Forks and the Fork tree work?](https://github.com/HaroldasKogstas/Harness/issues/18) |
| 6 | Easy to edit | v1 | [How is the Harness code laid out for frequent change?](https://github.com/HaroldasKogstas/Harness/issues/15) |
| 7 | Private GitHub repo, push each change | v1. Done: the repo exists, and `CLAUDE.md` holds the git rule. | - |
| 8 | Up-arrow history that keeps the draft | v1 | [How does the prompt box behave?](https://github.com/HaroldasKogstas/Harness/issues/17) |
| 9 | Animated agent view | Later | The map's Out of scope |
| 10 | Usage stats | v1, cheap forms only | [Which usage stats does the Harness show?](https://github.com/HaroldasKogstas/Harness/issues/22) |
| 11 | Session rail | v1 | [What do the status line and Session rail show?](https://github.com/HaroldasKogstas/Harness/issues/20) |
| 12 | All Claude Code features | Per feature. See [Claude Code features](#claude-code-features-item-12). | This list |
| 13 | Visual style | v1 | [Which visual style does the Harness use?](https://github.com/HaroldasKogstas/Harness/issues/13) |
| 14 | Previews of pasted files | v1 | [How does the prompt box behave?](https://github.com/HaroldasKogstas/Harness/issues/17) |
| 15 | Sidebar sort, groups, and flairs | v1 | [How does the Sidebar group, sort, and mark Sessions?](https://github.com/HaroldasKogstas/Harness/issues/16) |
| 16 | Multi-device and Android | Later | The map's Out of scope |
| 17 | Export and import | v1 | [How do Session export and import work?](https://github.com/HaroldasKogstas/Harness/issues/23) |
| 18 | Tab and Session names | v1 | [How do Tabs work?](https://github.com/HaroldasKogstas/Harness/issues/12) |
| 19 | Event list | v1, as the Inbox | [Which events show in the Inbox and play a sound?](https://github.com/HaroldasKogstas/Harness/issues/21) |
| 20 | Alert sounds from your audio files | v1 | [Which events show in the Inbox and play a sound?](https://github.com/HaroldasKogstas/Harness/issues/21) |
| 20 | Trained TTS voice | Later | The map's Out of scope |
| 21 | Cost audit | Done | [Which brief features cost extra tokens or performance?](https://github.com/HaroldasKogstas/Harness/issues/9) |
| 22 | Survey of other harnesses | Done | [What do other Claude Code harnesses have that the brief misses?](https://github.com/HaroldasKogstas/Harness/issues/8) |

## Survey additions

| Feature | Cut | Note |
|---|---|---|
| Keep Sessions past the 30-day cleanup | Done | `cleanupPeriodDays` is 36500 on this PC. |
| Backup copies of transcripts | Skip | The retention setting already keeps them. |
| Live state of every Session | v1 | The Sidebar ticket |
| Needs-you inbox: filters, click-to-jump notifications, Tab state badges | v1 | It becomes the Inbox (item 19). |
| Diff review with line comments, and the changes since the Session started | v1 | [How does the Harness show what a Session changed?](https://github.com/HaroldasKogstas/Harness/issues/26) |
| Limits first: 5-hour and weekly use, reset times, burn forecast | v1 | The stats and status line tickets |
| Forks that handle files: shared files, code rewind, or a new worktree | v1 | The Forks ticket |
| Worktree per Session, opt-in | v1 | The New Session page |
| Prompt box extras: queue, steer, stash, draft recall, history search | v1 | The prompt box ticket |
| Terminal pane | v1 | [How does the terminal pane work?](https://github.com/HaroldasKogstas/Harness/issues/27) |
| Message navigator | Later | |
| Side chat (`/btw`) | Later | |
| Command palette | Later | |
| Plugin and panel API | Later | The code layout keeps a seam for it. |
| Session presets | Later | |
| Editors for settings, MCP, CLAUDE.md, and hooks | Later | The terminal pane covers them until then. |
| Usage per skill, subagent, and MCP server | Later | |
| Pull context from another Session | Later | With @ Session mentions |
| Scheduled and recurring Sessions | Later | |
| Phone push alerts | Later | Item 16 |
| Browser pane preview | Later | |
| One event intake through HTTP hooks | Not a feature | Decided: no hooks. The Inbox reads Session state ([ADR 0011](https://github.com/HaroldasKogstas/Harness/blob/master/docs/adr/0011-alerts-without-hooks.md)). |
| Error and friction report | Skip | `/insights` does it. |
| OpenTelemetry receiver | Skip | |
| Recent edits with restore | Skip | `/rewind` does it. |
| Best-of-N | Skip | |
| Kanban board | Skip | |
| Other coding agents | Skip | |
| Multiplayer, cloud sandboxes, containers | Skip | |

## Costly forms (item 21)

| Feature | Costly form: skip | Cheap form: v1 |
|---|---|---|
| Status line (item 1) | `bunx -y ccstatusline@latest` for each open Session every 10 s: 3-5% of one CPU core each, and one registry call per run | The Harness draws all 22 widgets itself. If a widget cannot match, a pinned ccstatusline runs for the visible Tab only. |
| Disk use (item 10) | A live scan of all Projects: 1.5 million files, 22 s | On request, or once a day |
| Network use (item 10) | Exact bytes per app: needs admin rights | Dropped. No source has the data per Session. |
| Animation (items 9 and 13) | Animation that runs all the time | Animate only when a state changes, with `transform` and `opacity`. |
| Titles (items 2 and 18) | A new model-made title on each turn | Claude Code's own titles. A new Harness Session gets Claude Code's AI title from its first Prompt: one small Haiku call, as in the CLI ([How does the Sidebar group, sort, and mark Sessions?](https://github.com/HaroldasKogstas/Harness/issues/16)). |
| Trained TTS voice (item 20) | A voice model, and a model call per alert | Later. Pre-recorded sounds are in v1. |

## Status line (item 1)

Your ccstatusline config (`~/.config/ccstatusline/settings.json`) has 22 widgets on 4 lines. [Which visual style does the Harness use?](https://github.com/HaroldasKogstas/Harness/issues/13) and [What do the status line and Session rail show?](https://github.com/HaroldasKogstas/Harness/issues/20) put them in a grid of Modules, not on 4 lines, and no ccstatusline runs. The Harness has data for each widget:

| Line | Widgets | Harness data |
|---|---|---|
| 1 | git worktree, git branch, git changes | git in the Session's Project, refreshed on file events |
| 2 | model, thinking effort, current folder, free memory | The Session, and the OS memory |
| 3 | 5-hour reset timer and use, context percent, context bar, usable context percent (80% of the window), context length, context window, weekly reset timer and use | Rate limits from the engine, the usage of the last reply, and the model's context window |
| 4 | cached, input, output, and total tokens, Session cost, Session clock | Transcript usage counted once per message ID, the price per model, and the time of the first message |

## Claude Code features (item 12)

The names match the rows of the [feature-match list](https://github.com/HaroldasKogstas/Harness/blob/research/claude-code-parity/docs/research/claude-code-parity.md). A note in brackets tells where a feature goes or why. A row that shows in two lists is split: one part is in v1, and the rest is Later.

### 1. Input and prompt box

- **v1:** Send and interrupt, Steer mid-turn, Message queue, Multiline input, Prompt history, History search, Draft safety, @ file mentions, Attachments, Large paste chips, Shell mode (`!`), Slash menu, Spell check, Hidden-character guard.
- **Later:** @ agent and Session mentions, Image annotation.
- **Skip:** Readline edit keys, Vim editor mode, External editor, Emoji codes, Voice dictation, Prompt suggestions (you turned them off).

### 2. Permissions and permission modes

- **v1:** Manual mode (`default`), Accept edits mode, Plan mode, Auto mode, Bypass permissions mode, Mode picker, Permission prompt, Permission rules, Working folders, Protected and critical paths, Folder trust, Auto mode setup (terminal pane).
- **Later:** Rules editor (`/permissions`) (terminal pane until then).
- **Skip:** dontAsk mode, Sandboxed Bash.

### 3. Planning

- **v1:** Plan approval, Plan-based title.
- **Later:** Plan pane and plan files.

### 4. Models and responses

- **v1:** Model picker, Effort level, Fast mode, Extended thinking, Fallback model, 1M context, Reply language, Switch on a flagged message.
- **Later:** Output styles (the setting still works).
- **Skip:** Advisor (telemetry off).

### 5. Slash commands

- **v1, free:** `/agents`, `/artifact-capabilities`, `/artifact-diagramming`, `/autofix-pr`, `/batch`, `/claude-api`, `/claude-in-chrome`, `/code-review`, `/compact`, `/dataviz`, `/debug`, `/deep-research`, `/design`, `/design consent` and `/design revoke`, `/design-login`, `/design-sync`, `/desktop`, `/doctor`, `/fewer-permission-prompts`, `/heapdump`, `/init`, `/insights`, `/list-agents`, `/plugin-authoring`, `/recap`, `/reload-plugins`, `/reload-skills`, `/review`, `/run`, `/run-skill-generator`, `/schedule`, `/security-review`, `/simplify`, `/slides`, `/statusline`, `/ultrareview`, `/update-config`, `/verify`, `/workflow-authoring`, Your commands.
- **v1, Harness UI:** `/add-dir`, `/background` (Harness Sessions run without a Tab), `/branch`, `/clear`, `/config` (Harness settings; engine keys in the terminal pane), `/context`, `/copy`, `/cost`, `/diff`, `/effort`, `/exit` (close the Tab or stop the Session), `/export`, `/fast`, `/fork`, `/goal`, `/help`, `/loop`, `/mcp` (sign-in in the terminal pane), `/model`, `/plan`, `/rate-limit-options`, `/rename`, `/resume` (the Sidebar), `/rewind`, `/stats`, `/status`, `/stop`, `/storage`, `/subtask`, `/tasks`, `/usage`.
- **v1, terminal pane:** `/auto-mode-setup`, `/login`, `/logout`.
- **Later:** `/autocompact`, `/btw`, `/cd`, `/chrome`, `/color`, `/focus`, `/hooks`, `/ide`, `/keybindings`, `/memory`, `/output-style`, `/permissions`, `/plugin`, `/remote-control` (item 16), `/skills`, `/theme`, `/workflows`. The terminal pane runs `/hooks`, `/memory`, `/permissions`, `/plugin`, and `/skills` until then.
- **Skip:** `/advisor` (telemetry off), `/skill-doctor` (telemetry off), `/artifacts`, `/bug`, `/feedback`, `/import`, `/install-github-app`, `/install-slack-app`, `/mobile`, `/passes`, `/powerup`, `/privacy-settings`, `/radio`, `/release-notes`, `/remote-env`, `/sandbox`, `/scroll-speed`, `/setup-bedrock`, `/setup-vertex`, `/stickers`, `/team-onboarding`, `/teleport`, `/terminal-setup`, `/tui`, `/upgrade`, `/usage-credits`, `/voice`, `/web-setup`.
- **Removed from Claude Code:** `/pr-comments`, `/ultraplan`, `/vim`.

### 6. Shell commands and launch options

- **v1:** Background Session commands (the Sidebar lists background Sessions), Supervisor service (the restart ticket decides its use), Account commands (status in the UI, login in the terminal pane), Updates (show and pin the engine version), `claude doctor`, `claude mcp ...`, `claude plugin ...`, `claude ultrareview`, Launch options (the core set on the New Session page: folder, model, effort, mode, worktree, name, extra folders).
- **Later:** Launch options (the other flags), `claude purge`, Troubleshooting modes, `claude remote-control` (item 16).
- **Skip:** `claude import`, `claude gateway` and `self-hosted-runner`, Scripting mode.

### 7. Subagents and parallel work

- **v1:** Subagents (the @-mention is Later), Background subagents, Forked subagents, Agent view (the Sidebar takes its role), Background Sessions (Harness Sessions run without a Tab), Dynamic workflows (progress in the chat; the `/workflows` panel is Later), Cross-session messaging.
- **Later:** Work across app Sessions (a Harness MCP server for Claude), Nested Sessions, Suggested task cards.
- **Skip:** Agent teams.

### 8. Hooks

- **v1:** Hook events, Hook types, Hook output in the chat.
- **Later:** `/hooks` browser (terminal pane until then).

### 9. MCP and connectors

- **v1:** MCP servers, Server list (`/mcp`) (status, reconnect, enable, disable), Elicitation, MCP prompts as commands, Tool search.
- **Later:** claude.ai connectors (the per-Session switches; the connectors still load), MCP sign-in (terminal pane until then), MCP resources, MCP Apps widgets, Chat-app servers, Channels.
- **Skip:** Claude Code as a server.

### 10. Skills

- **v1:** Skills, Bundled skills.
- **Later:** Skill list (`/skills`) (terminal pane until then).
- **Skip:** Synced claude.ai skills (telemetry off).

### 11. Plugins and mods

- **v1:** Plugins, Code intelligence (LSP), Mod hooks.
- **Later:** Marketplaces, Plugin manager, Plugin suggestions. The terminal pane runs `claude plugin` until then.
- **Skip:** Mod drawing, "You should know" mod, Plugin evals.

### 12. Settings

The Later rows are editors for their keys. The keys still work.

- **v1:** Setting scopes; Settings screen (Harness settings; engine keys in the terminal pane or through `/update-config`); Model and responses (through the pickers); Permission settings (through the mode picker); Git and attribution; Hooks and automation; Updates and versioning; Environment variables; Config files.
- **Later:** Memory and context; Interface and terminal; Plugins and skills; MCP; Agents, sessions, worktrees; Remote, desktop, notifications; Privacy and telemetry; Global config.
- **Skip:** Sandbox settings; Authentication and providers; Tools; Enterprise and managed.

### 13. Memory and instructions

- **v1:** CLAUDE.md files, Rules folder, AGENTS.md, Auto memory.
- **Later:** Memory editor (`/memory`) (terminal pane until then), Instruction-file choice.

### 14. Context and compaction

- **v1:** Context meter, Auto-compaction, Prompt cache handling, Resume cost warning.
- **Later:** Auto-compact window.
- **Skip:** Idle compaction (telemetry off).

### 15. Sessions

- **v1:** Session store, Resume and continue (the Sidebar), Names and titles, Branch and fork, Export, Delete Session data (one Session from the Session menu, or many from the Storage page; a Project purge is Later), Open in the Claude app, Transcript retention (done: `cleanupPeriodDays` is 36500).
- **Later:** Session recap (the automatic recap; `/recap` is in v1), Session color, Missing folder recovery.

### 16. Rewind and checkpoints

- **v1:** Checkpoints, Rewind menu.
- **Later:** Partial summarize, Rewind past `/clear`.

### 17. Background tasks

- **v1:** Background commands, Tasks panel (the Background tasks card of the rail), Monitor tool, Hand-off on restart.

### 18. Notifications

- **v1:** App notifications (no taskbar flash; [Which events show in the Inbox and play a sound?](https://github.com/HaroldasKogstas/Harness/issues/21)), Alert only when away, Notification hook.
- **Later:** Phone push (item 16).
- **Skip:** Terminal alerts.

### 19. Worktrees and environments

- **v1:** Worktree Sessions, Worktree tools.
- **Later:** Worktree cleanup (v1 records the worktrees that the Harness makes), Branch prefix and names, Saved local environments, Environment variables editor.
- **Skip:** tmux worktrees, SSH Sessions, WSL Sessions.

### 20. Previews and the Browser pane

- **Later:** Dev server preview, Auto-verify, Element pick and page capture, File preview.
- **Skip:** Outside sites in the pane, iOS Simulator pane.

### 21. IDE integration (Rider)

- **v1:** Rider terminal Sessions (read from the store), Open in editor (with Rider).
- **Later:** IDE connection, Selection context, Diff in the IDE, IDE diagnostics. The engine ticket can still add the MCP Server of Rider to v1 if you upgrade Rider.
- **Skip:** Plugin shortcuts.

### 22. Remote Control and other devices

- **Later:** Remote Control, Hide Sessions from devices, Mobile app (all item 16).
- **Skip:** Trusted Devices, Dispatch, Projects.

### 23. App layout and panes

- **v1:** Session rail, Panes (chat, diff, and terminal), Window restore, Terminal pane (Claude's own access to it is Later), Path menu, Diff view, Transcript views, New Session page, Prompt row, Keyboard shortcuts, Find in page, Sleep recovery, Storage page.
- **Later:** Panes (browser, file, plan, tasks, and subagent), Pop-out windows, Split view, File pane, File comments, Code review card, Side chat, Plan box and turn recap, Chapters, Customize page, Command palette, Keep awake, App tools for Claude.

### 24. Sidebar

- **v1:** Session states, Group and sort, Sections and Pinned (Pinned only), Archive, Read and unread, Rename and delete, Nested rows, Load more, CLI Sessions in the list.
- **Later:** Sections and Pinned (your own Sections; [How does the Sidebar group, sort, and mark Sessions?](https://github.com/HaroldasKogstas/Harness/issues/16)), Scheduled section.

### 25. Chat view

- **v1:** Markdown replies, Thinking, Tool rows, Inline diffs, Live command output, Task list, Question cards, Images, Turn footer, Spinner, Compaction marker, Notices and errors, Issue and PR links, Messages from other Sessions, Special tool cards, Artifacts (link cards), Footer (the PR badge is Later), Startup screen (the Harness home).
- **Later:** Inline widgets.
- **Skip:** Spinner tips.

### 26. Git and pull requests

- **v1:** Attribution.
- **Later:** PR status, Auto-fix, Merge when ready, Create PR, Sync with base branch.
- **Skip:** GitHub, GitLab, and Slack apps.

### 27. Usage and limits

- **v1:** Usage screen, Usage ring and usage page, Limit wait and auto-continue, Rate-limit options, Insights report.
- **Skip:** OpenTelemetry.

### 28. Scheduling and automation

- **v1:** Loop, Session timers, Cloud scheduled tasks, Goal.
- **Later:** Local scheduled tasks.
- **Skip:** Deep links.

### 29. Cloud Sessions

- **Skip:** Cloud Sessions, Teleport, Continue in cloud, Cloud environment setup, Self-hosted environments.

### 30. Chrome and computer use

- **Later:** Claude in Chrome.
- **Skip:** Computer use (app), Computer use (CLI).

### 31. Display and accessibility

- **v1:** Themes (one dark theme; the theme picker is Later), Reduced motion, Prose width.
- **Later:** Keybindings file.
- **Skip:** Screen reader mode, Fullscreen renderer.

### 32. Account, updates, and diagnostics

- **v1:** Sign-in (status in the UI, login in the terminal pane), Engine version and updates, Setup checkup, Debug logs.
- **Skip:** Feedback, Privacy settings.

### 33. Enterprise and other providers

- **Skip:** Managed settings, Org controls, Cloud providers and gateways, API-key login, Network config, Org deployment.

### 34. Built-in tools

- **v1:** All 11 rows. The chat draws every tool call.
