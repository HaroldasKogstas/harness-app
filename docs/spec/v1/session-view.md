# Session view

The Session view is what a Tab shows for its Session: the chat view with its Prompt box, the Diff pane, and the terminal pane. This file also covers the docked cards, the Queue, the Draft, the dialog runs, and the Terminal fallback. The window regions, the Tab with its lock and its banner, and the Session menu are in [Window, Tabs, and Sidebar](window.md). Session data, Forks, and the rewind menu are in [Sessions and their data](sessions.md). [Settings and keys](settings-and-keys.md) is the table of record for every setting and key.

## Chat view

The chat view shows the transcript of one Session, live. It uses variant D "Mix" of the chat view prototype. A finished Turn shows its reply first. Its thinking, tool calls, and subagents fold into a Work line above the reply. Permission prompts, questions, and plans dock as cards above the Prompt box. The task list is a card above the docked area. While the Session does something, the Activity line shows above the Prompt box.

The chat view replaces the Immersive view of the old searcher. So it shows each item of that view: Prompts, slash commands, task notifications (as reports), interrupts, the compaction marker and summary, Claude's text, thinking, tool calls with an error mark, tool results, and images. The "Expand all" of that view is the Verbose view. The chat view also shows what that view drops: the work of subagents, command output, and API errors.

Sources: [#28](https://github.com/HaroldasKogstas/Harness/issues/28), [#19](https://github.com/HaroldasKogstas/Harness/issues/19), [GLOSSARY.md](../../../GLOSSARY.md) (Chat: Work line, Transcript view, Subagent), [prototype/chat-view](https://github.com/HaroldasKogstas/Harness/tree/prototype/chat-view/prototypes/chat-view) (variant D, never merged).

### Layout

Variant D takes the Turn layout, the cards, the task list, and the subagent lanes from variant C "Focus". It takes the rows from variant A "Inline": Prompts, slash and `!` commands, the Queue, thinking, tool calls, diffs, notices, compaction, fork marks, side paths, and the row actions. The rows are the framed rows of the H12 style. The style values of each chat part are in [Chat parts](window.md#chat-parts).

- **Chat column, from top to bottom:** the chat header, a banner (only for a Session that is open elsewhere or in the Terminal fallback), the strip items of Extensions (none by default), the scrolling transcript, the Task list card, the Activity line, the docked area, and the Prompt box. The docked area holds the open card, the Folder trust question, the Continue banner, and the notes above the Prompt box. The terminal pane opens under the Prompt box. The Diff pane opens to the right of the chat column ([Window layout](window.md#window-layout)).
- **Chat header:** the Project and the branch on the left. A click on the branch opens the Git page at the Repo of the Session, in the All Commits view at the HEAD commit ([Place](git.md#place)). On the right: the Transcript view switch (Normal, Thinking, Verbose), the Find button, the diff chip, the Terminal button, the rail button, and a "…" button that opens the Session menu ([Session menu](window.md#session-menu)).
- **Width:** the text, the docked card, and the Prompt box share one column. Its width is the Prose width setting: 800 px of text, or Full.
- **Wrap:** in a narrow chat, such as a narrow Tab group, the text wraps to the width of the chat (setting "Wrap text in a narrow chat", on by default). Off: the rows of the chat keep at least the width of 800 px of text, and the chat scrolls sideways when it is narrower, as a code editor does without soft wrap. The chat header and the Prompt box keep the width of the chat. "Wrap text" in the Tab menu sets the same setting.
- **First row:** a faint line with the start of the Session and its Origin, for example "Session start · Thu 2 Oct 14:40 · started in the CLI (2.1.286)".
- **Latest:** when you scroll more than 500 px up from the end, a "Latest" button shows above the Prompt box. A click goes to the end.
- **Untrusted text:** Session text holds tool output, web pages, and file content. So Markdown renders with no raw HTML, through a sanitizer. Web links open in the default browser ([ADR 0003](../../adr/0003-harness-stack.md)). A link to a local file is a link too: a click on a link to an image opens the image in the full view of the Harness ([Turn files](#turn-files)), and a click on a link to any other file opens it by the Open rule (a safe type opens in its default app, any other type is selected in Explorer), and a right-click opens the file menu ([Turn files](#turn-files)). A link to a file that does not exist shows faint and does nothing. The link resolves a relative path against the Session folder ([Session folder](sessions.md)), and it accepts `C:\...`, `C:/...`, and `file:///C:/...`. A UNC path (`\\server\share\...`) or a device path (`\\?\`, `\\.\`) stays plain text, and the Harness never loads, opens, or stats it, because Windows sends the NTLM hash of the user to the server of a UNC path.
- **File references:** in the reply, the interim replies, and the text between tool calls, a path also becomes a file link when it names a file or a folder that exists: an inline code span whose whole text is the path, or a bare drive path in plain text (`C:\...` or `C:/...`, with no space). The path can be absolute, start with `~`, or be relative to the Session folder or one of its extra folders, and it can end with `:line`, `:line:column`, or a line range `:line-line` (the link opens at the first line). The path can also start with an environment variable: `%NAME%` (cmd), `$env:NAME` (PowerShell), or `$NAME` and `${NAME}` (bash). The engine server reads the value from its own environment and runs no shell. A name that is not set, or a value that is not a drive path, gives no link. In bash, `$HOME` is the home folder when it is not set, as in Git Bash. A Git Bash path with a drive letter counts too: `/c/work/demo` is `C:\work\demo`, and `/tmp` is the `TEMP` folder, as in the default mounts of Git for Windows. A plain-text path can also start with `%NAME%` or `$env:NAME`. The bash forms and the Git Bash paths count only in a code span or a Markdown link, because in plain text a price such as `$20/mo` looks the same. Each other path that starts with `/` or `\`, such as `/mnt/c/...`, `/usr/...`, or `\\?\...`, stays plain. The link text stays as the reply wrote it, and hover shows the full real path. A Session can work in a Repo outside its Session folder. So a relative path that exists in none of these folders also counts when it exists in exactly one work folder: the Repo root of a file that the Session wrote, edited, or read in its tool calls up to that reply. A bare name such as `.playwright-mcp` counts when it exists in the Session folder. A bare file name such as `REPORT.md`, in a code span or in plain text, also counts when exactly one file with that name is among the files that the Session wrote, edited, or read in its tool calls up to that reply. Else it counts when exactly one folder that the same text links holds a file with that name, as in "Folder: `out/samples`. `samples.md` lists the values." No such file, or two files with that name, give no link, because a wrong link is worse than no link. The engine server decides: it marks each such text in the chat view model with the full path, a folder mark, and the line. It checks at most 64 paths for one text block and keeps each answer for 2 seconds. A path that does not exist stays plain code or plain text. The link keeps the code look, with a small file or folder icon in front, and an underline on hover. Hover shows the full path. A click or a double-click opens it: an image in the Large view, a folder in Explorer, and any other file by the Open rule. A double-click opens it once and selects no text. A right-click, the menu key, or Shift+F10 on the focused link opens the file menu ([Turn files](#turn-files)). Tab moves the focus to the link, and Enter opens it.

Sources: [prototype/chat-view](https://github.com/HaroldasKogstas/Harness/tree/prototype/chat-view/prototypes/chat-view) (`index.html`, `variants/a.js`, `variants/c.js`), [#13](https://github.com/HaroldasKogstas/Harness/issues/13), [#32](https://github.com/HaroldasKogstas/Harness/issues/32), [ADR 0003](../../adr/0003-harness-stack.md).

### Turn files

- **Which files:** under the reply text, before the Turn footer, each Turn shows the files that it sent (`SendUserFile`), the image files that its reply links, and the existing image files that its reply names as a file reference ([Layout](#layout)). Each path shows once, in the order of its first use. The data comes from the transcript, so it works for every Session.
- **Images:** a large preview with its name, under the caption that Claude sent with it. The default size is up to the width of the chat column and 400 px high, with the aspect kept, one under the other. The engine server reads the pixel size from the file header, so a preview keeps its box while it loads and the chat does not jump. A file that does not load shows a quiet box with its name. A click shows the image at full size over the window, fit to the window, with Open (default app) and Show in Explorer, and with arrows between the images of that Turn. Esc or a click outside closes it. The second click of a double-click does not close it.
- **Size:** Ctrl+mouse wheel over a preview makes all previews bigger or smaller in steps (100 to 1000 px high). Over a preview, it does not zoom the window or the main area. The size is the setting Image preview height ([Settings](settings-and-keys.md#settings)).
- **Other files:** a card with the name, the size, Open, and Show in Explorer. A file that does not exist shows faint, with "Not found".
- **Load:** a preview asks the window shell for a thumbnail (`nativeImage.createThumbnailFromPath`) at the shown size times the pixel ratio, at most 2,048 px. The window shell checks the path again: a local drive path only, an image type of the safe list. The UI keeps each thumbnail by path, size, and file time, and asks again only for a bigger size. With no window shell, or when the call fails, the preview loads the full file from the engine server, lazily. The full view loads the full file. The engine server sends a file only when the Session sent, linked, or named it as a file reference, with the token rule of the other routes, and never for a UNC or device path, a folder, or a file over 50 MB (`413`). The URL carries the file time (`&v=`), so a new file with the same name shows the new picture.
- **Menus:** as in the Claude app. A right-click on an image preview, in the files block or the full view, shows Copy image and Save image; then Attach as context and Copy ▸; then Show in Explorer. A right-click on a file link in a reply, also a link to an image, shows Attach as context and Copy ▸; then Open in ▸; then Show in Explorer. Copy ▸ holds File (Folder for a folder link), Absolute path, Relative path (from the Session folder), and Filename. File puts the file itself on the Windows clipboard (`CF_HDROP`, as Ctrl+C in Explorer), so a paste in Explorer copies the file and a paste in a chat app attaches it. A click on the row Copy does the same as File and closes the menu; a hover or the Right arrow key opens Copy ▸. The window shell runs the Explorer window helper (`explorer-window.exe copy <path>`) for it; a test instance writes `file: <path>` to its dev clipboard file, and the helper does not run. A file that is gone gives "This path is not there". Open in ▸ holds Default app (the Open rule) and Rider; Rider opens at the `:line` of the reference, and a folder has no Rider item. Save image uses the native save dialog. Copy image goes through the window shell; a test instance writes it to its dev clipboard file.

### Kinds of message

| Kind | How it shows |
|---|---|
| Turn | The Work line on top. Then the reply in full: Markdown, 14 px. Then the files of the Turn ([Turn files](#turn-files)). Then the Turn footer: the model, the effort, the time of the reply ("done 14:05", see [Message times](#message-times)), and the tokens, with "Fork from here" and Copy, such as "Opus 5.5 · high · done 21:45 · 567 tokens". The model and the effort come from the last reply line of the Turn (`message.model` and `effort`), so the footer shows the effort that was in force for that reply, for each Origin. A transcript that does not record the effort, such as an older one, shows no effort. A hover on the model shows the full model ID, and "fast mode" when the reply line has `usage.speed` `fast`. A Turn that you stopped or that an API error ended also gets the footer when it wrote text. A Turn that changed files ends with a link such as `3 files +40 −2`. The link opens its Turn diff in the [Diff pane](#diff-pane). |
| Code block | A box with a head line: the language (or "text"), Wrap, Line numbers, and Copy. Copy shows on hover and on focus. Wrap and Line numbers show the same way while they are off, and they stay in the accent color while they are on. Each is one setting for all snippets ([Settings](settings-and-keys.md)): a click changes every snippet at once, and the choice stays. By default the code scrolls to the side and does not wrap, so aligned text stays aligned. With Wrap, a long line wraps, and a wrapped line keeps one number. Without Wrap, the numbers stay at the left edge when the code scrolls to the side. Copy and a copy of selected text never contain the line numbers. The output of a Read tool call is a snippet too: it shows the file text with the line numbers of the read part, so a part from line 125 starts at 125. A system reminder at the start or the end of that output, such as the age note of a memory file, shows apart as a dim note above the snippet. A block with a language gets syntax colors from the theme. A block of more than 20,000 characters, and each block of a reply that still streams, stays plain. |
| Table | A table wider than the column scrolls to the side in its own box. A cell wraps only between words. |
| Work line | `Worked 9m 57s` and chips: the tool calls, the thinking count and time, the tokens, and the errors in red. At the right end, the subagents chip ("5 subagents", it opens the [Subagent list](#subagent-list)) and the files chip (it opens the Turn diff). The tokens chip, such as "52.1k tokens", counts the output tokens of the work of the Turn: the output tokens of the main agent in the Turn (the same count as the Turn footer) plus the output tokens of each subagent that the Turn started, with the subagents that those subagents started. The count of a message is the largest `usage.output_tokens` of its lines, and the count of a subagent is the sum of the messages of its file under `subagents/`. A hover splits the count: the main agent, the subagents, and the cache reads (`cache_read_input_tokens` of the same messages). The Work line of the running Turn shows `Working 1m 12s` and the tokens, with the live output tokens of the main agent. An open card changes the head to `Waiting for you`. The [Transcript views](#transcript-views) decide if a Work line is open. A text for you and a [Question box](#question-box) stay in view under a folded Work line. What Claude does now shows in the [Activity line](#activity-line), not in the Work line. |
| Prompt | A bubble on the right (H12). Thumbnails, file chips, and the audio player sit above the text. The images of a Prompt of the Claude app or the CLI show as thumbnails too: the engine server sends them from the transcript by the Session, the line, and the index. A Prompt with only images shows no empty bubble. Under the bubble, always: the time (see [Message times](#message-times)). On hover: Fork ("Fork from here"), Rewind (the rewind menu), and Copy. A Prompt of more than 5 lines folds, with "Show the full Prompt". The link shows only while text is hidden. It checks again when the text wraps in a new way, such as after a resize or a zoom change. A paste chip fits in one line, so 5 lines with a chip do not fold. Paste chips stay chips, and a click opens their text. A Prompt of Diff comments shows one block for each comment: the path and the lines, the quoted lines, and the comment text. |
| Slash command | A mono bubble. Its output is one faint line under it: the first line of the output. A click opens the rest. Copy shows on hover. |
| `!` command | A mono bubble with an orange `!`. Its output is a dark block under it, with the time and the folder where it ran. The block has the max height of tool output and scrolls. Copy shows on hover. |
| Queue | Gray dashed rows at the end of the chat view, under the line "Queue · Claude reads these after the tool calls that run now". Each row has a drag handle, Edit, Send now, and Remove. At a Limit, a row shows "waits for tomorrow 02:00 AM", with the day of the reset ([Reset time](search-and-stats.md#limits)). |
| Thinking | One faint line, "Thought for 6s". A click opens the text as Markdown, if the transcript has it, with Copy. |
| Tool calls | Calls in a row share one framed box. Each call is one line: the icon, the name, the argument, and the result (`212 lines`, `6 matches`, `exit 1`). A click opens the output, with Copy on hover. An MCP call shows its server name. ToolSearch and MCP resource reads are faint. |
| Live output | A running Bash or PowerShell call shows its last 5 lines, live. |
| Errors | The line turns red, and the error text stays open under it. |
| Diffs | An Edit shows its diff open under its line: line numbers, red and green, and "Show all N lines" after 12 lines. A Write of a new file shows its first 6 lines. A click on an inline diff opens that file in the Turn diff. The diff chip in the chat header shows the counts of the Session diff, or a dim "No changes". |
| Images | An image from a tool shows as a thumbnail under its line. The images of a Prompt show above it. A click opens the large view, with arrows ([Attachments and previews](#attachments-and-previews)). |
| Task list | The Task list card sits above the Activity line and the docked area, so it never scrolls away. It shows while a task is not completed, or while a Turn runs and a list exists. Its header says "Task list 2 / 6". Each task is one line: a check when completed (muted), a turning ring in the accent when in progress (with a tint, and a still ring with reduced motion), and a dashed ring when pending. About 8 rows show, the rest scroll, and the task in progress stays in view. A click on the header folds the card to one line with the task in progress; the fold stays for the Session while the app runs. While a card docks, or when the chat view is shorter than 360 px, the card shows folded, and a click opens it for that moment. The engine server builds the list from the calls of the main thread, not of Subagents: TaskCreate, TaskUpdate (a `deleted` status removes the task), the result of TaskList, TodoWrite, and the plan tools of the Claude app (`update_plan` with `items`, `advance`, `done`, and `start`; `wrap_up` completes every step). A TaskCreate after every task is completed, or with an ID that is in the list, starts a new list. In the Work line, each update is one line, such as "Tasks updated · 2 of 7 done · now: <task>". |
| Permission prompt, question, plan | A card with a neutral border docks above the Prompt box, so it never scrolls away. The Prompt box stays, to type another answer. An MCP form uses the question card frame, and a goal proposal uses the plan card frame ([Docked cards](#docked-cards)). |
| Question box | Each question that the main agent asks you (`AskUserQuestion`) stays in the chat as a box at the place of the call, in each view ([Question box](#question-box)). |
| Subagent list | A click on the subagents chip of the Work line unfolds a list under the head of the Work line, and a second click folds it. Verbose shows it open. One row for each subagent of the Turn, in the order of their start: the name (the `description` of the Agent call) and the type (`subagent_type`), the model, the time, the tokens, the tool calls, and the state: done, failed, stopped, or working. A row that works counts its time live. The model is the last model of the subagent file, else `resolvedModel` of the result, else the `model` of the call. The time and the tool calls come from the `toolUseResult` of the Agent call (`totalDurationMs`, `totalToolUseCount`), else from the task notification of a background subagent (`duration_ms`, `tool_uses`), else from the subagent file. The tokens are output tokens, as on the tokens chip; a hover shows the context at the end (`totalTokens` or `subagent_tokens`). The state of a background subagent comes from its task notification (`completed` is done, `failed` is failed, `killed` and `stopped` are stopped); a subagent with no result and no notification in a Session that does not run is stopped. A number that the transcript does not give shows a dash. |
| Subagents | One lane for each subagent: the name, the subagent type, a bar of its tool uses, the tokens (output tokens, the same number and the same dash as the [Subagent list](#subagent-list), with the context at the end in its hover), the time, and a live dot or a check. A running lane also shows `now: <tool call>`. A click opens its tool calls under the lane. A background subagent or a background shell call runs until a task notification names its call. When the Session does not run and has no background task, it counts as finished, also with no notification. |
| Subagent reports | A folded line: "<name> reported back". A click opens the report. A report is never a Prompt. |
| Child Session | A line: "Started the child Session <name>", its Session state, and Open. |
| Messages from other Sessions | A quote block with the sender, its relation (such as "child Session"), and the text. A `user` line with plain text that is no Prompt and no other kind shows the same way, with the program as the sender: "the Claude app", "the Harness", or "Claude Code". Examples: the task of an app side session, and an old CLI line with no `origin`. Such a line that starts with `<system-reminder>` stays hidden. |
| Notices | Bars with a colored edge: an API error with its retry ("attempt 2 of 10"), a Limit and its reset time, a hook that blocked a tool, and a model switch after a flagged message. Hook runs show only in Verbose. The Limit notice has its options ([Limit notice and Continue banner](#limit-notice-and-continue-banner)). A Sign-in notice has Sign in ([Sign in](#sign-in)). |
| Local notices | A small mono box in the middle, such as "Keep warm is off." or the answer of a slash route, some with buttons. A local notice comes from the Harness, not from the transcript. It is a row of the chat: it sits after the row that was the last row when it came, and newer rows come under it, so it scrolls up with the chat. A notice that comes while a Turn runs and has no reply text yet sits inside that Turn, under its Work line: the Work line goes on above it, and the reply and the files of the Turn come under it. It keeps that place after the Turn ends and after a Tab switch. A notice that comes after a Prompt and before the row of its Turn waits at the end until that row comes. While the end of the chat is not loaded, a new notice waits at the end. A notice whose row is above the loaded part does not show. The window keeps the last 50 notices of each Session while it runs; a reload clears them. On the New Session page, the notices stay above the Prompt box. |
| Interrupt | A faint line: "Interrupted by you · 22:06". |
| Compaction | A divider: "Conversation compacted · 349.1k → 19.3k tokens · 2m 1s · manual", with the summary folded. "Compacted while idle" is a small line under it. |
| Fork marks | A chip in the middle of the chat view. In a Fork: "Forked from <source> here, at <fork point>", with "Open the source here". In the source: "N Forks from here", with a list of the Forks. The marks come from the Fork links of the side store ([Forks and rewinds](sessions.md#forks-and-rewinds)). |
| Side path | A dashed box, folded: "Side path · N messages that a rewind left at 21:58", with "Fork from here". When it is open, its messages are dim, and each one keeps "Fork from here". |
| Special tool cards | A file that Claude sends: a thumbnail, the name, the size, Open, and Show in Explorer. An Artifact: a link card. Findings, workflow progress, and Monitor events use the same card frame. |
| Issue and PR links | `owner/repo#123` is a chip that opens in the default browser. |
| Spinner | The spinner of the Activity line and of the task in progress: by default a red-orange dot in a breathing halo, the live look of the Running dot and the Map core. The Spinner animation setting picks another animation of the library ([Motion](window.md#motion)). With reduced motion, it shows the static form of its animation. The Activity line also shows a random phrase ([Activity line](#activity-line)). |

**Placement:**

- The Work line of a Turn holds its thinking, its tool calls, the text that Claude writes between tool calls (with an orange edge on the left), its subagent lanes, its task updates, its child Session lines, its special tool cards, and the notices in the middle of the Turn, such as an API retry.
- The reply is the text that Claude writes after the last tool call of the Turn.
- **Narration:** the Engine can send the text that Claude writes between tool calls only as a short summary, in a thinking block that the server marks as narration (the mark is in the signature of the block). The Harness shows a narration block with text as a text between tool calls, not as thinking. The full text never comes.
- **Open question:** while a text for you or a reply in an earlier Turn asks something, and you sent no Prompt after it, one line above the Prompt box says "Claude asked you a question in an earlier Turn." Its Show button goes to the newest such text. A text asks something when a line outside code ends with a question mark, or when a line names questions for you ("Questions:", "Open questions", "two questions for you"). A [Question box](#question-box) does not count. The line goes away when you send a Prompt, a slash command, or a `!` command.
- Between the Turns are the Prompts, the slash and `!` commands, the subagent reports, the fork marks, the side paths, the compaction divider, the placeholder rows, and the Queue.
- A notice that stops a Turn, such as a Limit or an API error after the last retry, shows after its Work line. So it stays in view when the Work line folds.
- A message from another Session shows where it arrives: in the Work line during a Turn, or before the Turn that it starts.

**Built-in tools:** each built-in tool gets a line (group 34 of the [v1 cut](../../v1-cut.md)):

- The file tools: a diff or a line count.
- The shell tools: live output and an exit code.
- The web tools: the URL or the query, and the sources.
- Agent and Workflow: lanes.
- SendMessage: a message.
- The task tools and the plan tools of the Claude app: the Task list card.
- EnterPlanMode and ExitPlanMode: cards.
- AskUserQuestion: a docked card while it waits, and a Question box in the chat. A question inside a subagent stays a tool call line.
- The worktree tools: a line. The Environment Module shows the worktree ([Session rail](window.md#session-rail)).
- The timer tools (Cron, ScheduleWakeup): a line with a countdown.
- Skill: a line, with its text in Verbose.
- EndConversation: a notice.

The Markdown export uses the same one-line tool call summaries, such as `Bash(npm test)` ([Export and import](sessions.md#export-and-import)).

Sources: [#28](https://github.com/HaroldasKogstas/Harness/issues/28), [#26](https://github.com/HaroldasKogstas/Harness/issues/26), [#17](https://github.com/HaroldasKogstas/Harness/issues/17), [#18](https://github.com/HaroldasKogstas/Harness/issues/18), [#23](https://github.com/HaroldasKogstas/Harness/issues/23) (point 6), [prototype/chat-view](https://github.com/HaroldasKogstas/Harness/tree/prototype/chat-view/prototypes/chat-view) (placement, labels), [v1 cut](../../v1-cut.md).

### Activity line

The Activity line is always in view while the Session does something, at each scroll position and in each Transcript view. It sits directly above the docked area and the Prompt box, under the Task list card. It is one framed line, 32 px high.

- **A Turn runs:** from left to right: the turning ring; a phrase with an ellipsis, such as "Bamboozling…"; the time of the Turn; what Claude does now with the time that it has run; and the output tokens. What Claude does now is the `description` of the running tool call, else a short form such as "Read src/app.ts", "Search for clock", or "Fetch example.com"; "+2" when more calls run at once; "Thinking" or "Writing" while that block streams; "Waiting" from the Prompt or the last tool result while a block is open and the model has shown no work yet (the same rule as the [Pulse line](window.md#pulse-line), item 3), so a request that the API holds says "Waiting 1m 31s", not "Thinking 1m 31s"; "Thinking" counts from the first sign of work; else the task in progress; else a faint "Waiting for Claude". This text gets the room that is left, and an ellipsis cuts it. When the line is too narrow, the phrase gives up its room first, and an ellipsis cuts it, so what Claude does stays in view. A hover shows the full text.
- **Output tokens:** the exact count of each message that ended, and for the message that streams, its streamed characters of text, shown thinking, and tool input, 4 characters for each token, plus the live estimates of its hidden thinking, until its exact count comes. So the count grows while the [Pulse line](window.md#pulse-line) moves, also in hidden thinking. At the end of a message, the exact count takes the place of the estimate.
- **Phrases:** the Harness picks a phrase at random when the Turn starts, and again every 10 seconds. It never picks the same phrase two times in a row. The Activity phrases setting holds the list. With an empty list, the line starts with what Claude does now.
- **Claude waits for you** (a permission prompt, a question, or a plan card is open): "Waiting for you", the wait (such as "allow `git push`?" or the question), and the time of the Turn. It has no ring and no phrase.
- **Background tasks run after the Turn:** the ring, the count, and the names of the tasks, such as "4 background tasks: Run the merge gate · Design the Git page · +2". The line shows as many names as fit, at least one, and "+N" counts the rest. A hover shows all names.
- **Background tasks run during the Turn or a wait:** a count chip at the right end of the line, such as "+2 tasks".
- **Task list:** a click on the line, or on the count chip, opens the task list above the line. Enter with the focus on it does the same. The list has one row for each background task: its kind (Shell, Subagent, Workflow, Monitor, Loop, or Task), its title, the time that it has run, and its newest output line when the Harness has it. A row has Stop when the Session can stop that task: a Harness Session stops it through its Engine, as the Background tasks part of the Session rail does. A click on a row goes to the tool call of the task in the chat. A task with no known tool call opens the Background tasks part of the Session rail, where a shell task shows its output. The list updates live. It closes with Esc, with a click outside it, and when no task runs.
- **One source:** the count, the names, and the list come from one list of the engine server, so they never differ. A Harness Session takes the running tasks of its Engine, with the title of the task, and the output tail and the tool call that the transcript has for it. A Session of another program takes the background calls and the background Subagents that still run in its transcript: the title is the `description` of the call, else the command; the newest line is the last line of the output file of a shell call, or the tool call that a Subagent runs now. The Harness cannot stop the task of another program, so its rows have no Stop.
- **Thinking video:** while a Turn runs, the Thinking video setting plays a 2 s clip of the film Whiplash in code characters, in a loop at 24 frames a second. "Behind the chat" (the default) shows it behind the whole chat view, faint: the header, the transcript, and the footer with the Activity line and the Prompt box. The whole chat view then has the window background color. The header has a backing in that color. In the transcript and on the Activity line, the backing is only behind the text and the filled parts, so the space between the rows shows the clip with no dark layer. The Prompt bubbles, the code blocks, the tool output, the boxes of the Work lines and the notices, and the Activity line have a fill. The Thinking video backing shape setting sets the backing of the other text. "Box behind each reply" (the default) gives the text of each reply one box, with the padding, the border, and the corners of a Prompt bubble. Each other line of text gets its own small box: "Session start", the time under a Prompt, the model line under a reply, and the lines of tool notes, hooks, tasks, child Sessions, compactions, and interrupts. "Halo around the letters" gives each character of text a soft dark edge, and no boxes. The Thinking video backing setting gives the opacity of the fills and the boxes: 40% by default. The halo has two and a half times that opacity, at most 100%. Faint text, such as the time and the model line under a reply, shows in the muted color, so it stays easy to read on the bright parts of the clip. The Prompt box stays solid. The Thinking video fit setting sets the size of the clip there: "Fill the area" (the default) covers the whole area and cuts what does not fit, "Show the whole clip" shows all of the clip with empty bands, "Match the width" makes the clip as wide as the area, and "Match the height" makes it as high as the area. "Above the Activity line" shows a block 200 px high, with the clip in small characters. It fades in after 300 ms, so a short Turn shows nothing. While Claude waits for you, it does not show. With reduced motion, it shows one still frame.
- **Agents running video:** while the Session has at least one subagent that runs, the Agents running video plays in place of the Thinking video, also while Claude thinks. It is a 13.7 s clip of the animation The Shoebody Bop in code characters, in a loop at 15 frames a second, with the look, the place, the fit, and the backing of the Thinking video. A subagent counts while its Agent call has no result, and a background subagent counts until the Engine says that it ended, also after the Turn ends. When the Thinking video is Off, the clip shows behind the chat. When the last subagent ends, the Thinking video comes back if the Turn still runs. At a change of clip, the new clip fades in over the old clip, and the old clip then goes. When the Agents running video setting is off, the Thinking video shows as before.
- **Compaction runs** (a Harness Session): the ring, "Compacting the conversation…", the time of the Turn, and the output tokens.
- **A Session of another program:** the line shows from the Session state and the transcript: the running tool call of the transcript, else the task in progress. It has no token count.
- **The Session is idle:** no line, and no empty gap.
- **One line:** a title, a command, or a wait text with more than one line shows only its first line, with an ellipsis, such as `cd Assets/UI && python - <<'PY'…`. A hover shows the full text. The same rule holds for each one-line row of the chat view: the tool call line, the Task list, the Queue rows, and the Work line rows. A long text with no space is cut or wraps in its box, and never leaves it.
- **No jump:** the line sits outside the scrolling transcript. When it shows or hides, a chat view at the end stays at the end, and a chat view above the end keeps its rows in place.
- A Harness Session updates the line from the stream. A Session of another program updates it from each transcript line.

### Final replies

After one Prompt, Claude can work for hours. Each task notification, message from another Session, wake-up, or auto-continuation starts a new Turn, and each Turn can end with a short reply. The chat view marks which reply is the answer.

- **The rule:** the engine server looks at the Turns between one Prompt and the next. A slash command and a `!` command also start a new group. The reply of the last Turn is the [Final reply](../../../GLOSSARY.md), when that Turn ended with a reply. The replies of the Turns before it are [Interim replies](../../../GLOSSARY.md).
- **Not yet final:** while the Session runs, waits for you, or has a background task that runs, the Turns after the last Prompt have no Final reply. Their newest reply shows as an Interim reply, with the faint bar. It becomes the Final reply when the Session comes to rest, or when the next Prompt comes.
- **No Final reply:** a Turn that you stopped, that an API error ended, or that was cut off has no Final reply. Its text has no bar and no label.
- **One rule for the bars:** each reply that ends a Turn has normal text and a bar in the left margin, along the full height of the reply text. The bar of the Final reply is strong, and the bar of an Interim reply is faint. So each reply that Claude gave back to you stands out, and the Final reply stands out most.
- **Final reply:** a 3 px accent bar with a soft glow. A Final reply with no Interim reply before it, the normal case, gets the same bar. After Interim replies, "Final reply" in the accent color shows at the start of the Turn footer. With no Interim reply before it, the footer has no label.
- **Interim reply:** a 2 px faint accent bar (`--acc-line`), normal text, and "Interim reply" at the start of the Turn footer.
- **A text for you under a folded Work line:** the same faint bar and normal text as an Interim reply, with no footer and no label. It is no reply, so Alt+PageDown and Alt+PageUp skip it.
- **Your Prompt:** each Prompt that you sent has the same 3 px accent bar with the soft glow at its right side, along its files, its images, and its bubble. So your messages and the Final replies stand out in a long chat.
- The marks stay in the Thinking and Verbose views, at every zoom step, and under the Find hits, because the bar is in the margin, outside the text.
- **Keys:** Alt+PageDown goes to the next Final reply, and Alt+PageUp to the previous one. A Final reply with no Interim reply counts too. An Interim reply does not count. The jump starts at the row at the top of the chat view. The engine server finds the target in all rows, so a jump also loads a part that is not loaded.
- The Markdown export does not change.

### Message times

- Each Prompt bubble and each reply of a Turn shows a small, muted time: the timestamp of its transcript line. The time of a reply is in the Turn footer.
- Format: "14:05" for today, and "Nov 7 14:05" for other days, with the 24-hour clock. A hover shows the full date and time with seconds.
- Work line items and tool calls get no time.

Source: [#218](https://github.com/HaroldasKogstas/Harness/issues/218).

### Docked cards

- **Place:** a permission prompt, a question, or a plan shows as a card with a neutral border. The card docks above the Prompt box, so it never scrolls away. The Prompt box stays under it, to type another answer.
- **Work line:** the head of the Work line of the Turn shows `Waiting for you`. The [Activity line](#activity-line) says "Waiting for you" and the wait, such as "allow `git push`?".
- **Permission card:** "Allow this command?", the tool with the first line of its command or target, the whole input, and the reason. The whole input shows in a box that scrolls: the full command of Bash, the diff of an Edit or a Write (from the diff renderer of the tool cards, else the old and the new text), and each field of other tools. The answers are "Allow once" (1), "Allow for this Session" (2), "Always allow in <Project>" (3), and "Deny" (Esc). "Always allow in <Project>" keeps the rule that the SDK suggests (`destination: localSettings`). "Allow for this Session" changes that destination to `session`. The side store keeps the grants of each Session, and each new Engine of the Session gets them again ([Restarts and reattach](architecture.md#restarts-and-reattach)). When the safety check of auto mode could not judge the call, the reason starts with "Auto mode could not check this call, so it asks you. An allow is for this call only.", and each allow answer allows only this call: the Engine keeps no rule, and the side store keeps no grant.
- **Question card:** "Claude asks N questions" with the time when Claude asked, and the step count (2 of 4) on its right. The time has the form of the times of the chat rows: the time today, the day and the time on an older day. The time comes from the tool call line of the transcript, so it stays the same after a restart of the engine server. The [Question box](#question-box) in the chat shows the same time. The card also has a step chip with the header of each question, the question, and option tiles. The current step chip stands out, and a step with an answer has a check. With one question, the card shows no step count and no chips. Each tile has a radio mark (one choice) or a check mark (many choices), the label, the description, and its number key. The recommended option has a "Recommended" tag. The last tile is "Other": you type your own answer in the Prompt box. Back and Next are buttons at the bottom right. The last question has "Send answers" in place of Next. A tile that you chose shows the chosen look. Back shows the answer of that question again. A click on a step chip goes to that question: a question with an answer, or the first question with no answer. When you come back to a question with an "Other" answer, by Back, by its step chip, or when you pick Other again after a choice, its text comes back into the Prompt box with the cursor at its end, so you can change it.
- **Hover and focus:** the pointer over a tile shows the hover look and does not move the keyboard focus. A click or a number moves the keyboard focus to that tile.
- **Other:** a pick of Other gives it the chosen look. While the Prompt box is empty, the tile shows "Type your answer in the Prompt box". While the Prompt box has text, Other has the chosen look and shows that text, because Enter sends it as the answer. On a multi-select question, a second pick of Other unchecks it. Next and "Send answers" act as Enter: with text in the Prompt box, they send that text as the answer of Other. On a one-choice question, Next waits for the text when Other is picked.
- **Multi-select question** (`multiSelect`): a click, Enter, or a number toggles a tile. Up and Down also reach the Next button, and Enter on it goes on.
- **MCP form** (elicitation): it docks in the question card frame, with one field for each form field, and Send. Esc declines the form. A request for a browser flow opens the default browser.
- **Plan card:** "Plan ready", the plan text as Markdown in a box that scrolls (at most half the window high), and the answers "Approve, auto edits" (1), "Approve, ask before edits" (2), "Approve, clear context" (3), and "Keep planning" (Esc). The card shows "Ctrl+G edits it". Ctrl+G makes the plan text editable in the card. There is no outside editor. The Plan row of the Inbox shows the same plan text ([Inbox events](inbox.md#inbox-events)).
- **Goal proposal** (`/goal`): it docks in the plan card frame, with the goal text and the answers that the Engine offers.
- **Answer in text:** with text in the Prompt box, Enter sends that text as your answer.
- **Several cards:** when more than one card waits, the first card shows with "1 of N" and two arrows that step through the cards.
- **Card state:** a card keeps its step, its picks, and its plan edits while the window runs. So a Tab switch does not reset a card.
- **Open elsewhere:** the chat view shows no card, because the card belongs to the other program.
- **From the Inbox:** a click on an open wait opens its Tab at the card ([Inbox page](inbox.md#inbox-page)).
- **Core:** the core draws the three cards ([ADR 0006](../../adr/0006-core-extensions-and-builds.md)).

Card keys. They work while a card is open. The focus stays in the Prompt box.

| Key | Action |
|---|---|
| Up, Down (empty Prompt box) | Move between the options |
| Enter (empty Prompt box) | Pick the selected option |
| 1 to 9 (empty Prompt box) | Pick the option with that number, but only when the key types that digit. On the Lithuanian layout, the number row types letters, so these keys type into the box. |
| Esc (empty Prompt box) | Say No and stop the Turn |
| Enter, with text in the Prompt box | Send that text as your answer |
| Ctrl+G, on a plan card | Make the plan text editable in the card |

Sources: [#28](https://github.com/HaroldasKogstas/Harness/issues/28), [#32](https://github.com/HaroldasKogstas/Harness/issues/32), [#21](https://github.com/HaroldasKogstas/Harness/issues/21), [#29](https://github.com/HaroldasKogstas/Harness/issues/29), [ADR 0002](../../adr/0002-session-host.md), [v1 cut](../../v1-cut.md) (group 9, Elicitation), [prototype/chat-view](https://github.com/HaroldasKogstas/Harness/tree/prototype/chat-view/prototypes/chat-view) (card labels).

### Question box

Each `AskUserQuestion` call of the main agent is a [Question box](../../../GLOSSARY.md) in its Turn, so you can scroll up and see when Claude asked you something and what you answered.

- **Place:** the box sits at the place of the call in the Turn. Under a folded Work line it stays in view, in the order of the Turn, with the texts for you. An open Work line shows it at its place, in place of the tool call line, so a call never shows two times. It is open in each view and has no close button. The tool call counts of the Work line do not count it.
- **Head:** "Claude asked a question" or "Claude asked 2 questions", the time when Claude asked (the time of the tool call line, as on the docked card), and the state at the right: "Answered" in green, "Not answered", or "Waits for your answer" in the accent color, with "Claude asks" while it waits.
- **Each question:** the header as a chip, the question, and the options with their descriptions and the radio mark or check mark of the card. An option that you picked has the chosen look of the card, so the eye finds the answer first. The options that you did not pick are faint. A free text answer ("Other") shows your words as "Your answer" with the chosen look, and a note on an answer shows as "Your note". Text that you wrote in place of the answers shows as "You also wrote" at the end of the box.
- **Long boxes:** in a call with more than one question, the options that you did not pick fold under "2 other options" (or "3 options" when the question has no answer). A click opens them. Verbose opens them.
- **Not answered:** a call that you refused or dismissed, that a Stop ended, that went away when you were away (`afkTimeoutMs`), or that has no result while the Session does not run, shows "Not answered" in its head. In a call with answers, a question that you skipped shows "Not answered" under it.
- **Waits:** while the Session runs and the call has no result, the box says "Waits for your answer", and the docked card stays the place to answer. When you answer, the same box changes to the answered state: its options stay in their place, so the chat does not jump.
- **Data:** the engine server builds the box from the transcript, so an old Session shows its old questions too. The answers come from `toolUseResult` of the result line: `answers` (one text for each question; the Claude app can write a list), `annotations` (`notes`, and `unanswered` for a question with no answer), and `response`. A multi-select answer is the labels joined with ", ", and a label can hold a comma. A text that is no label is a free text answer, and `[No preference]` is no answer. A result line with no `toolUseResult` gives the answers from its text (`"question"="answer"`). The same data comes from an answer in the docked card of the Harness, in a terminal, in the Claude app, and on another device.
- **Find:** the Find bar finds the questions, the options, and the answers in the box. A hit in the box opens no Work line.

### Limit notice and Continue banner

- **Limit notice:** when a Limit stops a Harness Session, the notice shows the Limit and its reset time with the day, such as "Weekly limit, Fable reached · resets Sun 02:00 AM". It offers Wait and a link to the usage page of claude.ai, which opens in the default browser. Wait is the default: the Session waits, and its Queue goes out at the reset ([Limit hits](search-and-stats.md#limit-hits)). The X button ("Close") at the top right hides the notice for this hit, as Wait does. The wait itself ends only at the reset or when the Session goes on, for example when you change to another model with the model chip or `/model` after a hit of a model Limit, such as "Weekly limit, Fable"; then the notice closes by itself, and the Queue goes out with the new model. Only the notice of a model Limit tells you about the model change. The Harness has no purchase or upgrade action. `/rate-limit-options` shows the same options.
- **Continue banner:** a cut-off turn that does not continue by itself shows the Continue banner in the docked area, with Continue. Continue starts an Engine with `resume` and the cut-off variable. A new Prompt also clears the banner. The rule is in [Cut-off turns](architecture.md#cut-off-turns). The Inbox Error event of the cut opens at this banner.

Sources: [v1 cut](../../v1-cut.md) (group 27, Rate-limit options), [#17](https://github.com/HaroldasKogstas/Harness/issues/17) (point 28), [#21](https://github.com/HaroldasKogstas/Harness/issues/21) (points 9, 32), [ADR 0002](../../adr/0002-session-host.md) (Cut-off turn).

### Keep going

Keep going is a switch of each Session. It is off by default. The user asked for it on 2026-11-14: a Session that oversaw long work waited for a Limit reset with a background timer, the timer ended, a Full restart stopped the idle Engine, and nothing woke the Session for 5 hours.

1. **Store:** the side store keeps the switch (table `keep_going`), so it survives a reload, an apply, a Full restart, and a Quit.
2. **Ways to set it:** the check item "Keep going" of the Session menu ([Session menu](window.md#session-menu)), the Keep going toggle of the Prompt row (item 9), `/keep-going on`, `/keep-going off`, and `/keep-going` with no argument, which says the state ([Slash menu](#slash-menu)). An agent in the Session runs `npm run keep-going -- <on|off|status> [--session <id>]`. With no `--session`, the engine server finds the Session of the Engine that is an ancestor process of the tool: it walks the parents with the process helper and compares each one to the Engines of the Session host. Git Bash leaves gaps in the chain of parents, because a process that it replaces ends. So the tool also sends the Engine process ID of its environment (`CLAUDE_PID`), and at a gap the engine server uses that ID when it is an Engine of the Session host. The tool sends the token of the token file to the engine server, as the UI does. It prints what it did, and it fails with one clear line when it finds no Session.
3. **The rule:** while the switch is on and the Session is idle for the idle time (setting `keepGoingMinutes`, 10 minutes by default), the engine server sends the keep-going Prompt (setting `keepGoingPrompt`). Idle means: no Turn runs, no permission prompt, question, or plan waits, no background task runs, and no Limit wait runs ([Limit notice and Continue banner](#limit-notice-and-continue-banner)). The Prompt goes the same way as the Limit continue: it starts an Engine with `resume` when the Session has none. Each other activity of the Session, also a Prompt of the user, starts the idle time again.
4. **Limits:** while the newest reading of the 5-hour limit or of the weekly limit is at 95 % or more and its reset is in the future, no keep-going Prompt goes out until 1 minute after that reset ([Limits](search-and-stats.md#limits)).
5. **Stop rule:** when 3 keep-going Prompts in a row each get a Turn with no tool call, the switch turns off, and the Inbox gets one Harness event of the Session: "Keep going stopped: the Session did not continue". A keep-going Prompt that gets no Turn end before the next one counts as a Turn with no tool call. A Turn that another Prompt started ends the row.
6. **Never** while the Session is open elsewhere, runs in the Terminal fallback, cannot resume (an import), or while a Quit or a Full restart with its bar waits. The switch then waits, and the idle time starts again when the block ends. A quiet Full restart does not hold the switch: the apply starts it with no bar when a build changes the Session host, and it can wait for hours for another busy Session. It stops each idle Engine at once, so the keep-going Prompt starts the Engine of the Session again. The hover of the mark names each block, and also a permission prompt, question, or plan that waits for your answer, and a Limit wait of the Session.
7. **After a start:** the engine server reads the switches. A Session with the switch on and no Engine counts as idle from that start.
8. **Shown:** a repeat mark on the Sidebar row and on the Tab of the Session. Its hover says when the next keep-going Prompt comes, which Limit it waits for, or why it waits. In the chat, the keep-going Prompt is a "Message from the Harness" row, not a Prompt row. It is not in the sent Prompts of the side store, so the word counts, the Prompt history, the Inbox Prompt events, and the rewind targets do not count it as text of the user.

9. **Toggle in the Prompt row:** for a Session, a toggle with the repeat icon stands directly left of the flame toggle ([Prompt row](#prompt-row)). It has the look of the flame toggle: when Keep going is on, the border is the accent color and the icon is in the light accent, and a click gives the same glow flash. Off, its hover says "Keep going: the Harness sends a Prompt after 10 idle minutes. Click to turn it on.", with the minutes of the setting. On, its hover is the hover of the repeat mark. While it is on and the Session is idle, the toggle shows the countdown to the next keep-going Prompt (`in 9:42`, above one hour `in 1h 05m`), from the time that the engine server already sends with the switch. In a bottom row narrower than 48rem, the countdown hides, so the chips keep their room; the hover still says the time. While a Limit holds the Prompt, the countdown goes to the reset and the icon is dim. While the Session works or a block holds the switch, the toggle shows no text. A click turns the switch on or off, as `/keep-going on|off` does.

### Keep warm

Keep warm is a switch of each Session. It is off by default. The Engine caches the context of a Session at the API for 1 hour, and each request that reads the cache starts the hour again. A Prompt that comes later reads the whole context with no cache: it costs many times more and takes longer. Keep warm sends a short ping while the Session is idle, so the cache stays warm until the user comes back.

1. **The cache clock:** the hour of the cache starts when the last request of the main thread of the Session went to the model: the time of its last Prompt or tool result, not the end of the reply. A reply that took 6 minutes leaves 54 minutes. The engine server reads this time from the transcript: the `user` line of the main thread before the last real reply. The Engine writes that line when the request goes out, so the same read serves a live Engine and a Session with no Engine. The context facts of a Session give this time (`cacheAt`, next to `lastReplyAt`). The ping, the cache countdown ([Before the first Prompt](#before-the-first-prompt)), and the cold warning use it.
2. **Store:** the side store keeps the switch with its end time and its interval (table `keep_warm`), so it survives a reload, an apply, a Full restart, and a Quit. At its end time the switch turns off by itself. A Prompt of the user does not move the end time.
3. **Ways to set it:** the check item "Keep warm" of the Session menu turns it on with the defaults, or off ([Session menu](window.md#session-menu)). `/keep-warm [how long] [interval]` and `/keep-warm off` ([Slash menu](#slash-menu)). "How long" is a number with `h` or `m`, and a plain number is hours: 1 minute to 7 days. "Interval" is a number with `m`, and a plain number is minutes: 1 to 59. Examples: `/keep-warm`, `/keep-warm 5h`, `/keep-warm 24h 30m`, `/keep-warm 90m 20`. With no value, it turns Keep warm on with the defaults, or it says the state when Keep warm is on. A bad value shows a notice with the form and changes nothing. The defaults are the settings `keepWarmHours` (10 hours) and `keepWarmMinutes` (55 minutes). The interval is 55 minutes and not 59, because a ping that comes after the hour reads the whole context with no cache. The "Keep warm" button of the cache countdown also turns it on with the defaults. So do the flame toggles of the Prompt box and of the Tab (item 8 below). For the Harness tools of an agent, the code module `server/src/keep-warm.ts` gives `request({ action, sessionId, hours?, minutes? })`.
4. **The ping:** when the Session is idle and the interval has passed on the cache clock, the engine server sends one short Prompt the same way as the keep-going Prompt: "Keep warm ping from the Harness. Answer with the one word "ok" and do nothing else." A ping that is due when Keep warm turns on goes out at once. The engine server checks each 15 seconds.
5. **No ping** while the Session works, or waits for an answer or for a Limit; while the 5-hour limit or the weekly limit is at the mark of Keep going ([Keep going](#keep-going)); while a Quit or a Full restart with its bar waits; while the Session is open elsewhere, runs in the Terminal fallback, or cannot resume; while the context is within 5,000 tokens of the auto-compaction point; and while the cache is cold already or nearly cold (59 minutes 30 seconds or more on the cache clock, so that a ping that must start an Engine first still comes before the hour ends). A ping never compacts the Session: before each ping, the engine server starts the Engine of the Session if it does not run, reads the point of the [Auto-compact window](#auto-compact-window) from that Engine (`getContextUsage` with summary detail, no request to the API), and sends no ping while the context is within 5,000 tokens of that point. So a stored point of an older Engine or of another value never lets a ping through. When the Engine does not report the point, no ping goes either. The flame shows "context full" or "point unknown". A ping never pays for a cold read: after a cold stretch (the PC slept, the Harness did not run, a block lasted too long), Keep warm waits for the next real Prompt and goes on from its reply.
6. **Proof on each ping:** the engine server reads the usage of the reply of the ping. When the ping wrote more tokens to the cache than it read from it, the cache was cold in spite of the clock. A ping that ends with an error counts the same. Two such pings in a row turn Keep warm off, and the Inbox gets one Harness event of the Session: "Keep warm stopped: two pings in a row found the cache cold, so each ping paid for a full read of the context".
7. **A ping is not activity of the user:** its reply, and also an error that ends the ping, gives no Alert sound, no Windows notification, no Inbox event, and no Unread mark. It does not count in the Words numbers. It gives the Session no new made name. It does not move the last activity of the Session, so the Sidebar sort by last activity and the activity Flair ignore it. The engine server finds a ping by its text, so these rules hold for a transcript after a restart too.
8. **Shown:** a flame mark on the Sidebar row and on the Tab of the Session. Its hover says "Keep warm until 06:10 · next ping 14:55", or why no ping goes out now.
   - **Prompt box:** the bottom row has a flame toggle right after the effort chip, only for a Session, not on the New Session page. A click turns Keep warm on with the defaults, or off, as the Session menu item does. The click gives a short glow flash on the toggle, the glow impulse of the Prompt box, weaker for off. The toggle shows the new state at once, and it takes the state of the engine server when the answer comes.
     - **On:** the border is the accent color, and the flame is in the light accent. The toggle grows to the right in 200 ms, and then its text fades in: "ping in 54:12 · until 12:01". The end time has the weekday when it is more than 20 hours away. Under one hour the countdown is `m:ss` and changes each second; above, it is "1h 05m". With no more pings before the end: "no more pings · until 12:01". While no ping can go out, a short state by its cause takes the place of the countdown: "after this Turn", "cache cold", "context full", "limit", "waits for you", or "no ping now". The hover says the state in full.
     - **Off:** the border and the flame are gray. While the cache clock runs, the toggle shows the time that the cache has left in gray, such as "42:10", red in the last 2 minutes. It uses the same clock rule as the cache countdown above the Prompt box, so both show the same second. The hover says it in words: "The cache of this Session ends in 42 minutes. Click to keep it warm: a ping each 55 minutes for 10 hours." With a cold cache or no cache clock, the toggle shows only the flame, and the hover says "Keep warm: a ping each 55 minutes for 10 hours keeps the cache of this Session."
     - **Narrow row:** the text of the toggle takes only the free room of the row. When the room is too small, the end part goes first, then all text. The flame stays. When the row is still too narrow, such as in a split Tab group, the chips of the mode, the model, and the effort get shorter with an ellipsis, so that Send stays inside the Prompt box.
     - With reduced motion, the flash and the growth do not play.
   - **Tab:** the flame of a Tab is a toggle. On: it shows always, and a click turns Keep warm off. Off: a dim flame shows while the pointer is on the Tab, and a click turns Keep warm on. A click on the flame does not select the Tab and does not start a drag. The dim flame takes no room: it shows over the end of the line, with the Tab fill behind it, next to the lock and the close buttons. So a Tab with Keep warm off is as wide as before. The lit flame has its place in the marks of the Tab. The ▾ Tab list shows the flame of a Tab while Keep warm is on, with no click.
   - **All warm Sessions:** a right-click on the flame toggle of the Prompt box opens a menu: "Keep all warm Sessions warm…", "Turn Keep warm off for all (N)", and "Keep warm settings". `/keep-warm all` opens the same dialog as the first item. The dialog "Keep N Sessions warm?" lists each Session with a live cache: less than 59 minutes 30 seconds on its cache clock, Keep warm off, and not open elsewhere, in the Terminal fallback, or an import that cannot resume. A Session with no Tab is in the list too. Each row has a check box (on at first), the Project, the name, the size of the context, and the minutes that the cache has left. The least minutes come first. Under the list, the cost: "Keep warm sends a ping to each Session each 55 minutes for 10 hours. Each ping reads the context of a Session from the cache: about 2.1M tokens for each round of pings." The sum counts the checked rows. "Keep N warm" turns Keep warm on with the defaults for each checked Session; N follows the check boxes. With no such Session, the menu item says "No other Session has a live cache" and is off. "Turn Keep warm off for all (N)" turns it off for each Session where it is on, with no dialog. To find the Sessions, the engine server reads the cache clock and the context size from the transcript of each Session that has an Engine or a last activity in the last hour. In the chat, a ping with its reply is one thin row, not a Turn: "Keep warm · 14:55 · 336k tokens from the cache", or "the cache was cold".
9. **Cost:** each ping reads the whole context from the cache at about a tenth of the price of a fresh read. So 10 hours of pings (11 pings at 55 minutes) cost about as much as one cold read.
10. **Record:** the side store keeps each change of the switch (table `keep_warm_events`): the time, on or off, the end time and the interval of an "on", and the cause. An "on" while Keep warm is on, with new times, is a change too. An "off" while it is off is not. The causes: you (the toggles, `/keep-warm`, the Session menu, the cache countdown, the dialog), an agent (the tool `keep_warm`), "Turn Keep warm off for all", the end time, and two cold pings. When the end time came while the Harness did not run, the "off" has the end time, not the time of the next start.
11. **Rows in Verbose:** in the Verbose view, each change is a thin row of the chat, at its place in time: after the last row that is not newer than the change. It holds that place in a part of a long Session that loads later, and after a restart. A change shows at once, with no new transcript line. On: "Keep warm on · 14:00 · until 00:00 · a ping each 55 min", with an accent flame, and "by an agent" when an agent did it. Off: "Keep warm off · 00:00 · by you", "by an agent", "by you, for all Sessions", "the time ended", or "two pings found the cache cold". The Normal and Thinking views do not show these rows. The ping rows show in each view. In Verbose, the local notice of `/keep-warm` ("Keep warm is on until …", "Keep warm is off.") does not show, because the row says the same; `/keep-warm off` while Keep warm is off still shows its notice. A row is not activity: no Unread mark, no Alert, no Inbox event, and no entry in Search, Words, the Timeline, the Pulse, or the Flow. A Fork shows no rows of its source. An app rewind moves the rows to the new Session ID.

### Side chat

The Side chat is the thread of side questions of one Session. A side question goes to the agent of the Session while it works. The Engine answers it from the whole conversation of the Session, with no tools, and the answer never goes into the conversation. The agent works on, and the Turn does not stop. It is the side question call of the Engine, which `/btw` of Claude Code uses.

1. **Open it:** the speech bubble button with a question mark in the bottom row of the Prompt box, right before Send and Stop, opens or closes the panel. The button never sends the text of the Prompt box. It shows only for a Session, not on the New Session form. A small dot on it shows that an answer came while the panel was closed. `/btw [question]` asks the question and opens the panel ([Slash menu](#slash-menu)). Ctrl+Shift+/ opens the panel and puts the caret in its field ([Key map](settings-and-keys.md#key-map)).
2. **Place:** the panel floats right above the Prompt box, at its right edge, 440 px wide, at most 60% of the height of the chat view (at least 420 px when the room is there). It never grows past the top of the chat view: in a low or narrow Tab group, its head and its field stay in view, and the thread scrolls inside from its first line to its last. It is not modal: the chat scrolls and the Prompt box works while it is open. Esc closes it while the focus is in it. In a split view, each chat view has its own panel for its own Session.
3. **Parts:** a head with "Side chat", the model chip and the effort chip, Clear, and Close; the hint "The answer comes from what the Session holds. It uses no tools, and the agent does not see it." while the thread is empty; the thread, with each question and each answer in the Markdown of the chat; a wait row with the Spinner, the time, and Stop while a question runs; the field (Enter asks, Shift+Enter makes a new line). Each answer has Copy, "To Prompt", and a small label with the model and the effort that answered. "To Prompt": it puts the question and the answer as a quote into the Prompt box, so that you can give it to the main agent. When the cache clock of the Session is cold, a line above the field says that a side question reads the N tokens of context with no cache ([Keep warm](#keep-warm)).
4. **Thread:** the side store keeps each question and its answer, with the model and the effort that answered (table `side_chat`), so the thread holds over a reload and a restart. One question runs at a time for each Session. A follow-up sends the thread so far as its history, at most the last 20 answered pairs. Clear starts a new thread: the panel and the history of the next question start empty, but each question stays in the chat as a [side question row](#side-question-rows) (table `side_chat_threads` keeps the place of the last Clear). A question that runs at Clear stops, and the record keeps it as stopped. Stop ends the question that runs, and the thread keeps it with "You stopped this side question."
5. **Engine:** a Session with no Engine starts its Engine as a Prompt does, with no Prompt, and then asks. So [Folder trust](architecture.md#folder-trust) can ask first, and the question waits for Trust. The start sends no request to the model. A Session that the Harness cannot drive (open elsewhere, in the Terminal fallback, or an import that cannot resume) has no Side chat, and the panel says why. An error of the Engine (a Limit, another side question that runs, the time limit, no answer) is an error row of the thread in plain words.
6. **Model and effort:** the two chips show the model and the effort that answer. By default they follow the Session: the label "Session’s" stands before them, and they show the model and the effort that the Engine of the Session uses now. A question then goes through the side question call of the Engine, with the prompt cache of the Session. A click on a chip opens the model menu or the effort menu of the Prompt box row, with one more entry "Same as the Session". Another pick holds for the Side chat of this Session (table `side_chat_threads`) until you pick "Same as the Session" again, and its chip has the accent edge. With another pick, a line under the head says that the other run reads the whole Session again (N tokens) with no cache. Such a question is a run of its own: a resume of the Session with a fork that the Engine does not save, with the picked model and effort, no tools, no settings files (so no hooks), and one turn. The Prompt is the thread so far and the question. The transcript of the Session does not change.
7. **Not activity:** a side question gives no Alert, no Inbox event, no Unread mark, no made name, and no change of the state of the Session or of its place in a Sidebar sort. It is not a Turn for Keep going or Keep warm, and it does not move the cache clock.

#### Side question rows

Each side question is a row of the chat of its Session, at the time when you asked it, so that the chat shows when and where you asked what, and what came back. It shows in each Transcript view.

1. **Folded:** a box with the Side chat mark, "Side question", the question on one line (cut with an ellipsis), and the time. A question that waits for its answer shows the Spinner. A failed or stopped one says "No answer".
2. **Open:** a click unfolds the box: the whole question, the answer in Markdown, and "Answered by" with the model and the effort. A question with no answer yet shows the wait, and a failed or stopped one shows its error.
3. **Place:** a question that you asked while a Turn ran sits inside that Turn, before its reply, as a notice does. It never starts a second Turn and never takes the live reply. Else it sits after the last row that is not newer than it.
4. **Live:** a new question shows in the chat at once, and its answer fills in when it comes. A Clear of the Side chat leaves the rows. A Delete of the Session removes them, and an app rewind moves them to the new Session ID.

### Remote Control

1. **What it does:** Remote Control connects a Session to claude.ai/code and to the Code tab of the Claude app. A message from there runs as a Turn of the Engine on this PC. The chat shows the message as a Prompt, and the reply streams as for a Prompt from the Prompt box. The Session state follows these Turns.
2. **Commands:** `/remote-control [name]` and its short form `/rc [name]` ([Slash menu](#slash-menu)). A run connects the Session, and starts its Engine when it does not run. A run while Remote Control is on disconnects it, as in the CLI. With no name, the Harness sends the name of the Sidebar row. A Session with no name gets the name that the Engine picks.
3. **How:** `/remote-control` is a terminal command of the Engine, so a Prompt cannot run it. The engine server sends the control request `remote_control` (`enabled`, `name`) through the request call of the Agent SDK, as the VS Code extension does. The Engine answers with `session_url`, `connect_url`, `environment_id`, `bridge_epoch`, and `bridge_session_id`. Then it sends `system` messages `bridge_state` with the states `ready`, `connected`, `reconnecting`, `failed`, and `policy_disabled`.
4. **Remote chip:** while Remote Control is on, the Prompt row shows the chip "Remote" with a phone icon after the flame toggle ([Prompt row](#prompt-row)). The icon has the accent color when the Session is connected, it pulses while it connects, and it is red after a failure. The tooltip says the state and the link. A click opens a menu: "Open on claude.ai", "Copy link", "Connect again" (only after a failure), and "Disconnect".
5. **Notices:** a notice in the chat says each change: "Remote Control is on. On your phone, find "<name>" in the Code tab of the Claude app, or open <link>", "Remote Control is off.", "Remote Control did not start: <reason>." (signed out, a policy, no network), "Remote Control lost the connection: <reason>. Type /rc to connect again.", "Remote Control is connected again.", "Remote Control stopped: <reason>." for a policy, and "Remote Control ended, because the Engine stopped."
6. **Permission prompts:** the Engine also sends each prompt that waits for an answer to claude.ai. The first answer wins, from the Harness or from the phone, and the Engine removes the prompt on the other side. For an answer on the phone, the Engine takes the request of the Harness back (`control_cancel_request`): the docked card closes with no error, and the Turn goes on.
7. **The Engine stays:** while Remote Control is on, the engine server does not stop the idle Engine, also with no Tab for the Session. A stop of the Engine, a Quit, a Full restart, and the restart of an Engine of an older version end Remote Control.
8. **Restarts of the engine server:** the side store keeps the switch (table `remote_control`: the Session, the name, the link, and the time). The Engines keep running through a restart of the engine server. After the restart, the engine server sends the request again to each Engine with a row. The Engine keeps its connection and answers with its link, so the chip comes back with no notice. The engine server deletes the rows of Sessions with no running Engine.
9. **Earlier messages:** claude.ai and the Claude app show the earlier messages of the Session only from Engine 2.1.341. With Engine 2.1.322, they showed an empty Session and the notice "Earlier messages aren't shown here because the computer has an older version of Claude Code." The Harness ships Engine 2.1.346. The Engine sends at most the last 200 messages.
10. **Not yet:** Remote Control for all Sessions at their start, a QR code, and the same claude.ai Session after an Engine restart ([Later list](scope.md#later-list)).

### Auto-compact window

The Auto-compact window is the size of the context at which the Engine compacts a Session by itself. Its value is Auto (the Engine picks the window for the model) or a size from 100,000 to 1,000,000 tokens.

1. **Values:** each menu gives Auto, 200k, 300k, 400k, 500k, 600k, 800k, "1M · full window", and "Custom…": a field for a size such as `450k`, `0.5m`, or `450000`. There is no Off.
2. **The default:** the setting `autoCompactWindow` (Auto) is the value of each Session that has no value of its own ([Sections and settings](settings-and-keys.md#sections-and-settings)). Auto gives a lower usage. A Session that is larger than the point of Auto compacts at its next Turn. The Engine compacts near the window of the model when that is smaller than the value ("Auto-compact runs as the context nears this size, or your model's maximum context window if that is smaller"), so 1M compacts each model near its full window.
3. **Auto:** since Engine 2.1.334, Auto compacts near 400k on most 1M models, also in SDK runs (changelog of Claude Code). The Engine names the size that it gets from the service: "This session is on auto, which now autocompacts near {size} tokens instead of 1m to lower the cost of long sessions."
4. **The value of a Session:** it wins over the default. The side store keeps it (table `compact_windows`). A Fork gets the value of its source, as it gets the launch options and grants, so the Fork of a long Session with 1M does not compact at its first Turn. A new Session has no value of its own, so it follows the default. An app rewind keeps the value with the new Session ID. The New Session page has no chip.
5. **The path to the Engine:** the engine server gives the value to the Engine in its flag settings: the option `settings: { autoCompactWindow }` at each Engine start. The flag settings come before the settings files of the user. The Harness never writes the Claude settings of the user (`~/.claude/settings.json`, `~/.claude.json`). The Engine resolves the window one time, at its start: on Engine 2.1.346, `applyFlagSettings({ autoCompactWindow })` changes the settings in force but not the window that `getContextUsage()` reports, also after more Turns. So a new value holds from the next Engine start. The engine server knows the value that each running Engine started with: from its own start, or, after its own restart, from the `--settings` argument of the command of the Engine that it attaches to (an Engine with no value there started on Auto). When the value that a Session wants (its own value, else the default) is not that value, the engine server marks the Engine to start again: the sweep of the idle Engines stops it when it is idle (no Turn, no wait for an answer, no background task, no side question in flight) and starts it again at once with the new value. A Limit wait keeps its hold on the new Engine, so the Session still goes on at the reset of the Limit. A busy Engine is never stopped. An Engine that Remote Control holds is not stopped: the value waits for its next start. A change back to the start value takes the mark away, unless an update marked the Engine too. The fork of a side question with another model gets the value of the Session in its flag settings too, and the Terminal fallback gets it as `--autocompact <tokens|auto>` ([Side chat](#side-chat), [Terminal fallback](#terminal-fallback)), so no start of the Harness with the context of a Session follows Auto by chance. A Fork and an app rewind copy the transcript with no request, and their Engine starts as above. A dialog run starts a new Session with no context.
6. **The number on the screen:** the chip, the Context Module, and `/autocompact` show the point that the Engine reports (`autoCompactThreshold` of `getContextUsage()`), not a number that the Harness computes. The side store keeps the point and the window of each Session with each report. While the running Engine still has its old value, the point of that Engine stays on the chip with a small accent dot, and the tooltip and the Context Module row add "1M from the next Turn. The Engine starts again when the Session is idle." (with Remote Control: "1M from the next start of the Engine. Remote Control keeps this Engine running."). The menu marks the picked value. When that Engine stops, the engine server forgets its point, and the chip shows the picked value until the new Engine reports. A change while no Engine runs forgets the point at once. A Session with no running Engine has nothing that waits.
7. **Chip:** the Prompt row of a Session shows the chip before the flame toggle. Its face is an icon and the point, such as `967k`. Before a report, it shows the picked size, such as `1M`, or only the icon for Auto, the default. The tooltip says the value, whether it is the value of the Session or the default, and the point in tokens. A click opens a menu in the look of the model menu: the values with a mark on the value in force and the tag "default" on the default, "Follow the default" (only when the Session has a value of its own), and "Default for all Sessions ▸", which opens the same values for the default in place. A pick in the first group sets the value of the Session. A pick in the second group changes the setting.
8. **Context Module:** a row with the same chip menu ([Context](window.md#context)).
9. **Command:** `/autocompact` says the value and the point. `/autocompact 400k` and `/autocompact auto` set the value of the Session, and `/autocompact default` removes it. A bad value shows a notice with the form and changes nothing. The Engine lists its own `/autocompact [auto|<tokens>]`, but it saves the value in the Claude settings of the user (`modelSettings` of `~/.claude/settings.json`), and the Harness never writes those settings. So the Harness command takes the name, and the Engine command never runs from the Harness.

### Transcript views

1. **Views:** Normal (the default), Thinking, and Verbose. The switch in the chat header and Ctrl+O change the view.
2. **Normal** folds each Work line, also the Work line of the running Turn. The folded Work line shows its head only: the time and the counts. A click on the head opens it, and it stays open for that Turn. While a Turn runs, the newest text that Claude wrote between tool calls stays under the folded Work line, in the place of the reply, until newer text or the reply comes. A text for you stays under the folded Work line always: each one shows in the order of the Turn, above the reply, also after the Turn ends. A text between tool calls is a text for you when it asks something (a sentence or a line outside code that ends with a question mark), when it has a list of two or more items, a table, or a heading, or when it has more than 200 characters or more than 2 lines. The engine server marks it. A [Question box](#question-box) stays under the folded Work line the same way. So a question or a report of Claude never folds away, but you see no tool rows and no short narration such as "Now I run the tests.". An open Work line shows each text at its place in the Work line, and not under the head.
3. **Thinking** opens each Work line, of the running Turn and of the finished Turns. Each tool call is one line with its output folded, and the thinking text is open.
4. **Verbose** opens every folded part: Work lines, tool output, the tool calls of subagents, reports, the compaction summary, skill text, and hook runs. It also shows a row where Keep warm went on and where it went off ([Keep warm](#keep-warm)).
5. **One Session:** the switch and Ctrl+O change the view of that Session only, and the side store keeps it. The Default Transcript view setting applies to every Session that you did not switch.

Sources: [#28](https://github.com/HaroldasKogstas/Harness/issues/28), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (point 7).

### Folding

- **Folded in Normal:** the Work line of each Turn, also the running Turn (a text for you and a Question box stay in view under it), finished tool output, thinking text, the tool calls of subagents, reports, the compaction summary, side paths, Prompts of more than 5 lines, and the diff lines after the first 12.
- **Open in Normal:** errors, live output, images, and diffs of up to 12 lines.
- **Open in Thinking:** what is open in Normal, each Work line, and the thinking text.
- A part in a folded Work line shows when you open the Work line.
- A Turn that you stopped shows "Stopped by you" in its Work line, and the Work line stays open.
- A part that you open or close stays so for the life of the window: when its row leaves the page and comes back, and at a Tab switch.

Sources: [#28](https://github.com/HaroldasKogstas/Harness/issues/28), [prototype/chat-view](https://github.com/HaroldasKogstas/Harness/tree/prototype/chat-view/prototypes/chat-view).

### Long Sessions

- The chat view loads the newest 30 Turns, then more as you scroll up.
- A placeholder row stands for each part that is not loaded, such as "2 subagent reports and 1 Turn · not loaded yet · loads as you scroll".
- Only the rows near the screen are in the page.
- Thumbnails load when they come near the screen.
- A jump (a search hit, a fork mark, an Inbox event) loads its part first.
- Each Session keeps its scroll position in the side store ([Tabs](window.md#tabs)).
- When the transcript only grew, the engine server keeps the rows of the finished Turns and builds again only the last Turn and the rows after it. It builds all rows again when the main line changed (a rewind, a fork point, a compaction, other sent Prompts), when the Session starts or stops, when a child Session changes, and when a finished Turn changed later: a tool result or a task notification came, or a Subagent of that Turn grew. On 2026-11-11, a line added to the open Turn of a 65 MB transcript built 2 of 3744 rows in 12 ms; a full build took 35 ms.

Sources: [#28](https://github.com/HaroldasKogstas/Harness/issues/28), [#12](https://github.com/HaroldasKogstas/Harness/issues/12).

### Find in page

- **Bar:** Ctrl+F opens the Find bar at the top right of the chat column. It has the query ("Find in this Session"), "N of M" (or "No hits"), previous (Shift+Enter, Shift+F3), next (Enter, F3), and close (Esc). While the Find bar is open, Esc in the Prompt box or the chat view closes it first, as Esc closes an open menu.
- **Start place:** a new query does not start at the first hit of the Session. Its current hit is the first hit at or below the top of the chat view, else the last hit above it, as in a browser. The top of the view is taken when the Find bar opens, and again when the query becomes empty. While you type more letters, the current hit comes from that start place, not from the place of the last jump, so the view does not walk down with each letter. The count shows the true number of the current place in the Session ("3 of 5"), and next and previous go on from it and wrap. A hit in a part that is not loaded keeps its place in the list. A query from the Search page starts at the first hit ([Jumps](#jumps)).
- **Places:** each place that the bar marks is one step, in the order of the chat, and the count is the number of these places. So a text with the term two times gives two steps. The places come from the text on the screen, not from the text that the search call reads: a link target or other Markdown source that the screen does not show is no place. A hit that the screen does not show yet (a part that is not loaded, a folded part, or a text that no view shows) counts as one place until it shows. Then its places on the screen replace it, and the count can change. A text that showed keeps its count when its part unloads again. A place that the bar marks outside each hit of the search call, such as a file name in the file list of a turn, is a step too. A button that shows only under the pointer, such as "Line numbers" of a code block or "Fork from here" of a turn, holds no place.
- **Scope:** a small choice after the query: "All" (the default), "You", and "Claude". "You" finds only in the text of the Prompts that you sent. "Claude" finds in all other rows. "All" finds in both. The count, the steps, and the marks use only the hits of the scope, and a hit outside the scope has no mark. When the scope changes, the query stays, the count is new, and the current hit is the first hit of the scope at or below the top of the chat view (else the last one above it). Each Session keeps its scope while the app runs, also when the Find bar closes and opens again. After a restart of the app it is "All". Tab goes from the query to the choice. After a click on the choice, the focus goes back to the query. In a narrow Tab group the query field gets narrow first.
- **In view:** each step, and the first jump of a new query, bring the current place into view. First each box that scrolls on its own and holds the place (tool output, shell output, a snippet, a code block, a wide table) scrolls, so that the place is near the middle of the box. Then the chat scrolls, so that the place is at about a third of its height. A box or the chat that shows the place already does not move. A step to a place on the screen does not jump to its row, so the view moves only as much as it must.
- **Index:** Find uses the syntax and the index of Harness search ([Search index](search-and-stats.md#search-index)). Terms are ANDed, `-term` excludes, `"phrase"` matches a phrase, and case does not matter. A term that starts with `--`, such as `--resume`, is an include term.
- **Search call:** Find uses the one search call in its one-Session form: the hits of the Session in transcript order, each with its message, block, kind, and side path. So Find gets hits in the whole Session: in parts that are not loaded, in side paths, and in subagent text. It marks the include terms.
- **Core:** the index and the search call are core. So Find works also while the Search Extension is off ([Code layout](architecture.md#code-layout)).
- **Folds:** Find opens the folded part that holds the current hit: a Work line, thinking text, tool output, a side path, a subagent lane, or a long Prompt that shows only its first lines. A hit in a text for you or in a Question box opens no Work line, because the text is in view under its head. A hit in a text that no view shows, such as the description of a Bash call, marks the line of its tool call as the current hit.
- **Limit of the index:** the index skips images, injected text (`isMeta`), compaction summaries, command output, task notifications, interrupt markers, API errors, and the large tool output files in `tool-results/`. It keeps only the first 1,500 and the last 500 characters of each tool output.
- **Loaded rows:** so that a word that you see always matches, Find also matches the text of the loaded rows that the index skips, with the same syntax. It puts these hits in place by their position in the transcript.

Sources: [#28](https://github.com/HaroldasKogstas/Harness/issues/28), [#19](https://github.com/HaroldasKogstas/Harness/issues/19) (points 4, 16, 22, 23, 29), [#32](https://github.com/HaroldasKogstas/Harness/issues/32).

### Jumps

- **From the Search page:** the Session opens at the first hit, with the Find bar open and filled with the query. The query applies one time, when the hit opens. A later visit of the Tab keeps its scroll position and does not open the Find bar again. A side-path hit opens at the point where the side path leaves, with the side path open. A subagent hit opens its lane at the Agent call that started the subagent ([Search page](search-and-stats.md#search-page)).
- **From the Inbox:** an open wait opens at its card. A Finished event opens at its Turn, a Prompt event at that Prompt, and an Error event at its notice ([Inbox page](inbox.md#inbox-page)).
- **From a Session link in Session text:** a Markdown link to `harness://session/<Session ID>` opens that Session. A link to `harness://session/<Session ID>?at=<uuid>` opens it at the transcript line with that `uuid`. The link shows as a chip with a message icon. Any other `harness:` link stays plain text. So an agent can answer "where did we talk about X" with a link to the place. The skill `harness:find-session` of the Harness plugin tells the agent how to find the line with the tool `find_sessions` and write the link ([Harness commands](architecture.md#harness-commands)).
- **To a tool call** (a bar of the Timeline, a task of the Task list): the Turn opens with its Work line, the tool call opens, and the tool call shows at the top of the chat view, not the top of the Turn.
- **Settle:** after a jump or a kept scroll position, the target row or tool call stays in its place for 2 s while the rows above it load their tool output, so the view does not drift. A scroll, a click, or a key in the chat view ends this at once.
- **Fork marks:** "Open the source here" opens the source at the fork point. Each Fork in the "N Forks from here" list opens that Fork ([Forks and rewinds](sessions.md#forks-and-rewinds)).
- **Session links** (fork marks, the Forks list, child Sessions, `harness://session/` links): a click opens the Session in the active Tab. Ctrl+click or a middle-click opens it in a new Tab. A right-click opens the Session menu. Ctrl+click on "Fork from here" opens the new Fork in a new Tab ([Tabs](window.md#tabs)).

Sources: [#28](https://github.com/HaroldasKogstas/Harness/issues/28), [#19](https://github.com/HaroldasKogstas/Harness/issues/19) (point 17), [#21](https://github.com/HaroldasKogstas/Harness/issues/21) (point 32), [#18](https://github.com/HaroldasKogstas/Harness/issues/18) (point 22), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (Mouse).

### Open elsewhere and the Terminal fallback

- A Session that is open elsewhere shows live and read-only ([Open elsewhere](sessions.md#open-elsewhere)). A banner under the chat header names the other program (App or CLI) and its state, with Fork and "Open here anyway". "Open here anyway" is off while the other program is `busy` or `waiting`. The Tab shows a lock ([Read-only Tab](window.md#read-only-tab)).
- The Prompt box keeps the Draft, with Send off ([The Draft](#the-draft)).
- The chat view shows no card and no Queue, because they belong to the other program.
- Rewind on a Prompt and the rewind menu are off ([Forks and rewinds](sessions.md#forks-and-rewinds)).
- A Session in the Terminal fallback has its own "Runs in the terminal" banner with the lock, in the same style. Its Prompt box shows "Move back" in place of Send. Rewind is off there too ([Terminal fallback](#terminal-fallback)).

Sources: [#28](https://github.com/HaroldasKogstas/Harness/issues/28) (point 6), [ADR 0005](../../adr/0005-open-elsewhere-read-only.md), [#12](https://github.com/HaroldasKogstas/Harness/issues/12) (point 31), [#27](https://github.com/HaroldasKogstas/Harness/issues/27).

### Core and Extensions

- The core draws a plain view of each kind of message ([ADR 0006](../../adr/0006-core-extensions-and-builds.md)): the Turn with its Work line and reply, the Prompt with its files, one line for each tool call with its raw output, thinking, notices, compaction, fork marks, side paths, the Queue, and the three cards. Find in page is core too.
- The `tool-cards` Extension adds the rich chat renderers: the inline diffs, the subagent lanes, the thumbnails of tool images, the web sources, and the special tool cards.
- Each renderer has its own error boundary. If a renderer fails or is off, its tool calls show as plain lines.
- The `diff-review` Extension adds the Diff pane, the diff chip, and the link at the end of a Turn, through the pane, chat header item, and Turn-end item kinds of the contract ([Diff pane](#diff-pane)).
- A core control that runs a command of an Extension hides while that Extension is off. For example, the files chip of the Work line, which opens a Turn diff, hides while `diff-review` is off.
- The full list of Extensions and contract kinds is in [Code layout](architecture.md#code-layout).

Sources: [#28](https://github.com/HaroldasKogstas/Harness/issues/28), [#26](https://github.com/HaroldasKogstas/Harness/issues/26), [ADR 0006](../../adr/0006-core-extensions-and-builds.md).

### Data from the transcript

The one transcript reader reads these lines and skips unknown lines ([Transcript reader](sessions.md#transcript-reader)).

- **Thinking:** most thinking blocks have no text in the transcript (1 in 5 had text). Then the thinking line has nothing to open.
- **Subagent report:** a background subagent reports back in a user line: "Another Claude session sent a message: `<agent-message from=…>` [Subagent hand-back] …". The line has `origin.kind: "peer"`, `origin.handback: true`, and `turnOrigin: "peer"`. The chat view shows it as a report of that subagent.
- **Message from another Session:** a user line with `turnOrigin: "sdk"` and no `origin`. Its text starts with `<system-reminder>` and holds `<cross-session-message from=…>`.
- **Skill text:** a user line ("Base directory for this skill: …"). It shows only in Verbose, under its Skill line.
- **`system` lines:** `compact_boundary` holds `compactMetadata` (`trigger`, `preTokens`, `postTokens`, `durationMs`). `turn_duration` holds the Turn time, but only CLI transcripts have it. `stop_hook_summary` holds the runs of Stop hooks. `api_error` is only a retry notice (`retryAttempt`, `maxRetries`).
- **Turn end:** the last assistant line of a Turn has `stop_reason: "end_turn"` or `"stop_sequence"`. For a Turn time with no `turn_duration`, the Harness takes the time from the first line of the Turn to that reply.
- **API error that ended a Turn:** an assistant line with `isApiErrorMessage: true`, `error`, `apiErrorStatus`, and `message.model: "<synthetic>"`. A Limit hit carries `quotaLimits` with `status: "rejected"`, `rateLimitType`, and `resetsAt`.
- **Stop with Esc:** a user line with only "[Request interrupted by user]" or "[Request interrupted by user for tool use]".
- **Other lines:** `queue-operation` lines hold the Queue. `<local-command-stdout>` holds the output of a slash command. `<persisted-output>` marks a tool output that went to a file.
- **Tool output files:** the Harness looks for a tool output file at its path, then by its file name in the Session folder, then, for a Fork, in the folder of its source ([Export and import](sessions.md#export-and-import)).
- **Subagents of a Fork:** the chat view finds the subagents of a Fork's copied part under the source, through the Fork link. After a Delete of the source, they are in the Fork's own Session folder ([Forks and rewinds](sessions.md#forks-and-rewinds)).
- **Import:** the chat view shows no import mark.

Sources: [#28](https://github.com/HaroldasKogstas/Harness/issues/28) (facts), [#21](https://github.com/HaroldasKogstas/Harness/issues/21) (facts comment), [#23](https://github.com/HaroldasKogstas/Harness/issues/23) (points 25, 30), [ADR 0004](../../adr/0004-forks-and-rewinds.md), [ADR 0010](../../adr/0010-deletes-by-hand-to-the-recycle-bin.md).

### Chat view keys

These keys work in the Session view: in the chat view or in the Prompt box. In a Terminal and in the Diff pane, Ctrl+F finds in that part.

| Key | Action |
|---|---|
| Ctrl+O | Switch the Transcript view of this Session: Normal, Thinking, Verbose |
| Ctrl+F | Open the Find bar |
| Enter, in the Find bar | Next hit |
| Shift+Enter, in the Find bar | Previous hit |
| F3, Shift+F3 | Next hit, previous hit, while the Find bar is open |
| Alt+PageDown, Alt+PageUp | Next Final reply, previous Final reply ([Final replies](#final-replies)) |
| Esc, in the Find bar | Close the Find bar |
| Up, Down, PageUp, PageDown, with the focus in the chat view | Scroll |
| Esc, with the focus in the chat view | Ask to stop the running Turn, as Esc in the Prompt box does. Not in a text field and not while you compose text. |
| Ctrl+A, with the focus in the chat view | Select the text of the chat view only |
| Typing, with the focus in the chat view | The keys go to the Prompt box. Ctrl+V pastes into it. |

Sources: [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (Chat view, Prompt box), [#28](https://github.com/HaroldasKogstas/Harness/issues/28), [#17](https://github.com/HaroldasKogstas/Harness/issues/17) (point 16).

### Chat view settings

| Setting or state | Default | Store |
|---|---|---|
| Default Transcript view | Normal | `settings.json`, Chat section |
| Prose width | 800 px of text. The other choice is Full. | `settings.json`, Chat section |
| Wrap text in a narrow chat | On | `settings.json`, Chat section (`chatWrap`) |
| Activity phrases | 54 playful verbs. One phrase per line on the Settings page, with Reset to default. | `settings.json`, Chat section |
| The Transcript view of one Session | The default | Side store |
| The scroll position of each Session | The end | Side store |

Sources: [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (points 5, 7, 9), [Settings](settings-and-keys.md#settings).

## Prompt box

The Prompt box works like the prompt of the Claude Code CLI, with a stronger guard for the Draft and with previews like the Claude app. It sits at the bottom of the chat column and on the New Session page. A permission prompt always keeps its full name, never "prompt" alone.

Sources: [#17](https://github.com/HaroldasKogstas/Harness/issues/17), [GLOSSARY.md](../../../GLOSSARY.md) (Prompts), [prompt-box.md](https://github.com/HaroldasKogstas/Harness/blob/research/prompt-box/docs/research/prompt-box.md) (CLI 2.1.312, SDK 0.3.312, and this PC).

### Prompt history

1. **Edges:** in a Prompt with more than one line, Up and Down move the cursor between the lines. A line counts as you see it: a long line that wraps in the box is more than one line. Up on the first line loads the older Prompt. Down on the last line loads the newer Prompt. The cursor goes to the near edge, as in the CLI: to the end of the Prompt after Up, and to its start after Down. So each Down reverses one Up, and you always come back to the same place in your Draft.
2. **Queue first:** when the Queue is not empty, Up on the first line takes back the queued Prompts first ([Queue and steering](#queue-and-steering)). The next Up goes into the history.
3. **The Draft waits at the bottom:** while you browse, the Draft stays below the newest Prompt. Down past the newest Prompt brings it back exactly: the text, the attachments, the paste chips, and the cursor. Edits to a recalled Prompt stay until you send. If you send a recalled Prompt, the Draft comes back in the box after the send.
4. **Unsent drafts:** typed text that leaves the box without a send goes to a list of unsent drafts. Examples: you clear the box, an edited recalled Prompt resets after a send, a rewind puts a Prompt in the box, or a new stash replaces the old one. Up and Ctrl+R show the unsent drafts with an "unsent" mark. Each unsent draft keeps its Session and its time, so Up and Ctrl+R put it by time among the Prompts of its Session. Each Project keeps the last 20.
5. **Scope and order:** Up shows the Prompts of this Session first, newest first. Then it goes on with the other Sessions of this Project, as the CLI does. It includes the Prompts of CLI Sessions and of Claude app Sessions. A Prompt that you sent two times in a row shows one time. There is no limit (the CLI stops at 100). On the New Session page, Up uses the Project that you chose.
6. **Where the Prompts come from:** the Prompts of Harness Sessions come from the side store. The CLI Prompts come from `~/.claude/history.jsonl`, through one tolerant reader ([ADR 0003](../../adr/0003-harness-stack.md)). The Claude app Prompts come from their transcripts. The Harness never writes `history.jsonl`, so Up in Rider does not show Harness Prompts.
7. **`history.jsonl`:** each line has `display`, `pastedContents`, `project`, `sessionId`, and `timestamp` (epoch ms). A text paste of up to 1,024 characters is inline (`content`). A larger paste is a `contentHash`, with its text in `~/.claude/paste-cache/<hash>.txt`, which can be gone. Images are not in `history.jsonl`. Only the CLI writes this file.
8. **Recall is exact:** a recalled Prompt of a Harness Session comes back as you sent it: the text, the paste chips, the attachments, the mention pills, and shell mode. A recalled CLI or app Prompt brings back what its store holds.
9. **Edit and send again after Esc:** right after you stop a Turn with Esc, Up on an empty box brings back the Prompt that you just sent. It also does a Rewind of the conversation to the point before that Prompt, with no question, so that you can fix the Prompt and send it again (CLI 2.1.73). Files that the stopped Turn changed stay as they are. To restore the code too, use the rewind menu. The stopped Turn stays in the transcript as a side path. The hint "Up to edit" shows until you type.
10. **Rewind and Fork:** "Restore conversation" in the rewind menu puts the Prompt back in the box exactly, with its files ([Forks and rewinds](sessions.md#forks-and-rewinds)). If the box already has a Draft, that Draft goes to the unsent drafts first. "Fork from here" on a Prompt puts that Prompt, with its files, in the Draft of the new Fork.

Sources: [#17](https://github.com/HaroldasKogstas/Harness/issues/17) (points 1 to 5, 8, 9), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (Prompt box), [#18](https://github.com/HaroldasKogstas/Harness/issues/18), [prompt-box.md](https://github.com/HaroldasKogstas/Harness/blob/research/prompt-box/docs/research/prompt-box.md) (section 3).

### History search

- Ctrl+R opens a list over the Prompt box.
- Type to filter on any part of the text. Up and Down move in the list.
- Enter puts the selected Prompt in the box and does not send it. Esc closes the list and changes nothing.
- Ctrl+S cycles the scope chips: this Session, this Project, and all Projects. The list starts at all Projects each time, as in the CLI.
- Unsent drafts have their "unsent" mark.
- The Draft waits at the bottom, as with Up.

Sources: [#17](https://github.com/HaroldasKogstas/Harness/issues/17) (point 6), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (point 8).

### Stash

- Ctrl+S puts the Draft aside and clears the box. A "Stashed" chip shows above the box.
- Ctrl+S on an empty box, or a click on the chip, brings the Draft back.
- When a send leaves the box empty, the stash comes back by itself, as in the CLI.
- There is one slot for each Draft: one for each Session, and one for the New Session page of each Tab. A new stash sends the old one to the unsent drafts. The side store keeps the stash.

Sources: [#17](https://github.com/HaroldasKogstas/Harness/issues/17) (points 3, 7).

### The Draft

- **One Draft per Session:** each Session has one Draft. It stays with the Session when its Tab opens another Session ([Tabs](window.md#tabs)). The New Session page of each Tab has its own Draft. The first send on that page starts the Session. When a Tab closes, the Draft of its New Session page stays with the closed Tab, so Reopen closed Tab brings it back. Its text also goes to the unsent drafts of its folder, so Up and Ctrl+R find it after the closed Tab is gone.
- **Save:** the window sends the Draft to the engine server at most 0.5 s after a change: the first key after a save starts a 0.5 s wait, and more keys do not restart it. So a crash of the window loses at most the last 0.5 s of typing. While the engine server is down, the window keeps each Draft save that the engine server did not confirm, and sends it again after the reconnect, so a crash of the engine server loses nothing. It sends it at once when the Tab changes, when the window unloads, and before a Queue take-back, a Queue Edit, or an @ mention changes the Draft on the engine server. A Draft that the engine server sends cancels the waiting save. The window keeps the last Draft that it saved or got for each Session and each New Session page. So after a Tab switch, the Prompt box shows that Draft at once and takes the focus, and you can type at once ([Order and the Tab list](window.md#order-and-the-tab-list)). When the engine server answers the load of the Draft with the same Draft, the box keeps what you typed in the meantime. An answer that the engine server sent before it got a later save of the window is old: the window drops it, so it never replaces the Draft in the box or what you typed. When the window has no Draft yet for the box (the first open after a start or a reload), the keys go into the box at once, and when the Draft comes, the box shows the Draft, then a new line, then the typed text, with the caret at the end. So text that you type before the Draft loads is never lost. The engine server writes the Draft to the side store. When you paste or attach a file, the engine server copies it to `attachments\<Session ID>\` in the data folder ([Stores and files](architecture.md#stores-and-files)). A Draft on the New Session page has no Session ID yet, so its copies go to `attachments\new-<Tab ID>\`, and the first send moves them to the folder of the new Session. So a Draft survives a window reload, an engine server restart, a full restart, and a PC restart.
- **Copies:** a copy stays while a Draft, the stash, the Queue, the Prompt history, or a transcript of its Session names it. The copies of a deleted Session go 30 days after the Delete, with its other rows. The Storage page shows `attachments\` as one part of the Harness data ([Delete and the Storage page](sessions.md#delete-and-the-storage-page)).
- **Permission:** if the Engine asks for permission to read a copy, the Harness adds only the subfolder of that Session to the extra folders of its Engine. It never adds the data folder itself, because the data folder holds the token file ([Request security](architecture.md#request-security)).
- **Open elsewhere:** the banner tells why the Session is read-only. The Prompt box keeps the Draft, but Send is off. Rename is off too ([Open elsewhere](sessions.md#open-elsewhere)). Send comes back by itself when the other program closes the Session. "Fork" in the banner moves the Draft to the Fork.
- **Let go:** when the Harness lets go of a Session, the queued Prompts that Claude did not read go back into the Draft, as with Up. So nothing goes out later by surprise ([ADR 0005](../../adr/0005-open-elsewhere-read-only.md)).
- **Terminal fallback:** while the Session runs in the terminal pane, the box keeps the Draft and shows "Move back" in place of Send ([Terminal fallback](#terminal-fallback)).

Sources: [#17](https://github.com/HaroldasKogstas/Harness/issues/17) (points 10, 27, 28), [#12](https://github.com/HaroldasKogstas/Harness/issues/12) (comment of 2026-10-29), [ADR 0005](../../adr/0005-open-elsewhere-read-only.md).

### Before the first Prompt

- **Folder trust:** before the Harness starts the first Engine in a Project whose folder has project settings (`.claude/settings.json`, `.claude/settings.local.json`) or project MCP servers (`.mcp.json`), it asks one time: Trust or Cancel. The question docks above the Prompt box where the first Prompt goes out: on the New Session page, or in the Prompt box of the Session. Cancel starts no Engine, and the Prompt stays in the Draft. The rule, with the cases that do not ask, is in [Engine](architecture.md#engine).
- **Login guard:** before the first Prompt of each Engine, the engine server checks the login. If the check fails, the Session stops, and its notice offers Sign in ([Engine](architecture.md#engine)). The Prompt box stays open: the next Prompt starts a new Engine, and the check runs again.
- **Resume cost warning:** when 1 hour or more has passed on the cache clock of a Session ([Keep warm](#keep-warm)), the prompt cache is cold ([ADR 0002](../../adr/0002-session-host.md)). So a note above the Prompt box shows the size of the context, and it says that the next Prompt reads it with no cache. The Prompt goes out as usual. The note applies to Forks too ([Forks and rewinds](sessions.md#forks-and-rewinds)).
- **Cache countdown:** from minute 50 to minute 60 on the cache clock, the place of the warning shows a notice with a countdown that changes each second: "The cache of this Session ends in 9:59. After that, the next Prompt reads its 336k tokens of context with no cache." In the last 2 minutes the countdown is red. At minute 60 the warning takes its place. The notice has a button "Keep warm" that turns Keep warm on with the defaults. While Keep warm is on and its next ping comes before the end of the cache, the place shows the state of Keep warm, not the countdown. When the ping cannot go out, the countdown shows with the reason. No notice shows while a Turn runs. The countdown runs its own timer only while it shows, so the chat does not render again each second. A Tab of a split group that is not focused shows the same notice.

Sources: [v1 cut](../../v1-cut.md) (groups 2 and 14: Folder trust, Resume cost warning), [#18](https://github.com/HaroldasKogstas/Harness/issues/18) (point 7), [ADR 0001](../../adr/0001-agent-sdk-engine.md) (Login guard), [ADR 0002](../../adr/0002-session-host.md) (Idle Engines).

### Writing

- **Lines:** Enter sends. Shift+Enter adds a line. `\` then Enter also adds a line, as in the CLI. The box grows until the chat keeps 60% of the height of the chat view, and then its text scrolls. So the box with its picture rows takes at most about 40% of the chat view. The text always has room for at least 3 lines, also in a very low chat view. On the New Session page, the rule uses the height of the window.
- **Paste chips:** a text paste of more than 800 characters or more than 3 lines becomes a chip in the text, for example "Pasted text #1 · 42 lines". Ctrl+V again with the same text in the clipboard expands the chip in place, as in the CLI. A click also expands it. Backspace deletes the whole chip. Claude gets the full text, marked as pasted (`pasted_content`), as in the CLI.
- **Plain text:** a paste of rich text (from a web page or Word) puts plain text in the box.
- **Spell check:** the built-in spell check of the window (Chromium) underlines words in US English, but not in pills, chips, or code. A right-click shows suggestions. The Spell check setting turns it off.
- **Hidden characters:** on Enter, the Harness removes hidden Unicode characters. Then it puts the clean Prompt back with the note "Removed N hidden characters", and a second Enter sends it, as in the CLI.
- **Focus:** when you type in the chat view, the keys go to the Prompt box, but not when a text field or a selection has the focus. Ctrl+V in the chat view also pastes into the box. When you open a Session or change Tabs, the box gets the focus. The box keeps the focus after a send.
- **Editor:** the Prompt box needs a text editor with inline chips and pills, undo and redo, and the Chromium spell check. The build picks the library ([ADR 0003](../../adr/0003-harness-stack.md)).

Sources: [#17](https://github.com/HaroldasKogstas/Harness/issues/17) (points 11 to 16, For the build), [#32](https://github.com/HaroldasKogstas/Harness/issues/32).

### Attachments and previews

- **Add:** Ctrl+V (Alt+V too, as in the CLI), drag and drop anywhere on the chat column, or the attach button. While you drag files over the chat column, a drop hint shows.
- **In the box:** images show as numbered thumbnails in a strip above the text. Other files show as chips with an icon, a name, and a size. An audio file shows as a chip with a small waveform, play and pause, and its length. A click opens a large view, and × takes the file out. The text has no `[Image #1]` markers. The strip is one row. When its chips do not fit, the row scrolls to the side: the mouse wheel over the row scrolls it, and the row shows how many files it holds at its right end, for example "12 pictures".
- **Large view:** the picture fits the window. Ctrl+mouse wheel zooms the picture around the mouse pointer, 10% for each step, from 25% to 800% of the fit size, and does not change the window zoom. A label shows the zoom percent while it is not the fit size. Drag a zoomed picture to move it. A double-click goes back to the fit size. Another picture of the view starts at the fit size. With reduced motion, the steps do not animate.
- **What Claude gets:** images go as images. A side of more than 2000 px is scaled down, as in the CLI. The large view keeps the original. Claude cannot hear audio, so for an audio file it gets only the path. Every other file, a PDF too, goes as an `@path` mention, so the Engine reads it as it reads `@file`: a small file in full, and a large PDF as a reference that Claude reads page by page. A file or folder from the Project keeps its own path. A file from outside the Project goes as its copy in `attachments\`.
- **In the chat view:** a sent Prompt shows the same thumbnails and chips above its text. A click opens the large view, with arrows to move between the images of that Prompt. Images from Claude's tools use the same view.
- **Where the chips come from:** for a Harness Session, the paste chips, the mention pills, and the files of a sent Prompt come from its Prompt history in the side store. For other Sessions, the chat view shows the transcript text, with paste chips where the line has `pasted_content` or `inline_pastes`.
- **Copies:** every image and audio file goes as a copy; another file of the Project or of its extra folders keeps its own path. The engine server serves only copies to the window (`/attachment?path=`, with the token). At each start it deletes each copy that no Draft, stash, Queue row, sent-Prompt record, or unsent draft names.
- **Picture paths:** a path of a picture file in the text gets a small preview (setting "Previews of picture paths", on by default). A picture is a `png`, `jpg`, `jpeg`, `gif`, `webp`, `bmp`, or `avif` file. The path can be a drive path with spaces (`C:\work\demo\Screen shot 1.png`, also in quotes), or it can start with `%NAME%`, `$env:NAME`, `~`, a Git Bash drive (`/c/`), or `/tmp/`, as a file link of the chat ([Layout](#layout)). An `svg` file gets no preview, because it is often a source file of code or of a design. In the Prompt box, the previews show in a strip above the text, after a wait of 400 ms with no typing, in the order of the paths, each with its file name, in one row. When the chips do not fit, the row scrolls to the side, as the strip of attachments does, and it shows the number of pictures. A hover on a path in the text scrolls its chip into view. The strip is not in the text, because a picture inside the text that you edit would change the caret moves, undo, and the Draft. Each path whose preview shows has the accent color in the text, with a highlight that changes no letter, as the command color does. A path with no file, or with a file that is no picture, keeps the text color. The color follows each edit: a path that you cut loses it at once, and a new path gets it when its chip comes. A hover on a chip marks each place of its path in the text with an accent background, and gives the chip itself an accent border with a soft glow. A hover on a path in the text gives its chip the same border and glow, and changes no caret, selection, or typing. The same path two times in the text has one chip and the color at both places. The previews are not attachments: the text of the box stays as you typed it, so the Draft, the Prompt history, the caret, undo, and a copy do not change, and the Prompt sends only the path. Claude reads the file with its tools. In a sent Prompt, each preview sits inline, right after its path, 40 px high, in the middle of the line. A folded Prompt shows all its previews in one row at the end of the folded part, above "Show the full Prompt", in the order of the paths, so no preview hides under the fold. When you unfold the Prompt, the row goes and the previews show at their paths. When the inline previews make a Prompt fold, it stays folded. The path stays text. In a sent Prompt too, the path of each preview that shows has the accent color. A hover on the path gives its preview the accent border with the glow, and a hover on a preview gives each place of its path an accent background and the preview the glow, inline and in the row of a folded Prompt. The glow fades in and out with the hover timing of the UI. A preview has the look of a thumbnail of a pasted image. A click opens the large view, and a right-click opens the file menu of a file link ([Turn files](#turn-files)). A path with no file shows nothing. A preview loads only near the view. A reply already shows the pictures that it names under the reply ([Turn files](#turn-files)), so a reply gets no path previews.
- **Audio player:** in the chat view, it also lets you seek on the waveform and set the speed (1x, 1.5x, 2x) and the volume. Only one audio file plays at a time. Audio files that Claude sends you use the same player. The player keeps no speed or volume: each play starts at 1x. The waveform comes from the audio file.

Sources: [#17](https://github.com/HaroldasKogstas/Harness/issues/17) (points 17 to 20, For the build), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (point 9).

### Slash menu

- **Menu:** `/` at the start of the box opens a menu with built-in commands, skills, plugin commands, and MCP prompts. The list comes from the Engine (`supportedCommands()`), and the Harness replaces it at each `commands_changed` message.
- **One list for each folder:** an Engine sends the commands of its folder: the global commands, and the commands and skills of the Project. The Harness keeps the list of each folder. The menu shows the list of the folder of the Tab: the folder of the Session, or the folder of the New Session form. So a Session in one Project shows the project commands of that Project, and not the project commands of another Project. A folder with no list yet shows the newest list of any folder.
- **Before the first Session:** the engine server keeps the newest list in `engine-commands.json` and the lists of the 20 newest folders in `engine-folder-commands.json` of the data folder. It loads them at its start, so the menu has the commands of the Engine at once. After its start, the engine server also asks an Engine for a new list: it starts an Engine with the same plugin and setting sources as a Session, in the folder of the newest Project, reads the list, and stops the Engine. This Engine starts no MCP server (`--strict-mcp-config` with no MCP config), so the list of the ask has the skills and the plugin commands, but not the commands that come from the prompts of an MCP server. The first Session adds them. This Engine gets no Prompt: it sends no request to the model, writes no transcript (`--no-session-persistence`), and is not a Session of the Sidebar, the Agents page, or the Engines of this run. Its registry file lives only while it runs, and the Harness removes its empty `session-env` folder. It runs one time for each start, and again in a folder that has no list yet when the New Session form or a Session Tab shows that folder. It never runs in a folder that [Folder trust](architecture.md#folder-trust) would ask about, because the project settings can hold hooks: at the start it uses the scratch folder in place of such a folder, and the New Session form and the Session Tab do not start it there. When a Session in the same folder sends a list while the ask runs, the list of the Session wins.
- **Rows:** each row shows the name, the argument hint, and the description.
- **Definition:** a row has a small file button at its right end, on the selected row and on the row under the pointer. A click on it opens the definition of the command in a dialog, and does not pick the command. A right-click on a row opens a menu with Show definition, and with Open file, Show in Explorer, and Copy path when the command has a file. A right-click on a command name that has the command color in the chat (a sent Prompt, a slash command row, a Queue row) opens the same menu, for the Session of that chat. A right-click on the head of a `Skill` call row of the chat opens the same menu for the skill name of the call; a click on the head still opens and closes the row. The dialog shows the name with the argument hint, the source ("Project skill", "Your skill", "Plugin harness", "Built into Claude Code", "Built into the Harness"), the path as a file link (a click opens the file) with Show in Explorer and Copy path, the front matter as a table, and the body as Markdown. A switch shows the raw text in a snippet with Wrap and Line numbers. Of a file over 256 KB, the dialog shows the first 256 KB and says so. A command with no file shows its description and a line that says why it has no file. Esc closes the dialog: the Prompt box keeps its text and its caret, and the slash menu opens again at the same row. The Harness does not change the file.
- **Definition file:** the engine server finds the file of a name in the order of the Engine. First a skill (`skills\<name>\SKILL.md`, or a skill whose `name` field is the name) in the `.claude` folder of the managed folder (`C:\Program Files\ClaudeCode`), in the Claude folder, in the folder of the Session and each parent folder up to the folder of the repo (not the home folder), and in each added folder. Then a command in `commands\` of the same places, with `:` for each subfolder: `/frontend:component` is `commands\frontend\component.md`. Then, for `plugin:name`, the skill or the command of that plugin. The plugins are the plugins of the Engine starts, the Harness plugin, and the installed plugins of the Claude folder. A command that the Engine marks as built-in has no file. The client sends only the name, and the Session or the folder of the New Session form. A name with `..`, a slash, a backslash, or a drive letter finds nothing. A plugin finds only a file whose real path is inside the folder of that plugin, so a manifest path with `..`, an absolute path, or a link finds nothing. The lookup only reads.
- **Fit:** the slash menu, the `@` menu, and the Prompt history search open up from the Prompt box. Each is at most as high as the room between the top of its pane, or of the part of the pane that scrolls, and the Prompt box, less a small gap. Its list scrolls inside. So no part of it goes under the Tab strip, also in the New Session form and in a low window.
- **Match:** as in the CLI, from the start of the name, or from the start of a word in it. A word starts after a `-`, `_`, `.`, `:`, or space, and the typed text can go on past such a character: `/grill-` finds `mattpocock-skills:grill-me`. The case does not matter. A name whose start, or whose part after the last `:`, starts with the typed text comes first. The other matches follow, in the order of the Engine.
- **Keys:** Tab puts the command in the box, and Enter runs it. In the middle of the text, `/` after a space completes skill names.
- **Color:** in the Prompt box, the name of a command gets the accent color of the slash menu, where the Engine reads it: a real command or skill as the first word of the Prompt, and a real skill later as a separate word with a space or the end of the text after it (`/deploy,` does not count). The Engine runs only the command at the start; a skill name later lets Claude run that skill. A name that is not in the slash menu of the Session keeps the text color. The color changes no letter, so the caret, the selection, the wrap, undo, and IME stay as they are. A Queue row and a sent Prompt of the chat color the same names, and a slash command row of the chat colors its command name and the same later skill names. Shell mode has no color.
- **Arguments:** the argument hint of a command gives its slots: each `[...]` or `<...>` group is one slot, and a hint with no group is one slot. A slot has a value list when it names its values (`[on|off]`, `[effort: low|high]`), when its name holds the word "model" (`opus`, `sonnet`, `haiku`, `fable`) or "effort" (`low`, `medium`, `high`, `xhigh`, `max`), or, for a command with one slot, when the command name holds such a word (`/model`, `/effort`). Else the slot is free text. The words after a known command at the start of the box, or after a skill later in the text that has the command color, fill the slots in order, one word for each slot. More than one space between the words changes nothing. The arguments end at the end of the line of the command: a word on a next line is never an argument. A word that fills a slot gets the argument color, a gray that is darker than the text. In a slot with a value list, only a value gets the color, with no regard to case: the command does not take another word as that argument. A slot whose list also has a placeholder (`[auto|<tokens>]`) colors each word. A free-text slot colors its one word too (`/btw [question]`, `/loop [interval] [prompt]`). The words after the last slot keep the text color. Shell mode has no color.
- **Value list:** while the caret is at the place of a slot with a value list, on the line of the command, right after the space or in a partly typed word, a small list opens above the caret, in the look of the slash menu. Its header is the slot name, and it shows the values that start with the whole word at the caret, also with the caret at the start or in the middle of the word. When that word is already a value, or when no value starts with it, the list does not show. So a caret at the start of a value, after a pick before it, opens no list there, and Enter sends. Up and Down move. The row under the pointer becomes the selected row too, so Tab and Enter take the row that has the highlight. The highlight is one block that slides to the new row, and the text of the row fades to the text color; with reduced motion, it jumps. Tab, Enter, or a click puts the value in the box with a space after it. The caret stays on the line of the command, right after that space, also when a next line follows. Enter does not send while the list is open. After a value, the list of the next slot opens at once. Esc closes the list until the next word. The list works in the Prompt box of a Session and of the New Session form.
- **Harness commands:** a Harness command with no argument (`/model`, `/rewind`) opens the Harness picker or menu. With an argument (`/model opus`), it runs at once. A command that needs the terminal pane opens the terminal pane ([Dialogs](#dialogs)). The table below holds each command of the [v1 cut](../../v1-cut.md) (group 5) that has Harness UI or runs in the terminal pane.
- **Engine commands:** every other command goes to the Engine as a Prompt that starts with `/`. While a Turn runs, it waits until the Turn ends. Its output shows as a slash command row.
- **Extensions:** a command of an Extension that is off is not in the menu ([Code layout](architecture.md#code-layout)).

| Command | What it does | Owner |
|---|---|---|
| `/model [name]`, `/effort [level]` | Open the model or effort menu of the Prompt row. With an argument, set the value for this Session at once. | [Prompt row](#prompt-row) |
| `/fast [on\|off]` | Switch fast mode for the Session | [Prompt row](#prompt-row) |
| `/plan [task]` | Set plan mode. With a task, also send the task as a Prompt. | [Prompt row](#prompt-row) |
| `/rewind` | Open the rewind menu | [Forks and rewinds](sessions.md#forks-and-rewinds) |
| `/branch [name]`, `/fork [prompt]` | Make a Fork at the end of the Session | [Forks and rewinds](sessions.md#forks-and-rewinds) |
| `/rename [name]` | Rename the Session. With no name, open the name for an edit, as F2 does. | [Session names](sessions.md#session-names) |
| `/move [Project or folder]` | Move the Session to another Project: to the Project with that name (or the one Project that a part of the name fits), or to that folder. With no value, open the Move dialog. | [Move to Project](sessions.md#move-to-project) |
| `/keep-going [on\|off]` | Turn Keep going on or off. With no argument, say the state and the time of the next keep-going Prompt. | [Keep going](#keep-going) |
| `/keep-warm [how long] [interval]`, `/keep-warm off`, `/keep-warm all` | Turn Keep warm on for how long, with a ping each interval, or turn it off. With no value, turn it on with the defaults, or say the state when it is on. `all` opens the dialog that keeps all warm Sessions warm. | [Keep warm](#keep-warm) |
| `/autocompact [auto\|size\|default]` | Set the Auto-compact window of the Session to Auto or to a size such as `400k`, or let the Session follow the default again. With no value, say the value and the point where the Session compacts. | [Auto-compact window](#auto-compact-window) |
| `/btw [question]` | Ask the question in the Side chat, and open the Side chat. With no question, open the Side chat. Nothing goes to the main agent. | [Side chat](#side-chat) |
| `/remote-control [name]`, `/rc [name]` | Connect the Session to claude.ai and the Claude app. While Remote Control is on, disconnect it. | [Remote Control](#remote-control) |
| `/clear` | Make a new Session in the same Tab | [Tabs](window.md#tabs) |
| `/exit` | Close the Tab and stop the Engine at once. It asks first while a Turn runs. | [Tabs](window.md#tabs) |
| `/background` | Close the Tab. The Session keeps running. | [Tabs](window.md#tabs) |
| `/stop` | Stop the Engine of the Session at once. It asks first while a Turn runs. The Tab stays. | [Idle Engines](architecture.md#idle-engines) |
| `/resume [id or name]` | Focus the search box of the Sidebar. With an argument, open that Session. | [Sidebar](window.md#sidebar) |
| `/add-dir [path]` | Add the folder to the running Session and to its stored launch options. With no path, open a folder picker. | [Engine](architecture.md#engine) |
| `/context` | Show the Session rail, and open its Context Module | [Session rail](window.md#session-rail) |
| `/mcp` | Show the Session rail, and open its MCP servers Module | [Session rail](window.md#session-rail) |
| `/tasks` | Show the Session rail, and open its Background tasks Module | [Session rail](window.md#session-rail) |
| `/loop` | It goes to the Engine. Its rows show in the Background tasks Module. | [Session rail](window.md#session-rail) |
| `/goal` | It goes to the Engine. The goal proposal shows in the plan card frame. | [Docked cards](#docked-cards) |
| `/subtask <task>` | It goes to the Engine. The chat view shows the Subagent lane. | [Kinds of message](#kinds-of-message) |
| `/copy [N]` | Copy the Markdown of the Nth latest reply (default 1), as Copy in the Turn footer does | [Kinds of message](#kinds-of-message) |
| `/diff` | Open or close the Diff pane | [Diff pane](#diff-pane) |
| `/rate-limit-options` | Show the Limit options: Wait, and the usage page of claude.ai | [Limit notice and Continue banner](#limit-notice-and-continue-banner) |
| `/help` | Open the slash menu with all commands, with a link to the Keys section of the Settings page | [Key map](settings-and-keys.md#key-map) |
| `/config` | Open the Settings page | [Settings page](settings-and-keys.md#settings-page) |
| `/status` | Open the Engine section of the Settings page | [Engine section](settings-and-keys.md#engine-section) |
| `/export [file]` | Write the Markdown export | [Export and import](sessions.md#export-and-import) |
| `/stats` | Open the Stats page | [Stats page](search-and-stats.md#stats-page) |
| `/usage`, `/cost` | Show a local notice in the chat view: the Usage, the Cost, the work time, and the lines changed of this Session, with the Limit bars. The notice goes neither to Claude nor into the transcript. | [Stats page](search-and-stats.md#stats-page) |
| `/storage` | Open the Storage page | [Delete and the Storage page](sessions.md#delete-and-the-storage-page) |
| `/login`, `/logout` | Run `claude auth login` or `claude auth logout` in a Terminal | [Dialogs](#dialogs) |
| `/plugin`, `/permissions`, `/hooks`, `/memory`, `/skills`, `/auto-mode-setup` | Open a dialog run | [Dialogs](#dialogs) |

Sources: [#17](https://github.com/HaroldasKogstas/Harness/issues/17) (point 21), [#18](https://github.com/HaroldasKogstas/Harness/issues/18), [#12](https://github.com/HaroldasKogstas/Harness/issues/12), [#22](https://github.com/HaroldasKogstas/Harness/issues/22), [#23](https://github.com/HaroldasKogstas/Harness/issues/23), [#26](https://github.com/HaroldasKogstas/Harness/issues/26), [#27](https://github.com/HaroldasKogstas/Harness/issues/27), [#30](https://github.com/HaroldasKogstas/Harness/issues/30), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (point 4), [v1 cut](../../v1-cut.md) (group 5).

### @ mentions

- `@` opens a fuzzy list of the files and folders of the Project and its extra folders.
- The list does not show git-ignored files. The SDK has no method for the `file_suggestions` request of the protocol, so the Harness lists the files itself, with the git ignore rules.
- Tab or Enter puts `@path` in the box, and the mention shows as a pill. A line range is possible, for example `@path#L10-20`. After `@"`, the typed text can hold spaces, so a name with a space can be found: `@"my no` finds `docs/my notes.md`.
- The Engine reads the file when the Prompt goes out.
- The list takes item providers on the engine server. A Later kind of item (@ Sessions, @ agents, MCP resources) adds a provider, and the pill stays the same.
- A pill is the `@path` text of the Draft, so a recalled Prompt brings its pills back.
- One core call of the contract, `attachMention(sessionId, path)`, adds an `@path` pill to the Draft of a Session. "Attach as context" of the Path menu and of the Diff pane use it.

Sources: [#17](https://github.com/HaroldasKogstas/Harness/issues/17) (point 22, Check before coding).

### `!` shell mode

- `!` at the start of an empty box sets shell mode. The box gets an orange border and a `!` label. Backspace on an empty box ends shell mode.
- Enter runs the command in the folder where the Session runs, in the shell of the `defaultShell` Engine setting (Git Bash on this PC).
- The Session host runs the command, so an engine server restart does not stop it ([Session host](architecture.md#session-host)).
- The output streams into the chat view. Then Claude replies, as in the CLI. The Engine setting `respondToBashCommands: false` stops the reply.
- The Harness sends the command and its output to the Engine in the CLI form (`<bash-input>`, `<bash-stdout>`, `<bash-stderr>`), with `shouldQuery: false` when `respondToBashCommands` is false.
- Esc stops the command. While a Turn runs, a `!` command waits until the Turn ends.
- While the command runs, a live `!` row at the end of the chat view streams its output, with "running". After an engine server restart, the row comes back with all its output from the Session host. At the end, the transcript row takes its place.
- The Harness sends two messages: `<bash-input>cmd</bash-input>` with `shouldQuery: false`, then `<bash-stdout>…</bash-stdout><bash-stderr>…</bash-stderr>` with `shouldQuery` from `respondToBashCommands` (default true). After Esc, the second message also has `shouldQuery: false`. This is the form of the CLI (read in the Engine code of 2.1.316).
- A Quit and a Full restart do not wait for a `!` command. Their bar lists it, and you confirm one time ([Quit and shutdown](architecture.md#quit-and-shutdown)).

Sources: [#17](https://github.com/HaroldasKogstas/Harness/issues/17) (points 23, 24, Check before coding), [ADR 0002](../../adr/0002-session-host.md).

### Queue and steering

1. **Delivery:** Enter while a Turn runs puts the Prompt in the Queue. Claude reads it in the same Turn, after the tool calls that run now are done (SDK `priority: 'next'`). `/` and `!` commands wait until the Turn ends.
2. **Send now:** Ctrl+Enter sends the Draft and the Queue at once (`priority: 'now'` with `origin: { kind: "human" }`). Work that can go to the background (a shell command, a subagent, an MCP call) goes there. Claude reads the Prompt in the same Turn. If no work can go to the background, the Turn stops. With Claude idle, Enter and Ctrl+Enter do the same.
3. **Queue rows:** queued Prompts show in gray at the end of the chat view, in order. When Claude reads a queued Prompt, its Queue row goes, and the Prompt shows as a Prompt row at its place in the Turn, from its `queued_command` line ([Your Prompts](sessions.md#transcript-reader)). The Turn goes on under it. Each one has Edit (back into the box), Send now (that Prompt goes as Ctrl+Enter sends it), and Remove. You can drag one to change the order.
4. **Take back:** Up on the first line of the box takes back all queued Prompts, one per line before your text, as in the CLI.
5. **Store:** the Queue stays in the side store until the Engine takes each Prompt, so it survives every restart. During the wait of a Quit or of a Full restart with its bar, new Prompts stay in the Queue, and the Engine gets none of them. A quiet Full restart does not pause the Queue ([Full restart](architecture.md#full-restart)). They go out after the next start, or at once when you cancel the Quit ([Quit and shutdown](architecture.md#quit-and-shutdown)).
6. **Esc:** Esc first closes an open menu or list. If none is open and a Turn runs, Esc asks first: the dialog "Stop Claude?" opens, with Stop (Enter) and Cancel (Esc, or a click outside). The dialog shows inside the chat view of the Session: its dim layer covers only that chat view, and the rest of the window stays as it is. Stop stops the Turn. So Esc Esc opens and closes the dialog and never stops the Turn. The dialog closes by itself when the Turn ends. Esc with the focus in the chat view asks the same. The Stop button of the Prompt box stops the Turn at once, with no dialog. A `!` command stops at once on Esc. Claude keeps its work so far, and the Queue goes out at once, as in the CLI. When the Engine still starts, the Prompt never goes to it: the Turn ends, and the Prompt goes back into the Draft. Esc never clears the box (the CLI clears it on Esc Esc). Esc Esc on an empty box opens the rewind menu, but only if Claude was idle at the first Esc. The two presses must come within 500 ms.
7. **Limits:** at a Limit, Enter puts the Prompt in the Queue with "waits for tomorrow 02:00 AM". The time is the reset time of the newest Limit reading ([Limits](search-and-stats.md#limits)). The Limit readings are core, so the note works also while the Stats Extension is off. The Prompt goes out by itself when the Limit resets, as in the Claude app. The Limit notice of the chat view offers Wait and the usage page of claude.ai ([Limit notice and Continue banner](#limit-notice-and-continue-banner)).
8. **Diff comments:** the Prompt of Diff comments goes to the Queue while a Turn runs ([Diff comments](#diff-comments)).
9. **Turns that Claude starts:** Claude can start a Turn with no Prompt from you: for a background task report, a `/loop` or timer tick, or a queued Prompt that it reads after the Turn end. The first reply of that Turn makes the Session Running. Then the Turn works as any other: Enter puts the Prompt in the Queue, and Esc stops the Turn.

Sources: [#17](https://github.com/HaroldasKogstas/Harness/issues/17) (points 24 to 26, 28), [#32](https://github.com/HaroldasKogstas/Harness/issues/32), [ADR 0008](../../adr/0008-tray-and-lifecycle.md) (Quit), [#25](https://github.com/HaroldasKogstas/Harness/issues/25).

### Prompt row

- The row under the text is the row of the style pick H12: the permission mode, the model, the effort, the attach button, and Send.
- While a Turn runs, Stop shows. When the box has text, Send shows next to it, and it puts the Prompt in the Queue, as Enter does.
- There is no usage ring. The 5-hour and Weekly Modules of the status line show the Limits ([Status line](window.md#status-line)).
- **This Session only:** the mode, model, and effort menus, and `/model <name>`, change only the Session (SDK `setPermissionMode()`, `setModel()`, and the effort call). The side store keeps the new value with the launch options of the Session ([Engine](architecture.md#engine)). They save no default, because the Harness never writes Engine settings in v1. A change is the new "Last used" value of the New Session defaults ([New Session defaults](window.md#new-session-defaults)).
- **Plan mode:** the mode menu and `/plan` set it. `/plan <task>` also sends the task as a Prompt.
- **Mode of the Engine:** while an Engine runs, the mode chip shows the mode that the Engine reports: the `permissionMode` of its `system/init` message at each Turn start and of each `system/status` message. A change that you make shows at once. Claude Code can change the mode itself: it goes from `auto` to `default` when auto mode is not available (a model or fast mode that does not support it, a setting, or the service), and it enters plan mode for a task. Then a notice in the chat names the mode of the Session and the mode of the Engine. Such a change does not change the launch options of the Session or the "Last used" mode. At your next Prompt, the Harness asks the Engine for the mode of the Session again, except in plan mode. If the Engine still cannot take it, the chip keeps the mode of the Engine.
- **Next mode key:** Shift+Tab goes to the next mode of the list, and after `auto` comes `default`. Each press shows a notice in the chat with the new mode, so a press by mistake does not go unseen. A new press replaces the notice of the last press.
- **Model menu:** the menu shows the newest version of each family first, in the order Fable, Opus, Sonnet, Haiku, each with the note of the Engine for that family. "More models" opens the older versions in place, newest first. "Other…" opens a field for any model ID. A pick sends the plain model ID to the Engine, such as `claude-fable-5-2`. The chip and the launch options line show the display name, such as "Fable 5.2". A value that the list does not know shows as it is.
- **Model list:** the known versions are the models of the price table ([Cost and the price table](search-and-stats.md#cost-and-the-price-table)), the models that the Engine lists (`supportedModels()`), and the models of the usage record. The engine server asks the Engine at each Engine start and keeps the last list in the side store, so the New Session page has it before an Engine runs. On 2026-11-11, Engine 2.1.322 listed only Opus 5.5, Fable 5.1, Sonnet 5.5, and Haiku 5.5. It accepted `claude-fable-5-2` too, and each plain model ID got the 1M context window.
- **Model of a Session:** a Session continues on the model and the effort of its last reply: `message.model` and `effort` of the last reply line of the main thread. This holds also when the Session ran in the Claude app or a CLI since you used it here. A model or an effort that you pick in the Harness after that reply wins. The chips, the Model Module of the status line, and the Engine start use this one rule. The engine server reads the transcript from its end until it finds the reply, however large the lines after it are. The chips show when the launch options of the Session are known, so they never show the defaults of the Engine first.
- **Menu title:** a chip menu has a title row at its top that names the choice: "Permission mode", "Model", or "Effort". This holds in the Prompt box of a Session and on the New Session page.
- **Menu place:** a chip menu opens up from its chip. It opens down when it has more room below. It stays inside the panel that clips it, and it scrolls when it is higher than that room. The model menu opens at the marked model, and it keeps its scroll position.
- **Menu close:** a chip menu does not take the focus from the box, so you can type on. A pointer press outside the menu and its chip closes it, also a press in the text of the box. A focus move to another element closes it. Esc closes it, and the focus stays where it was: in the box, or on the chip. The "+" button opens the file dialog of Windows, not a menu. The slash menu and the @ list close the same way, but a press in the text of the box keeps them open. The Ctrl+R list closes on a press in the text too.
- **Fast mode:** a fast mode switch in the model menu, and `/fast`. The Model Module of the status line shows "fast" while it is on ([Status line](window.md#status-line)).
- **Cache note:** when the context is larger than 100,000 tokens, the model menu says that a model switch reads the whole context again, with no cache. The New Session page never shows the note, because a new Session has no context.
- **Remote chip:** while Remote Control is on for the Session, the chip "Remote" follows the flame toggle ([Remote Control](#remote-control)).
- **Auto-compact chip and Keep going toggle:** for a Session, the order after the effort chip is the chip of the Auto-compact window ([Auto-compact window](#auto-compact-window)), the Keep going toggle ([Keep going](#keep-going)), and the flame toggle. In a bottom row of the Prompt box that is narrower than 28rem (448 px at 100 %), the chip and the toggle hide, so the chips of the mode, the model, and the effort keep their room and never lie over each other. The Context Module, `/autocompact`, the Session menu, and `/keep-going` still give both.
- **Thinking:** there is no switch for extended thinking. Current models think by themselves, and the effort level covers it. The chat view shows the thinking.

Sources: [#17](https://github.com/HaroldasKogstas/Harness/issues/17) (point 29), [#20](https://github.com/HaroldasKogstas/Harness/issues/20), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (point 1), [v1 cut](../../v1-cut.md) (groups 4, 12, and 14).

### Prompt box keys

Prompt box keys copy the Claude Code CLI. A window key never takes a key of this table ([Key map](settings-and-keys.md#key-map)). The CLI keys that the Harness does not copy (the readline keys, the Ctrl+T task list, Ctrl+D exit, and the Ctrl+G editor) are free, and their window meaning applies. Ctrl+G acts only on a plan card ([Docked cards](#docked-cards)).

| Key | Action |
|---|---|
| Enter | Send. While a Turn runs: put the Prompt in the Queue. At a Limit: queue it, with "waits for tomorrow 02:00 AM". After a hidden-character clean-up: a second Enter sends. |
| Shift+Enter, `\` then Enter | New line |
| Ctrl+Enter | Send now: the Draft and the Queue at once. With Claude idle: the same as Enter. |
| Up, Down | Move between the lines, then through the Prompt history. A wrapped line counts as more than one line. Down past the newest Prompt brings the Draft back. |
| Up on the first line, with a Queue | Take back the queued Prompts first. The next Up goes into the history. |
| Up on an empty box, right after Esc | Bring back the Prompt that you just sent, and rewind to before it ("Up to edit") |
| Ctrl+R | The history search list. In the list: type to filter, Up and Down move, Enter puts the Prompt in the box, Esc closes, Ctrl+S cycles the scope. |
| Ctrl+S | Stash the Draft. On an empty box: bring the stash back. |
| Ctrl+C | With a selection: copy. Else: clear the box (Up brings the text back). It never stops a Turn. |
| Esc | Close an open menu or list. Else, while a Turn runs: ask "Stop Claude?" and stop the Turn on Stop or Enter (the Queue goes out at once), or stop the `!` command at once. It never clears the box. |
| Esc Esc, on an empty box | The rewind menu, only if Claude was idle at the first Esc |
| Tab | In a menu: put the selected item in the box. Else nothing. |
| Shift+Tab | Next permission mode |
| Ctrl+Shift+M, Ctrl+Shift+I, Ctrl+Shift+E | The mode, model, and effort menus |
| Alt+P | The model menu |
| Ctrl+V, Alt+V | Paste text, images, or files. Ctrl+V again with the same text expands the paste chip. |
| Ctrl+Z | Undo |
| Ctrl+Y, Ctrl+Shift+Z | Redo |
| PageUp, PageDown | Scroll the chat view |
| `/` at the start; `/` after a space | The slash menu; skill names |
| `@` | The list of Project files and folders |
| `!` at the start of an empty box | Shell mode. Backspace on an empty box ends it. |
| Backspace on a paste chip | Delete the whole chip |
| Typing while the chat view has the focus | The keys go to the box. Ctrl+V pastes into it. |

Sources: [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (point 12, Prompt box), [#17](https://github.com/HaroldasKogstas/Harness/issues/17) (point 30).

### Prompt box settings and stores

| Setting or state | Value | Store |
|---|---|---|
| Spell check | On, US English only | `settings.json`, Chat section |
| Paste chip size | More than 800 characters or 3 lines. Fixed in v1. | The code |
| Unsent drafts | The last 20 per Project. Fixed in v1. | Side store |
| Ctrl+R scope | All Projects at each start of the list | The code |
| Shell of `!` commands | `defaultShell` (now Git Bash). An Engine setting, read only. | `~/.claude/settings.json` |
| Reply to `!` commands | `respondToBashCommands`. An Engine setting, read only. | `~/.claude/settings.json` |
| Drafts, the stash, the Queue, and the Prompt history of Harness Sessions | - | Side store |
| Copies of pasted and attached files | - | `attachments\<Session ID>\` in the data folder |
| Speed and volume of the audio player | Not kept | - |

Sources: [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (points 5, 8, 9, 10), [#17](https://github.com/HaroldasKogstas/Harness/issues/17) (For the build).

## Diff pane

The Diff pane shows what a Session changed, file by file. It has four diffs: the Session diff (the default), the Turn diffs, Uncommitted, and Branch. Diff comments go back to the Session together, as one Prompt. Each file opens in the diff window of Rider. The Turn diffs and the rewind menu link both ways.

Sources: [#26](https://github.com/HaroldasKogstas/Harness/issues/26), [ADR 0007](../../adr/0007-diffs-from-the-transcript.md), [GLOSSARY.md](../../../GLOSSARY.md) (Changes: Session diff, Turn diff, Diff comment).

### The four diffs

1. **Session diff** (the default): each file that Claude edited in the Session, from before its first edit to the file on disk now. Subagent edits count too. A file that has its old text again leaves the diff.
2. **Turn diffs:** the edits of one Turn. Each file goes from its text before the first edit of the Turn to its text after the last edit of the Turn. This text comes from the transcript, not from the disk, so a Turn diff is a snapshot. The picker lists the Turns on the current path that changed files, as `T1`, `T2` (as in the CLI), with the first line of the Prompt and the counts.
3. **Uncommitted:** git. All changes since the last commit, staged and unstaged, with new files. Ignored files stay out.
4. **Branch:** git. All changes since the branch split from the default branch, with the uncommitted changes. The split point is the merge base with `origin/HEAD`, else with `main` or `master`.

Sources: [#26](https://github.com/HaroldasKogstas/Harness/issues/26) (points 1 to 4, For the build), [ADR 0007](../../adr/0007-diffs-from-the-transcript.md).

### Where the diffs come from

- **Transcript:** the Session diff and the Turn diffs come from the Edit and Write results in the transcripts of the Session and its subagents. Each result holds the patch (`structuredPatch`). They do not come from git or from checkpoints.
- **Big files:** a result holds the full file before the edit (`originalFile`) only for a file of less than 10,000 characters. For a bigger file, `originalFile` is null. Then the Harness rebuilds the text before each edit: it applies the patches in reverse, from the newest known text back. The newest known text is the text after the last edit that it can rebuild, else the file on disk. The context lines of each hunk must match. If they do not match, the file shows the hunks of its results only, with the mark "partial".
- **Every Session:** so these two diffs work for every Session (app, CLI, or Harness), with no Engine and no git, also while the Session is open elsewhere. The CLI `/diff` has the same split: its Turn views come from Claude's edits, and its main view from git.
- **No git:** a Project with no git has only the Session diff and the Turn diffs.
- **Commands:** the transcript does not hold the file changes of a command (Bash, PowerShell). So they show only in Uncommitted and Branch, as in the CLI.
- **Reader:** the one transcript reader reads these fields too, and it skips unknown lines ([Transcript reader](sessions.md#transcript-reader)).
- **Keys found on this PC:** an Edit result has `filePath`, `oldString`, `newString`, `originalFile`, `replaceAll`, `structuredPatch`, and `userModified`. A Write result has `type` (`create` or `update`), `filePath`, `content`, `originalFile`, `structuredPatch`, and `userModified`. A hunk has `oldStart`, `oldLines`, `newStart`, `newLines`, and `lines`. Some Edit results also have `contentNotInModelContext` or `staleRecovered`.

Sources: [#26](https://github.com/HaroldasKogstas/Harness/issues/26) (points 5, 6), [ADR 0007](../../adr/0007-diffs-from-the-transcript.md), [ADR 0001](../../adr/0001-agent-sdk-engine.md).

### Edge rules

- **Subagents:** their edits have a "subagent" mark. A Turn diff includes the subagent edits of that Turn. A file that only subagents changed also has the mark "Rewind does not restore", because checkpoints skip subagent edits.
- **Other writers:** when a file on disk differs from its text after the last edit of this Session, another Session or the user changed it. The file stays in the Session diff, with the mark "changed outside this Session".
- **Forks:** the Session diff of a Fork starts at its fork point. The copied Turns belong to the source, so they are not in the Turn picker of the Fork ([ADR 0004](../../adr/0004-forks-and-rewinds.md)).
- **Side paths:** after "Restore conversation" keeps the code, the edits on the side path still count in the Session diff while they stay on disk. Side-path Turns are not in the picker. Their inline diffs stay in the chat view.

Sources: [#26](https://github.com/HaroldasKogstas/Harness/issues/26) (points 7 to 10), [ADR 0007](../../adr/0007-diffs-from-the-transcript.md).

### Place and layout

- **Place:** right of the chat column and left of the Session rail. You can drag its edge. A button makes it fill the Tab, and back. The rail still hides itself when the chat view is too narrow ([Session rail](window.md#session-rail)).
- **One per Session:** the pane belongs to the Session. Its open state, its width, and its diff survive a Tab swap and a restart. It shows only with the Session view, never on a page ([Window layout](window.md#window-layout)).
- **Layout:** the diff picker on top, then the file list with the counts of each file, then all diffs in one scroll, as in the CLI. A click on a file jumps to its diff. The diffs are unified only, because Rider shows them side by side.
- **Collapsed:** Unity `.meta` files and files with more than 500 changed lines start collapsed. A binary file shows one row with its old and new size.
- **Limits of Uncommitted and Branch:** git gives at most 4 MB of diff text. The files after that point show as large files, with their line counts from `git diff --numstat`. Only the first 200 new files get lines, with at most 4 MB of text in all. The other new files show as large files. A large file shows one row with its old and new size.

Sources: [#26](https://github.com/HaroldasKogstas/Harness/issues/26) (points 11, 13, 14).

### Ways to open it

| From | Result |
|---|---|
| The diff chip in the chat header | The pane opens with the Session diff. |
| `/diff`, Ctrl+Shift+D | The pane opens or closes, as `/diff` does in the CLI. When it opens, the focus goes into the pane, so that F7 and F8 work at once. |
| The "3 files +40 −2" link at the end of a Turn, and the files chip of its Work line | The pane opens with that Turn diff. |
| A click on an inline diff in the chat view | The pane opens at that file in that Turn diff. |
| The Git Module of the status line | The pane opens with Uncommitted ([Status line](window.md#status-line)). |
| The Finished event of a Turn in the Inbox | The pane opens with that Turn diff ([Inbox events](inbox.md#inbox-events)). |
| "Show diff" in the rewind menu | The pane opens with the rewind preview ([Rewind links](#rewind-links)). |

Sources: [#26](https://github.com/HaroldasKogstas/Harness/issues/26) (point 12), [#28](https://github.com/HaroldasKogstas/Harness/issues/28), [#21](https://github.com/HaroldasKogstas/Harness/issues/21), [#32](https://github.com/HaroldasKogstas/Harness/issues/32).

### Counts

- **Diff chip:** the chip in the chat header shows the counts of the Session diff, such as `+40 −2`, and lists the files on hover. With no changes, it shows a dim "No changes", and it still opens the pane.
- **Git Module:** it keeps the git counts of the status line. A click opens Uncommitted, through a command of the Extension contract, because one Extension never imports another. While diff review is off, the Git Module has no click.
- **Turn end and Inbox:** each Turn that changed files ends with its counts. The Finished event of such a Turn in the Inbox shows its counts too.
- **Sidebar:** rows show no counts.

Sources: [#26](https://github.com/HaroldasKogstas/Harness/issues/26) (points 18 to 21, For the build), [#20](https://github.com/HaroldasKogstas/Harness/issues/20) (comment of 2026-10-29).

### File actions and Rider

- **File actions:** each file has "Open in Rider" and the Path menu ([Path menu](window.md#path-menu)): Attach as context, Open in editor, Show in Explorer, and Copy path. Attach as context adds the path to the Draft as an `@path` mention pill.
- **Open in Rider:** it runs `rider64.exe diff <left> <right>`. The left side is a read-only temp copy of the old text. The right side is the real file: you can edit it there, and the arrows of Rider revert single changes. A Turn diff uses read-only temp copies on both sides. For Uncommitted and Branch, the left side is the git text (HEAD or the merge base).
- **Temp copies:** they go in `tmp\diff\` in the data folder. The Harness empties this folder at each start ([Stores and files](architecture.md#stores-and-files)).
- **Open in editor:** it opens the file in Rider at the line (`rider64.exe --line <n> <path>`).
- **Rider path:** `rider64.exe` is not on PATH. The Harness uses the newest one in the JetBrains folders (Program Files and Toolbox). The Rider path setting can set it. On this PC it is `C:\Program Files\JetBrains\JetBrains Rider 2025.1.4\bin\rider64.exe` (version 2025.1.5).

Sources: [#26](https://github.com/HaroldasKogstas/Harness/issues/26) (points 15, 27 to 29, For the build), [#32](https://github.com/HaroldasKogstas/Harness/issues/32).

### Diff comments

- **Add:** click the + next to a line number, or drag over the line numbers for a range. The header of a file takes one comment with no line, so the pane needs no "ask" button, as the CLI has. Enter adds the comment. You can edit or discard a comment before you send.
- **Send:** Ctrl+Enter, or "Send N comments", sends all comments as one Prompt. Each comment holds the path, the line numbers, the quoted lines, the diff it came from (such as `T3`), and its text, so that Claude finds the place. The Draft stays as it is. While a Turn runs, the Prompt goes to the Queue. Sent comments leave the pane.
- **Text form:** the Prompt holds one fixed Markdown block for each comment: the path with the line range and the diff name, a quote of the lines, and then the text. The chat view draws the blocks from the record in the side store for a Harness Session, and from the fixed form for other Sessions.
- **Keep:** unsent comments live in the side store. They survive a Tab swap and a restart.
- **Outdated:** when the lines under a comment change, the comment stays, with its quoted text and an "outdated" mark.
- **Any diff:** comments work on all four diffs. In a Turn diff, the line numbers are those of the text after the Turn. A comment belongs to the ID of its diff, not to the name of the diff.
- **Not in this diff:** a comment of another diff, and a comment whose line left the diff, show in a list on top of the pane, with the file, the diff name, and Discard. Send sends them too.
- **In the chat view:** the Prompt shows one block for each comment ([Kinds of message](#kinds-of-message)).

Sources: [#26](https://github.com/HaroldasKogstas/Harness/issues/26) (points 22 to 26), [#28](https://github.com/HaroldasKogstas/Harness/issues/28).

### Rewind links

- **No revert button:** the diff of Rider reverts single changes, and a Diff comment can ask Claude to revert one. This keeps the skip of "Recent edits with restore" in the [v1 cut](../../v1-cut.md).
- **From a Turn diff to Rewind:** each Turn diff has "Rewind to before this turn". It opens the rewind menu at the Prompt of that Turn ([Forks and rewinds](sessions.md#forks-and-rewinds)).
- **From Rewind to the diff:** in the rewind menu, "Restore code" and "Restore code and conversation" list the files and the line counts that the restore changes, with "Show diff". "Show diff" opens the Diff pane with the rewind preview: each file from its text at that Prompt to the file now. That is what the restore reverts.
- **Forks:** a Fork can rewind only to its own Prompts, and its copied Turns are not in its picker.

Sources: [#26](https://github.com/HaroldasKogstas/Harness/issues/26) (points 30 to 33), [ADR 0004](../../adr/0004-forks-and-rewinds.md).

### Live updates and open elsewhere

- **Live:** while a Turn runs, the Session diff and the Turn diffs update at each new edit in the transcript. An update keeps the scroll place of the pane. Only a new diff or file in the pane state scrolls to that file. The git diffs update after file events, with the event rules and limits of the Git Module ([Data and updates](window.md#data-and-updates)). Only the visible Tab updates.
- **Open elsewhere:** all diffs show. Diff comments wait. Send and "Rewind to before this turn" are off ([ADR 0005](../../adr/0005-open-elsewhere-read-only.md)).
- **Terminal fallback:** the same holds while the Session runs in the Terminal fallback. "Rewind to before this turn" is off there too ([Forks and rewinds](sessions.md#forks-and-rewinds)).

Sources: [#26](https://github.com/HaroldasKogstas/Harness/issues/26) (points 16, 17).

### Diff pane keys

Window keys such as Ctrl+Shift+D copy Rider. In the Prompt box, Ctrl+Enter sends now. In the Diff pane, Ctrl+Enter queues the comments while a Turn runs.

| Key | Action |
|---|---|
| Ctrl+Shift+D, `/diff` | Open or close the Diff pane. When it opens, the focus goes into the pane. Ctrl+Shift+D also works while a Terminal has the focus. |
| F7 or F8 | Next change. It goes on into the next file. |
| Shift+F7 or Shift+F8 | Previous change. It goes on into the previous file. |
| Enter, in a Diff comment | Add the comment |
| Shift+Enter, in a Diff comment | New line |
| Esc, in a Diff comment | Close the field |
| Ctrl+Enter | Send all comments as one Prompt. While a Turn runs, it goes to the Queue. |
| Ctrl+F | Find in the diff |
| Esc | Move the focus back to the Prompt box |

Sources: [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (Diff pane, Whole window), [#26](https://github.com/HaroldasKogstas/Harness/issues/26) (point 34).

### Diff pane build notes and settings

- Diff review is one Extension, `diff-review` ([ADR 0006](../../adr/0006-core-extensions-and-builds.md)). It uses three kinds of the contract: a pane, a chat header item, and a Turn-end item ([Code layout](architecture.md#code-layout)). The Later panes use the pane kind too.

| Setting or state | Default | Store |
|---|---|---|
| Rider path | The newest `rider64.exe` in the JetBrains folders | `settings.json`, General section |
| The Diff pane state of each Session: open, width, and diff | - | Side store |
| Unsent Diff comments | - | Side store |

Sources: [#26](https://github.com/HaroldasKogstas/Harness/issues/26) (For the build), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (points 5, 9).

## Terminal pane

The terminal pane sits at the bottom of the chat column. It holds the Terminals of one Session: shells, dialog runs, and the Terminal fallback. The terminal pane is part of the core ([ADR 0006](../../adr/0006-core-extensions-and-builds.md)).

Sources: [#27](https://github.com/HaroldasKogstas/Harness/issues/27), [GLOSSARY.md](../../../GLOSSARY.md) (Terminal pane, Terminal, Terminal fallback, Dialog run).

### Place

1. **Where:** the pane opens at the bottom of the chat column, under the Prompt box, as in Rider and VS Code. The Sidebar and the Session rail stay. The Terminal button in the chat header and Ctrl+` open it.
2. **Size:** drag the top edge to set the height (at least 120 px, default 260). A double-click on the edge sets the default height again. All Sessions share one height. A button makes the pane fill the chat column. Each Session remembers whether its pane is open.
6. **Never empty:** the pane shows only while it holds a Terminal. When its last Terminal ends with code 0 or you close it, the pane closes, as the VS Code panel does. So the pane of a Sign-in Terminal closes after the sign-in. After a restart, a pane whose Terminals are gone stays closed.
3. **Pages:** the pane shows with the Session view and on the New Session page. On the other pages of a Tab (Search, Inbox, Stats, Storage, Settings, and the Fork tree), it hides, and its Terminals keep running. One exception: while a run from the Engine section of the Settings page is open, the pane shows on the Settings page with that run ([Dialogs](#dialogs)).
4. **New Session page:** a new Terminal there starts in the picked folder. It joins the Session when the first Prompt starts that Session. If you close the Tab before the first Prompt, its Terminals end. With Worktree on, the worktree does not exist before the first send. So the Terminals that you opened before it keep running in the picked folder, and new Terminals start in the worktree ([New Session page](window.md#new-session-page)).
5. **Session, not Tab:** the pane belongs to the Session. When its Tab opens another Session, its Terminals keep running ([Tabs](window.md#tabs)).

Sources: [#27](https://github.com/HaroldasKogstas/Harness/issues/27) (points 1 to 5), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (point 9).

### Terminals

1. **Several Terminals:** the pane holds several Terminals. Each Terminal is one shell or Claude Code CLI process. A strip in the pane header shows their names (the title that the program sets), with + and ×, as in the Claude app and Rider.
2. **Shell:** a new Terminal starts Windows PowerShell, as Rider and Windows Terminal do on this PC. The + menu also offers Git Bash and Command Prompt. The Default shell setting sets the shell of a new Terminal. Rider has no shell override on this PC, and PowerShell 7 is not installed. The Bash tool of Claude Code and `!` commands use Git Bash.
3. **Folder and environment:** a Terminal starts in the folder where the Session runs: its worktree, if it has one, or the folder that the side store records for an imported Session ([Session list and Projects](sessions.md#session-list-and-projects)). It gets the clean environment of [ADR 0001](../../adr/0001-agent-sdk-engine.md), read fresh from Windows at each start ([Session host](architecture.md#session-host)).
4. **Which `claude`:** the CLI runs that the Harness starts (the Terminal fallback, dialog runs, and subcommands) use the Engine's `claude.exe`. So the CLI and the Engine always have the same version. A `claude` that you type in a shell comes from your PATH, as in Rider: now the installed 2.1.312, which updates itself.
5. **Own Terminal:** each Harness action (a dialog, Sign in, the Terminal fallback) opens its own Terminal. The Harness never types into your shell. A Terminal Tab gives its command line to its shell as a start argument ([Terminal Tab](window.md#terminal-tab)).
6. **Terminal menu:** select text in a Terminal, then right-click and choose "Add to Prompt". The text goes into the Draft as a paste chip, as in the Claude app. The menu also has Copy (with a selection) and Paste. Shift+F10 and the Menu key also open this Terminal menu.
7. **End:** when the program in a Terminal ends with code 0 (for example, you type `exit`), the Terminal closes. For any other code, it stays open with its output and the code. A program that you started from the Terminal, such as an editor, stays open. × of a Terminal, the idle rule, a Full restart, and Quit close its pseudo console, as Windows Terminal does. The shell and the console programs that run in it end. A program that the shell started with its own window, such as a Unity editor from `Start-Process`, keeps running. The Session host runs Terminals outside its job objects and its child list, as it runs a Start command.
8. **Process:** the Session host runs each Terminal through node-pty. node-pty 1.1.0 works with prebuilt Node-API binaries, with no compile step: spawn, input, resize, and kill. node-pty input fails on Bun ([ADR 0003](../../adr/0003-harness-stack.md)).
9. **Links:** an http or https URL in the output is a link. A click opens it in the default browser. File paths are not links.
10. **Output flood:** the Session host sends the output in frames of about 16 ms. The window acks each frame after the Terminal draws it. When a window is more than 256 KB behind, the engine server pauses the program in the PTY. It resumes the program at 32 KB. So a big output, such as `cat` of a 100 MB log, loses no byte and does not grow the memory of the Harness.

Sources: [#27](https://github.com/HaroldasKogstas/Harness/issues/27) (points 6 to 12, body), [#32](https://github.com/HaroldasKogstas/Harness/issues/32), [ADR 0001](../../adr/0001-agent-sdk-engine.md), [ADR 0003](../../adr/0003-harness-stack.md).

### Dialogs

The terminal pane runs the dialogs that v1 does not rebuild, until the Later map rebuilds them.

1. **Subcommands:** Sign in (`/login`), Sign out (`/logout`), and MCP Sign in run `claude auth login`, `claude auth logout`, and `claude mcp login <server>` in a Terminal. They make no Session. When the command succeeds, its Terminal closes by itself. When it fails, the Terminal stays open with the output. `claude mcp login` is in the CLI 2.1.312 help. This holds for the slash menu and for the Sign in and Sign out buttons of the Engine section.
2. **Dialog runs:** typed `/plugin`, `/permissions`, `/hooks`, `/memory`, `/skills`, and `/auto-mode-setup` open a dialog run. So does the `/config` button of the Engine section, for Claude Code's own `/config`. A typed `/config` opens the Settings page ([Slash menu](#slash-menu)). A Terminal runs `claude.exe --session-id <new id> "/plugin"` in the folder where the Session runs. The side store records that ID, so the Sidebar and search hide the run. After the dialog closes, the CLI waits for you, and × closes the Terminal. If you send a Prompt there, the run becomes a normal Session.
3. **Why the ID:** a CLI run with commands only and no Prompt still writes a small transcript (this PC has 6, from `/model`, `/effort`, `/clear`, and `/limit-reset`). `--no-session-persistence` works only with `-p`. The Sidebar shows such runs as normal Sessions. Only dialog runs stay hidden ([Sidebar](window.md#sidebar)).
4. **Apply:** when a run ends, the Harness applies the change to the Engine of the Session. It reconnects the MCP server (`reconnectMcpServer()`) or reloads plugins and skills. After Sign in or Sign out, it checks the login again (`accountInfo()`) for every Engine, because the sign-in is one for all Sessions.
5. **Starts:** the slash menu of the Prompt box ([Slash menu](#slash-menu)), Sign in in the MCP servers Module of the rail ([MCP servers](window.md#mcp-servers)), the Sign in of the login guard notice ([Engine](architecture.md#engine)), the Sign in of a Sign-in notice ([Sign in](#sign-in)), and the `/config`, Sign in, and Sign out buttons of the Engine section of the Settings page ([Engine section](settings-and-keys.md#engine-section)).
6. **From the Settings page:** a run from the Engine section shows in the terminal pane on the Settings page, and it starts in your home folder.
7. **No events:** dialog runs make no Inbox events ([Inbox events](inbox.md#inbox-events)). Search hides them too. A dialog run that gets a Prompt shows as a normal Session.

Sources: [#27](https://github.com/HaroldasKogstas/Harness/issues/27) (points 14 to 17), [#16](https://github.com/HaroldasKogstas/Harness/issues/16) (comment of 2026-10-29), [#20](https://github.com/HaroldasKogstas/Harness/issues/20) (comment of 2026-10-29), [#21](https://github.com/HaroldasKogstas/Harness/issues/21) (point 4), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (point 4, Engine section).

### Sign in

When Claude logs you off, a Turn fails with an API error. The Harness lets you sign in again from the chat view, with no terminal of your own (brief item 27).

1. **Sign-in notice:** the notice of an API error gets Sign in when a new sign-in can fix it. Other notices do not change. The rule reads the assistant line of the error in the transcript (`isApiErrorMessage: true`):
   - Sign in: `error: "authentication_failed"`. On this PC: `Failed to authenticate. API Error: 401 OAuth access token has expired. Re-authenticate to continue.`, `Failed to authenticate. API Error: 403 Attention Required! | Cloudflare`, and `Failed to authenticate. API Error: 403 The socket connection was closed unexpectedly`. Also an error text that says "run /login", such as `Login expired · Please run /login`.
   - No Sign in: `oauth_org_not_allowed` (your organization turned off the plan login; a sign-in does not fix it), `rate_limit`, `billing_error`, `server_error` (also a Cloudflare `502 Bad Gateway`), `overloaded`, `invalid_request`, `unknown`, and connection errors. A `system` line with subtype `api_error` is only a retry notice, also for a 401, so it gets no Sign in.
   - The Cloudflare block page ("Attention Required!") can come from the network, not from the sign-in: on 2026-11-13 the same Engine worked again between two such errors. Claude Code marks it `authentication_failed`, so it gets Sign in. If the sign-in works and the Prompt fails again, the cause is the network.
2. **Sign-in Terminal:** Sign in opens a new Terminal of the terminal pane that runs `claude auth login` (the Engine's `claude.exe`, in the folder of the Session). The CLI opens the default browser and prints `If the browser didn't open, visit: <link>` (an OSC 8 hyperlink in a PTY), then `Paste code here if prompted >`. You give the code in that Terminal.
3. **The link:** when the output holds the sign-in link, the pane header shows "Open the sign-in page" next to the Terminal strip. It opens the link in the default browser. The link in the output is also a link ([Terminals](#terminals), point 9).
4. **One at a time:** one Sign-in Terminal runs at a time. A second Sign in, from any place (a notice, the login guard, `/login`, or the Settings page), moves that Terminal to the pane where you clicked and shows it.
5. **Success:** when `claude auth login` ends with code 0 ("Login successful."), its Terminal closes. The notice that you clicked turns green, says "The sign-in worked.", and offers "Send the last Prompt again". That button sends the last Prompt of the Session again, with its files, as a new Prompt (from the sent Prompts of the side store). The Account row of the Settings page reads the state again.
6. **Failure:** when the command ends with another code, or you close its Terminal, the Terminal stays with its output (or closes, if you closed it), and the notice keeps Sign in.
7. **Running Engines:** the Harness starts no Engine again after a sign-in. Claude Code reads `.credentials.json` again when its change time changes, and on a 401 it reads the sign-in from the disk before it fails (`tengu_oauth_401_recovered_from_disk` in the 2.1.322 bundle; the changelog: a session drops "Not logged in" after a login from another Claude Code process). So the next request of a running Engine uses the new sign-in.
8. **No secrets:** the Harness reads, keeps, and passes no token and no code. The CLI does the sign-in and writes `.credentials.json`. The Harness only shows the Terminal, finds the link in its output, and reads `claude auth status --json`, which holds no token.

Sources: brief item 27, the transcripts of this PC (2026-08 to 2026-11), Claude Code 2.1.322 (`claude auth --help`, `claude auth status --json`, `claude auth login` in a PTY under a temp `CLAUDE_CONFIG_DIR`), [Authentication](https://code.claude.com/docs/en/authentication).

### Terminal fallback

Any Session can move to the terminal pane and back. This one path covers the paused SDK credit plan, the full Rider link (`/ide`), and Remote Control until the Later map ([ADR 0001](../../adr/0001-agent-sdk-engine.md)).

1. **Move to terminal:** an item in the Session menu ([Session menu](window.md#session-menu)). The Session must be idle: no Turn, no permission prompt, no question, and no background task. It must also not be open elsewhere. If one of these fails, the item is off and says why.
2. **Start:** the engine server stops the Engine. A new Terminal runs `claude.exe --resume <id>` with the stored model, effort, permission mode, extra folders, and grants. The pane opens and fills the chat column for this Session. The shared fill state does not change.
3. **Read-only Tab:** the Tab shows the lock and the "Runs in the terminal" banner. The Prompt box keeps the Draft and shows "Move back" in place of Send. The chat view shows the Session live and read-only. Rename, the rewind, and Delete are off ([Open elsewhere](sessions.md#open-elsewhere), [Delete and the Storage page](sessions.md#delete-and-the-storage-page)). The Sidebar, the Tab, and the Inbox show the Session state of the CLI from the registry, and its Inbox events come from the registry too, as for any CLI Session ([Session states](sessions.md#session-states)). The Sidebar row has a terminal icon. The Session rail uses its "No Engine" rule ([Session rail](window.md#session-rail)).
4. **Move back:** it is off while the CLI works or waits for you. When the CLI is idle, the Harness types `/exit`, and the Terminal closes. The next Prompt starts an Engine with `resume`. If you changed the model, effort, or permission mode in the CLI, that change stays: the Harness reads it from the transcript and stores it.
5. **You end the CLI:** the Tab unlocks by itself.
6. **`claude --resume` typed in a shell:** the Harness cannot stop it. A CLI that you start in a shell counts as open elsewhere. So the Engine lets go at the end of its Turn, and the Tab becomes read-only ([Open elsewhere](sessions.md#open-elsewhere)). For open-elsewhere detection, the Session host owns only the processes that it started itself: Engines and Terminal fallback CLIs. The "Runs in the terminal" banner and "Move back" are only for the Terminal fallback.

Sources: [#27](https://github.com/HaroldasKogstas/Harness/issues/27) (points 18 to 23), [ADR 0001](../../adr/0001-agent-sdk-engine.md), [ADR 0005](../../adr/0005-open-elsewhere-read-only.md), [#16](https://github.com/HaroldasKogstas/Harness/issues/16) (point 27).

### Terminal keys

In a Terminal, every key goes to the program, except the keys that the key map marks "kept". So the CLI keys work as in Rider. Copy and paste work as in Windows Terminal. Outside a Terminal, Ctrl+T opens a new Tab, and Ctrl+F4 closes the Tab. In a Terminal, Ctrl+Shift+T opens the last closed Tab again, and the + button of the pane starts a new Terminal. In a Terminal Tab, the Terminal is the whole Tab: Ctrl+Shift+T opens the last closed Tab again, Ctrl+F4 closes the Tab, and Ctrl+` does nothing ([Terminal Tab](window.md#terminal-tab)).

| Key | Action |
|---|---|
| Ctrl+` | Open the terminal pane and focus the last Terminal. If the pane has no Terminal, start one with the default shell. In a Terminal: hide the pane, and focus the Prompt box. Rider and the Claude app work the same way. |
| Ctrl+F4, in a Terminal | Close that Terminal |
| Ctrl+Shift+` | No action, because the user's Rider opens Git branches with it |
| Ctrl+F; F3, Shift+F3 in its bar | Find in the output |
| Ctrl+C | With a selection: copy. Else: to the program. |
| Ctrl+V | Paste text |
| Alt+V | To the program (the CLI pastes images with it on Windows) |
| Ctrl+Shift+C, Ctrl+Shift+V | Always copy, always paste |
| Shift+F10, the Menu key, right-click | The Terminal menu, with Copy, Paste, and "Add to Prompt" |
| Shift+Enter, Ctrl+Enter | They reach the CLI as in Windows Terminal (a new line, send now). The CLI also binds Ctrl+X Ctrl+S to send now. |
| Kept window keys | Ctrl+Shift+T, Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+Alt+Left, Ctrl+Alt+Right, Ctrl+1 to Ctrl+9, mouse buttons 4 and 5, Ctrl+Alt+S, Ctrl+Shift+F12, Alt+Shift+PageDown, Ctrl+Shift+D, Ctrl+Shift+], Ctrl+Shift+[, Ctrl+Shift+\, the zoom keys (Ctrl+Shift+period, Ctrl+Shift+comma, Ctrl+mouse wheel, Alt+Shift+0), Ctrl+Alt+I, and Alt+F4 keep their whole-window actions. |
| Every other key | It goes to the program. Examples: Ctrl+T (the CLI task list), Ctrl+W, Ctrl+R, Esc, Shift+Tab, Alt+Left, Alt+Right, Alt+Shift+Left, Alt+Shift+Right, Ctrl+-, Ctrl+Shift+- (the CLI undo), Ctrl+Shift+F, F2, Alt+Enter, Alt+1, and Ctrl+Q. |

Sources: [#27](https://github.com/HaroldasKogstas/Harness/issues/27) (points 24 to 27, comment of 2026-10-30), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (Whole window, Terminal pane), [Key map](settings-and-keys.md#key-map).

### Restarts and idle Terminals

1. **Window reload and engine server restart:** each Terminal shows as it was, with its last 5,000 lines. The Session host keeps the recent output of each Terminal for this ([Session host](architecture.md#session-host)). The titles in the old output do not rename the Terminal.
2. **Full restart:** every Terminal process ends. Each Terminal keeps its old output under a "Harness restarted" line. It starts a new shell in the same folder when its pane shows again. Before the new shell starts, the old output moves up by one screen, because the new console clears its screen at the start. So the new shell starts on an empty screen, and the old output and the "Harness restarted" line are right above it. A command that was running does not run again.
3. **Saved output:** the Session host saves the last 5,000 lines of each Terminal every minute and at a planned restart, in `terminal-output\` in the data folder, in one folder for each Session. So a crash loses at most one minute of output. The saved output of a Terminal goes when you close that Terminal.
4. **Terminal fallback after a full restart:** it comes back in the same way. When its pane shows, the CLI starts again with `claude --resume <id>`. A cut-off CLI Turn follows the cut-off rule ([Cut-off turns](architecture.md#cut-off-turns)). Dialog runs and subcommands do not come back.
5. **Planned full restart:** it waits for a CLI Turn in a Terminal fallback, as it waits for an Engine Turn. It does not wait for a shell command, because a command such as a dev server never ends. Before the restart starts, its notice lists the Terminals that run a command, and you confirm one time. A shell runs a command when it has a child process ([Restarts and reattach](architecture.md#restarts-and-reattach)).
6. **Quit:** a Quit does not wait for a shell command or a `!` command either. Its bar lists them, and you confirm one time. Then the Session host stops the Terminals with the Engines. Each Terminal comes back with its saved output and a new shell when its pane shows ([Quit and shutdown](architecture.md#quit-and-shutdown)).
7. **Idle Terminals:** a shell Terminal that runs no command ends after 15 minutes if no Tab shows its Session, as an idle Engine does ([Idle Engines](architecture.md#idle-engines)). The Terminal keeps its output and starts a new shell when its pane shows again. A busy Terminal and a Terminal fallback never end by themselves. When the process helper fails, the Harness cannot tell which Terminals are busy, so no Terminal ends.
8. **Terminal Tabs:** the Terminal of a Terminal Tab follows the same rules. A reload, an apply, and an engine server restart keep it with its output. After a Full restart or a Quit, it keeps its output under the "Harness restarted" line, and a new shell starts in the same folder when the Tab shows. Its command line does not run again by itself: the Tab shows "Run again". For the idle rule, a Terminal Tab in front of any Tab counts as shown, so its idle shell never ends. A close of the Tab ends the Terminal, and the Harness asks first when a program runs in it ([Terminal Tab](window.md#terminal-tab)).

Sources: [#27](https://github.com/HaroldasKogstas/Harness/issues/27) (points 28 to 31), [ADR 0002](../../adr/0002-session-host.md) (Terminals), [ADR 0008](../../adr/0008-tray-and-lifecycle.md) (Quit), [#31](https://github.com/HaroldasKogstas/Harness/issues/31) (point 6).

### Terminal stores and settings

- The side store keeps, for each Session: its Terminals (shell, folder, and name), whether its pane is open, and the IDs of its dialog runs. It also keeps one pane height and one fill state for all Sessions.
- The saved Terminal output goes into `terminal-output\` in the data folder ([Stores and files](architecture.md#stores-and-files)). The Storage page shows its size. The saved output of a deleted Session stays 30 days ([Delete and the Storage page](sessions.md#delete-and-the-storage-page)).
- The Harness deletes an old Engine version folder only when no Engine and no Terminal runs from it ([ADR 0003](../../adr/0003-harness-stack.md)).

| Setting or state | Default | Store |
|---|---|---|
| Default shell | Windows PowerShell | `settings.json`, Terminal section |
| Idle shell Terminal | Ends after 15 min. Fixed in v1. | The code |
| Pane height and fill state | - | Side store, one for all Sessions |
| Pane open | Closed | Side store, per Session |
| Terminals (shell, folder, and name), dialog run IDs | - | Side store, per Session |
| The command line that the current shell of a Terminal got at its start | - | Side store, per Terminal. A Full restart clears it, so the Terminal Tab shows "Run again". |
| Recent command lines of Terminal mode | At most 10 | Side store, per Project |

Sources: [#27](https://github.com/HaroldasKogstas/Harness/issues/27) (For the build), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (points 5, 9, 10), [#30](https://github.com/HaroldasKogstas/Harness/issues/30) (points 17, 21, 22).

## Later seams

| Later item | What v1 keeps so that it needs no rewrite |
|---|---|
| Inline widgets (also MCP Apps widgets) | The chat renderer kind of `extension-api`, with each renderer in its own error boundary. A widget is one more renderer. |
| Chapters | The virtual list loads any part on a jump. A chapter list adds one more kind of jump. |
| Plan box with the turn recap | The docked area above the Prompt box and the Task list card take more items. |
| Plan pane and plan files | The plan card already reads the plan text from the plan file (see [Check before coding](#check-before-coding)). |
| Subagent pane | The pane kind of the contract, which diff review uses in v1. The subagent lanes already read the subagent files. |
| Other panes (browser, file, plan, tasks, and the `/workflows` panel) | The same pane kind. Workflow progress already uses the special tool card frame. |
| Side chat (`/btw`) | The chat view and the Prompt box take any Session, so a side chat is one more pair of them in a pane. |
| The `/focus` view | The Transcript view is one value for each Session in the side store, and the chat view folds by kind of message. A focus view is one more value of the same switch. |
| The automatic Session recap (`/recap` is in v1) | `/recap` already runs in the Engine, and the chat view shows its output. An automatic recap is the same run at a trigger, such as your return to an Unread Session. It shows as a note above the Prompt box, as the resume cost warning does. |
| Suggested task cards | A card is one more chat renderer. Its action opens the New Session page with the task in the Draft: the path that a Fork from the first Prompt already uses ([Forks and rewinds](sessions.md#forks-and-rewinds)). |
| Message navigator | The jump path of search hits, Inbox events, and fork marks. The navigator is also a place to pick a fork point. |
| PR badge in the Turn footer | The Turn-end item kind of the contract, which diff review uses in v1. |
| @ agent and @ Session mentions, and context from another Session | The `@` list and its pills take more kinds of items. @ Session mentions use the one search call of the engine server ([Search index](search-and-stats.md#search-index)). |
| MCP resources (an @ mention of a server resource) | The `@` list and its pills take more kinds of items, and the Engine already expands `@server:resource` in SDK Prompts. |
| Image annotation | The large view of a Draft image. The Draft keeps the original image. |
| Keybindings file and rebinding | The key map is one table in the code, with an action, its keys, and a context on each row ([Key map](settings-and-keys.md#key-map)). |
| Code review card ("Walk through in diff", "Fix this one", "Apply fixes") | A chat renderer. The Diff pane already opens at one file of one diff, and Diff comments already go back as one Prompt. |
| File comments in the file pane | The Diff comment record (path, lines, quoted lines, the diff it came from, and text) and the "Send N comments" path. |
| Diff in the IDE (through the IDE link) | The `rider64.exe diff` call, its path rule, and the temp copies. |
| Changes Module with PR rows | The Session diff counts are named data of the diff review Extension, which the diff chip already reads. |
| Claude's own access to the terminal pane | The Session host owns each Terminal process and keeps its recent output, so a later route can read the output and send input. |
| Rebuilt dialogs: the rules editor (`/permissions`), the `/hooks` browser, the memory editor (`/memory`) with the instruction-file choice, the skill list (`/skills`), Claude Code's plugin manager (`/plugin`) with Marketplaces and Plugin suggestions, the Engine settings editors, MCP sign-in, and Sign in | The slash menu routes each command to one target, and the apply step after a dialog run reloads the Engine. A rebuilt dialog replaces only the target. |

Sources: [#28](https://github.com/HaroldasKogstas/Harness/issues/28) (Later), [#17](https://github.com/HaroldasKogstas/Harness/issues/17), [#18](https://github.com/HaroldasKogstas/Harness/issues/18) (point 7), [#26](https://github.com/HaroldasKogstas/Harness/issues/26) (Later, For the build), [#27](https://github.com/HaroldasKogstas/Harness/issues/27) (point 13), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (point 11), [v1 cut](../../v1-cut.md) (groups 1, 3, 5, 7, 9, 11, 13, 15, 21, 23, 25), [prompt-box.md](https://github.com/HaroldasKogstas/Harness/blob/research/prompt-box/docs/research/prompt-box.md) (`@server:resource`).

## Check before coding

### Chat view checks

- **Thinking time:** the transcript has no time for a thinking block. Take it from the line timestamps. If a block has no timestamp gap, show "Thought" with no time.
- **Turn time:** only CLI transcripts have `turn_duration`. For app and Harness Sessions, use the time from the first line of the Turn to its `end_turn` or `stop_sequence` reply.
- **Subagent numbers:** find where the tool uses, the tokens, and the time of a finished subagent come from: the `toolUseResult` of the Agent call, or its file under `subagents/`. Check this also for a background subagent. Fallback: count them from the subagent file.
- **Output tokens of a running Turn:** they come from the partial stream events (`includePartialMessages`).
- **Live output:** check that SDK 0.3.312 streams the output of a running Bash or PowerShell call (the tool progress messages). Fallback: the line shows the run time until the result, and a background call shows the end of its output file.
- **Plan text:** the `ExitPlanMode` input is usually empty. Check where the plan card gets the plan text (the plan file). The Plan row of the Inbox uses the same text. Fallback: the card shows the text of the last reply before `ExitPlanMode`, and the Plan row shows its first line.
- **Virtual list:** test it with a long transcript (the test copy has 2,597 lines and 8.5 MB). Test a Find jump into a part that is not loaded.

### Prompt box checks

- **Queue edits:** SDK 0.3.312 has no Query method for the Engine's `cancel_async_message` (the protocol type exists, and the Claude app removes queued messages). Edit, Remove, and a new order need it for a Prompt that the Engine already holds. Way 1: the engine server writes the control request as one whole line into the stdin of the Engine, through the pipe of the Session host. Its reply then comes back on stdout to the SDK, which did not send the request. Way 2: hold queued Prompts in the Harness, and give each one to the Engine at the next tool-call end. Way 2 can deliver a steer one tool call later, and it needs no Session host change. Test way 1 first: check that the SDK ignores a control reply that it does not know. If it does not, use way 2.
- **Copies outside the Project:** check that the Engine reads an `@path` in `attachments\<Session ID>\` with no permission prompt. Fallback: the permission rule of [The Draft](#the-draft) (only the subfolder of that Session, never the data folder).
- **Image size:** check whether the Engine scales images in SDK Prompts. If it does not, the Harness scales them.
- **`!` output:** check that Claude sees the CLI form (`<bash-input>`, `<bash-stdout>`, `<bash-stderr>`, and `shouldQuery: false` when `respondToBashCommands` is false) as the CLI shows it. Fallback: send the output as a plain Prompt block.
- **Mention list:** the protocol has a `file_suggestions` request, but the SDK has no method for it. The Harness lists the files itself, with the git ignore rules.

### Diff pane checks

- **`originalFile`:** checked: it is null for a file of 10,000 characters or more, so the Harness rebuilds the text from the patches ([Where the diffs come from](#where-the-diffs-come-from)). Measure how much time the results of a long Session add to a transcript read.
- **Result shapes:** check the result shape of NotebookEdit (not in the scan), and of subagent Edit results (the scan found only 11 subagent creates). Fallback: a NotebookEdit or subagent result that does not parse shows its file in the git diffs only.
- **Rider:** check `rider64.exe diff` while Rider is closed (its start time), and whether it opens in the running Rider while Rider is open. Fallback: if `rider64.exe diff` does not reuse the running Rider, accept a new window.
- **Rewind preview:** compare it with `rewindFiles(dryRun)`. The real restore also restores command changes to files that Claude edited before. The dry run needs a running Engine. Fallback: show the transcript preview, with a note that the restore can also undo command changes.
- **Unity files:** check how a Write `update` diff looks for big Unity YAML files (`.unity`, `.prefab`). Fallback: they start collapsed, as `.meta` files do.

### Terminal pane checks

- **Dialog at start:** check that `claude.exe "/plugin"` (a command as the first Prompt) opens the dialog at the start. If it does not, the Harness types the command when the CLI is ready.
- **Launch flags of the Terminal fallback:** check in the CLI 2.1.312 help how each stored launch option goes to `claude.exe --resume`: `--model`, `--permission-mode`, `--add-dir`, and `--allowedTools` for the grants. For the effort, use a flag if the CLI has one, else a settings override.
- **Interactive CLI:** check that the `claude.exe` of the SDK runs as an interactive CLI in a PTY. If it does not, the CLI runs that the Harness starts use the installed `claude` from PATH, and the Engine section of the Settings page shows both versions ([Engine section](settings-and-keys.md#engine-section)). This is the one case where the one-binary rule of [ADR 0001](../../adr/0001-agent-sdk-engine.md) does not hold.
- **Reload after a dialog run:** find how the Harness reloads plugins and skills in a running Engine: a control call, or `/reload-plugins` and `/reload-skills`. Fallback: when no control call exists, use `/reload-plugins` and `/reload-skills` as Engine commands.
- **Cut-off CLI Turn:** check that a cut-off CLI Turn in a Terminal fallback can continue by itself (`CLAUDE_CODE_RESUME_INTERRUPTED_TURN` in the environment of the CLI). If it cannot, you continue in the CLI.
- **Keys:** check that Shift+Enter (a new line) and Ctrl+Enter (send now) reach the CLI as in Windows Terminal.
- **Replay:** check that a replay of the recent output draws a CLI screen correctly. If it does not, a resize makes the CLI draw its screen again.
- **node-pty:** 1.1.0 prints `AttachConsole failed` at each `kill()`, and 1.2.0-beta does not. Both kept 7 more pipe handles after 8 spawns. The Session host runs for a long time, so check that the count stops growing. If it still grows, accept it: about 1 handle for each spawn, and each Full restart starts a new Session host. Also test node-pty on Node 26. If it fails there, the Session host and the engine server run on Node 24 LTS (24.15 or later) until a fix ([Check before coding](architecture.md#check-before-coding)).

Sources: [#28](https://github.com/HaroldasKogstas/Harness/issues/28), [#21](https://github.com/HaroldasKogstas/Harness/issues/21) (facts comment), [#17](https://github.com/HaroldasKogstas/Harness/issues/17), [#26](https://github.com/HaroldasKogstas/Harness/issues/26), [ADR 0007](../../adr/0007-diffs-from-the-transcript.md), [#27](https://github.com/HaroldasKogstas/Harness/issues/27), [ADR 0003](../../adr/0003-harness-stack.md).
