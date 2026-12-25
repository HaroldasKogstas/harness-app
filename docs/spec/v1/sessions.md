# Sessions and their data

This file covers the data side of Sessions. It tells what Claude Code stores and what the Harness reads and writes there, which Sessions the Session list holds, the Project rule, Origin, Device, and Session names, live state and the Session states, the rules for a Session that is open elsewhere, Marks as data, Forks and rewinds, the Fork tree page, export and import, and the Delete with the Storage page. The display of rows, Flairs, Tabs, locks, and banners is in [window.md](window.md). The chat view, the Prompt box, and the panes are in [session-view.md](session-view.md).

## Session store

Claude Code keeps every Session in its own files: Sessions from the Claude app, a CLI, Rider, and the Harness. The Harness reads these files in place. The side store holds no copy of a transcript. The docs call the transcript format internal, so it can change in any release. So each reader skips what it does not know.

### What Claude Code keeps

| Path | What it holds | What the Harness does |
|---|---|---|
| `~/.claude/projects/<project>/<sessionId>.jsonl` | The transcript of one Session, one JSON object per line. `<project>` is the start folder path with each character that is not a letter or a digit changed to `-`. | Reads it ([Transcript reader](#transcript-reader)). Writes transcripts only through Fork, rename, and import. A Delete moves it to the Recycle Bin. |
| `~/.claude/projects/<project>/<sessionId>/` (the Session folder) | `subagents/agent-<agentId>.jsonl` with its `.meta.json`, `tool-results/` (large tool output and MCP images), `mcp-tasks/`, and `custom-title.json` in app Sessions. | Reads the Subagent files and the tool output files. Adds files only at an import and before the Delete of a Fork source. A Delete moves the folder. |
| `~/.claude/projects/<project>/memory/` | Auto memory of the Project. It is not part of any Session. | Never touches it. |
| `~/.claude/file-history/<sessionId>/` | The file copies that a code rewind restores (the checkpoints). | Reads nothing. The Engine uses them for `rewindFiles()`. A Delete moves the folder. |
| `~/.claude/session-env/`, `tasks/`, `debug/`, `uploads/` | Other data of each Session, in a folder or file named by the Session ID. | A Delete moves the parts of the Session. |
| `%TEMP%\claude\<project>\<sessionId>\` | Pasted images (`images\`), the scratchpad, and the output files of background tasks. | A Delete moves the folder. |
| `~/.claude/sessions/<pid>.json` (the session registry) | One file for each running Claude Code process: its Session ID, its state, and its wait. | Reads it ([Live state](#live-state)). Never writes it. Never reads the `<pid>.<hash>.key` file next to it. |
| `~/.claude/jobs/` | The background jobs of Claude Code. | Does not parse it, because the docs say not to. `claude agents --json` reads it. |
| `~/.claude/history.jsonl` | The Prompts that you typed in the CLI. | Reads it for the Prompt history ([Prompt box](session-view.md#prompt-box)). Never writes it. |
| `~/.claude/settings.json` | The Engine settings. | Reads the New Session defaults. Never writes it in v1 ([Settings stores](settings-and-keys.md#settings-stores)). |
| `~/.claude.json` | The global config of Claude Code. | Reads only the trust record of folders ([Folder trust](architecture.md#folder-trust)). Never writes it. |
| `%LOCALAPPDATA%\Claude-Data\claude_<id>\claude-code-sessions\<accountUuid>\<orgUuid>\local_<uuid>.json` | The Claude app's record of each app Session (the app record). | Reads a few fields ([Claude app data](#claude-app-data)). Never writes it. |
| `%LOCALAPPDATA%\Claude-Data\claude_<id>\plan-usage-history.json` | 30 days of Limit samples from the Claude app. | Reads it one time, at the first start ([Usage record](search-and-stats.md#usage-record)). |
| `%LOCALAPPDATA%\Claude-Data\claude_<id>\Local Storage\leveldb\` | The app's pins, unread list, and sections. | Never reads it. |

- **Retention:** `cleanupPeriodDays` is 36500 on this PC, so Claude Code keeps every transcript. It is an Engine setting: the Harness relies on it and never writes it. With the default of 30 days, Claude Code deletes CLI transcripts after 30 days and keeps app transcripts at any age. The Harness makes no backup copies of transcripts. The usage record keeps its rows when a transcript goes ([Usage record](search-and-stats.md#usage-record)).
- **Size:** on 2026-10-30, 499 Sessions take 3,979 MiB, and the store grows about 1 GiB a week. The largest transcript is more than 200 MiB, and the largest Session with its Subagents is 505 MiB. So a live read reads only new bytes, and heavy jobs run in worker threads ([Engine server](architecture.md#engine-server)).
- **One config:** the Claude folder (`~/.claude` by default) comes from the one config of the Harness ([Settings](settings-and-keys.md#settings)). So tests and a test instance use copies and never touch the real Sessions.

### What the Harness writes

These are the only writes of the Harness into the files of Claude Code:

| Write | How | Rules |
|---|---|---|
| Fork | `forkSession()` of the Agent SDK writes one new transcript. | [Forks and rewinds](#forks-and-rewinds) |
| Rename | `renameSession()` of the Agent SDK appends one `custom-title` line. | [Session names](#session-names) |
| Import | A core action adds a new transcript and its Session folder. | [Export and import](#export-and-import) |
| Fork files before a Delete | A core action copies the Subagent files and the tool output files of a Fork's copied part into the Session folder of the Fork. | [Delete and the Storage page](#delete-and-the-storage-page) |
| Delete | A core action moves the Session files to the Recycle Bin, through the Recycle Bin helper. | [Delete and the Storage page](#delete-and-the-storage-page) |

- The import and the Fork copy only add files. No action of the Harness changes an existing transcript.
- The Harness does not call `tagSession()` or `deleteSession()` of the SDK. `deleteSession()` deletes for good.
- The Engines, the Terminal fallback, and dialog runs are Claude Code itself. They write their own transcripts, registry files, and checkpoints, as any Claude Code process does.
- `claude agents --json` runs the normal start-up of Claude Code. That start-up can rewrite `~/.claude.json` and delete the registry files of dead processes.

### Claude app data

- **Place:** the Harness looks for the `claude-code-sessions` folder in this order: `%LOCALAPPDATA%\Claude-Data\*\`, then `%LOCALAPPDATA%\Packages\Claude_*\LocalCache\Roaming\Claude\`, then `%APPDATA%\Claude\`. A `.user-data-left.*` file means that the data moved to the next place. On this PC, the records moved on 2026-10-20 to `%LOCALAPPDATA%\Claude-Data\claude_pzs8sxrjxfjjc\`.
- **Records:** the Harness reads every `<accountUuid>\<orgUuid>` folder. A record links to its transcript through `cliSessionId`. Every key is optional: a record has 20 to 45 of 78 known keys.
- **Fields that the Harness reads:** `cliSessionId` (the key), `lastFocusedAt` ([Session states](#session-states)), `lastTurnEdgeAt` as an optional signal ([Live state](#live-state)), and the links `forkedFromSessionId`, `rewindEdges`, `priorCliSessionIds`, and `spawnedFrom` ([Forks and rewinds](#forks-and-rewinds)). Each field turns off alone if its format changes.
- **Not read:** the app's names (names come only from the transcripts), the archive flag `isArchived` (the Harness cannot clear it when you unarchive), the tombstones (`deleted_<uuid>`), and the app's pin and unread lists (they are in the locked LevelDB of the app, and both lists are empty today).
- **Tolerant readers:** each undocumented format (the registry, the app records, `plan-usage-history.json`, `history.jsonl`) has one reader. It skips unknown fields and shows a notice when the format changes. If an app file is missing or changes, only that signal turns off.
- **Format change of a record field:** a value of another type, or a time that is not in epoch milliseconds, turns that field off in all records, with one format notice. `null` is the same as no key.
- **Watch:** the engine server watches the `claude-code-sessions` folder, and reads a changed record again alone. A stat pass every 60 s finds missed changes, and a store that moved or came later. On 2026-11-01, the first read of 416 records (15.4 MiB) took 281 ms, one file at a time, so the event loop never waited more than 2 ms.

Sources: [#4](https://github.com/HaroldasKogstas/Harness/issues/4), [#16](https://github.com/HaroldasKogstas/Harness/issues/16), [#17](https://github.com/HaroldasKogstas/Harness/issues/17), [#18](https://github.com/HaroldasKogstas/Harness/issues/18), [#21](https://github.com/HaroldasKogstas/Harness/issues/21), [#22](https://github.com/HaroldasKogstas/Harness/issues/22), [#30](https://github.com/HaroldasKogstas/Harness/issues/30), [ADR 0001](../../adr/0001-agent-sdk-engine.md), [ADR 0003](../../adr/0003-harness-stack.md), [ADR 0006](../../adr/0006-core-extensions-and-builds.md), [ADR 0009](../../adr/0009-session-bundles.md), [ADR 0010](../../adr/0010-deletes-by-hand-to-the-recycle-bin.md), [session-store.md](https://github.com/HaroldasKogstas/Harness/blob/research/session-store/docs/research/session-store.md), [live-state.md](https://github.com/HaroldasKogstas/Harness/blob/research/live-state/docs/research/live-state.md).

## Transcript reader

- **One code module:** the Harness reads the JSONL itself, in one code module of the core. The SDK readers (`getSessionMessages()` and the others) give only the main message chain, and they cannot read only the new bytes of a growing file. The Session list, the chat view, live state, search, the usage record, the Diff pane, the Inbox, and the Fork tree all read through this code module.
- **Tolerant:** it skips unknown line types and unknown fields, and it treats every field as optional.
- **Watcher:** one recursive file watcher on the projects folder feeds the reader. New lines reach the search index and the usage record in about 1 s ([Search index](search-and-stats.md#search-index), [Usage record](search-and-stats.md#usage-record)). A stat pass finds the events that the watcher missed. The watcher costs about 0.12% of one CPU core. On 2026-11-01, the build used 0.115% of one core while Sessions wrote 1 MiB in 5 minutes, and 0.087% with no writes. With no writes, all of the cost is the stat pass.
- **Tail:** the reader reads only the new bytes of a file, and only whole lines. A line with no newline yet waits for the next read.
- **Session models:** the chat view, the context, the Diff pane, the rewind targets, and the Extensions get the model of a Session from one shared cache in the engine server. All callers of one Session share one model. When the Subagent files of a Session hold more than 32 MiB, the first read gives its main transcript first, so the chat view shows its rows at once. The Subagent lines and the counts of their work follow when the Subagent files are read. A find and a jump wait for the whole Session. Each read checks the size and the time of each file of the Session: the transcript, the older transcripts of an app rewind, the Subagent files, and their `.meta.json` files. When no file changed, the read gives the same model again. Reads of one Session at the same time share one read. When a file only grew, the cache reads only its new bytes and makes the model again from the kept lines. When a file got shorter or its first bytes changed, the cache reads it again in full. A model that a caller got never changes. The cache reads a file in chunks of 4 MiB of whole lines, gives the event loop a turn after each chunk, and reads at most 2 files at the same time. It keeps at most 256 MiB of transcript bytes, because a model in memory can take several times the size of its files, and it always keeps the Session that was read last. A Session that nobody read for 2 minutes leaves the cache. On 2026-11-11, a first read of a 62 MiB transcript took 126 ms with the longest hold of the event loop at 6 ms, and a read after an append took 18 ms.
- **Catch-up:** at each start, the reader reads the new lines of each transcript that changed while the Harness was off. When a transcript gets shorter, the reader reads it again in full.
- **First start:** the first start on a projects folder reads no old lines. The reader sets the read point of each file at the end of its last whole line. The Session list, the search index, and the usage record read the store one time for their own first fill.
- **Read points:** the side store keeps the size and the read point of each transcript and Subagent file, and the names of its tool calls that have no result yet. So a tool result that comes after a restart still gets the name of its tool. The side store keeps no text of a transcript. It writes the read points at most once a second, so after a crash the reader can give a line again. Each subscriber keeps a line one time, by its `uuid` or its `message.id`.
- **Line events:** each read of new whole lines is one event: the lines with their kinds, the new names, `last-prompt` leaf, `relocated` folder, and Queue operations, and the byte range of the read. A range that starts at 0 means that the reader reads the file again from the start. A file of the Session folder with no lines, such as a tool output file, gives a "changed" event. Each file gives an "added" event when it comes and a "gone" event when it goes. The contract gives these events to Extensions.
- **Stat pass:** it runs every 60 s, and at once when Windows reports that it dropped events. A folder that the stat pass cannot list keeps its files. It lists the folders and stats each file one time with async calls, at most 64 files at the same time, so it never holds the event loop for long. A read that Windows refuses for a moment (`EBUSY`, `EPERM`, `EACCES`) keeps the old size, so the next stat pass reads the new lines again, also when the file does not grow.
- **Session ID:** the file name. The `sessionId` of a line can differ, because the copied lines of an app Fork keep the ID of the source.
- **Tree:** lines link into a tree by `uuid` and `parentUuid`. A compaction starts a new root: its `compact_boundary` line has `parentUuid: null` and a `logicalParentUuid` that names the line before it. The reader follows `logicalParentUuid` across the compaction. When no line of the file has the parent `uuid` of a message line that is not a sidechain, that line links to the last message line before it in file order that is not a sidechain. Else all lines before it would leave the main line: 5 of 109 compactions had a missing logical parent on 2026-11-09, and on 2026-11-11 one CLI 2.1.289 reply had a parent that no file held, so 1,632 of its 3,548 lines were a side path. The Session list counts the Length in the same way.
- **Repeated `uuid`:** a `uuid` can repeat in one file, when another program writes the same lines again. The first line with that `uuid` is the node, because it keeps more fields, such as `toolUseResult`.
- **Main line and side paths:** the main line runs from the latest message back to the root. The latest message is the newest line under the `leafUuid` of the last `last-prompt` line that has a `leafUuid`. Else it is the last message line that is not a sidechain. The newest line counts, because a turn can write lines after its `last-prompt` line: 196 of 525 transcripts had such lines on 2026-10-31. When the leaf is a block of a reply, a tool result of that reply, or a meta or attachment line that hangs from them, the latest message is the newest line under any of these lines, because parallel tool results come back in any order: in 3 of 505 transcripts on 2026-11-01, the leaf was the result that came first. A Harness rewind point in the side store comes first, until the next Prompt writes it ([Forks and rewinds](#forks-and-rewinds)). The lines of parallel tool calls also join the main line, in file order. Claude Code writes each block of a reply as its own line, and a tool result can hang from the line of its call. So the main line also holds the other blocks of a reply on it, the results of its tool calls, and the meta and attachment lines that hang from them. A block with a tool call that has no result stays on the main line, because that call can wait. It becomes a side path only when the turn went on without it: a later line that is not a block or a tool result of that reply hangs from the reply. A cut-off turn that continued by itself does this. All other message lines are side paths. A side path runs from its newest line back to the line where it leaves, and it holds the lines of its parallel tool calls, as the main line does. A manual compaction of the Claude app hangs the next line from the line before the compaction. So a `compact_boundary` line with only its compact summary under it stays on the path of its parent, in file order: on 2026-11-11, 16 of 112 compactions were side paths of 2 lines before this rule. The older transcripts of an app rewind join their Session as side paths, also in the search index: each older transcript is one side path. On 2026-11-09, one chat of an app rewind showed 115 side paths before this rule. The search call uses the main line to show side path hits.
- **Subagents:** each Subagent has its own file, `<sessionId>/subagents/agent-<agentId>.jsonl`. The `toolUseResult.agentId` of the Agent tool call in the parent equals the file ID, and the `.meta.json` file holds the `toolUseId` of that call. A nested Subagent names the Subagent that started it in `parentAgentId`.
- **Your Prompts:** a Prompt of yours is a `user` line with `origin.kind: "human"`. CLI lines also have `promptSource: "typed"` or `"queued"`. `sdk-ts` transcripts have no `origin.kind: "human"`, but the engine server knows each Prompt that it sends. A Prompt that Claude reads in the middle of a turn is an `attachment` line of type `queued_command` with `commandMode: "prompt"`. It is a Prompt of yours when its `origin.kind` is `"human"`, or when its `source_uuid` is a Prompt that the engine server sent. It does not start a turn. It counts where a Prompt of yours counts: the chat view, the search kind of your Prompts, and the words of "You". A `queued_command` line with `isMeta`, such as a Subagent hand-back with `origin.kind: "peer"`, is not a Prompt. These lines are not Prompts: `isMeta` lines, tool results, task notifications (`origin.kind: "task-notification"`), messages from other Sessions (`<cross-session-message`), Subagent hand-backs (`origin.kind: "peer"`), and lines that start with `<command-name>`.
- **Turn ends, errors, and waits:** [Live state](#live-state) gives the lines.
- **Usage:** the usage record counts each reply once per `message.id`, keeps the line with the highest counts, and adds the Subagent files ([Usage record](search-and-stats.md#usage-record)).

Sources: [ADR 0001](../../adr/0001-agent-sdk-engine.md), [#9](https://github.com/HaroldasKogstas/Harness/issues/9), [#19](https://github.com/HaroldasKogstas/Harness/issues/19), [#21](https://github.com/HaroldasKogstas/Harness/issues/21) (facts comment), [session-store.md](https://github.com/HaroldasKogstas/Harness/blob/research/session-store/docs/research/session-store.md), [session-export.md](https://github.com/HaroldasKogstas/Harness/blob/research/session-export/docs/research/session-export.md).

## Session list and Projects

### Which Sessions the list holds

- **One list:** the core keeps one Session list: one Session for each main transcript in the projects folder, from every Origin. The Sidebar, search, the Fork tree, the Storage page, and the stats use this list.
- **Hidden:**
  - Dialog runs. The side store records the Session ID of each dialog run, and the Sidebar and search hide it ([Terminal pane](session-view.md#terminal-pane)). If you send a Prompt in a dialog run, the run becomes a normal Session.
  - The older transcripts of an app rewind (`priorCliSessionIds`). They fold into their Session as side paths ([Forks and rewinds](#forks-and-rewinds)). At start, the list shows no Session until the app records are read, for at most 3 s, so an older transcript never shows as a Session for a moment.
  - Subagent transcripts. A Subagent is not a Session.
- **Shown as normal Sessions:** CLI runs with commands only and no Prompt. They also write transcripts (6 on this PC, from `/model`, `/effort`, `/clear`, and `/limit-reset`). The background Sessions of the CLI (`claude --bg`) are in the list too.
- **No transcript:** the `/usage` run of the Limit readings writes none (`persistSession: false`, [Limits](search-and-stats.md#limits)).
- **Archived Sessions** stay in the list. They only leave the Sidebar ([Marks](#marks)).
- **Gone and back:** when a transcript disappears, its Session leaves the list 2 seconds later. Until then, the list keeps the Session as it was. A Delete in the Harness (one Session or many, also from the Storage page) tells the list which transcripts it moves to the Recycle Bin, so its Sessions leave the list at once. When the transcript comes back, for example after a restore from the Recycle Bin, the file watcher adds it again.
- **Moved transcript:** a transcript with the same Session ID that comes in another project folder within those 2 seconds, or while the old transcript is still there, is a move, not a new Session. The list changes the Session and never removes it. So the Tab of the Session stays open, at its place and active, the open chat view reads the moved file, and the Engine of the Session keeps running. The side store keeps its rows by the Session ID, so Pinned, the Marks, Keep warm, Keep going, and the Queue stay. The Engine moves the file first and then adds a `relocated` line with the new folder, so the line can come after the moved file. When a new line or a moved file gives a Session a newer `relocated` folder, the folder that the side store records for the Session and the folder of its launch options become that folder. So a resume starts the Engine in the folder whose project folder holds the transcript. The first read of the list at a start changes no folder. `EnterWorktree` and `ExitWorktree` of the Engine and `/cd` move a transcript in this way.
- **First message line:** a transcript joins the list at its first message line. A new transcript can start with other lines, such as `queue-operation` lines, and the first `entrypoint` comes only on a message line.
- **Cost:** the side store keeps the facts of each Session, so a start after the first reads only the transcripts that changed. On 2026-11-01, the first fill of 548 Sessions took 6.0 s in a worker thread, and a later start took 77 ms. Live updates cost about 0.05% of one CPU core. A full read of the largest transcript (209 MiB) took 283 ms.

### What the list knows of each Session

| Data | Source |
|---|---|
| Session ID | The file name of the transcript. |
| Session name | [Session names](#session-names). |
| Project | The Project rule below. |
| Session folder | The folder where the Session runs: the folder of its last `relocated` line, else its start folder. A Fork into a new worktree and an imported Session use the folder that the side store records. The Engine, the Terminals, and the `!` commands of the Session start in this folder, and "Copy resume command" uses it. |
| Worktree | The Session folder, when it is a linked worktree of a git repo. |
| Origin, Device | [Origin and Device](#origin-and-device). |
| Created | The time of the first line. |
| Last activity | The time of the last message line. |
| Last viewed | The seen state in the side store ([Session states](#session-states)). |
| Length | The number of your Prompts and Claude's replies on the main line. |
| Session state | [Session states](#session-states). |
| Marks | [Marks](#marks). |
| Link | The Fork source or the parent ([Forks and rewinds](#forks-and-rewinds)). |
| Starter | The Session whose agent started this Session ([Sessions that an agent started](#sessions-that-an-agent-started)). |
| Imported | The import record in the side store ([Export and import](#export-and-import)). |

### The Project rule

- **One Project per Session:** the folder where the Session started. That is the `cwd` of its first message line. After `/cd`, a `relocated` line (`relocatedCwd`) moves the Session to the new folder, as in Claude Code. Other changes of `cwd` inside a transcript do not move it.
- **Worktrees:** all worktrees of one git repo are one Project, under the main repo. On this PC, 62 Sessions started in a worktree, so 55 start folders make 33 Projects. No Session started in a subfolder of a repo. When a worktree folder goes, its Sessions stay under the main repo, because the side store keeps the Project that the Harness found for the folder, also through a new first fill of the list. For a gone folder with no kept Project, the Project comes from the nearest folder above it that holds `.git`, else it is the gone folder.
- **Not the folder name:** the project folder name under `~/.claude/projects` loses characters. So the Project comes from `cwd`, never from that name.
- **Import:** an imported Session starts in the folder that you picked at the import, not in the `cwd` of its lines ([Export and import](#export-and-import)).
- **Move:** a Session that you move to another Project gets a `relocated` line with the folder of that Project, as after `/cd` ([Move to Project](#move-to-project)).
- **Enter a worktree:** the `EnterWorktree` tool of the Engine writes a `relocated` line with the worktree folder and moves the transcript to the project folder of the worktree. So the Session moves to the worktree, and its Tab shows the worktree label ([Moved transcript](#which-sessions-the-list-holds)). The `worktree-state` lines that the Engine writes after it are not message lines, so the reader skips them.
- **Project name:** the folder name. The hover shows the path ([Sidebar](window.md#sidebar)).
- **Gone folder:** a Project whose folder is gone still shows. The Storage page has a "folder gone" filter for it. The Session list checks each folder at each start.
- **Stats:** the Stats page adds up Usage and Cost per Project with this rule ([Stats page](search-and-stats.md#stats-page)). After `/cd`, the whole Session counts under its new Project.
- **Store:** the side store keeps the Marks of each Project, the drag order of the Projects, the Project groups with their order and the group of each Project, and the "Show more" state of each Project. It also keeps the folder trust answer and the Project settings (the Start command and the New Session defaults) of each Project, so all worktrees of a repo share them ([Engine](architecture.md#engine), [Start command](window.md#start-command)).

Sources: [#16](https://github.com/HaroldasKogstas/Harness/issues/16) and its comment from [#27](https://github.com/HaroldasKogstas/Harness/issues/27), [#22](https://github.com/HaroldasKogstas/Harness/issues/22), [#27](https://github.com/HaroldasKogstas/Harness/issues/27), [#18](https://github.com/HaroldasKogstas/Harness/issues/18), [ADR 0004](../../adr/0004-forks-and-rewinds.md), [GLOSSARY.md](../../../GLOSSARY.md), [live-state.md](https://github.com/HaroldasKogstas/Harness/blob/research/live-state/docs/research/live-state.md).

## Sessions that an agent started

An agent can start a Session, also on another PC. Such a Session has a Starter: the Session of that agent. The Harness marks it in each place, so that you do not confuse it with your own Sessions.

- **Which Sessions:** a Session that the tool `new_session` started ([Tools](agents-on-devices.md#tools)), and a child Session of the Claude app ([Forks and rewinds](#forks-and-rewinds)).
- **It stays:** a Session keeps its Starter when you go on with it. A Fork has its own Session ID, so a Fork that you make has no Starter.
- **The robot mark:** one small filled robot head in a quiet color, before the Session name. It is in the Sidebar row, the Tab and the ▾ Tab list, the chat header, the Inbox row, the search result, the Agents page, and the Fork tree. On the phone, it is in the Session list, the Tabs sheet, and the phone bar. The Subagents have another robot, with an outline.
- **The text:** the hover says "Started by the agent of “Fix the build” on travel-laptop". The PC shows only when the Starter is not on the PC of the Session. With no known name, the text says "Started by an agent".
- **The link:** the second line of the chat header has the same text ([Chat header](session-view.md#layout)), and Info has it as "Started by" ([Info](window.md#info)). A click opens the Session of that agent. In a remote Tab, it opens in the window around the frame.
- **Store:** the table `tool_sessions` of the side store has the Session ID, the ID of the Starter, its PC when that is another PC, and its name at the start. The name in the list of that PC comes first, because a name can change. A row of an older build has no PC and no name, so the UI looks for the ID in the lists of all PCs.
- **Other PCs:** the device link sends the Starter with the Session (`startedBy`). An older build ignores it.

Source: user feedback, 2026-12-24.

## Origin and Device

### Origin

The Origin is where the Session started. It has 4 values:

| Origin | Rule |
|---|---|
| App | The first `entrypoint` of the transcript is `claude-desktop`. |
| CLI | The first `entrypoint` is `cli`, and the process check found neither Rider nor the Harness. Any other `entrypoint` (such as `claude-vscode`) also gives CLI. |
| Rider | The process check found `rider64.exe`. |
| Harness | The side store marks the Session as one that the Harness started. Fallback: the first `entrypoint` is `sdk-ts`. A `claude` that a Terminal of the terminal pane starts is Harness too, because the Session host is among its parent processes. |

- **Everywhere:** the Origin Flair, the search filter, the Stats stack, and the Storage page filter use these 4 values.
- **First entrypoint:** the Claude app can continue a CLI Session, and the reverse. So only the first `entrypoint` counts.
- **Recorded once:** the side store records the Origin when the Harness first sees a Session. The Origin never changes after that.
- **Process check:** no transcript field names Rider. When the registry file of a CLI Session that the side store does not know yet shows up, the engine server walks the parent processes of its PID. `rider64.exe` among them means Rider. The Session host among them means Harness. The check needs the engine server to run while the CLI runs. So a CLI Session that ran before the Harness, or while the Harness was off, stays CLI.
- **Harness entrypoint:** Harness Engines keep the entrypoint `sdk-ts`, because `cli` fakes the client. So the CLI `/resume` picker hides Harness Sessions, but `claude --resume <id>` opens them ([Engine](architecture.md#engine)).
- **Import:** an imported Session takes its Origin from the manifest of the bundle. A bare `.jsonl` gets its Origin from the transcript, so a Rider Session shows as CLI.

### Device

- **Record:** the side store records the PC name when the Harness first sees a Session. Each usage record row also stores the PC that it came from ([Usage record](search-and-stats.md#usage-record)).
- **Import:** an imported Session takes the Device of its manifest: the PC where the Session started. A bare `.jsonl` has no Device.
- **Flair:** the Device Flair is off by default, because v1 runs on one PC ([Sidebar](window.md#sidebar)). The record prepares multi-device (Later).

Sources: [#16](https://github.com/HaroldasKogstas/Harness/issues/16), [#23](https://github.com/HaroldasKogstas/Harness/issues/23), [#27](https://github.com/HaroldasKogstas/Harness/issues/27), [#31](https://github.com/HaroldasKogstas/Harness/issues/31), [ADR 0001](../../adr/0001-agent-sdk-engine.md), [session-store.md](https://github.com/HaroldasKogstas/Harness/blob/research/session-store/docs/research/session-store.md).

## Session names

- **Order:** your name (a rename, or the name field of the New Session page), else Claude Code's AI title, else the made name, else the short form of the first Prompt. The Sidebar, the Tabs, the status line, the Inbox, and search show the same name. `claude --resume` shows the same name, except a made name: it is only in the side store.
- **Source:** names come from the transcript, except the made name: the latest `custom-title` line, else the latest `ai-title` line, else the made name, else the first Prompt. A title that Claude Code makes from an approved plan (the plan-based title) is one more title line, so the newest title wins by the same rule. The Claude app writes its names as `custom-title` lines too, so the Harness never reads the app's own name fields.
- **Short form:** a name from the first Prompt or the first command has no leading slash command token (`/name` or `/plugin:name`). Each run of white space becomes one space. A text longer than 60 characters is cut at the last word boundary before 61 characters, with "…" at the end. If fewer than 3 words follow the command, the name is the whole command line, because the words are then arguments of the command and not a Prompt. The hover of the Sidebar row and of the Tab label shows the longer text, up to 200 characters. The Harness makes the short form when it lists the Session, so a Session that the side store knows from an older build gets it too.
- **Search:** the search index holds every `custom-title` and `ai-title` value that a Session has had, and the made name ([Search index](search-and-stats.md#search-index)). The Sidebar filter and the name sorts use the name that the row shows, so they use the made name too.
- **No name and no Prompt:** a CLI run with commands only shows its first command, such as `/model`.
- **New Harness Sessions:** the Engine writes the AI title from the first Prompt, as the CLI does. It is one small Haiku call: about $0.0002 at API prices, and a tiny part of the Limits. Until the AI title comes, the Session shows the short form of its first Prompt.
- **A first Prompt that starts with a slash command:** Claude Code 2.1.322 makes no AI title from a message that starts with a slash command, such as a skill with its text. Its own title then comes only at the next Prompt. So the Harness asks the Engine for the AI title from the text after the command. A first Prompt that is only a command asks for no title, and the Engine makes its title at the next Prompt. The Engine can make no title from a short next Prompt, such as "go".
- **A first Prompt that is only a skill:** a skill or a custom slash command sends its text to the model. Its command line in the transcript has the text of the skill as the next line. When such a command comes before the first Prompt, the command is the first Prompt for the name, such as `/prepare-for-merge`. So a short later Prompt, such as "go", never names the Session. A local command, such as `/model`, sends nothing to the model and does not count.
- **No usable name:** the transcript has no `custom-title` and no `ai-title` line, and one of these is true: the Session starts with a skill or a custom slash command, or it has no Prompt and only commands, or the first Prompt has fewer than 4 words after its leading slash command.
- **Made name:** for a Session with no usable name, the Harness makes a name with one short Claude call of the engine server (`claude-ask.ts`), with no Session, no tools, and plan tokens. The name says what the Session works on, in 3 to 8 words, as the titles of the Claude app do. The input is small: the Project name, the git branch, the skill command with its arguments and the start of its text, up to 3 first Prompts (a later skill command counts as a Prompt), and the start of the first reply text, each cut at 300 characters. The Harness reads it from the first 2 MB of the transcript. The Session of a skill with no arguments and the Prompt "go" on the branch `feature/lighthouse-beam` gets a name such as "Prepare lighthouse-beam branch for merge".
- **When:** in the Harness, 5 seconds after a tool step of a Turn once the first reply text exists, and 5 seconds after a Turn ends (also with no reply text), so the AI title of the Engine can come first. A Session that you open (its chat view opens) gets its name then, also an old Session. A busy Session gets its name too, such as a Session with a long Turn or with background tasks: the call never touches the Session or its Engine, and it only reads the start of the transcript. The Harness never names all Sessions at once. One name call runs at a time, so the name calls add at most one Claude process.
- **Store:** the side store keeps one made name for each Session (`made_names`). A failed call counts as a try. The Harness tries again at the next Turn end or the next open, at least 10 minutes later, up to 3 tries. The call runs one at a time, in the background, and never blocks the Session list. A rename or a later title line wins over the made name by the order.
- **Setting:** "Name a Session that has no name" turns it on or off, and "Model for Session names" names the model: Haiku by default ([Settings page](settings-and-keys.md#settings-page)).
- **Name from the New Session page:** it goes in the `title` option of the Engine, so the Engine makes no AI title.
- **Rename:** the Session menu, F2, a double-click on the Tab, the pen in the Session Module of the status line, and `/rename <name>` rename the Session. Each one calls `renameSession()`, which appends a `custom-title` line. There is no separate Tab name.
- **Rename off:** rename is off while the Session is open elsewhere or runs in the Terminal fallback, because the other process can write its old name again ([Open elsewhere](#open-elsewhere)).
- **Forks and copies:** a Fork gets "<source name> (fork)", the SDK default, or the name of `/branch <name>`. The copy of an import gets "<name> (copy)".
- **After a Delete:** the usage record keeps all rows of the Session, also its name, so the Stats page can still name a deleted Session ([Usage record](search-and-stats.md#usage-record)).

Sources: [#16](https://github.com/HaroldasKogstas/Harness/issues/16), [#12](https://github.com/HaroldasKogstas/Harness/issues/12), [#19](https://github.com/HaroldasKogstas/Harness/issues/19), [#20](https://github.com/HaroldasKogstas/Harness/issues/20), [#32](https://github.com/HaroldasKogstas/Harness/issues/32), [#18](https://github.com/HaroldasKogstas/Harness/issues/18), [#23](https://github.com/HaroldasKogstas/Harness/issues/23), [#30](https://github.com/HaroldasKogstas/Harness/issues/30), [v1 cut](../../v1-cut.md), [ADR 0005](../../adr/0005-open-elsewhere-read-only.md).

## Live state

The Harness reads the live state of every Session with no hooks. It adds nothing to your `~/.claude/settings.json` ([ADR 0011](../../adr/0011-alerts-without-hooks.md)).

### Where live state comes from

| Case | Source of live state |
|---|---|
| A Harness Session with an Engine | The Engine's own messages: the Prompts that the engine server sends, the `canUseTool` requests, `session_state_changed`, `result`, and the task messages. The engine server sets `CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS=1` for its Engines, because only then do they send `session_state_changed`. |
| An app Session | The registry, the transcript tail, and the app record (`lastFocusedAt`, `lastTurnEdgeAt`). |
| A CLI or Rider Session, a CLI that you start in a shell of the terminal pane, and the Terminal fallback | The registry and the transcript tail. |
| A Session with no live process | The transcript only. |

### The session registry

- **Files:** each running Claude Code process keeps one file, `~/.claude/sessions/<pid>.json`: CLI, Rider, Claude app, and SDK processes. Claude Code makes the file at start, merges each change into it in place, and deletes it at exit. A crash leaves a stale file.
- **Fields:** `pid`, `sessionId`, `cwd`, `startedAt`, `procStart`, `version`, `kind`, `entrypoint`, `hostSessionId`, `name`, `status`, `waitingFor`, `updatedAt`, and `statusUpdatedAt`.
- **`status`:** `busy`, `idle`, `waiting`, or `shell`. `shell` means idle, with a background shell that still runs.
- **`waitingFor`:** `permission prompt`, `input needed`, `sandbox request`, `worker request`, `dialog open`, or `goal proposal`.
- **Watch:** the engine server watches the folder. A change arrives at once, for 0 tokens and almost 0 CPU. The reader tries a torn read again.
- **Live check:** a file counts only when its PID is alive and the start time of that process equals `procStart` (a Windows FILETIME, for example from `GetProcessTimes`). One registry file on this PC named a PID that another program had.
- **Key files:** the `<pid>.<hash>.key` file next to each registry file is the key of the cross-session inbox. The Harness never reads it.
- **Fallback:** `claude agents --json` is the documented reader of the same files. The engine server calls it when a registry file does not parse, and once a minute as a cross-check. It runs the Engine's `claude.exe` in the clean environment ([Engine](architecture.md#engine)). Each call costs 110 to 190 ms of CPU. Its rows have no `entrypoint`. When the cross-check and the reader disagree, the Harness uses the values of `claude agents --json` and shows the format notice. Those values are as old as the cross-check, so a registry file that parses and changed after the cross-check comes first, and a process whose file went after the cross-check stops to count. A later cross-check that agrees ends the fallback.

### The transcript tail

- **Turn start:** the main turn starts at a Prompt or at another turn start: a background task report, a message from another Session, a timer or `/loop` tick, or a Monitor event. A slash command and a background task report start a turn only when Claude replies to them, as to a skill: a reply, an API error, or an Esc marker comes before the next turn start. Claude does not reply to each task report, so a report with no reply is in no turn, and it never makes a Cut-off. A report that comes while a turn runs joins that turn. A turn start that comes while a turn runs joins that turn, but a Prompt never does. A Prompt that Claude reads in the middle of a turn is not a `user` line: the CLI, the Claude app, and `sdk-ts` write it as an `attachment` line of type `queued_command`, and that line joins the turn. A Prompt `user` line always starts a new turn: a CLI line with `promptSource: "queued"` is a Prompt that waited until the turn ended. So a Prompt after a turn start with no turn end closes that turn with no end, and it starts a new turn. On 2026-11-09, no Prompt line of 624 transcripts came while a tool call waited for its result, and 74 Prompts came as `queued_command` lines. A turn of the Claude app often ends on a tool call with no closing text, for example `mcp__ccd_turn__wrap_up`.
- **Turn end:** the reply line with `stop_reason: "end_turn"` or `"stop_sequence"`. A turn that the next Prompt cuts also ends, at its last line, when its last reply or tool result line is a tool result and every tool call of the turn has its result. It shows its Turn footer, and it counts as an ended turn for Fork. Most turns of the Claude app end this way, on a tool call such as `mcp__ccd_turn__wrap_up` with no closing text. Claude waits for you after both: in the real transcripts, a `stop_sequence` reply has no tool call, and a Prompt comes after it. Only CLI transcripts also have a `system` line with subtype `turn_duration`. The `system` lines with subtype `stop_hook_summary` come only from Stop hooks, so the Harness never uses them.
- **API error:** an assistant line with `isApiErrorMessage: true`, `error`, `apiErrorStatus`, and `message.model: "<synthetic>"` ended the turn. A `system` line with subtype `api_error` is only a retry notice.
- **Limit hit:** the same error line carries `quotaLimits`, with `status: "rejected"`, `rateLimitType`, and `resetsAt`.
- **Stop with Esc:** a user line with only the text "[Request interrupted by user]" or "[Request interrupted by user for tool use]".
- **Wait detail:** the registry names only the kind of a wait. For other Sessions, the hover and the Inbox row show only that kind: a live check on 2026-11-01 could not make a CLI run reach a permission wait, so the tool of the wait is not checked. The last tool call in the transcript still picks a question or a plan (the table of [Needs you, by kind](#needs-you-by-kind)). That is the last call with no result in the reply of the last tool call on the main line. When all calls of that reply have results, it is the last call of that reply. Reason: Claude Code can run the tool calls of a reply at the same time, so an earlier call can wait while a later call has its result.

### The app record

- **`lastFocusedAt`:** the time when you last opened the Session in the Claude app. The app writes it about 1 s after the focus.
- **`lastTurnEdgeAt`:** the app sets it at each start and end of a turn, and at an error.
- **No live field:** the record has no "running" or "waiting" field. The registry stays the source of those.

Sources: [#5](https://github.com/HaroldasKogstas/Harness/issues/5), [#14](https://github.com/HaroldasKogstas/Harness/issues/14), [#16](https://github.com/HaroldasKogstas/Harness/issues/16), [#21](https://github.com/HaroldasKogstas/Harness/issues/21) (facts comment), [#27](https://github.com/HaroldasKogstas/Harness/issues/27), [ADR 0003](../../adr/0003-harness-stack.md), [ADR 0011](../../adr/0011-alerts-without-hooks.md), [live-state.md](https://github.com/HaroldasKogstas/Harness/blob/research/live-state/docs/research/live-state.md).

## Session states

### The four states

Each Session has one Session state. The Sidebar, the Tabs, the Inbox, and the tray use it ([Sidebar](window.md#sidebar), [Startup and tray](architecture.md#startup-and-tray)). A higher row wins:

| Session state | When |
|---|---|
| Needs you | Claude waits for you: a permission prompt, a question, or a plan to approve. Or an error or a cut-off stopped the Turn. The hover tells which. |
| Running | Claude works on a turn. |
| Unread | A turn ended after your last look. |
| Idle | None of the above. The row has no dot. |

### Needs you, by kind

| Kind | Harness Session | Other Sessions |
|---|---|---|
| Permission prompt | A `canUseTool` request waits. | The registry shows `waiting` with `permission prompt`, `sandbox request`, or `worker request`. The detail is only the kind of the wait ([The transcript tail](#the-transcript-tail)). |
| Question | `AskUserQuestion` (it always reaches `canUseTool`) or an MCP form (elicitation) waits. | The registry shows `waiting` with `dialog open`, or a `permission prompt` or `input needed` wait whose last tool call is `AskUserQuestion`. |
| Plan | A plan (`ExitPlanMode`) or a goal proposal (`/goal`) waits. | The registry shows `waiting` with `goal proposal`, or a `permission prompt` or `input needed` wait whose last tool call is `ExitPlanMode`. |
| Error | The `result` of the turn is an error, the login guard stopped the Session, or the Engine ended during a turn. | An API error line ended the turn. An error shows only for 7 days, by the rule of a Cut-off: when the last line of the transcript is older than 7 days and no process has the Session open, the Session is Idle. |
| Cut-off | A cut-off turn did not continue by itself, so it shows the Continue banner ([Cut-off turns](architecture.md#cut-off-turns)). | The process ended during a turn: the registry file went away or its PID died, with no turn end and no Esc marker after the last turn start. The Harness reads the rest of the transcript before it decides. At start, it reads the tail of each transcript, so an open last turn with no live process is a Cut-off too. The catch-up lines of the start never take the place of that tail read: 493 of 634 transcripts end in lines that are not messages, such as `last-prompt`, `custom-title`, or `mode`, so the lines that came while the Harness was off often hold no message. A line event for a Session with no tail that does not start at the top of the file also reads the tail first. A Cut-off shows only for 7 days: when the last line of the transcript is older than 7 days and no process has the Session open, the Session is Idle (the user's decision, [#202](https://github.com/HaroldasKogstas/Harness/issues/202)). |

- **No tool call:** when the transcript shows no tool call for a wait, a `permission prompt` wait is a permission prompt, and an `input needed` wait is a question ([Inbox events](inbox.md#inbox-events)).
- **Wait ends:** a wait ends when you answer in the Harness, the Claude app, or a CLI, or when the turn stops.
- **Error ends:** an error or a cut-off clears at the next Prompt in the Session. In the transcript tail, it also clears when a new turn starts in another way, such as a message from another Session or the continue after a limit reset.
- **Limits:** a Harness Session that a Limit stopped continues by itself at the reset. So that stop is not an error ([Inbox events](inbox.md#inbox-events)).

### Finished turns

- **Rule:** a turn is finished when the main turn ends, also when background tasks still run. While they run, the Session shows as running: it has the Running dot with a tasks icon next to it ([Sidebar](window.md#sidebar)), and the tray icon, the taskbar icon, and the logo count it ([Tray icon](architecture.md#tray-icon)). Reason: the registry stays `busy` until all background work ends, and with a monitor that can take hours.
- **Harness Session:** the `result` message ends the main turn. `session_state_changed` with `idle` and `result` can come in either order, and by default an SDK Session reports `running` while background work runs. So the state never waits for `idle`.
- **Other Sessions:** the `end_turn` or `stop_sequence` reply in the transcript tail ends the main turn, also while background Subagents run: on 2026-11-01, in all 43 background Agent calls of the real transcripts, an `end_turn` reply ended the main turn before the report of the Subagent came. The registry going `idle` or `shell`, and a new `lastTurnEdgeAt` in an app record, also end it. Before they end it, the Harness reads the rest of the transcript, because the watcher can give the last lines after the registry or the app record changes. So a turn that an API error line ended is an error, with no Finished event too: on 2026-11-13, an app Session had an Error event and a Finished event 15 ms apart for one auth failure. At start, a `lastTurnEdgeAt` that is later than the last line of the tail ends the open turn too, with its time as the turn end.

### Busy

Busy is not a Session state. A Session is Busy while Claude works on a turn or while a background task runs. A pending permission prompt or question alone does not make a Session Busy. A Quit, a Full restart, and the Delete use it. A Session with no Harness Engine is Busy while its registry shows `busy` or `shell`.

A Session **shows as running** while it is Running, or while it is Idle and Busy: its main turn ended, and its background tasks run. A Session that needs you shows only as needing you, also when its background tasks run, so it counts only once. The Running dot, the tray icon, the taskbar icon, and the logo use this one rule. Reason: a Session with 7 background agents showed no work on the taskbar and the logo, because they counted only Running Sessions (user feedback, 2026-11-16).

### The seen rule

- **Seen:** a Session is seen while it shows in the active Tab of a focused Harness window, and you are not away. The Tab must show the Session itself, not another page in its place. With more than one Tab group, the active Tab of each group counts, also of a group that does not have the focus ([Tab groups](window.md#tab-groups)). With more than one window, each window that has the focus applies the rule to its own groups ([Windows](window.md#windows)). On a phone, you see a Session only while the app is on the screen and the Session is in front: not while the Session list shows in its place, and not while the app is in the background.
- **Away:** you are away when Windows is locked, or when the mouse and keys have not moved for 5 minutes. The away time is fixed in v1. The core keeps the away state, and [Alerts](inbox.md#alerts) tells how the Harness finds it.
- **Away at the turn end:** a turn that ends while you are away leaves the Session Unread, also when its Tab shows in the focused window. The Session becomes seen when you come back and it shows.
- **Other ways to clear Unread:**
  - You open the Session in the Claude app after the turn ended: `lastFocusedAt` is later than the turn end.
  - You send a new Prompt from anywhere, also from a CLI.
- **First start:** the Harness records each Session that it finds at its first start as seen at that time. So no Session starts Unread. A Session that comes later, such as an import or a copy from another PC, is not Unread while its last turn ended before the first start.
- **Restarts:** Unread stays through each restart: an engine server restart, a Full restart, and a Quit and a new start. A window that connects while the engine server starts gets the state of each Session when the Session states are ready. An Engine that the Harness attaches again keeps the turn end of its transcript until its next turn ends.
- **One state:** the Inbox uses the same rule for its read state and its Alerts, so the Inbox and the Unread state are one state ([Inbox page](inbox.md#inbox-page)). The seen rule stays in the core, because the core owns the Session state.

### Menu actions

These items are in the Session menu ([Session menu](window.md#session-menu)).

| Action | Effect |
|---|---|
| Mark as read | The Session becomes seen. On a Session that an error or a cut-off stopped, it also clears the Needs-you dot, as Mark as completed does. On a Session that waits for you, it clears only Unread, because the Engine still waits. |
| Mark as unread | The Session becomes Unread until you see it again. |
| Mark as completed | It clears a Needs-you dot until the Session needs you again, as in the Claude app. Its Inbox events become read, and an open wait stays open in the Inbox. An open Error event closes. |
| Stop the Turn | It stops the turn of a Harness Session that waits for you. The wait ends with no answer. |

- **A seen error clears:** an error or a cut-off needs you until you see it. When you leave a Session that an error or a cut-off stopped, after you saw it by the seen rule, it counts as completed: the dot, the Inbox count, the tray, and the taskbar no longer show it. Going away does not count as a look, so a Session that you leave by going away still needs you. A new error, or any other new state, brings it back. Reason: an old error kept a Session in Needs you for ever, also after you read it and did not want to continue it (user feedback, 2026-11-13).
- **Where:** "Mark as read" is in the Session menu, on the error notice in the chat next to "Try again" (the newest error notice after the last Prompt, while the Session needs you for it; "Try again" stays there also after you saw the error, so it is there when you come back to the phone or reload the window), and on the Inbox rows and the Inbox preview. Alt+Shift+R marks the selected Sidebar row, or the Session of the active Tab ([Key map](settings-and-keys.md#key-map)).

- **Store:** the side store keeps, for each Session, the time when you last saw it in the Harness, the read and unread marks, and the completed mark.
- **Terminal fallback:** a Session in the Terminal fallback gets its Session state from the registry, as a CLI Session does.

Sources: [#16](https://github.com/HaroldasKogstas/Harness/issues/16) and its comments from [#27](https://github.com/HaroldasKogstas/Harness/issues/27) and [#21](https://github.com/HaroldasKogstas/Harness/issues/21), [#21](https://github.com/HaroldasKogstas/Harness/issues/21), [#12](https://github.com/HaroldasKogstas/Harness/issues/12), [#32](https://github.com/HaroldasKogstas/Harness/issues/32), [ADR 0002](../../adr/0002-session-host.md), [ADR 0011](../../adr/0011-alerts-without-hooks.md), [GLOSSARY.md](../../../GLOSSARY.md), [live-state.md](https://github.com/HaroldasKogstas/Harness/blob/research/live-state/docs/research/live-state.md).

## Open elsewhere

Nothing locks a Claude Code transcript. When two processes have one Session open, both append to its transcript, and each one continues from its own copy of the conversation in memory. So the Harness never writes to a Session that is open elsewhere.

### Detection

- **Rule:** a Session is open elsewhere when a registry file names it, its process is alive with the same start time (`procStart`), and the Session host does not own that process.
- **Owned processes:** the Session host owns only the processes that it started itself: Engines and Terminal fallback CLIs. So a CLI that you start in a shell of the terminal pane counts as open elsewhere, and the Terminal fallback does not.
- **Common case:** the Claude app keeps a process for each Session that it has open (16 at one check). So most Sessions that you used in the app today are open elsewhere.
- **When:** the engine server checks the rule before an Engine resumes a Session, and again at each registry change.
- **One owner:** inside the Harness, a Session has at most one Engine ([Session host](architecture.md#session-host)).
- **No orphans:** after a crash of the Session host, the new Session host ends the child processes of the old one before it starts the engine server ([Crashes](architecture.md#crashes)). So no orphan Engine keeps a Session open, and the cut-off rule never starts a second Engine next to one.

### Read-only

- **The Tab:** it shows the Session live and read-only, with a lock and a banner ([Tabs](window.md#tabs)).
- **Off:** Send (the Prompt box keeps the Draft, [Prompt box](session-view.md#prompt-box)), rename, the rewind (also "Rewind to before this Turn" in the Diff pane), Move to terminal, and Delete.
- **On:** Fork, export, the Diff pane (Diff comments wait), search, and the Marks.
- **Unlock:** when the other process stops, the Tab unlocks by itself, and Send comes back.

### Banner actions

- **Fork:** a Fork at the latest message ([Forks and rewinds](#forks-and-rewinds)). The Tab then holds the Fork, and the Draft moves to the Fork.
- **Open here anyway:** the banner asks first. It warns that the other process must not write to the Session again. The button is off while the other process runs a turn or waits for an answer (registry `busy` or `waiting`). Then the Harness starts its own Engine with `resume`.
- **Accepted process:** the side store records the process that you accepted (its PID and start time). That process then no longer makes the Tab read-only. If it starts a turn or waits again, the let-go rule below applies.

### Let go

- **Rule:** when another process opens a Session that a Harness Engine has open (for example `claude --resume <id>` in Rider or in a shell of the terminal pane), the engine server stops that Engine at the end of its current turn. Reason: the memory of the Engine is then out of date. An idle Engine stops at once.
- **After:** the Tab becomes read-only. A later Engine resumes from the transcript. The queued Prompts that Claude did not read go back into the Draft ([Prompt box](session-view.md#prompt-box)).
- **Gap:** the Harness never ends a process of the Claude app or a CLI, so it cannot stop the other process. While the Harness Engine finishes its turn, both processes can write.

### The Terminal fallback

A Session in the Terminal fallback is not open elsewhere, but its Tab is read-only in the same way. It has its own "Runs in the terminal" banner and "Move back" ([Terminal pane](session-view.md#terminal-pane)). Rename, the rewind, and Delete are off there too. Move to terminal needs a Session that is idle and not open elsewhere.

Sources: [#12](https://github.com/HaroldasKogstas/Harness/issues/12) and its comment from [#17](https://github.com/HaroldasKogstas/Harness/issues/17), [#17](https://github.com/HaroldasKogstas/Harness/issues/17), [#24](https://github.com/HaroldasKogstas/Harness/issues/24), [#26](https://github.com/HaroldasKogstas/Harness/issues/26), [#27](https://github.com/HaroldasKogstas/Harness/issues/27), [#28](https://github.com/HaroldasKogstas/Harness/issues/28), [ADR 0001](../../adr/0001-agent-sdk-engine.md), [ADR 0002](../../adr/0002-session-host.md), [ADR 0005](../../adr/0005-open-elsewhere-read-only.md), [sdk-links.md](https://github.com/HaroldasKogstas/Harness/blob/research/sdk-links/docs/research/sdk-links.md).

## Marks

A Mark is a choice that you set on a Session or a Project to place it in the Sidebar. Muted is a Mark too, but it changes only the Alerts. You set it in the Session menu or the Project menu ([Session menu](window.md#session-menu)). The Sidebar display of each Mark is in [Sidebar](window.md#sidebar).

| Mark | On | Rules |
|---|---|---|
| Pinned | A Session or a Project | A pinned Session leaves its Project for the Pinned Module, in drag order. A pinned Project stays above the other Projects. Pinning makes a Session important. |
| Unimportant | A Session or a Project | The row stays, dimmed, at the bottom. An Unimportant Session or Project never alerts, but its events still show in the Inbox ([Alerts](inbox.md#alerts)). |
| Archived | A Session only | The Session leaves the Sidebar. "Show archived" in the view menu lists it, and search finds it and shows its Mark. A new Prompt unarchives the Session. A Tab keeps an archived Session. |
| Muted | A Session only | The Session makes no Alert in any place, and a crossed bell shows in its Sidebar row and in its Tab. Its events still show in the Inbox ([Muted Session](inbox.md#muted-session)). |

- **Default:** new Sessions and Projects are important.
- **No auto-archive** in v1. It is Later ([Later seams](#later-seams)).
- **Muted from the start:** while the setting "Notifications of Sessions that an agent started" is off, a Session with a Starter is muted from its start. So the side store holds "on", "off", or nothing for the notifications of a Session (`notify` in `session_marks`). With nothing, the setting decides.
- **Store:** the side store keeps the Marks, the drag orders, the seen state, and the "Show more" state of each Project. The view menu choices are in `settings.json` ([Settings](settings-and-keys.md#settings)).
- **Claude app:** the Harness does not copy the app's archive flag, pins, or unread list ([Claude app data](#claude-app-data)).
- **Import:** an imported Session starts with no Marks, because a bundle leaves out the side store data of the PC that made it.
- **Delete:** the Storage page leaves out Pinned Sessions. After a Delete, the side store keeps the rows of the Session for 30 days, so a restore from the bin brings its Marks back.
- **Search:** search filters on Archived and Unimportant ([Search page](search-and-stats.md#search-page)).

Sources: [#16](https://github.com/HaroldasKogstas/Harness/issues/16), [#19](https://github.com/HaroldasKogstas/Harness/issues/19), [#21](https://github.com/HaroldasKogstas/Harness/issues/21), [#23](https://github.com/HaroldasKogstas/Harness/issues/23), [#30](https://github.com/HaroldasKogstas/Harness/issues/30), [GLOSSARY.md](../../../GLOSSARY.md).

## Forks and rewinds

A Fork is a new Session that copies another Session, its source, up to a fork point. Then it continues on its own path, and both Sessions stay live. A rewind keeps one Session: the old messages become a side path. The Harness says Fork for every Session copy: Claude Code's `/branch` and `/fork` both make Forks. A fork Subagent (`/subtask`, or the agent type `fork`) is a Subagent, not a Fork. "Branch" means only a git branch.

### Where a Fork starts

| Start | Fork point | Where the Fork opens |
|---|---|---|
| "Fork from here" on a Prompt | Just before that Prompt. The Prompt, with its files, goes into the Draft of the Fork. You can edit it or send it again. | The same Tab. Ctrl+click: a new Tab. |
| "Fork from here" at the end of a turn | After that full turn. | The same Tab. Ctrl+click: a new Tab. |
| "Fork from here" on a message of a side path | That message. So an old path can become live again. | The same Tab. Ctrl+click: a new Tab. |
| `/branch [name]` | The end of the Session. | The same Tab. |
| `/fork [prompt]` | The end of the Session. With a Prompt, the Fork starts on it at once. | No Tab. |
| Fork, Fork into a new worktree ([Session menu](window.md#session-menu)) | The end of the Session. | The active Tab. |
| Fork (open-elsewhere banner) | The latest message. The Draft moves to the Fork. | The same Tab. |

- **Locked Tab:** while the active Tab is locked, a Fork that opens in "the same Tab" or "the active Tab" opens in a new Tab ([Locked Tab](window.md#locked-tab)).
- **Its name at once:** the Tab opens the Fork when the Session list has the Fork with its name (`listedSoon` in `server/src/imports/imports.ts`), and after 1 second at the latest. So no Tab shows an ID, the first Prompt, or "This Session is not here any more" for a moment.
- **Never a cut turn:** a Fork never cuts a turn. A Fork of a running Session copies only the finished turns, and the source keeps running.
- **Back:** Back from a Fork returns to the source ([Tabs](window.md#tabs)).
- **First Prompt:** a Fork from the first Prompt has nothing to copy. It opens the New Session page in the same folder, with that Prompt in the box.
- **Open elsewhere:** you can fork a Session that is open elsewhere, because a Fork only reads its source.
- **No worktree order:** Claude Code's `/fork` tells the copy to make its own worktree before it edits. The Harness does not.
- **Cost:** the first Prompt of a Fork reads the full context. So the resume cost warning applies to Forks too ([Prompt box](session-view.md#prompt-box)).

### What a Fork copies

- **Write:** `forkSession()` of the SDK writes the Fork at once, with no Engine and no tokens. `upToMessageId` names the last copied message, and `title` sets the name.
- **Copy:** it writes one new transcript into the project folder of the source. The copied lines get new `uuid`s and the new `sessionId`. It copies no Subagent files, no tool output files, and no checkpoints.
- **Your Prompts stay yours:** the Engine writes no mark on a Prompt that the Harness sent. So the engine server records the new `uuid` of each copied Prompt for the Fork (table `sent_prompts`, with no text). The Fork shows them as your Prompts, not as messages of the Harness, also the ones that you sent while a Turn ran, in a Fork of a Fork, and after a Delete of the source. A Fork of an older build has no such records, so it uses the records of its source.
- **Name:** "<source name> (fork)", the SDK default. `/branch <name>` sets a name. You can rename a Fork at any time.
- **Options:** the Fork gets the source's model, effort, permission mode, extra folders, and "Allow for this Session" grants, as Claude Code's `/fork` does. For a source from the CLI or the app, the Fork takes what the transcript shows, and the New Session defaults for the rest.
- **No checkpoints:** a Fork has no checkpoints from before its fork point. So it can rewind only to its own Prompts.

### Files

- **Default:** the Fork works in the same folder as its source, on the files as they are now. This is the default for every Project, Unity Projects too.
- **Fork into a new worktree:** for git Projects only. The Fork gets its own worktree by the folder and branch rule of the New Session page: the folder `<repo>\.claude\worktrees\<name>` on the branch `claude/<name>` ([New Session page](window.md#new-session-page)). For a Fork, `<name>` is a short form of the Fork's Session name plus 6 hex characters. Unlike the worktree of a new Session, it copies the uncommitted changes and the new files of the source folder, but not the ignored files. In a Unity Project, it first warns that Unity imports the full Library again. The worktree goes into the worktree record of the side store ([Delete and the Storage page](#delete-and-the-storage-page)).
- **No code restore in a Fork:** a rewind restores code. The Harness builds no worktree with the code of the fork point, because only Claude Code's internal checkpoint files hold that code, and they miss Bash and Subagent edits.

### The Fork link

- **Store:** the side store keeps, for each Harness Fork, the source Session ID, the fork point in the source, and the last copied message in the Fork. The Fork tree, the fork marks of the chat view, and the search fold read it.
- **Lost link:** if the side store loses a link, the Fork stays a normal Session with no link.
- **Subagents of the copied part:** they stay under the source. The chat view finds them through the link ([Chat view](session-view.md#chat-view)). Before a Delete moves a source to the Recycle Bin, it copies them into the Fork ([Delete and the Storage page](#delete-and-the-storage-page)).
- **Deleted source:** the Forks stay. The Fork tree shows them as "from a deleted Session".

### Links from other programs

The Harness reads the links of other programs and never writes them.

| Program | Link | How the Harness finds it |
|---|---|---|
| Claude app | Fork | `forkedFromSessionId` in the record of the Fork. The transcript of an app Fork starts with copies of the source lines, which keep the source `sessionId` and `uuid`s. The fork point is the `uuid` of the last copied line. |
| Claude app | Child Session | `spawnedFrom` in the record of the child Session. |
| Claude app | Rewind | `rewindEdges` (`{id, parent, child, forkPoint, at, cwd}`) and `priorCliSessionIds`. `cliSessionId` names the newest transcript. |
| CLI | `/branch` or `--fork-session` copy | The copied lines. Claude Code 2.1.314 gives each copy the new `sessionId`, keeps the source `uuid`, and names the source in `forkedFrom` (`{sessionId, messageUuid}`). The fork point is the `messageUuid` of the last copied line. `forkSession()` of the SDK writes the same `forkedFrom`. |

- **IDs:** the app links name app record IDs (`local_<uuid>`). The Harness maps each one to its transcript through the `cliSessionId` of that record.
- **Copied lines without a record:** a transcript whose copied lines name a source is a Fork of that source, also when no app record names the source. An app record comes first.
- **App store moves:** if the app store moves again, only these links stop.

### Rewind

- **In place, as in the CLI:** the Session keeps its ID and its transcript, and the old messages become a side path. The Claude app writes a new transcript at each rewind. The Harness does not.
- **The rewind menu opens:**
  - from the Rewind item on each Prompt in the chat;
  - with `/rewind`;
  - with Esc Esc on an empty Prompt box, only if Claude was idle at the first Esc;
  - from "Rewind to before this Turn" on a Turn diff, at the Prompt of that turn ([Diff pane](session-view.md#diff-pane)).
- **The list:** with no Prompt given, the menu lists the Prompts, newest first, each with its time. Up and Down move through it. "Pick another Prompt" goes back from the options to the list.
- **Options:** Restore code and conversation, Restore conversation, Restore code, and Never mind. As in the CLI, the code options show only when there are file changes to restore. They list the files and the line counts that the restore changes, with "Show diff", which opens the rewind preview in the Diff pane.
- **Restore conversation:** it puts the Prompt, with its files, back in the Prompt box ([Prompt box](session-view.md#prompt-box)). The engine server starts a new Engine with `resume` and `resumeSessionAt`. So MCP server state is lost, as after an idle stop. The side store keeps the rewind point until the next Prompt writes it, so a restart does not undo the rewind.
- **Restore code:** it calls `rewindFiles()`. So every Engine starts with `enableFileCheckpointing`. The checkpoints skip Bash and Subagent edits. A local notice says what the restore did ("Restored notes.txt.", "Restored 3 files."), and how many files stay as they are, because Claude Code has no safe copy of them.
- **Up to edit:** right after you stop a turn with Esc, Up on an empty box rewinds the conversation to before that Prompt, with no question ([Prompt box](session-view.md#prompt-box)).
- **Off:** while the Session is open elsewhere or runs in the Terminal fallback.
- **Limits:** a Fork can rewind only to its own Prompts. An imported Session can rewind its conversation, but not the code of the turns before the import.
- **App rewinds:** the older transcripts of an app rewind are not Sessions. They fold into their Session as side paths. When the Claude app rewinds a Session that a Tab holds, the Tab follows the new transcript. The side store chains the transcript IDs of the Session: it moves the rows of the old transcript ID to the new ID, so the Session keeps one Session ID.
- **Fork or rewind:** a Fork gives a second live Session. A rewind keeps one Session, and the old path stays readable and searchable as a side path. Side paths stay in the chat view, not in the Fork tree.
- **Later:** partial summarize and rewind past `/clear` ([v1 cut](../../v1-cut.md)).

Sources: [#18](https://github.com/HaroldasKogstas/Harness/issues/18), [#12](https://github.com/HaroldasKogstas/Harness/issues/12), [#17](https://github.com/HaroldasKogstas/Harness/issues/17), [#26](https://github.com/HaroldasKogstas/Harness/issues/26), [#32](https://github.com/HaroldasKogstas/Harness/issues/32), [ADR 0004](../../adr/0004-forks-and-rewinds.md), [ADR 0005](../../adr/0005-open-elsewhere-read-only.md), [session-store.md](https://github.com/HaroldasKogstas/Harness/blob/research/session-store/docs/research/session-store.md), [session-export.md](https://github.com/HaroldasKogstas/Harness/blob/research/session-export/docs/research/session-export.md).

## Fork tree

The Fork tree is a page that shows the Forks and the child Sessions of all Sessions. It is an Extension ([Code layout](architecture.md#code-layout)).

- **Place:** a page in a Tab, like the Search page. Its Tab shows "Fork tree" ([Tabs](window.md#tabs)). The tree button next to the search box at the top of the Sidebar opens it ([Sidebar](window.md#sidebar)). "Show in Fork tree" in the Session menu opens it at the family of that Session ([Session menu](window.md#session-menu)).
- **Links:** Forks and child Sessions, with two line styles: a Fork hangs on a full line, a child Session on a dashed line. A Fork starts at a fork point and copies the conversation. A child Session starts with a fresh conversation, such as a side session of the Claude app.
- **Layout:** an indented tree with lines, grouped by Project, with the newest family first. A family with a Fork or a child Session stands in a box. A row shows the name, the link, and the time of the last activity as in the Sidebar. The link of a Fork is its fork point: "Fork at", then the Prompt where it split. In a page under 640 px, the link stands on a second line. The look is H12 "Graphite" ([Style](window.md#style)).
- **Scope:** the switch "Forks" and "All Sessions". "Forks" (the default) shows only the Sessions that have a link, and "All Sessions" shows every Session of all time. The Project and date filters are the ones of the Search page, and the date range applies to the last activity. The side store keeps the last filters.
- **Empty:** with no Fork, the page says "No Forks yet" and has a button that shows all Sessions. When a filter hides all families, it says "No Session matches the filters" and has a button that turns the filters off.
- **Rows:** a click acts as in the Sidebar, Ctrl+click opens a new Tab, and a right-click opens the Session menu. Up, Down, Home, and End move over the rows, and Enter opens the row. Back brings the focus to the row that you opened. On the page, Esc goes Back, and Ctrl+F puts the focus in the Project filter ([Key map](settings-and-keys.md#key-map)).
- **Missing ends:** a Fork whose source was deleted shows "Fork of a deleted Session". An imported link whose Session is not on this PC shows "Fork of a Session that is not on this PC". A child Session shows "Child Session of" with the same words.
- **Link sources:** the side store (Harness Forks and imported links), the app records, and the copied lines of CLI copies ([Forks and rewinds](#forks-and-rewinds)).
- **Not in the tree:** side paths and the older transcripts of app rewinds.
- **Another PC:** with another PC paired, a filter next to the title picks This PC (the default) or one other PC ([Pages of all PCs](devices-ui.md#pages-of-all-pcs)). "Show in Fork tree" always shows this PC.
- **List sort:** a sort menu over the tree sorts the families by Last activity (the default: the newest family first), Name, or Sessions (the number of Sessions in the family). The Projects follow the order of their first family. The rows in a family keep their tree order ([Lists](window.md#lists)).

Sources: [#18](https://github.com/HaroldasKogstas/Harness/issues/18), [#23](https://github.com/HaroldasKogstas/Harness/issues/23), [#30](https://github.com/HaroldasKogstas/Harness/issues/30), [#32](https://github.com/HaroldasKogstas/Harness/issues/32), [ADR 0004](../../adr/0004-forks-and-rewinds.md), [ADR 0006](../../adr/0006-core-extensions-and-builds.md).

## Export and import

### Two formats

- **Markdown export (`.md`):** one text file for people to read. It cannot be imported. Markdown cannot hold tool calls, thinking signatures, or Subagents, so a Session made from it cannot resume the real conversation. To use one in a new Session, attach it to a Prompt.
- **Session bundle (`.zip`):** all of one Session, and the same Markdown with the real images. A Harness imports it as a normal Session that resumes. It is a "bundle", because Archived is a Mark.

### The Markdown export

- A YAML header: the Session name, the Project, the Session ID, the Origin, the dates, and the model. Obsidian shows it as properties.
- Your Prompts and Claude's replies, in full. Thinking, folded.
- Each tool call as one line, as in the chat (`Bash(npm test)`). Its output is folded and cut to the first 1,500 and the last 500 characters, the cut of the search index.
- Each Subagent as its Agent call and its result.
- Each image as a placeholder line.
- Not in it: side paths, injected text, and hook output. A compaction is one marker line, and the messages before it stay.
- No secret filter: the file holds what the Session shows.

### The Session bundle

- **In:** the transcript as it is (side paths too), its Subagent files, its tool output files, the Markdown with the images, and a manifest.
- **Fork:** the bundle of a Fork also takes the Subagent files and the tool output files of its copied part from its source, and from the Session folders of the older app-rewind transcripts of its source. So the bundle is complete.
- **Out:** checkpoints, the records of the Claude app, and the side store data of this PC (Marks, Draft, Queue, launch options, grants).
- **One Session per bundle.** Export works at any time, also while the Session runs or is open elsewhere. The bundle holds the transcript as it is at that moment.
- **Format:** the transcript format is internal. The bundle carries it unchanged, and the manifest names the Engine version that wrote it.

| Manifest field | Value |
|---|---|
| Format version | The version of the bundle format. |
| Session name | The Session name at export. |
| Origin | App, CLI, Rider, or Harness. |
| Device | The PC where the Session started. |
| Link | The place of the Session in the Fork tree: its Fork source and fork point, or its parent. |
| Export time | The time of the export. |
| Engine version | The Claude Code version that wrote the transcript. |

### Export

- **Session menu:** its Export entry opens "Export as Markdown" and "Export as bundle" ([Session menu](window.md#session-menu)). The native save dialog of the window shell opens in the last folder used, with the Session name as the file name ([Parts](architecture.md#parts)). The side store keeps the last export folder.
- **`/export [file]`:** it follows the rules of the CLI, but it writes Markdown, not plain text. With no file name, it asks: copy to the clipboard, or save to a file. The save choice offers the CLI name with `.md`: `YYYY-MM-DD-HHMMSS-<slug>.md`, where the slug is the first Prompt cut to 50 characters, in lowercase, with only `a-z`, `0-9`, and `-`. A relative file name goes to the folder of the Session, and it cannot leave that folder. A name with no extension gets `.md`. After that, the name must end in `.md` or `.txt`. Absolute paths and `~` work, and missing parent folders are made. A typed file name never replaces a file: if the file is there, `/export` says so and writes nothing. A file that you pick in the save dialog gets the export, because the dialog asked you to replace it.
- **`/export` on a phone and in a remote window:** it copies the Markdown to the clipboard at once, and it says so. Only a window on the PC can write a file of the PC.

### Import

- **Import Session:** an action on the New Session page ([New Session page](window.md#new-session-page)). A click opens the native open dialog of the window shell, and a bundle that you drop on that page imports. The window shell gives the path of the dropped file ([Parts](architecture.md#parts)). The page "Import Session" shows the file with "Choose another file…", the Session with its Origin and Device, the target folder, and Import. With no file, it has "Choose a file…", and you can drop a file on it. A remote window has no Import Session and no Export in the Session menu, because both need the files of the PC. There is no drop on the Sidebar. There is no `/import` command, because Claude Code uses that name to import the config of other coding agents.
- **Input:** a Session bundle or a bare `.jsonl` transcript. A bare transcript has no manifest. Its Session name and Origin come from the transcript, so a Rider Session shows as CLI. It has no Device, no Subagent files, no tool output files, and no link.
- **Safety:** the import checks each path in the zip, refuses a bundle with a newer format version, and runs nothing from it. The chat view shows Session text as untrusted ([Request security](architecture.md#request-security)).
- **Broken files:** a zip that cannot be read, and a file with no Prompt and no reply, give a reason in words, and nothing is written.
- **Target folder:** the import shows it first: the folder where the Session ran, if it is a drive-letter path that exists on this PC. The import never checks a network path. Else you pick one. You can change it. The transcript goes into the project folder of the target folder, and its side files go into the Session folder next to it.
- **Imported Session folder:** the lines keep the `cwd` of the PC that wrote them. So the side store records the folder that you picked at the import as the start folder and the Session folder of the imported Session. Its Project, its Engine, its Terminals, and "Copy resume command" use that folder.
- **ID:** the Session keeps its ID. The import checks the ID in every project folder, because a resume fails when two project folders hold the same ID. If the ID is there, you choose: open that Session, or import a copy. An import never overwrites or merges a Session.
- **Copy:** a copy gets a new ID. The import changes `sessionId` to the new ID on each line of the new files, because Claude Code reads names under the ID of the last line. The `uuid`s and the message IDs stay. Then `renameSession()` names the copy "<name> (copy)" in the target folder. It does not wait for the Session list, so a slow list never makes a written copy fail.
- **A normal Session:** it shows in the Sidebar and in search. You can Fork it, rewind it, and open it with `claude --resume`. It opens in the current Tab. No Engine starts until the first Prompt.
- **Options:** the model and the effort come from the transcript. The permission mode and the other options come from the New Session defaults, with no grants, because a bundle can come from someone else. Its history goes to Claude as it is, so the permission prompts stay the guard.
- **Origin and Device:** from the manifest. So the Device Flair shows the PC where the Session started, not the PC of the import.
- **Link:** the side store keeps the link from the manifest. If the source or the parent is not on this PC, the Fork tree shows "from a Session that is not here".
- **Import record:** the side store keeps the import time, the file name, and the size of the imported transcript. Info in the Session menu shows the time and the file name. The Imported Flair is on by default, with a toggle in the view menu ([Sidebar](window.md#sidebar)). The chat view shows no import mark.
- **Stats:** the usage record skips the replies that the import brought in, because they ran before: on another PC, or they are already counted here. New turns count ([Usage record](search-and-stats.md#usage-record)).
- **Old paths:** a transcript names its tool output files by absolute path, and the import keeps them. The Harness looks for a tool output file only by its file name: in the `tool-results` folder of the Session, of its older app-rewind transcripts, and, for a Fork, of its source. It never opens the path of the transcript itself ([Request security](architecture.md#request-security)). After a move, Claude keeps the preview of each old output, but it cannot reopen the full file.
- **Resume lookup:** Claude Code 2.1.312 finds `<id>.jsonl` in the project folder of the current folder, then in the project folders of its git worktrees, then in any project folder, but only if exactly one holds that ID. The SDK docs say to move a Session by putting its `.jsonl` into a folder under `~/.claude/projects`.

### Mechanism

- **Extension:** export and import are one Extension. Export uses the Session menu and a slash name. Import Session is the one New Session page action of v1 ([Code layout](architecture.md#code-layout)).
- **Write:** the SDK has no import function. So a core action writes the files, because the core owns the stores. It only adds files, and it never changes an existing transcript.
- **Heavy work:** export and import run in a worker thread, with progress. The largest Session with its Subagents is 505 MiB.

Sources: [#23](https://github.com/HaroldasKogstas/Harness/issues/23), [#32](https://github.com/HaroldasKogstas/Harness/issues/32), [ADR 0001](../../adr/0001-agent-sdk-engine.md), [ADR 0006](../../adr/0006-core-extensions-and-builds.md), [ADR 0009](../../adr/0009-session-bundles.md), [session-export.md](https://github.com/HaroldasKogstas/Harness/blob/research/session-export/docs/research/session-export.md).

## Move to Project

A Session that you started in the wrong Project can move to another Project. "Move to Project…" in the Session menu opens the Move dialog. Pick the target Project in the Project list (the Projects of the Session list, newest first, with a search field, as on the New Session page), or Browse for another folder. Then click Move.

- **Other ways to start it:**
  - `/move` with no value opens the Move dialog for the Session of the Tab. `/move <Project or folder>` moves the Session at once ([Prompt box](session-view.md#prompt-box)). The value is a folder path, or the name of a Project of the Sidebar: the whole name, or a part of the name that fits only one Project, in any case. A whole name comes before a part. A notice says where the Session is now. When no Project fits, when more than one Project fits (the notice names them), or when the move is refused, a notice gives the reason, and nothing moves.
  - A drag of a Session row onto another Project of the Sidebar opens the Move dialog with that Project picked, so one click on Move confirms ([Sidebar](window.md#sidebar)). The dialog shows the refusal for that Project, if there is one.
  - **At the end of the Turn:** the engine server can keep one move wish for each Session in memory (`whenIdle` of `server/src/moves.ts`). It checks the move at once, with the Busy refusal left out, and it runs the move when the Session is idle the next time: no Turn runs, no permission prompt, question, or plan waits, no background task runs, and no Limit wait runs. The move then checks all refusals again. A new wish takes the place of the old one. While a move runs, no Engine starts for the Session: a Prompt that you send in this moment stays in the Prompt box. The Session gets a notice with the result or the reason of a failure. So an agent can move its own Session when its Turn ends.

- **The way of `/cd`:** Claude Code keeps a Session in the project folder of its folder (`~/.claude/projects/<encoded folder>/`). `/cd` moves the transcript and the Session folder to the project folder of the new folder and adds a `relocated` line. The move does the same, with the safety rules below. The Session ID stays.
- **What moves:** the transcript, with a `relocated` line at its end, and the Session folder (Subagents and tool output). The other Session files (`file-history`, `session-env`, `tasks`, `debug`, the temp folder) use only the Session ID, so they stay where they are.
- **What stays:** the Session ID, so every side store row stays valid: the name, the Marks, Pinned, the usage record, the Tabs, the Fork links, the Drafts, and the launch options. The usage of the Session counts under the new Project.
- **The folder:** the next Prompt runs in the target folder. The move sets the folder of the stored launch options, and the folder that the side store records for an imported Session.
- **Copies first:** the move copies the files into a staging folder `<id>.moving` in the target project folder, and compares each copy with its file byte for byte. Then it renames the copies into place and waits until the Session list lists the new transcript. Only then does the old transcript go to the Recycle Bin, and after it the old Session folder.
- **Whole or nothing:** if a step fails before the old transcript leaves, the move removes its own copies and puts back the side store rows. The Session stays whole in its old Project, and the dialog says why. If only the old Session folder stays (the Recycle Bin did not take it), the move is done, and a notice names the folder.
- **The list and the Tab:** while both transcripts are there, the list shows the Session once. When the old transcript goes, the list changes the Session and never removes it. So the Tab of the Session stays open and shows the moved Session.
- **Idle Engine:** the move stops an idle Engine of the Session first. Before the copies go into place, it checks again that the Session is idle and that the old transcript did not change.
- **Refused, with the reason:** a Session that is Busy, open elsewhere, or in the Terminal fallback; a Claude app Session, because the app keeps its own record of the folder and the Harness does not change it; a Session in a git worktree that is still there, because its work is on the branch of that worktree (after you delete the worktree, the Session can move); a target that is not a folder on a drive of this PC; the folder of the Session; a folder in the same project folder of Claude Code; a folder whose project folder name has more than 200 characters; a target project folder that already holds files of this Session.
- **Forks and Subagents:** a Session with Forks, or one that is a Fork, moves: the Fork links use the Session ID, so the Fork tree can span two Projects. The Subagent transcripts are in the Session folder, so they move with it.
- **Folder trust:** the move asks no Folder trust question. You pick the target folder yourself.

Sources: user feedback, 2026-11-15.

## Delete and the Storage page

### The Delete

- **One core action:** the Session menu and the Storage page use one core Delete, because the core owns the stores.
- **What it takes:** all Session files. That is every file and folder that Claude Code names by the Session ID:
  - the transcript and its set-aside copies;
  - the Session folder (Subagents, tool output, MCP tasks);
  - the parts of the Session in `file-history`, `session-env`, `tasks`, `debug`, and `uploads`;
  - the temp folder `%TEMP%\claude\<project>\<id>` (pasted images and the scratchpad);
  - the older transcripts of the Session's app rewinds, with their own Session files.
- **Fork sources:** before it moves a source, the Delete copies the Subagent files and the tool output files of each Fork's copied part into the Session folder of that Fork. It finds them in the Session folder of the source and in the Session folders of its older app-rewind transcripts. It only adds files, as an import does. So the chat view and the bundle of the Fork stay complete.
- **What stays:** auto memory, `history.jsonl`, `~/.claude.json`, the record of the Claude app, the Fork links, and every row of the usage record. The usage record keeps the facts of every stat, also the Session name, so a Delete changes no stat ([Usage record](search-and-stats.md#usage-record)). Forks and child Sessions stay, and the Fork tree shows them as "from a deleted Session".
- **Recycle Bin only:** the Harness has no permanent delete and no trash folder of its own. After a Delete, the page shows how much went to the bin. The space frees when the bin empties.
- **The Recycle Bin helper:** the engine server moves the files through a small helper process in C#. It is built on the .NET Framework that comes with Windows, so it needs no new toolchain. The helper uses the Windows Shell file operation (`IFileOperation` with the recycle flag) and a progress sink. In `PreDeleteItem`, the sink stops each item whose flags lack `TSF_DELETE_RECYCLE_IF_POSSIBLE`, because Windows would delete that item for good. So no file ever skips the bin. The order and the fresh check stay in the engine server.
- **Bin limits:** if the helper stops an item because the bin cannot take it, the Delete keeps that Session and tells you. It never changes to a permanent delete. The helper first checks that it can open each path. If it cannot open one, it moves none.
- **Part way:** a Delete that stops after some files moved names each moved file, so you can restore it from the Recycle Bin. If the Shell reports a delete but makes no Recycle Bin item, the Delete names that file as deleted for good. If the helper ends with an error, the Delete names the files that left their place.
- **Order:** the transcript moves last. So a failed Delete never leaves side files without their transcript, and you can delete the Session again.
- **Idle Engine:** before the move, the engine server stops an idle Engine of the Session, so no Engine writes to the transcript after the move.
- **Refused:** the core Delete always refuses a Session that is Busy, open elsewhere, or in the Terminal fallback. Delete in the Session menu is off then ([Session menu](window.md#session-menu)).
- **Fresh check:** the list can be out of date. So at the moment of the Delete, the core checks each Session against the rules again. It checks again before it stops the Engine and before each move, so it never stops a busy Engine. The rules apply to the older app-rewind transcripts of the Session too, because their files move with it.
- **Only your click:** a Delete needs your click on its confirm in the Harness window. A Session can open the Storage page (`/storage`), but it cannot confirm a Delete.
- **Restore:** a Session that you restore from the bin comes back through the file watcher, in the Sidebar and in search. The Harness keeps its side store rows, its Terminal output, and the copies in `attachments\<Session ID>\` for 30 days, so it comes back with its Marks and its Inbox events.
- **Other effects:** the search index drops the transcript, and it compacts in the background after a large Delete ([Search index](search-and-stats.md#search-index)). The Inbox hides the events of the Session at once. Their rows stay 30 days, as the other side store rows of a deleted Session ([Inbox page](inbox.md#inbox-page)). A Tab that holds the Session goes Back ([Tabs](window.md#tabs)).

### The confirm

- **One confirm with the plan:** the Delete of the Session menu and the Storage page show the same confirm. For one Session, the title names it ("Delete “Fix the build”?", with the other PC when it is there), and one line gives the number and the size of its files. For more Sessions, the title gives the count, one line gives the size of all, a warning of more than one Session stands under it with its count, and then the list gives the name and the size of each one. The Sessions that the rules leave out are first in the list. The title and the height are there before the sizes, so the buttons do not move. The Delete button is red, and the focus starts on Cancel.
- **Warnings:** the Claude app Sessions that the app still lists, the Sessions with Forks (their files are copied first), and the Sessions that the rules leave out, with the reason.
- **No export step:** the bin is the undo, and Export stays in the Session menu.

### The Storage page

The Storage page shows the disk use of each Project and of the Harness, and it deletes old Sessions by hand. It is a page in a Tab and an Extension, and its deletes go through the core Delete. `/storage` and the Storage button of the Sidebar open it. The Stats page links to it.

One header row holds the title, the PC filter, and the three sections: Sessions, Disk use, and Harness data. With another PC paired, the PC filter picks This PC (the default) or one other PC, for all three sections ([Pages of all PCs](devices-ui.md#pages-of-all-pcs)). A Delete there moves the files to the Recycle Bin of that PC, and the dialog and the result line name it.

The page opens at once with the last list and the last sizes that it had, and the new numbers replace them in place.

#### The Session list

- **List:** the Sessions, largest first, with checkboxes. Each row shows the Session name, the Project, the Origin, the last activity, the date that the Session was created, the size, and the Marks. The size is the size of the Session files. A click on a name opens the Session, and a right-click on a row opens the Session menu. Shift+click on a checkbox takes the rows between. Up and Down move the focus from row to row.
- **Selection:** the row above the list has a checkbox that selects all shown Sessions, the count and the size of the list or of the selection, and the Delete button at its right end. The button tells what it does: "Delete 3 Sessions".
- **Delete run:** a Delete of more than 5 Sessions runs in parts of 5. The button counts ("Moving 15 of 90…"), each part leaves the list at once, and Stop ends the Delete after the part that runs. The run goes on while another page shows. At the end, one line tells how much moved. More lines tell what was kept and why, one line for each reason. What did not move stays selected.
- **Filter row:** the Activity filter and the Project filter are lists, and the Project filter has a search field. The button "Filters" holds the others: the Origins, only Archived Sessions, only Unimportant Sessions, and only Sessions with no Project folder. A number on it tells how many of them are on, and "Reset the filters" puts them back.
- **Not shown:** one line next to the filters tells how many Sessions are not in the list, and why: used in the last 30 days, the other filters, or a Tab, a pin, or a use now.
- **Nothing to show:** when no Session matches, the page says so and has the button "Show all Sessions". With no Session at all, it says "No Sessions yet.".
- **Narrow page and phone:** each Session is a row of two lines: the name with the size at the right, and under it the Project, the Origin, the date, and the Marks. The date is the last activity, or the created date while the list sorts by it. The column heads go, and on a PC one Sort pick in the filter row takes their place. On a phone, the sections, the PC filter, and the Activity filter are chips, the Project filter is in the sheet of the Filters button, and the sort is in the ⋯ menu. The left part of a row selects its Session. The selection row stays at the top while the list scrolls, and its Delete button shows only while a Session is selected. While a Session is selected, a tap on another row selects it too. Disk use has its Refresh in the phone bar, with the time of the last walk under the title, and its sort is also in the ⋯ menu. A Project of Disk use also has two lines. Nothing scrolls sideways.
- **List sort:** each column sorts ([Lists](window.md#lists)). With no sort, the list is largest first.
- **Left out:** a Session that is Busy, open elsewhere, in the Terminal fallback, in a Tab, or Pinned.
- **No automatic cleanup:** no cleanup of Sessions runs by itself, in v1 or Later. Each Delete starts with your click. Reason: `cleanupPeriodDays` is 36500 on purpose.
- **Store:** the side store keeps the last filters.

| Filter | Values |
|---|---|
| Activity | Unused for 30, 60, or 90 days, as in the Claude app, or any activity. The default is "Unused for 30 days". |
| Mark | Archived or Unimportant. |
| Project | One Project. |
| Folder gone | The folder of the Project does not exist anymore. |
| Origin | App, CLI, Rider, or Harness. |

#### Disk use

- **Two sizes per Project,** each with a total for all Projects:
  - **The full Project folder:** code, `.git`, worktrees, and build output. A full walk measures it on Refresh, and once a day in the background when the last walk is more than 24 hours old. The folder size helper does each walk. It reads the file sizes from the folder listings, so the engine server reads no file for a walk ([Folder size helper](architecture.md#folder-size-helper)). A Refresh walks at normal priority. A background walk runs at background CPU and disk priority. The first background walk starts 10 minutes after the engine server starts, not before. The background walks go one Project at a time, with a pause of 1 minute between two Projects. While a Session runs, the folder size helper watches its Project and notes the changed folders. At each turn end, the Harness measures only those folders again. If Windows drops watcher events, the Project gets a background walk at the turn end. One walk of a Project runs at a time, and at most one more waits. A walk that fails or stops keeps the sizes of the last walk. The page shows the time of the last walk, as "Measured 14 Nov 09:00": the oldest time of the measured Projects. A Project with no walk shows "Not measured".
  - **Watcher limits:** the watcher skips the same folders as the Git Module ([Data and updates](window.md#data-and-updates)): `.git`, `.claude\worktrees`, and in a Unity Project `Library`, `Temp`, `Logs`, and `obj`. The next walk measures them. When more than 10,000 folders change in one turn, the Project gets one background walk instead. The Harness keeps one size for each skipped folder and for each worktree in it, not a size for each folder in it.
  - **Its Session files:** the size of the Session files of the Project. It updates live, in about 5 ms.
- **Nested Projects:** a Project inside another Project counts one time in a total.
- **Store:** the side store keeps the sizes of the last walk of each Project, and its time.
- **Folders:** a Project row opens into its folders: "Main folder" and each worktree by its folder name, with the size, the branch, and who made it (Harness, App, or you). The hover shows the full path.
- **List sort:** Project, Project folder, and Session files sort. With no sort, the largest Project comes first. The folders of an open Project follow a sort by Project (their path) or by Project folder (their size). The Total row stays last ([Lists](window.md#lists)).
- **Worktree record:** the side store records each worktree that the Harness makes: its path, its branch, its Session, and the time. It gets a row for each worktree of the New Session page and of "Fork into a new worktree" ([New Session page](window.md#new-session-page)). The Later worktree cleanup uses this record.

#### Harness data

- **Display:** the size of each part: the side store, the search index, the builds, the Engine and Node copies, the Terminal output, the attachments, and the logs. One line under each name tells what the part holds. The page has no delete buttons for them. "Rebuild index" stays in Settings.
- **List sort:** Part and Size sort ([Lists](window.md#lists)).
- **Automatic rules:** Harness data has rules that run by themselves, and only Sessions need your click. The rules are in [Stores and files](architecture.md#stores-and-files).

### Never deleted

The Storage page and the Delete never delete:

- a Session that is Busy, open elsewhere, or in the Terminal fallback, and on the Storage page also a Session in a Tab or a Pinned Session;
- a part of a Session. The Harness never edits a transcript and never strips images or tool output. Images are 35% of the transcript bytes, but a stripped Session is no longer a normal Claude Code Session;
- Claude Code's own files: auto memory, `history.jsonl`, `~/.claude.json`, settings, skills, plugins, and credentials;
- the files of the Claude app: records, caches, and Claude Code versions;
- anything in a Project folder: code, `.git`, build output, the Unity `Library`, and worktrees;
- the usage record, the Fork links, and your Session bundles and Markdown exports;
- anything without your click on the confirm.

The Harness cleans no caches. Claude Code's caches are under 10 MB on this PC, and the Claude app manages its own caches. Worktree cleanup and the Project purge are Later ([Later seams](#later-seams)).

Sources: [#30](https://github.com/HaroldasKogstas/Harness/issues/30), [#16](https://github.com/HaroldasKogstas/Harness/issues/16), [#22](https://github.com/HaroldasKogstas/Harness/issues/22), [#21](https://github.com/HaroldasKogstas/Harness/issues/21), [#32](https://github.com/HaroldasKogstas/Harness/issues/32), [ADR 0003](../../adr/0003-harness-stack.md), [ADR 0004](../../adr/0004-forks-and-rewinds.md), [ADR 0006](../../adr/0006-core-extensions-and-builds.md), [ADR 0010](../../adr/0010-deletes-by-hand-to-the-recycle-bin.md), [v1 cut](../../v1-cut.md).

## Incognito Session

The user asked for it on 2026-12-25: "claude application has this "incognito" mode on android. If this functionality is possible on the pc, then I want you to implement it in the harness as well."

An **incognito Session** is a Session of which nothing stays on this PC. While it runs, it works as each other Session: tools, permissions, questions, plans, Subagents, pictures, the Queue, Stop, the Side chat, Find, and the pickers of the Prompt row. When it ends, it is gone.

### The promise

1. **In the app:** the New Session form says it in two lines: "Nothing of this Session stays on this PC when it ends. Files that Claude changes stay, and the messages go to Anthropic as always." The hover on the toggle, on the chip in the chat header, and on the icon also says what holds while it runs, what a crash leaves, and that hooks and MCP servers can write what they see.
2. **The app never says more than the code does.** When a part cannot keep the promise, the words of the app name it.
3. **What stays, by its nature:**
   - The files that Claude changes or makes, also in the scratch folder of a Session with no folder of its own.
   - What your hooks, plugins, and MCP servers write. They run as in each Session, and a plugin can write into its own data folder.
   - An export that you save.
   - The use of the plan. The messages go to Anthropic, and the Limits count them.
   - What the Harness learns about a model: its name and its window size.
4. **Outside the reach of the Harness:** Windows remembers the last folder of its folder window (Browse), and so does the Harness. Windows can write memory into its page file, the keyboard app of a phone can learn the words that you type, and a deleted file can stay on the disk until Windows uses its place again.

### What Claude Code writes

Measured with Claude Code 2.1.355 on made-up Prompts. The switch `persistSession: false` of the SDK alone does not keep the promise.

| Place | Normal Session | With `persistSession: false` alone |
|---|---|---|
| Transcript, transcripts of the Subagents, file history of Rewind, `session-env\` | Written | Not written |
| `plans\<words of the Prompt>.md` | Written | Written |
| `projects\...\subagents\agent-*.meta.json` | Written | Written |
| `projects\...\tool-results\*.txt` (long output) | Written | Written while it runs |
| `%TEMP%\claude\...\tasks\*.output` | Written | Written while it runs |
| `sessions\<pid>.json`, `shell-snapshots\`, `.claude.json` with its backups | Written | Written |
| `plugins\store\*.json` (holds the Session ID) | Written | Written |

So the Engine of an incognito Session also gets **a folder of its own**: `incognito\<ID of its first Tab>\` in the data folder.

- **`claude\`** is its Claude folder (`CLAUDE_CONFIG_DIR`). The Harness copies the settings files, the `*.md` files, and the plugin store into it. The skills, agents, commands, output styles, rules, workflows, and installed plugins are links to the real ones. The login stays in the real Claude folder (`CLAUDE_SECURESTORAGE_CONFIG_DIR`), so a new login token is never lost. Auto memory is off.
- **`temp\`** is its temp folder (`CLAUDE_CODE_TMPDIR`).
- **`files\`** holds the pictures and files that you paste or attach.
- **It goes away** when the Session ends. A file that another program holds gets more tries for 45 s. When a part still stays, a notice names the folder. The Session host removes all these folders at a Quit, at a Full restart, and at its next start after a crash. A removal takes out each link first, and never what the link shows.

### What the Harness keeps

All of it is in memory only.

| Part | Where |
|---|---|
| Transcript | The engine server makes the lines of a transcript from the stream of the Engine (`server/src/incognito/transcript.ts`). The transcript reader reads them as a file. Above 64 MB, long texts and pictures of the oldest messages are cut, and the chat says so. |
| Rows of the side store (Tabs, Drafts, the stash, the Queue, sent Prompts, the state, the context, the Side chat, and each other table with a Session ID) | An SQLite store in memory with the same tables (`server/src/incognito/rows.ts`). A statement that names an incognito Session or its Tab goes there. A write that comes after the end is dropped. |
| Tokens, words, Cost, and work time | A usage record in memory. The status line shows them. The Stats page never counts them. |
| The trust that you give to a folder, and the command list of a folder that no other Session uses | The memory of the engine server, until it ends. So a normal Session in the same folder can ask for the trust again. |
| The model, the effort, and the mode that you pick | Nowhere after the end. The next New Session form does not start with them. |
| The log of the lines, the rows, and the facts | A copy in the memory of the Session host. So a restart of the engine server finds them again. |

- **Default is no:** a part that reads all Sessions reads only the file, so a new feature does not get an incognito Session by chance. The Session list on disk, the search index, the Search and Prompts pages, the Stats page, the Storage page, the other PCs, and the tools of agents (`find_sessions`, `read_session`, `send_prompt`) never get it.
- **Text from before the toggle:** a Draft that you typed before you turned the toggle on goes out of the side store file at once. The side store overwrites what it deletes (`secure_delete`), and its log file is emptied. A copy of the side store that an update made between the two can still hold that Draft.
- **Logs:** no log line holds its ID, its texts, its folder, or its name. Its Engine has no error log.
- **Pictures:** while an incognito Session is open, the pages keep no picture in the cache of the browser.
- **Storage of the browser:** a page never writes its ID there, also not with the place of the Session list that a reload keeps.

### Start

- **Toggle:** "Incognito" with a ghost icon, next to "+ Name" and "+ Extra folder" in the New Session form. It is off in each new form. When it cannot be on, a click shows the reason below it.
- **Other ways:** "New incognito Session" in the menu of the + button of the Tabs and of the New Session button (right-click), Ctrl+Shift+N, and `/incognito`. In a New Session form, `/incognito` switches the toggle. In a Session, it opens a new incognito form in the same Project.
- **Worktree:** a new worktree stays on the PC, so the toggle changes it to the main folder, and "New worktree and branch" is off.
- **On another PC:** with another PC under "Runs on", the toggle is off and says why: that PC would keep the Prompts that wait for it.
- **Older Session host:** after the update that brings this feature, the toggle asks for one Full restart, because the running Session host cannot keep the facts yet.

### Look

The ghost icon shows it at each place: in the Tab, in the row of the Sidebar, in the Session list and the bar of the phone, and in the chat header as the chip "Incognito". The Prompt box has a black ground and a dashed edge, also in the form. The Session has one name, "Incognito Session", also when you gave it a name in the form: that name shows only in its Tab and its row.

### End

- **Its Tab is its life.** It ends when no Tab of the window where it started holds it. A close asks one time: "End the incognito Session? Nothing of it is kept." A phone or a window that shows it too does not hold it.
- **An extra window** that closes gives the Tab to the main window.
- **"End the incognito Session…"** in its Session menu ends it from each window and from the phone.
- **After the end** it is not in "Reopen closed Tab", not in the Archive, and not in Search.
- **When its Engine stops** (a crash of the Engine, or a login that ended), the Session is over: "This incognito Session is over, because nothing was kept to start it again. You can read it until you close its Tab." The Harness never starts it again. An idle Engine of an incognito Session does not stop by itself.

### What it lives through

| Event | The Session |
|---|---|
| Reload of the page, a second window, a phone that comes and goes | Lives |
| Restart, crash, or update of the engine server | Lives. A Prompt that waits in the Queue is kept too. |
| Quit, Full restart, an update that changes the Session host | It ends. The bar names it and waits for it as for a busy Session: "incognito: it ends, and nothing of it is kept". The Full restart that an update starts by itself waits until it ended. |
| Crash of the Session host or of the PC | It is gone. The next start removes its folder. No Tab of it comes back. |

### What is off

An action that needs a transcript, or that keeps something, does not show, or it says why it is off. The engine server refuses it too.

| Off | Reason |
|---|---|
| Fork, Rewind, Edit of an earlier Prompt, Move to Project, Delete, Open in the Claude app, Terminal fallback, Session bundle | There is no transcript file. The Markdown export works: you save it yourself. |
| Pin, Archive, Unimportant, Rename, a link to the Session or to a message | Nothing keeps them. |
| Terminal pane, dialog runs, Open in Rider with the old text | They write a file. |
| Keep going, Keep warm, a Budget, Admin mode, Remote Control | It must not run on by itself, the Admin helper writes a log, and Remote Control shows the Session on claude.ai. |
| Harness tools, the Harness plugin, directive lines, made names, "Always allow" | They write something of the Session, or they reach other Sessions. |

### Alerts

Its Alerts say only "An incognito Session needs you", "An incognito Session finished", or "An incognito Session stopped with an error", with no Project and no text. The Inbox keeps no row of it after the end. Another PC and the phone app get no Alert of it.

### Proof

`test/smoke/incognito.spec.ts` runs a Session with tools, a Subagent, a picture, a question, and an error on the fake Engine, which writes the same files as the real one. The Session works in a folder that the Harness never saw, and the name of that folder holds the secret word too. Then the test looks for the word and for the Session ID in each file below the test folder: the data folder, the Claude folder, the home folder, and the temp folder. There is no hit outside the folder of the Session while it runs, and no hit at all after the end, after a kill of the engine server, and after a crash with a new start. The test also compares each table of the side store with its rows from before the Session, because a mode or a time holds no secret word.

## Later seams

| Later item | What v1 keeps, so that it needs no rewrite |
|---|---|
| Multi-device and Android (item 16) | The side store records the Device of each Session. Each usage row stores its PC. A bundle carries the Device and the Fork link, and an import keeps the Session ID. |
| An import that adds the new turns of a bundle to an existing Session (item 16) | The import keeps the Session ID, the `uuid`s, and the message IDs, so a merge can match the lines. |
| Missing folder recovery: fork a Session into another folder | It uses the same `forkSession()`. |
| Message navigator | It is a good place to pick a fork point. "Fork from here" already works on any Prompt, turn end, or side path message. |
| Nested Sessions: child Sessions that the Harness starts | The Fork tree and the nested rows already show child Sessions, so they show with no change. |
| Partial summarize, rewind past `/clear` | The rewind menu is a Harness menu, so new options join it. |
| Worktree cleanup | The side store records each worktree that the Harness makes: path, branch, Session, and time. The cleanup of the Claude app is a reference. |
| Project purge (`claude purge`) | The Storage page has Project rows, and the core Delete already takes all Session files of a Session. |
| Pop-out windows | The seen rule names a focused window, so each window applies it on its own. |
| `/cd` | The Project rule already follows the `relocated` lines that `/cd` writes, and the Session folder is the folder of the last `relocated` line. So a Session that `/cd` moves shows under its new Project. |
| Auto-archive, with the PR tools | Archived is a Mark in the side store, and a new Prompt unarchives the Session. So a rule can set the Mark with no change to the Sidebar. |

Sources: [#18](https://github.com/HaroldasKogstas/Harness/issues/18), [#23](https://github.com/HaroldasKogstas/Harness/issues/23), [#30](https://github.com/HaroldasKogstas/Harness/issues/30), [#16](https://github.com/HaroldasKogstas/Harness/issues/16), [#12](https://github.com/HaroldasKogstas/Harness/issues/12), [#22](https://github.com/HaroldasKogstas/Harness/issues/22), [v1 cut](../../v1-cut.md).

## Check before coding

| Fact to check | Fallback |
|---|---|
| Whether SDK 0.3.312 Sessions write the AI title by themselves. `sdk.d.ts` says that a new Session makes one from the first user message, unless `title` is set. The app transcripts since September have no `ai-title` lines, because the app writes its own names. | Call `generateSessionTitle(prompt, { persist: true })`. It is in `sdk.mjs`, but not in the public types. |
| The parent chain of a CLI in the Rider terminal (`claude.exe` < shell < `rider64.exe`). Rider did not run during the check. | If the chain does not show `rider64.exe`, Rider Sessions show as CLI. |
| The registry: its format has no docs. The facts come from the Claude Code 2.1.310 binary. A live registry write of a CLI Session was not seen, and `claude agents --json` did not run on the real `~/.claude`. | The tolerant reader, with `claude agents --json` as the fallback and the cross-check. |
| Whether Harness Engines (entrypoint `sdk-ts`) write registry files, so that the Claude app, the agent view of the CLI, and VS Code see Harness Sessions as open. | The open-elsewhere rule of the Harness does not need it. If they write none, the other programs cannot see that the Harness has a Session open. |
| Whether a running Engine writes its old name again after `renameSession()`. | If it does, a rename of a Session with a running Engine goes to that Engine as `/rename <name>`, so the Engine writes the new name itself. |
| A rewind with `resumeSessionAt` that appends to the same transcript. | If the Engine writes a new transcript instead, the Harness rewinds the app way. The side store chains the transcript IDs of the Session, as it does for app rewinds. So the Session keeps one Session ID for its Tab, its Marks, and its side store rows, and the older transcripts fold in as side paths. |
| A Fork from a message on a side path. | If `upToMessageId` cannot name a side path message, "Fork from here" is off on side paths. |
| Where the transcript of a Fork goes when the Fork runs in a new worktree. `forkSession()` writes into the project folder of the source, and the resume lookup should find it there through its worktree step. | The resume also finds an ID that exactly one project folder holds, and a Fork ID is new, so that step finds it. If the resume still fails, the Fork stays read-only with a banner that says that it cannot resume here, as an import that cannot resume. The Harness never moves the transcript. |
| Whether `forkSession()` keeps `message.id` on the copied replies. The SDK code copies `message` unchanged, so it should. The usage record counts each reply once per `message.id`. | The usage record skips the copied part of each Fork, up to its last copied message. |
| Whether `forkSession()` writes `forkedFrom` (`{sessionId, messageUuid}`) on each copied line. The SDK code suggests it. | The side store stays the record of the link. |
| A resume of an imported Session after a move to another folder or PC. The facts come from the code of Claude Code 2.1.312, not from a run. | If the resume fails, the imported Session stays in the Harness, read-only, with a banner that says that it cannot resume here. Fork and export stay on. The import never changes the files to make the resume work. |
| A copy whose lines carry the changed `sessionId`. | If a copy does not resume, the import offers no copy. Only "Open the existing Session" stays for an ID that is already there. |
| A bundle from another Claude account (thinking signatures). | If the API refuses the old thinking, the imported Session stays read-only with the banner of an import that cannot resume. Export stays on. |
| A bundle from a newer Engine on an older Engine. | If the resume fails, the same read-only banner shows, and it names the Engine version of the manifest and the Engine version of this Harness. |
| Auto memory: a resumed Session keeps the system prompt of its first request, with the old memory path, until a compaction. | None. The old path stays until a compaction. |
| `claude --desktop --resume` on an imported Session. | Open in the Claude app may fail for an imported Session. |
| The project folder name of a target folder whose name is longer than 200 characters. Claude Code then uses a hashed name. | The import refuses such a target folder. |
| The Recycle Bin helper (a C# process on the .NET Framework of Windows, with `IFileOperation` and a progress sink): its sink stops exactly the items whose `PreDeleteItem` flags lack `TSF_DELETE_RECYCLE_IF_POSSIBLE`, and no other item. This check also tells, before each move, whether the bin can take the file. | Until the check passes, the Delete moves no file, because it never deletes a file for good. If the sink cannot do it, the helper checks each file before the move instead: its drive has a bin, the bin does not delete at once, and the file is smaller than the largest size of the bin. A Session with a file that fails the check stays, and the Delete tells you. |
| How a restore from the bin looks to the file watcher while the Harness runs. | The stat pass of the watcher finds the restored files. |
| Which of the per-Session folders Claude Code 2.1.312 writes, and their exact names. The docs also name `image-cache/<id>` and `dev-mods/<id>`. | The Delete takes every file and folder named by the Session ID that exists. |
| Whether Claude Code writes a last line, such as `cost-state`, when an idle Engine ends. | The Delete stops an idle Engine before the move. |

Sources: [#16](https://github.com/HaroldasKogstas/Harness/issues/16), [#18](https://github.com/HaroldasKogstas/Harness/issues/18), [#21](https://github.com/HaroldasKogstas/Harness/issues/21), [#23](https://github.com/HaroldasKogstas/Harness/issues/23), [#30](https://github.com/HaroldasKogstas/Harness/issues/30), [ADR 0004](../../adr/0004-forks-and-rewinds.md), [ADR 0005](../../adr/0005-open-elsewhere-read-only.md), [ADR 0009](../../adr/0009-session-bundles.md), [ADR 0010](../../adr/0010-deletes-by-hand-to-the-recycle-bin.md), [live-state.md](https://github.com/HaroldasKogstas/Harness/blob/research/live-state/docs/research/live-state.md), [session-export.md](https://github.com/HaroldasKogstas/Harness/blob/research/session-export/docs/research/session-export.md).
