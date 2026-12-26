# Harness

A personal app that runs and manages Claude Code Sessions from one place, next to the Claude Code app and the CLI.

## Language

### Sessions

**Session**:
One Claude conversation with one transcript. It can start in the Claude Code app, in a CLI, or in the Harness.
_Avoid_: chat, conversation, thread

**Incognito Session**:
A Session that keeps nothing on the PC. Its transcript and its facts are in memory only, its Engine works in a folder of its own, and it lives until the user closes its Tab. After that nothing can open it again. The user turns it on in the New Session form.
_Avoid_: private Session, temporary Session, ghost Session

**Project**:
The folder where a Session started, or the folder that `/cd` moved it to. All worktrees of one git repo are one Project. It is often a git repo, but not always.
_Avoid_: repository, repo, folder, environment

**Joined Project**:
A Project of this Device that also shows the Sessions of the same Project on another Device: the same folder path, the same git repo, or your choice.
_Avoid_: merged Project, shared Project

**Project settings**:
The settings that one Project keeps in the side store, such as its Start command and its New Session defaults. All worktrees of a repo share them. The Project menu opens them.
_Avoid_: project config, workspace settings

**Start command**:
One command line of a Project that runs in the Session folder before the Engine of a new Session starts, for example to open the Unity editor of a worktree. The programs that it starts stay alive when the Harness stops.
_Avoid_: startup script, hook, pre-launch command

**New Session defaults**:
The model, the effort, and the permission mode that a new Session starts with when you do not pick them on the New Session page. Each comes from the Project settings, else from the Settings page, else from the Claude Code settings. Each can be a fixed value or **Last used**: the value of the last Session that you started, sent a Prompt in, or changed in its Prompt row.
_Avoid_: launch presets, model preference

**Fork**:
A new Session that copies another Session, its source, up to a fork point, and then continues on its own path.
_Avoid_: branch, clone

**Fork point**:
The place in a Session where a Fork starts: just before one of your prompts, or at the end of a Claude turn.
_Avoid_: branch point, split point

**Child Session**:
A Session that another Session, its parent, started with a fresh conversation.
_Avoid_: side session, sub-session, nested Session

**Fork tree**:
The view of all Sessions, with the Forks and child Sessions that come from them.
_Avoid_: branch tree, session tree

**Side path**:
Messages in a Session's transcript that are not on the line to its latest message, such as the messages that a rewind left behind.
_Avoid_: branch, earlier branch, dead branch

**Rewind**:
A move of a Session back to one of its earlier prompts, for the conversation, the code, or both. It stays the same Session.
_Avoid_: undo, checkpoint, restore

**Turn**:
Claude's work on a Prompt, from the Prompt until Claude waits for the user again.
_Avoid_: round, exchange, step

**Engine**:
Claude Code, the program that runs the turns of a Session.
_Avoid_: backend, runtime

**Terminal fallback**:
The run of a Session in the Claude Code CLI in a Terminal, in place of an Engine, for the features that only a terminal has.
_Avoid_: PTY fallback, CLI mode, terminal mode

**Dialog run**:
A short run of the Claude Code CLI in a Terminal for one dialog that the chat UI does not have, such as `/plugin`.
_Avoid_: helper session, utility session

**Sign-in Terminal**:
The one Terminal that runs `claude auth login` for a new sign-in to Claude. The CLI does the sign-in; the Harness only shows the Terminal.
_Avoid_: login window, auth dialog

**Sign-in notice**:
The notice of an API error that a new sign-in can fix. It has Sign in, and after a sign-in that works, "Send the last Prompt again".
_Avoid_: auth error, login error

**Open elsewhere**:
The state of a Session when a process outside the Harness, such as the Claude app or a CLI, has it open.
_Avoid_: held, locked, in use

**Session name**:
The name that the Sidebar, the Tabs, and search show for a Session: your name for it, else Claude Code's AI title, else its Made name, else its first Prompt.
_Avoid_: title, label, summary

**Made name**:
A Session name that the Harness makes with a short Claude call for a Session whose transcript gives no usable name, such as a Session that starts with a skill.
_Avoid_: auto name, generated title

**Origin**:
The place where a Session started: the Claude app, a CLI, Rider, or the Harness.
_Avoid_: source, entrypoint, client

**Starter**:
The Session whose agent started another Session. A Session with a Starter shows the robot mark. A Session that you start has no Starter.
_Avoid_: parent (alone), creator, owner

**Device**:
A PC that runs the Harness, or a phone that runs the phone app. Each Device has a Device ID, a name, a kind (PC or phone), an icon, and a key pair. The Device of a Session is the PC where the Session started. An imported Session keeps the Device of its Session bundle.
_Avoid_: machine, host, computer

**Session state**:
What a Session needs from you or does now: Needs you, Running, Unread, or Idle. The Sidebar and the Tabs show it.
_Avoid_: status (alone), activity

**Needs you**:
The Session state when Claude waits for you: a permission prompt, a question, a plan to approve, or an error or a cut-off that stopped the turn.
_Avoid_: waiting, blocked, needs attention, needs input

**Unread**:
The Session state after a turn ends that you did not see yet.
_Avoid_: unseen, new, finished

**Session bundle**:
A file that holds all of one Session, for import into a Harness. The imported Session resumes as usual.
_Avoid_: archive, backup, export (alone)

**Markdown export**:
A Markdown file that shows one Session for people to read. It cannot be imported.
_Avoid_: transcript, log, dump

### Marks

**Mark**:
A choice that you set on a Session or a Project. Pinned, Unimportant, and Archived place it in the Sidebar. Muted stops the Alerts of a Session.
_Avoid_: tag, flag, label

**Pinned**:
The Mark that keeps a Session or a Project at the top of the Sidebar.
_Avoid_: favorite, starred, bookmarked

**Project group**:
A named group of Projects in the Sidebar, with your own order of the groups and of the Projects in each group. It holds no Sessions of its own.
_Avoid_: folder, category, workspace

**Unimportant**:
The Mark that moves a Session or a Project to the bottom of the Sidebar, dimmed. New Sessions and Projects are important.
_Avoid_: low priority, muted, hidden

**Archived**:
The Mark that removes a Session from the Sidebar. Search still finds it.
_Avoid_: hidden, deleted, closed

**Muted**:
The Mark of a Session that makes no Alert. Its events still show in the Inbox. "Mute sounds" is another thing: it stops the sounds of all Sessions.
_Avoid_: silenced, snoozed, do not disturb

### Layout

**Main window**:
The window that the Harness always has. Its × hides it in the tray, and its last Tab gives way to a new Tab with the New Session page.
_Avoid_: first window, primary window

**Extra window**:
Each other window of the Harness, with its own Tab groups, Tabs, size, and panels. Its × closes it, and its Tabs go to the closed Tabs.
_Avoid_: pop-out, secondary window, child window

**Window preset**:
A saved window with a name: its Tab groups, its Tabs, its panels, and its App icon. Its shortcut, a `.lnk` file with `--window=<preset ID>`, opens that window or brings it to the front.
_Avoid_: layout, workspace, window template

**App icon**:
One icon of the set of Harness icons: the same tile in the same colors, with its own mark, such as the H of "Harness" or the diamond of the Git logo for "Git". A window shows the App icon of the page in its focused Tab, else the one of its Window preset, else the H. Shortcuts of a Window preset use its App icon.
_Avoid_: window icon, logo icon

**Tab**:
A slot at the top of the window that holds one Session at a time. It shows that Session or another page, such as the Search page.
_Avoid_: environment, desktop, desktop environment, window

**Tab group**:
One part of the split main area, with its own Tab strip and one active Tab that shows. The window starts with one Tab group. Dragging a Tab to the side of a group, or "Split right" and "Split down", makes a new one.
_Avoid_: pane, split, editor group, window

**Drop place**:
Where a Tab goes when you release it during a drag: a place in a Tab strip, a side of a Tab group (a new group), the whole Tab group, or no change. Each point of a Harness window gives one.
_Avoid_: dock area, landing zone

**Tab design**:
One of six looks of a Tab, picked in Settings. Each design has an expanded form, while all Tabs of the strip fit at full width, and a squished form, while they do not.
_Avoid_: tab style, tab theme

**Locked Tab**:
A Tab that keeps what it shows. An action that would show another Session or page in it opens a new Tab instead, and Back and Forward do nothing in it.
_Avoid_: pinned Tab, frozen Tab

**Tab filter**:
The switch that leaves in the Tab strips only the active Tab of each Tab group and each Tab with a state dot: Running, Needs you, or Unread. The hidden Tabs stay open.
_Avoid_: closed Tabs, Tab search

**Sidebar**:
The list of all Sessions on the left side, shown in every Tab.
_Avoid_: left tab, session list

**Sidebar filter**:
The field under the page buttons of the Sidebar. It hides the Sessions and Projects whose names do not have its text. It does not search the text of a Session.
_Avoid_: sidebar search, quick search

**Flair**:
A short fact next to a Session name in the Sidebar or on the Search page, such as its Project, Origin, or last activity.
_Avoid_: tag, badge, chip

**List sort**:
The column and the direction that a list with sortable column headers is sorted by. A click on a column header sets it. The Harness keeps one List sort for each list.
_Avoid_: table sort, order by

**New Session page**:
The page where you set the options of a new Session and write its first prompt. Each new Tab shows it.
_Avoid_: Harness home, home page, start screen, new chat

**Continue list**:
The list of the recent Sessions of the picked Project on the New Session page in Continue mode. A click on a row opens that Session in the same Tab, with the Draft of the page.
_Avoid_: resume list, recent sessions picker

**Glyph water**:
A field of faint code characters with slow currents, where a click drops a ripple in the accent color. It is the background of the New Session page, the Starting page, a Session that opens, and an empty search result. The Background animation setting in the Visuals section of the Settings page turns it off, and the Background animation look setting picks the animation.
_Avoid_: water effect, matrix background, digital rain

**Glyph water look**:
One of the 12 animations that the Glyph water can show: two forms of the waves, the Whiplash reveal, and nine other animations of code characters. Each one answers a click in its own way.
_Avoid_: background theme, scene

**Color scheme**:
A layer of custom colors over the colors of the theme: a hue turn of the accent family and a pick for single colors. The Colors section of the Settings page sets it. It is off at first.
_Avoid_: theme, skin, palette

**Hover card**:
The hover text of the Harness. It has the look of the app, sits under its part, and never repeats a label that you can read. Its text changes in place, so it does not flicker as the hover text of Chromium does.
_Avoid_: tooltip, toolbar

**Thinking video**:
A 2 s clip of the film Whiplash, drawn in code characters. It plays in a loop while a Turn runs, behind the chat or in a block above the Activity line. The Visuals section of the Settings page sets it.
_Avoid_: thinking animation, ASCII video

**Agents running video**:
A 13.7 s clip of the animation The Shoebody Bop, drawn in code characters as the Thinking video. It plays in place of the Thinking video while a Session has running subagents. The Visuals section of the Settings page sets it.
_Avoid_: agents video, subagent animation

**Search page**:
A page that lists the Sessions whose names or text match a query. A Tab shows it in place of its Session.
_Avoid_: searcher, search window, search tab

**Prompts page**:
A page that lists all sent Prompts and all Drafts of all Projects, with filters and sorts. A Tab shows it in place of its Session.
_Avoid_: prompt log, drafts page, message history

**Agent search**:
A search of the Search page where you describe a message in your own words, and a short run of the Engine finds the Session and the message.
_Avoid_: AI search, smart search

**Search scope**:
The kinds of Session text that a search looks in, such as names, your messages, or Claude's replies.
_Avoid_: search context, search mode

**Match score**:
The number that tells how well a result of the Search page fits the query: where the terms are, how rare, how close together, how often, how well they fit a word, and how much of the Session is about them. The Best match sort shows the best first.
_Avoid_: confidence, relevance, rank

**Weak match**:
A full match of the Search page whose terms are far apart, only in tool calls, tool output, or Subagents, or only inside longer words. Each sort shows the weak matches under the strong matches, in their own group.
_Avoid_: poor match, low match

**Near match**:
A Session of the Search page that holds most of the include terms of the query, but not all. It shows apart from the full matches.
_Avoid_: partial match, fuzzy match

**Typo word**:
A known word of the search index that is one or two letter changes away from a rare word of the query, such as "receive" for `recieve`. The Search page finds it too, unless the Fix typos chip is off.
_Avoid_: fuzzy match, near word

**Session menu**:
The one menu of actions on a Session. It is the same in every place that shows the Session.
_Avoid_: context menu, drawer, actions menu

**Inbox**:
The page that lists the events of all Sessions and of the Harness itself, such as a question for you, a finished Turn, an error, or a new Engine version.
_Avoid_: event list, event window, mailbox, feed

**Terminal pane**:
The pane that holds the Terminals of a Session.
_Avoid_: terminal panel, terminal window

**Terminal**:
One shell or Claude Code CLI process in the terminal pane or in a Terminal Tab, with its own screen.
_Avoid_: terminal session, console

**Terminal Tab**:
A Tab that shows one Terminal at the full size of the Tab, in place of a Session. "Run" in Terminal mode of the New Session page makes it, and its shell runs the command line that you gave.
_Avoid_: shell tab, command tab, cmd session

**Diff pane**:
The pane beside the chat that shows the changes of a Session, file by file.
_Avoid_: diff view, changes panel, review pane

**Stats page**:
The page with the Usage, Cost, Limits, and activity over time.
_Avoid_: usage page, dashboard, summary window

**Agents page**:
The page with the live agents: the Flow view shows each live Session with its tree of Subagents and what each one does now, and the Radar view shows each live or recent Session as a blip by its idle time.
_Avoid_: agent flow, agent graph, fleet page

**Storage page**:
The page with the disk use of each Project and of the Harness, and the Delete of old Sessions.
_Avoid_: disk page

**Settings page**:
The page that shows the settings, in sections. A Tab shows it in place of its Session.
_Avoid_: settings screen, preferences, options page

**Status line**:
The grid of Modules across the bottom of the window. It shows facts about the Session of the visible Tab, and the Limits.
_Avoid_: status bar, footer, statusline

**Timeline**:
The rail part that shows one Turn as spans on rows over time: the wait for the model, the model output, the tool calls, and the Subagents.
_Avoid_: flame, flame chart, flame graph

**Session rail**:
The panel on the right of the chat, with a free layout of rows and columns of Modules and rail parts such as the Map, up to 6 columns side by side. It shows facts about the Session that the Tab shows, such as its context, environment, and background tasks.
_Avoid_: details panel, side panel, right panel, inspector

**Panel buttons**:
The three buttons that show and hide the panels of a window: the Sidebar button at the left end of the top row, and the status line button and the rail button at the right end, left of the window buttons.
_Avoid_: rail head, part buttons, panel toggles

**Module**:
A self-contained block of the Sidebar, the Session rail, the status line, or the New Session page, with its own icon, title, and content, such as a Project, Context, the 5-hour Limit, or the Stats summary. A new Module can join later without a change to the layout.
_Avoid_: card, tile, panel, island, widget

**Module option**:
A choice that a status line Module declares, such as Count (All, Mine, Claude's) of the Words and Characters Modules. You pick its value in the Module menu, the menu of a right-click on the Module.
_Avoid_: module setting, widget config

**Word count**:
The words and characters of a Session or a range, in three counts: Mine (the text of your Prompts), Claude's (the text of Claude's replies), and All (both). The Words and Characters Modules and the Words block of the Stats page show it.
_Avoid_: text stats, word total

**Pulse line**:
The status line Module that draws the output tokens per second of the Session as a moving line, with the rate as a number: the output that streams, the live estimate of hidden thinking, and the output that the Harness learns late (a subagent, a Session outside the Harness), as a short spike with a mark of its count at the time when it comes. Its label says what the Session does: waiting (until the model shows work), thinking, or the tool that runs. "Pulse line · all" is the same for all Sessions together. The Pulse rail part draws both lines in a larger chart, with one line for each picked PC in place of all Sessions, with a soft band over each time of waiting, thinking, or a tool call.
_Avoid_: tokens graph, speed meter, ECG

**System monitor**:
The CPU, RAM, GPU, Network, and Disk Modules of the `system-monitor` Extension: values in the status line, and one detailed panel for each part in the Session rail. Each of them can show more than one PC. The system sampler, a C# helper of the engine server, reads the numbers of the PC once a second while one of these Modules shows.
_Avoid_: performance monitor, task manager, hardware stats

**Devices choice**:
The PCs whose numbers a place with statistics shows: All Devices, the PC of the Session in the active Tab, or the ones that you pick in its Devices menu. The Stats page and the Stats summary share one. In the status line and in the Session rail, each system Module, the Pulse of all Sessions, and the Memory Module have their own.
_Avoid_: PC filter (a list that shows one PC at a time), device toggle, machine picker

### Parts

**Window shell**:
The Electron process of the Harness window and the tray. It shows the UI that the engine server serves, and it holds almost no logic of its own.
_Avoid_: app, client, frontend

**Engine server**:
The local Harness process that drives the Engines and serves the window.
_Avoid_: backend, server (alone), engine (alone)

**Session host**:
The small Harness process that holds the Engine and terminal pane processes, so that they outlive a restart of the engine server. It also starts the engine server.
_Avoid_: supervisor, daemon, host (alone)

**Side store**:
The Harness's own store of data about Sessions and the window, such as Marks, Tabs, and prompts not yet delivered. It holds no copy of a transcript.
_Avoid_: database, cache, metadata store

**Extension**:
A self-contained unit of Harness code that adds Modules, pages, or actions to the Harness through one fixed contract. Most features are built-in Extensions, and the user can add more.
_Avoid_: plugin, mod, add-on, module

### Lifecycle

**Busy**:
The condition of a Session while Claude works on a turn or while a background task runs. A pending permission prompt or question alone does not make a Session busy.
_Avoid_: active, working

**Full restart**:
A restart of every Harness part, the Session host too. It ends every Engine.
_Avoid_: hard restart, cold restart, reboot

**Release**:
A snapshot of the public copy that the update of each public Harness offers. It has a release number (`version` in `package.json`, such as `0.3.0`), a section in `CHANGELOG.md`, the tag `v0.3.0`, and a GitHub Release with that section as its notes.
_Avoid_: deploy, ship

**Quit**:
The stop of every Harness part. Closing the window is not a Quit.
_Avoid_: exit, close, shut down

**Reattach**:
The take-over of a running Engine by a new engine server, through the Session host. The Engine and its turn go on, unlike a resume, which starts a new Engine from the transcript.
_Avoid_: reconnect, re-adopt

**Cut-off turn**:
A turn that stopped before its end because its Engine ended or the PC slept, as at a Full restart or a crash. A stop that the user asks for is not a cut-off.
_Avoid_: interrupted turn, broken turn

### Usage

**Usage**:
The tokens that the replies of Sessions use, counted once per reply.
_Avoid_: consumption, token spend

**Cost**:
The price of Usage at API list prices. The Claude plan does not bill it.
_Avoid_: spend, bill

**Limit**:
A cap of the Claude plan on use in a time window: the 5-hour limit or a weekly limit. It counts use from all Claude clients, not only the Sessions on this PC.
_Avoid_: quota, rate limit, session limit

**Keep going**:
A switch of a Session. While it is on and the Session is idle for the idle time, the engine server sends the keep-going Prompt, so a Session that waits never stands still. It waits for a Limit reset, and it turns itself off after 3 Turns in a row that call no tool.
_Avoid_: auto-continue, watchdog, keep-alive

**Admin mode**:
A switch of a Session, also in the New Session form that starts it. While it is on, the agent of the Session can run commands with administrator rights and press dialogs, through a helper that the user approved one time in the question of Windows, on the screen of the PC that runs the Session. The rights live through a restart of the Harness, and they end when the PC restarts or the Harness is off for more than 10 minutes. The user can also turn it on from another PC, but not from a phone. An agent on another PC can run such commands here too, while its own Session has the mode on.
_Avoid_: elevated mode, sudo mode, UAC bypass

**Harness plugin**:
The Claude Code plugin `harness` that ships in each build and that each Engine of the Harness loads. Its skills are the commands `/harness:new-session`, `/harness:find-session`, `/harness:overseer`, `/harness:harness-overseer`, `/harness:crew`, and `/harness:budget`.
_Avoid_: harness skills, built-in skills

**Directive line**:
A line of a Prompt that starts with `/` and the name of a directive, such as `/overseer`, `/weekly 20/30`, or `/sub-min opus high`. The engine server reads it when it sends the Prompt, and tells the agent what it means. The Engine does not know it.
_Avoid_: flag, parameter, inline command

**Budget**:
The usage that the user allows a Session for a task: for a weekly limit an aim and a cap, and a time to aim for. The directive lines `/weekly`, `/weekly-fable`, and `/by` set it. The engine server follows the limits and sends the Session a message at each step of the spend.
_Avoid_: quota, allowance, usage limit

**Prompt template**:
A name with a text, in the Settings. When the user picks the name in the Slash menu of the Prompt box, the text takes its place. `/micro-manage` is the default one.
_Avoid_: snippet, macro, custom command, shortcut

**Harness tool**:
A tool of the MCP server `harness` that the engine server gives to each of its Engines, such as `new_session` and `find_sessions`. A tool acts on the Harness for the Session that calls it.
_Avoid_: agent API, Harness MCP

**Agent message**:
A message that the agent of one Session sends to another Session with the tool `send_prompt`, or the answer that comes back. The chat shows it as a message from that Session, never as a Prompt of the user.
_Avoid_: agent Prompt, relay

**Tool Session**:
A Session that the tool `new_session` started. It cannot start a Session itself, and it sends Prompts only to the Session that started it.
_Avoid_: child Session, spawned Session

**Keep warm**:
A switch of a Session with an end time and an interval. While it is on and the Session is idle, the engine server sends a short ping before the 1-hour prompt cache ends, so the next Prompt reads the context from the cache. A ping never goes out on a cold cache, and two cold pings in a row turn it off.
_Avoid_: keep-alive, heartbeat

**Auto-compact window**:
The size of the context at which the Engine compacts a Session by itself: Auto (the Engine picks the window for the model) or a size from 100,000 to 1,000,000 tokens. A Session has a value of its own, or it follows the default of the Settings page. The Engine compacts near the window of the model when that is smaller.
_Avoid_: compact threshold, autocompact limit

**Remote Control**:
A switch of a Session. While it is on, the Session shows on claude.ai and in the Code tab of the Claude app, and a message from there runs as a Turn of the Engine on this PC. The engine server does not stop that Engine when it is idle.
_Avoid_: bridge, mobile mode

**Side chat**:
The thread of side questions of one Session. The Engine answers a side question from the conversation of the Session with no tools, while the agent works on, and the answer never goes into the conversation.
_Avoid_: btw chat, side thread

**Side question row**:
The folded row of the chat of a Session that shows one side question and its answer at the time when you asked it. It is a record of the Harness, not a line of the transcript.
_Avoid_: side message, btw row

**Cache clock**:
The time when the last request of the main thread of a Session went to the model. The 1-hour prompt cache of the Session counts from it.
_Avoid_: last reply time

### Storage

**Session files**:
The files that Claude Code keeps for one Session: its transcript, its Session folder with Subagents and tool output, its file history, and its temp folder.
_Avoid_: Claude data, session data

**Harness data**:
The files that the Harness keeps for itself, such as the side store, the search index, the builds, the Engine copies, and the logs. It holds no Session files.
_Avoid_: app data, cache

**Move to Project**:
The move of a Session to another Project: its transcript and Session folder go to the project folder of the target folder, and the Session ID stays.
_Avoid_: migrate, relocate

**Delete**:
The move of all Session files of a Session to the Recycle Bin. The Usage of the Session stays.
_Avoid_: purge, remove, erase

### Prompts

**Prompt**:
A message that the user sends to a Session.
_Avoid_: message (alone), query, input

**Prompt box**:
The box where the user writes a Prompt, at the bottom of a Session or on the New Session page.
_Avoid_: input, composer, text box, chat box

**Draft**:
The text and files in a Prompt box that the user has not sent yet.
_Avoid_: unsent message, work in progress

**Prompt history**:
The earlier Prompts that the Prompt box can bring back.
_Avoid_: command history, input history

**Queue**:
The Prompts of a Session that the user sent while Claude works and that Claude has not read yet.
_Avoid_: pending prompts, backlog, buffer

**Permission prompt**:
A request from the Engine that asks the user to allow or deny a tool call.
_Avoid_: prompt (alone), permission dialog

### Changes

**Session diff**:
The changes to each file that Claude edited in a Session, from before its first edit to the file now.
_Avoid_: session changes, total diff

**Turn diff**:
The changes that Claude's edits made in one Turn.
_Avoid_: per-turn view

**Diff comment**:
A note on a line, a range of lines, or a whole file in the Diff pane, which the user sends to the Session.
_Avoid_: line comment, review comment, annotation

### Chat

**Work line**:
The line at the top of a Turn in the chat view. It shows a summary of the thinking, tool calls, and subagents of the Turn, and a click opens them.
_Avoid_: activity log, step list, progress bar

**Narration**:
A short summary of the text that Claude wrote between tool calls, which the Engine sends in a thinking block in place of that text. The chat view shows it as a text between tool calls, not as thinking.
_Avoid_: connector text, update

**Subagent list**:
The list that the subagents chip of a Work line unfolds: one row for each subagent of the Turn, with its name, type, model, time, tokens, tool calls, and state.
_Avoid_: agent dropdown, agent table

**Question box**:
The box in a Turn of the chat for each `AskUserQuestion` call of the main agent: the questions, the options, and your answers. It never folds into the Work line, so it stays in the chat after you answer.
_Avoid_: question card (that is the docked card that takes the answer), question row

**Activity line**:
The pinned line directly above the Prompt box that shows while a Session does something, in each Transcript view and at each scroll position. It has the turning ring, a random phrase such as "Bamboozling…", the time of the Turn, what Claude does now (the running tool call, "Thinking", "Writing", or the task in progress) with its own time, and the output tokens. It also says "Waiting for you", "2 background tasks run", or "Compacting the conversation…".
_Avoid_: spinner, status line, now chip

**Whip**:
The whip that takes the place of the mouse pointer after a click on the Whip button of the chat header. Each crack sends Claude one of the Whip messages.
_Avoid_: lash, nudge

**Live look**:
The one look of a thing that runs, in the live colors (a red-orange core and halo near the red end of the gradient). By default it is a core in a halo that breathes, as the core of the Map does. The Running dot, the spinner, the live parts of the Map, and the running dot of the tray icon and of the taskbar use it. The Settings page picks the animation of the spinner and of the Running dot from a library, and the Taskbar animation setting picks the animation of the tray icon, the taskbar icon, and the dot of the logo.
_Avoid_: pulse, glow, animation

**Wait**:
The spinner and a short sentence that show in place of a result while its data loads or its work runs, such as "Reading the Session files…". It shows only after 300 ms, so a fast load shows nothing.
_Avoid_: loader, loading screen, skeleton, throbber

**Busy button**:
A button that is off and shows the spinner while the work that it started runs, with a label that says what runs, such as "Importing…".
_Avoid_: loading button, disabled state

**Task list**:
The steps that Claude plans and marks done in a Session, from the task tools or the plan of the Claude app. The Task list card shows it above the Prompt box.
_Avoid_: todo list, plan, Background tasks (the rail Module of shells and Subagents)

**Final reply**:
The reply of the last Turn after a Prompt, when Claude waits for the user again. A task notification, a message, or a wake-up can start more Turns after one Prompt; only the reply of the last one is the Final reply.
_Avoid_: final answer, result, last message

**Interim reply**:
The reply of a Turn after a Prompt that is not the last Turn before the next Prompt, such as "One check still runs." It can hold facts or questions for the user, so it shows with normal text and a faint bar; only the Final reply gets the strong bar.
_Avoid_: update, partial reply

**Transcript view**:
The level of detail of the chat view: Normal, Thinking, or Verbose.
_Avoid_: display mode, verbose mode, transcript mode

**Subagent**:
A helper conversation that Claude starts in a Turn to do one task and report back to that Turn. It is not a Session, and the Sidebar does not show it.
_Avoid_: agent (alone), sub-session, task

### Inbox and alerts

**Inbox event**:
One entry of the Inbox: a thing that happened in a Session or in the Harness, such as a permission prompt, a finished Turn, or a Prompt that you sent.
_Avoid_: notification, entry, item, feed item

**Alert**:
The sound and the Windows notification that call you to an Inbox event.
_Avoid_: notification (alone), ping, chime, SFX

**Sound set**:
The audio files that the Harness picks from for one kind of Alert. The General set serves each kind that has no files of its own. When the sound folder has no files, the built-in sounds are the set.
_Avoid_: sound pack, playlist, SFX

**Built-in sound**:
One of the Alert sounds that each build ships, such as Message 1. A new PC with no sound folder plays them.
_Avoid_: default sound, stock sound

**Away**:
The state of the user when Windows is locked, or when the mouse and keys have not moved for some minutes. While you are away, you see no Session.
_Avoid_: idle, inactive, AFK

### Git page

**Git page**:
The page that shows and changes git repositories, with the features of the Fork app. It shows in a Tab in place of the Session.
_Avoid_: git client, git view, source control

**Fork app**:
The git client of git-fork.com, whose features the Git page has. A Fork, with no "app", is a Session.
_Avoid_: Fork (alone, for the app)

**Repo**:
One worktree folder of a git repository that the Git page has open. A Repo is not a Project: a Project is where Sessions run, and a Repo is what the Git page shows.
_Avoid_: working copy, checkout, Project (for this)

**Repo tab**:
A slot in the Repo tab strip of the Git page that holds one Repo. It is not a Tab of the window.
_Avoid_: tab (alone, for this), git tab

**Git sidebar**:
The left column of the Git page, with Local Changes, All Commits, and the branches, remotes, tags, Git stashes, submodules, and worktrees of the Repo. The Sidebar is the Session list of the window.
_Avoid_: sidebar (alone, for this), branch list

**Local Changes**:
The view of the Git page that shows the changed files of the working tree and of the index, with the commit box.
_Avoid_: working copy, status view, uncommitted changes (for the view)

**Commit list**:
The list of the commits of a Repo on the Git page, with the commit graph in its first column.
_Avoid_: history, log view, revision list

**Commit graph**:
The lanes and nodes that show how the commits of a Repo split and join.
_Avoid_: tree, network, branch graph

**Details pane**:
The part of the Git page that shows one commit: its data, its changed files with their diffs, and its file tree.
_Avoid_: commit view, revision details, inspector

**Git stash**:
A stash of git (`git stash`) in a Repo. The Stash of the Prompt box is a Draft that you set aside.
_Avoid_: stash (alone, on the Git page), shelf

**Git read**:
A git command of the Harness that changes nothing in a Repo. It runs in the engine server, with limits.
_Avoid_: query, git call (alone)

**Git operation**:
A git command of the Harness that writes to a Repo or talks to a remote. It runs in the Session host, it shows its progress, and you can cancel it.
_Avoid_: git job, task, action (alone)

**Activity log**:
The list of the Git operations, with their command lines and their output.
_Avoid_: activity manager, console, output window

**In-progress state**:
The state of a Repo while a merge, rebase, cherry-pick, revert, bisect, or patch series is not done.
_Avoid_: pending operation, conflict state

**Quick Launch**:
The box of the Git page that finds a Repo, a branch, or a command from a few typed letters.
_Avoid_: command palette, launcher

**Workspace**:
A named set of Repo tabs of the Git page.
_Avoid_: project group, tab group

**Custom command**:
A command of the user that the Git page shows in the menu of a Repo, commit, branch, or file.
_Avoid_: custom action, script, macro

### Settings

**Setting**:
A choice that applies to the whole Harness, such as the Sidebar sort or the sound folder. A choice for one Session, Tab, or Project, such as a Mark, is not a setting.
_Avoid_: preference, option, config

**Engine setting**:
A choice in the settings of Claude Code itself, such as the model or the permission rules. It applies to every Claude Code client on the PC, not only to the Harness.
_Avoid_: engine key, Claude setting, config key

### Devices

**Device ID**:
The random ID that a Device makes one time, together with its key pair, at the first start of its device link. It is not made from the key: the trust store of each paired Device holds the ID with its key.
_Avoid_: machine ID, host name

**Home Device**:
The Device that holds the Project files of a Session. The Session runs there and never moves.
_Avoid_: owner, server, origin PC

**Pairing**:
The one step that makes two Devices trust each other. One Device shows a pairing code, and the other Device proves that it knows the code: the user types it there, or the phone reads it from a QR code.
_Avoid_: linking, registration, login

**Pairing code**:
The code of 12 letters and digits that one Device shows for 10 minutes for a pairing. Each code works for one pairing only.
_Avoid_: PIN, password, token

**Device listener**:
The second listener of the engine server, on 127.0.0.1. Paired Devices reach it only through the tailnet. It exists only while the device link is on.
_Avoid_: remote server, API port

**Device link**:
The switch and the connection that let a PC take part in the Devices of the user. Between PCs it carries the Session lists, the Session states, the Prompts and Drafts, the Alerts, and the list of Devices.
_Avoid_: sync, cloud, remote mode

**Channel**:
The connection that carries a command of one PC to another PC and brings the answer back. It is a remote window with no picture, so the shares of the other PC count for it.
_Avoid_: tunnel, remote call, RPC

**Remote window**:
The UI of a home Device, loaded from that Device, that another Device shows: in a frame of a Tab on a PC, or on the full screen of the phone. A remote window and its engine server always come from the same build.
_Avoid_: mirror, remote view, viewer

**Remote Tab**:
A Tab of a PC that shows a remote window of another PC.
_Avoid_: remote pane, foreign Tab

**Own view**:
The view that belongs to one Device: the sizes and the contents of its panels, its look, its zoom, its sorts and filters, its chat view, and its Git page view. A remote window shows the own view of the Device that you sit at, not the view of the home Device.
_Avoid_: synced layout, view profile

**Same on all PCs**:
The settings of the work that each paired PC gets by itself after a change: Prompt templates, defaults of new Sessions, and helpers. A setting of the view is never one of them.
_Avoid_: settings sync, cloud settings

**Remote Session**:
A Session that another Device shows. It still runs on its home Device. A remote session in lower case is the login of a remote window, not a Session.
_Avoid_: shared Session, cloud Session

**Share**:
One switch of what a Device gives to its paired Devices, such as `sessions`, `control`, `terminal`, `git`, or `files`. Each switch has a global value and a value for each Device. A share changes only on the Device that gives it.
_Avoid_: permission, scope, right

**Shared folder**:
A folder that a PC shares in the network with Windows. It has nothing to do with a Share of a Device.
_Avoid_: share, network drive

**Network path**:
The path of a file in a shared folder, as each other PC writes it, such as `\\desk-pc\work\demo\shot.png`.
_Avoid_: UNC path, remote path

**Phone app**:
The Android app that shows remote windows of the PCs of the user on the full screen. It is a Device of the kind phone.
_Avoid_: mobile client, companion app

**Phone layout**:
The form of the UI on a phone, and in a window that is narrower than 600 px: one screen at a time, or the Session list and one screen side by side, with the phone bar, the navigation at the lower edge, and sheets.
_Avoid_: mobile view, compact mode, responsive layout

**Phone bar**:
The bar on top of a screen in the phone layout. It holds Back or the logo, the title, at most two buttons of the screen, the Tabs button, and ⋯.
_Avoid_: header, app bar, toolbar

**Sheet**:
The panel that comes from the lower edge in the phone layout. It takes the place of a menu, a list, a popup, and a small dialog.
_Avoid_: drawer, modal, popover

**Session panel**:
The Session rail as a screen of the phone layout.
_Avoid_: details page, info screen

**File job**:
One thing that a PC asks a phone to do with its files, such as list a folder or send a file. The phone fetches it from the PC, decides if the path is allowed, and answers one time.
_Avoid_: command, task, remote file call

**Transfer**:
One copy of files and folders between a phone and a PC, in one direction. It is made of file jobs and has one row on the Files page of the phone.
_Avoid_: download, upload, sync
