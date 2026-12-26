# Inbox and Alerts

The Inbox is a page that lists the events of all Sessions on this PC and of the Harness itself (items 19 and 20). An Alert is the sound and the Windows notification that call you to an Inbox event. This file specifies the event kinds and their sources, the Inbox page, when an Alert plays and when it stays quiet, Away, Mute, and the sound sets. The Harness owns every sound and every Windows notification, and it uses no hooks.

## Inbox events

An Inbox event is one thing that happened in a Session or in the Harness. Each event is of one of two classes:

- **Alert events** can play a sound and show a Windows notification. They are unread until you see their Session ([Read state](#read-state)).
- **List events** only list. They never alert, and they are never unread.

### Event kinds

| Kind | Class | When | Row text |
|---|---|---|---|
| Permission | Alert | A permission prompt waits. | The tool and its target, such as `Bash: npm test` |
| Question | Alert | Claude asks you a question: `AskUserQuestion`, an MCP form (elicitation), or the registry wait `dialog open`. | The question |
| Plan | Alert | A plan, or a goal proposal (`/goal`), waits for your approval. | The first line of the plan |
| Finished | Alert | A main turn ended. | The first line of the reply. "3 files +40 −2" when the Turn changed files. "1 task runs" when background tasks still run. |
| Error | Alert | A turn stopped and waits for you ([Errors](#errors)). | The error |
| Limit reached | Alert | A Limit is reached. There is one event for the Limit, not one for each Session. | "5-hour limit reached · resets 14:05", and the Sessions that it stopped |
| Prompt | List | You sent a Prompt, or a slash command that goes to the Engine, from the Harness, a CLI, or the Claude app. | The first line of the Prompt, or the command |
| Limit forecast | List | The burn forecast of a Limit goes over 100% for the first time in a Limit window. | "5-hour limit: at this pace you reach it at 13:20" |
| Harness | List | The daily check finds a new SDK (and so Engine), Electron, or Node 26 version, with one event for each new version. A build failed and rolled back. A part crashed and restarted. The Harness `settings.json` had a bad edit. A drive is almost full, or Claude Code lost lines of a transcript on a full drive ([Full drive](architecture.md#full-drive)). A reader found a changed file format. | The notice |

- The Prompt events keep the "where I have written something" part of item 19.
- The "3 files +40 −2" counts are the counts of the Turn diff ([Diff pane](session-view.md#diff-pane)). The Inbox keeps them with the Finished event when the turn ends. An older event that has no counts gets them in the background when its row first shows: the Inbox reads each Session one time in a run, one Session at a time.
- **Row text:** the text of a Finished, Prompt, Question, or Plan event shows with no Markdown marks. This is so on the page, in the Inbox preview, and in the Windows notification. A command of a Permission event shows as typed. A diagnostic line of the Engine (`[ede_diagnostic] …`) shows as "Claude Code stopped the Turn and gave no reason." A Finished event of a turn with no reply text shows the Prompt of the turn: "Finished: Fix the build".
- **Old Limit rows:** a Limit or forecast row of an earlier day does not say "today" or "tomorrow".
- **One forecast:** the reset time that the Engine gives moves by some milliseconds between two readings. So the Inbox rounds it to the minute when it tells the Limit windows apart. At its start it removes the extra forecast events that an older build made.
- A Limit row uses the name of the Limit that the Stats page uses ([Kinds](search-and-stats.md#kinds)).

### Not events

These make no Inbox event:

- Claude's text in the middle of a turn, tool calls, and Subagents.
- An API retry that then works, a tool call that fails inside a turn, and a hook that blocks a tool.
- A turn that you stopped (Esc). The transcript marks it with a user line that holds only "[Request interrupted by user]" or "[Request interrupted by user for tool use]".
- The `/usage` run of the Limit readings ([Limit readings](search-and-stats.md#limit-readings)), and dialog runs.

### Open and closed

- A Permission, Question, or Plan event is open while the Session waits. It closes when the wait ends: you answer in the Harness, the Claude app, or a CLI, or the turn stops.
- An Error event closes at the next Prompt in its Session.
- A closed event shows how it ended, such as "Allowed", "Denied", or "Answered", when the transcript shows it.

### Errors

An Error event comes from one of these:

- An API error after the last retry.
- A cut-off turn that did not continue by itself. It shows the Continue banner ([Cut-off turns](architecture.md#cut-off-turns)).
- A stop by the login guard ([Engine](architecture.md#engine)).
- An Engine that ended during a turn.

The Prompts and the turns that a Fork copies from its source make no event, no Alert, and no Unread mark. A cut-off turn that continued by itself makes no event. A cut-off turn makes one Error event, not one more at each start of the engine server while its Continue banner shows. A turn that ends with an Error event makes no Finished event, so one Alert plays for it ([Finished turns](sessions.md#finished-turns)).

### Limits

- Each Limit has its own events. Each `rateLimitType` is its own Limit ([Kinds](search-and-stats.md#kinds)).
- A Limit reached event comes only from a Limit hit: a turn that a Limit stopped ([Limit hits](search-and-stats.md#limit-hits)). A Limit reading at 100% alone makes no event.
- The Limit events read the Limit readings and the burn forecast of the core ([Limit readings](search-and-stats.md#limit-readings), [Burn forecast](search-and-stats.md#burn-forecast)). So they also come while the Stats Extension is off.
- A Limit event opens the Stats page.
- A Harness Session that a Limit stopped continues by itself at the reset ("Limit wait and auto-continue" of the v1 cut). So it makes no Error event.
- A CLI or app Session that a Limit stopped does not continue by itself. So it makes an Error event, and the Limit reached event also lists it.

### Turns that start without your Prompt

- A turn that reports a finished background task, or that answers a message from another Session (such as a child Session that reports back), alerts as any turn does.
- A turn that a `/loop` tick, a timer (`ScheduleWakeup`, cron), or a Monitor event started makes a Finished event and marks the Session Unread. It does not alert. It alerts only when it needs you or fails.
- If the Harness cannot tell how a turn started, the turn alerts.
- **Background tasks:** when the main turn ends while a background task still runs, the Finished event alerts at once, because the Sidebar marks the Session Unread at once. Its row shows "1 task runs". Claude's later report on the task is a turn that reports a finished background task, so it alerts.

The Harness tells the start of a turn as this table shows. Lines of the transcript tell it for every Session. For a Harness Session, the SDK `origin` of the user message and of the result tells it too, and the engine server knows which Prompts it sent itself.

| Turn start | How the Harness tells it | Alert |
|---|---|---|
| Your Prompt | `origin.kind: "human"`, and on no other line. App lines also have `turnOrigin: "human"` (Claude Code 2.1.280 and later). CLI lines have `promptSource: "typed"` or `"queued"`. `turnPosition.promptIndex` grows only at a Prompt of yours. The full rule is in [Transcript reader](sessions.md#transcript-reader). | As any turn |
| A background task ended | `origin.kind: "task-notification"`. The text starts with `<task-notification>` and holds `<task-id>` and `<status>`. From 2.1.286, the line also has `turnOrigin: "task_notification"`. | As any turn |
| A Subagent hand-back | `origin.kind: "peer"`, `origin.handback: true`, and `turnOrigin: "peer"`. It is not a Prompt. | As any turn |
| A message from another Session | `turnOrigin: "sdk"` and no `origin`. The text starts with `<system-reminder>` and holds `<cross-session-message from=…>`. | As any turn |
| A Monitor event | The `<task-notification>` text, but with `<event>` and no `<status>` | Quiet |
| A timer or a `/loop` tick | `turnOrigin: "scheduled"` and `isMeta: true`. CLI lines add `scheduledTaskId`. The SDK has no `origin` kind for it: the Engine queues it with `isMeta` and no `origin`. | Quiet |
| A slash command | A line that starts with `<command-name>`, with no `origin`. It also makes a Prompt event. | As any turn |
| Another SDK `origin.kind`: `channel`, `coordinator`, `auto-continuation`, `unclassified`, `observer`, or `observer-activity` | The `origin` of the user message or the result | As any turn |
| Not known | No marker matches | As any turn |

"Quiet" means: a Finished event that marks the Session Unread, with no Alert unless the turn needs you or fails. The `sdk-ts` transcripts of Agent SDK Sessions have no `origin.kind: "human"`. Their Prompts and the messages from other Sessions both have `turnOrigin: "sdk"`, so only the `<cross-session-message` text tells them apart. For Harness Sessions this does not matter, because the engine server sends each Prompt itself.

### Sources

The Inbox uses no hooks. It reads the same sources as the Sidebar ([Live state](sessions.md#live-state)): the Engine's messages for Harness Sessions, and the session registry, the transcript tail, and the app record for CLI, Rider, and Claude app Sessions. A Session in the Terminal fallback gets its events from the registry, as a CLI Session does. The Harness adds nothing to `~/.claude/settings.json`.

The Session state rules tell each wait, turn end, and error, and its kind ([Needs you, by kind](sessions.md#needs-you-by-kind), [Finished turns](sessions.md#finished-turns)). Each Inbox event follows the Session state, so the Inbox and the Sidebar never disagree. This table adds what the Inbox takes for the rows:

| Kind | Harness Session | CLI, Rider, and Claude app Session |
|---|---|---|
| Permission | The `canUseTool` request gives the tool and its input. | The registry names only the kind of a wait. So the tool and its target come from the last tool call in the transcript. |
| Question | `AskUserQuestion` always reaches `canUseTool`, also with an allow rule. Its `questions[]` (question, header, options, multiSelect) give the row. An MCP form (elicitation) is a Question too. | The question comes from the `AskUserQuestion` call in the transcript that has no result yet. The Claude app writes the registry wait `input needed` for `AskUserQuestion` and dialog tools. |
| Plan | The plan text of the plan card ([Docked cards](session-view.md#docked-cards)), or the goal of a goal proposal (`/goal`) | The registry wait `goal proposal`, or a wait whose last tool call is `ExitPlanMode` |
| Finished | The `result` of the turn. The engine server sets `CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS=1` for its Engines ([Engine start](architecture.md#engine-start)), so `session_state_changed` comes too. `idle` and `result` can come in either order. | The `end_turn` or `stop_sequence` reply, the registry, and the app record ([Finished turns](sessions.md#finished-turns)). The row shows the first line of that reply. |
| Error | The `result` subtype `error_during_execution`, `error_max_turns`, `error_max_budget_usd`, or `error_max_structured_output_retries`, or a `success` result with `is_error` (it also holds `api_error_status`). The engine server also knows the login guard stops, the Engines that ended during a turn, and the cut-off turns. A `system` `api_retry` message (`attempt`, `max_retries`, `error`) is a retry notice, so it makes no event. | The API error line of the transcript tail ([The transcript tail](sessions.md#the-transcript-tail)). Its `error` (`rate_limit`, `invalid_request`, `authentication_failed`, `server_error`, or `unknown`) gives the row. A `system` line with subtype `api_error` is only a retry notice, so it makes no event. |
| Limit reached | A Limit hit: a `rate_limit_event` whose `rate_limit_info` has `status: "rejected"`, with `resetsAt` and `rateLimitType` | A Limit hit: the API error line carries `quotaLimits`, with `status: "rejected"`, `rateLimitType`, and `resetsAt`. |
| Prompt | The engine server sends each Prompt and each slash command itself, so it knows each one and its source. | Your Prompts, by the rule of the [Transcript reader](sessions.md#transcript-reader), and the lines that start with `<command-name>` |

- Limit forecast events come from the burn forecast ([Burn forecast](search-and-stats.md#burn-forecast)).
- The core gives the Harness events ([Contract kinds](architecture.md#contract-kinds)): a new version ([Version notice](architecture.md#version-notice)), a build that failed and rolled back ([Builds and apply](architecture.md#builds-and-apply)), a crash and restart of a part ([Crashes](architecture.md#crashes)), a bad edit of `settings.json` ([Settings stores](settings-and-keys.md#settings-stores)), and a changed file format that a tolerant reader found.

### Missed events

- At start, and after the engine server was down, the Harness adds the events that it missed from the transcripts, with their real times.
- The read of the missed events can take many seconds on a busy PC. The live events do not wait for it: a wait that you answer in that time closes at once.
- An event that is more than 2 minutes old when the Harness finds it does not alert.
- The engine server keeps the last Alert that the UI decided. When the UI starts again (a reload, a restart of the window shell, or a part of the UI that failed and came back), it plays the Alerts that the UI before it did not decide, if they are at most 2 minutes old. So an Alert that comes while the UI reloads still plays, and an Alert that played does not play again.
- At the first start, the Inbox fills the last 30 days from the transcripts, because it keeps events for 30 days. None of these events alerts. The events of the first-start fill start read.
- A hook fails while the engine server restarts ([ADR 0002](../../adr/0002-session-host.md)). The Inbox uses no hooks, so a restart leaves no gap in the events.

### The Inbox Extension

- The Inbox and its sounds are one Extension, `inbox` ([Code layout](architecture.md#code-layout)).
- Its contract kinds are a page with a count on its button, a command, a settings section, a tray item (Mute sounds and the mute mark), and a side store table for the Inbox events ([Contract kinds](architecture.md#contract-kinds)).
- From the core it gets the Session states and the live events of all Sessions with the turn ends, the Limit readings, the Harness events, the Windows notifications through the window shell, and the away state.
- The seen rule stays in the core, because the core owns the Session state ([The seen rule](sessions.md#the-seen-rule)).

Sources: [#21](https://github.com/HaroldasKogstas/Harness/issues/21) points 3 to 12 and 23, and For the build, [#21 Facts for the checks](https://github.com/HaroldasKogstas/Harness/issues/21#issuecomment-6511543143), [ADR 0011](../../adr/0011-alerts-without-hooks.md), [#16](https://github.com/HaroldasKogstas/Harness/issues/16) points 2 and 5, [#26](https://github.com/HaroldasKogstas/Harness/issues/26) point 20, [#27](https://github.com/HaroldasKogstas/Harness/issues/27) point 20, [live-state research](https://github.com/HaroldasKogstas/Harness/blob/research/live-state/docs/research/live-state.md) (the registry waits).

## Inbox page

### Place

- The Inbox is a page in a Tab, as the Search and Stats pages are ([Tabs](window.md#tabs)).
- The Inbox button in the top Module of the Sidebar opens it. The button shows the number of Sessions with unread Alert events, plus each unread Limit event. So one Session counts one time, also with more unread events ([Top Module](window.md#top-module)). An unread Session of another PC counts only while the Inbox can show it: its last Turn ended in the last 30 days.
- The Tab label shows "Inbox", with the active chip below it, also when the page opens with the last filter.
- **Inbox preview:** a right-click on the Inbox button opens a popup next to it. Shift+F10 and the Menu key do the same with the focus on the button. A click on the button still opens the Inbox page. The popup lists the events as the page does with "Unread only" on: one row for each Session, with its most urgent event, the Project, the Session name, the time, the row text, and "+N". The rows of the "Waiting for you" block come first, also a wait that you saw. A Limit row keeps its own row.
  - A click on a row opens its event as a row click on the page does ([Clicks](#clicks)), so the Tab rules and the Locked Tab rule apply, and it marks the Session read. Ctrl+click opens it in a new Tab.
  - Each unread row has "Mark as read". It marks the Session read, and the popup stays open.
  - The foot of the popup has "Mark all as read" and "Open the Inbox".
  - With nothing unread and no wait, the popup says "Nothing new needs you."
  - The popup updates live. Up and Down move in its rows, and Enter opens the row. Esc and a click outside it close it, and the focus goes back to where it was.
  - The Inbox Extension gives the popup through the contract: a page button can have a preview ([Contract kinds](architecture.md#contract-kinds)).
- No key opens the Inbox in v1 ([Key map](settings-and-keys.md#key-map)).
- With another PC paired, the page, the preview, and the count hold the events of all PCs ([Pages of all PCs](devices-ui.md#pages-of-all-pcs)).

### Header

- The header row holds the title, "Mark all as read", and "Mute sounds" (an icon button). "Mark all as read" is off while nothing is unread.
- One toolbar row holds the kind of the events, "Unread only", the Project filter, and the sort menu. It never wraps. On a page less than 610 px wide, the kinds are a list ("All events"). On a page less than 760 px wide, the sort menu is an icon button.
- The header and the toolbar stand still, and only the list scrolls.
- On the phone, the phone bar holds the title and "Mark all as read". Its ⋯ menu holds "Mute sounds", "Sort", and "Alert settings". The toolbar row holds the kind, "Unread", and the Project filter. After "Mark all as read", a bar at the bottom shows "3 marked as read" and "Undo" for 12 s.

### List

- A top block, "Waiting for you", holds the open Permission, Question, Plan, and Error events, oldest first, with their count. Its rows show their time, and also their date while one of them is not from today. While the block is out of view, a button at the top of the list, such as "4 wait for you", goes back to it.
- **A wait stays until its answer:** a Permission, a Question, or a Plan stays in the block while its Session waits, also after you saw it and with "Unread only" on. After you saw it, its row is not bold, and it does not count on the Inbox button.
- Below it come all other events, newest first, with day lines: Today, Yesterday, then dates ("17 December", with the year when it is not this year). The line of the day stays at the top while its rows scroll.
- The list loads more as you scroll. The Tab keeps the scroll position and the row that you opened, so Back and a change of the Tab bring you to the same place, with the focus on that row.
- **One row for each Session with "Unread only":** each Session shows one row, its open wait or else its most urgent unread event. The events of the "Waiting for you" block (Permission, Question, Plan, and Error) come first, then Finished, then the other kinds. Among events of the same rank, the newest wins. The row shows "+1", "+2", and so on when the Session has more unread events. A Limit row is not a Session row, so each unread Limit event keeps its row.
- With "Unread only" off, the list is a full log: each event has its row.
- **List sort:** a sort menu sorts the list by Time (the default: newest first), Session, Project, or Kind. The arrow next to it inverts the order. The engine server sorts all events before it sends the first part, so the order never covers only the loaded part. A sort by Time keeps the day lines. Another sort shows one list with no day lines, and each row shows its date with its time. The "Waiting for you" block keeps its order: it is a queue, oldest first ([Lists](window.md#lists)).

### Row

- A row has two lines. The first line is the Session name. The second line is the Project and the row text. The kind icon in its color and the time stand at the left. "+N", the count of files, the outcome, and the Session state dot stand at the right.
- The name of an unread row is bold, with a dot at the left. The state dot shows only that the Session runs or needs you.
- The row under the pointer, and the row with the focus, shows the button "Mark as read" or "Mark as unread" over the end of its text, and in the block also "Mark as completed". So nothing in the row moves.
- When the row with the focus leaves the list, the focus goes to the row that takes its place.
- On the phone, the time stands at the right of the name. An unread row has the button "Mark as read" ("Mark as completed" on an open Error). A long press opens the menu of the row.
- Limit and Harness rows show "Limits" or "Harness" in place of a Session.

### Filters

- One chip is on at a time: All (the default), Needs you (only open events: a live to-do list), Finished, Errors, Prompts, and Other (Limit and Harness events).
- The chip filters the "Waiting for you" block and the list below it. So with Needs you, only the block shows.
- The "Unread only" switch works with every chip, and it never hides an open wait of the block. The chip filters the events first, and the one-row rule then applies to the events that are left. So with Finished, a Session shows its newest unread Finished event, and "+N" counts only its other unread Finished events.
- There is no text search, because the Search page does that.
- The side store keeps the last filters of the page ([Settings stores](settings-and-keys.md#settings-stores)).

### Read state

- An Alert event is unread until you see its Session after the event ([When an Alert plays](#when-an-alert-plays)). So the Inbox and the Sidebar's Unread state are one state ([Menu actions](sessions.md#menu-actions)).
- "Mark as read" on a row marks its whole Session read, as the Session menu does. "Mark all as read" marks every Session read, also an unread Session with no event in the list. For 12 s, its button shows "Undo: 3 marked as read", with the count of the Inbox button of before. A click gives these Sessions and Limit events their state of before: each unread event is unread again, and an error waits for you again. A Session that you looked at since then stays as it is. The second click of a double-click does not count, because this button has the place of the first one.
- "Mark as unread" on a row marks its Session Unread, and the newest Alert event of that Session becomes unread.
- "Mark as completed" marks the events of the Session read. An open wait stays open, because the Session still waits. An open Error event closes.
- An Error event of a Session that you saw and left closes too, because the Session no longer needs you ([Menu actions](sessions.md#menu-actions)).
- A Limit event is read when you click it or mark it read.

### Clicks

A row click and a click on a Windows notification do the same thing.

- A Session event opens its Session as a Sidebar click does: in the active Tab, or in the Tab that holds it. It opens at the event:
  - an open wait at its card above the Prompt box ([Docked cards](session-view.md#docked-cards));
  - a closed wait at its tool call in the chat;
  - a Finished event at its Turn;
  - a Prompt event at that Prompt;
  - an Error event at its notice.
- Ctrl+click or a middle-click opens the Session in a new Tab.
- "3 files +40 −2" opens that Turn diff in the Diff pane ([Diff pane](session-view.md#diff-pane)).
- A right-click on a Session event opens the Session menu, plus "Mark as read" or "Mark as unread" ([Session menu](window.md#session-menu)). On a Limit row, the menu has only "Mark as read" or "Mark as unread".
- A Limit event opens the Stats page ([Stats page](search-and-stats.md#stats-page)). While the Stats Extension is off, the click only marks it read.
- A Harness event opens its place: the changelog of the new version, the Builds list, the Settings page, or the log. A Harness event of another PC opens the Harness of that PC, or the web page of the changelog.
- An event of a Session of another PC opens the Session in a remote Tab. Its count of files is no link to the Diff pane: it opens the Session too.
- **Keys:** Up and Down move in the rows, Home and End go to the first and the last row, Enter opens the row, and Ctrl+Enter opens it in a new Tab. Esc goes Back. The page has no text box, so Ctrl+F focuses the Project filter ([Key map](settings-and-keys.md#key-map)).

### Keep

- Events older than 30 days leave the Inbox. This is fixed in v1. Search still finds the Sessions.
- At the Delete of a Session, the Inbox hides its events. Their rows stay 30 days, as the other side store rows of a deleted Session do. So a restore from the Recycle Bin brings them back ([Delete and the Storage page](sessions.md#delete-and-the-storage-page)).

Sources: [#21](https://github.com/HaroldasKogstas/Harness/issues/21) points 26 to 33, [#12](https://github.com/HaroldasKogstas/Harness/issues/12) points 8 to 10, [#28](https://github.com/HaroldasKogstas/Harness/issues/28), [#30](https://github.com/HaroldasKogstas/Harness/issues/30) point 17, [#32](https://github.com/HaroldasKogstas/Harness/issues/32) points 9, 10, and 12, [ADR 0010](../../adr/0010-deletes-by-hand-to-the-recycle-bin.md) (Restore).

## Alerts

An Alert is the sound and the Windows notification that call you to an Alert event.

### One owner

- The Harness plays every sound and shows every Windows notification, for Harness, CLI, Rider, and Claude app Sessions. It already watches all of them for the Sidebar and the tray.
- Closing the window only hides it. The hidden UI plays the sounds and asks the window shell to show the Windows notifications, through the bridge of the window shell, with the same code as for a visible window ([Parts](architecture.md#parts), [Startup and tray](architecture.md#startup-and-tray)).
- The hidden UI plays a sound with no user gesture: `autoplayPolicy` is `no-user-gesture-required` by default. The window has `backgroundThrottling: false`, so the hidden page does not throttle.
- After a Quit, or while the window shell is down, no Session plays a sound. This includes CLI and Claude app Sessions.
- **Your sound hooks go:** today the `Stop` and `Notification` hooks in `~/.claude/settings.json` play a random file from `~/.claude/sounds` in every Session, the Harness Sessions too. When the Harness sounds work, you remove both hooks, or each Alert plays twice. The Harness never edits that file.
- If the Claude app plays its own notification sound, you turn it off in the app.
- Your other hooks and the hooks of plugins still run in every Session, as before.

### When an Alert plays

- An event alerts only if you do not see its Session when the event happens.
- You see a Session when it shows in the active Tab of a focused Harness window, and you are not away.
- For an Alert, you see a Session only if you also gave an input in a Harness window in the last minute: a key, a click, a mouse move, or the mouse wheel. A focused window alone does not show that you look at it: you can read your phone, or scroll a page on another screen, and the Harness window keeps the focus. So the Alert plays. Each UI tells the engine server the time of its last input, at most one time in 10 s. A UI that starts or reloads has no input until you give one, so a restart of the window shell does not count as a look. The seen rule of the Sidebar does not use the input.
- A Session that is open elsewhere (the Claude app or a CLI has it open) always alerts, also when it shows in the active Tab. The Harness cannot tell if you look at it in the other program ([Open elsewhere](sessions.md#open-elsewhere)).
- Each Alert plays the sound set of its kind, also while you work in another Tab of the Harness.
- A Windows notification shows only when no Harness window is focused, or when you are away. While you work in the Harness, the sound, the Sidebar, the Tab, and the Inbox count show the event.
- The Settings page turns the sound and the Windows notification on or off for each Alert kind. All are on by default ([Settings](settings-and-keys.md#settings)).

### Away

- You are away when Windows is locked, or when the mouse and keys have not moved for 5 minutes. The 5 minutes are fixed in v1.
- While you are away, you see no Session. The seen rule of the Sidebar has the same condition. So a Session that finishes while you are away stays Unread, also when its Tab shows in the focused window. It becomes seen when you come back and it shows ([The seen rule](sessions.md#the-seen-rule)).
- The core makes the away state, because the seen rule needs it. Each Extension gets it through the contract ([Contract kinds](architecture.md#contract-kinds)).
- Electron's `powerMonitor` gives the state. `getSystemIdleState(seconds)` gives `active`, `idle`, `locked`, or `unknown`. `getSystemIdleTime()` gives the seconds since the last input. The `lock-screen` and `unlock-screen` events fire when Windows locks and unlocks. The state `unknown` counts as not away.

### Windows notifications

- A Windows notification shows the Session name, the Project, and the row text. A click shows the window and does what a row click does ([Clicks](#clicks)).
- It is silent (`silent: true`): the sound set plays, not the Windows sound.
- Each Session has at most one Windows notification. A new event replaces the older one. A Windows notification with the same `id` (`tag`) and `groupId` replaces the older one, so the Session ID is the `id`.
- When you see the Session, its Windows notification leaves the Windows notification center (`close()`).
- A click still works after a restart: `Notification.handleActivation()` gets it. The window shell calls `app.setAppUserModelId()` and `app.setToastActivatorCLSID()` with fixed values at start, because the default CLSID is new on each run.
- The Start menu shortcut has the same AppUserModelID and ToastActivatorCLSID, because Windows needs both to show a Windows notification for an app. The window shell writes the shortcut when it is missing ([Startup and tray](architecture.md#startup-and-tray)).
- Windows "Do not disturb" hides Windows notifications, but it does not stop sounds. Mute does.

### Unimportant

- A Session or a Project with the Unimportant Mark never alerts ([Marks](sessions.md#marks)).
- Its events still show in the Inbox, and a Session with unread Alert events counts on the Inbox button.
- Its Session state still shows in the Sidebar, the Tabs, and the tray.

### Muted Session

- "Mute notifications" in the Session menu and in the Tab menu mutes one Session, and a second click turns its notifications on again. It works for each Session, also for a Session of another PC. A Harness before 0.12.0 has no Mute for a Session: for a Session of such a PC, the item is off and says to update that PC.
- A muted Session makes no sound and no Windows notification, on this PC and on each other PC, and no notification on the phone. It has no reminder. It does not count on the Inbox button, on the taskbar badge, or in the tray.
- Its events still show in the Inbox, and its Session state still shows in the Sidebar and in the Tabs. So nothing is lost.
- A crossed bell shows in its Sidebar row and in its Tab.
- **Sessions that an agent started:** the setting "Notifications of Sessions that an agent started" (Settings > Audio) is on by default. While it is off, each such Session is muted from its start ([Sessions that an agent started](sessions.md#sessions-that-an-agent-started)). Its menu item shows the check, and a click turns the notifications of that one Session on. Your own choice for a Session stays when the setting changes.
- The setting is the same on all PCs ([Same on all PCs](settings-and-keys.md#same-on-all-pcs)). The PC that owns the Session decides, so a muted Session sends no Alert to any place.
- The sounds of all Sessions together have their own switch ([Mute](#mute)).

Source: user feedback, 2026-12-24.

### Incognito Session

An [incognito Session](sessions.md#incognito-session) alerts with a neutral text only: "An incognito Session needs you", "An incognito Session finished", or "An incognito Session stopped with an error". The Windows notification shows no name, no Project, and no text of it. The Alert goes to no other PC and to no phone. Its Inbox rows go away when it ends.

### Mute

- "Mute sounds" is in the tray menu, on the Inbox page, and as the Mute button in the top row of each window. Each plain mute action (a click on the Mute button, the tray item, the button of the Inbox page, the Audio section of the Settings page, and the key `sounds.mute`) mutes the sounds until you turn them on. Only the right-click menu of the Mute button gives a time.
- The Mute button is a speaker, left of the status line button. A click mutes the sounds until you turn them on: the button shows the crossed speaker with no time, and its hint says "Sounds are muted. Click to turn sounds on." While sounds are muted for a time, it shows the crossed speaker and the time left in short form ("58m", "4h", "30h"), and its hint says until when, for example "Sounds muted until 22:47. Click to turn sounds on." (with the date when the end is not today). A click while sounds are muted turns them on at once.
- A right-click on the Mute button, or the menu key, gives the times: "Mute for 15 minutes", "Mute for 1 hour", "Mute for 4 hours", "Mute for [ ] hours", and "Mute until I turn them on". While sounds are muted, the menu also has "Turn sounds on".
- "Mute for [ ] hours" has a small field "Hours" and a Mute button. Enter or Mute mutes for that number of hours. It takes a number above 0 up to 999, also a part of an hour with a point or a comma ("1.5", "0,5"). A bad value gets a red border and mutes nothing. The menu stays open while you type, and Up, Down, and Esc still work in it.
- The key row "Mute sounds" (`sounds.mute`) has no default key. Its key mutes the sounds until you turn them on, or turns them on.
- The Mute button, the tray item, the mute mark, and the Inbox page show the same state, in each window. When the time ends, all of them change by themselves.
- While sounds are muted, the tray icon has a mute mark. Mute stops each sound of the Harness, also the crack of the [Whip](session-view.md#whip). Windows notifications still show, with no sound of their own.
- Mute is state, not a setting. The side store keeps it, so it survives a restart.

### Bursts

- Sounds never overlap. An Alert that comes while a sound plays waits for it. A sound stops after 10 s, so a long or stalled file never blocks the next Alert.
- If the hidden player window does not answer in 15 s, the window shell closes it and plays the next sound in a new player window.
- The Engine can end one turn two times at the same moment, for example a turn that a background task started. The second end has no text, and it makes no second Finished event, so one sound plays.
- Waiting Alerts of the same kind play one sound.
- An event that is more than 2 minutes old when the Harness finds it does not alert ([Missed events](#missed-events)).

### The Alert log

The server log records each Alert, so a sound that you did not hear can be traced. The line `alert` gives the Alert (its number, the event, the kind, and the Session). The line `alert-sound` gives the decision of the UI: `queued`, `merged` (a waiting Alert of the same kind plays the sound), or the reason that no sound plays (`seen`, `muted`, `off`, `late`, `stale`, `unimportant`, `session-muted`, `quiet`). After the sound, a second `alert-sound` line gives `played` with the file, `failed`, or `no-file`. Problems of the hidden player window go to the window log (`sound-player`).

### Reminder

An open Permission, Question, or Plan event that you have not seen alerts one more time after 10 minutes. The 10 minutes are fixed in v1. No other event repeats.

### No taskbar flash

The taskbar button never flashes. The sound, the Windows notification, and the taskbar badge on the taskbar button are enough. The badge is an overlay icon, not a flash ([Startup and tray](architecture.md#startup-and-tray)).

Sources: [#21](https://github.com/HaroldasKogstas/Harness/issues/21) points 1, 2, and 17 to 25, [#21 Facts for the checks](https://github.com/HaroldasKogstas/Harness/issues/21#issuecomment-6511543143), [ADR 0011](../../adr/0011-alerts-without-hooks.md), [ADR 0008](../../adr/0008-tray-and-lifecycle.md) (Alerts, Close), [#16](https://github.com/HaroldasKogstas/Harness/issues/16) comment 3, [#32](https://github.com/HaroldasKogstas/Harness/issues/32) points 9 and 10, [GLOSSARY.md](../../../GLOSSARY.md) (Alert, Away).

## Sound sets

A Sound set is the audio files that the Harness picks from for one kind of Alert.

- **Folder:** the Harness reads `~/.claude/sounds`. The Sound folder setting changes the folder. The folder does not have to exist.
- **General set:** the audio files at the top of the folder.
- **One subfolder per Alert kind:** `permission`, `question`, `plan`, `finished`, `error`, and `limit`. An empty or missing subfolder uses the General set.
- **Built-in sounds:** each build ships 3 sounds, Message 1, Message 2, and Message 3 (32 kHz mono WAV files, 1.4 to 1.9 s), in `server\sounds` of the build. When the folder of the kind and the General set have no files, the set of the kind is the built-in sounds. So a new PC with no sound folder plays a sound for each Alert.
- **Sound of a kind:** each Alert kind plays Random (the default), one built-in sound, or one audio file that you chose. Random plays a file of the Sound set of the kind. A named sound plays that file each time. When the file is gone, the kind plays Random, and its row in Settings says that the file is missing.
- **Pick:** Random takes a random file of the set, never the same file twice in a row. A file that does not play is skipped.
- **Formats:** wav, mp3, ogg, flac, and m4a. Other files in the folder are not part of a set.
- **Volume:** one volume setting for all sounds, also for the crack of the [Whip](session-view.md#whip). The default is 100%.
- **Settings:** the "Audio" section of the Settings page has the sound folder, the volume, Mute sounds, and "Notifications of Sessions that an agent started" ([Muted Session](#muted-session)). For each Alert kind, it has the sound switch, the sound of the kind, Play, Open folder, and the Windows notification switch ([Settings](settings-and-keys.md#settings)). The list of the sound of a kind has Random with its file count, each built-in sound, each file of the folder of the kind and of the top of the sound folder, and "Choose a file…". "Choose a file…" opens a file dialog for wav, mp3, ogg, flac, and m4a files. Play plays the sound of the row: a random file of the set for Random.
- **Open folder:** when the subfolder of the kind is missing, Open folder makes it, then opens it.
- **No Project sounds in v1.** The trained voice (Later) can say the Project and what it needs.

Sources: [#21](https://github.com/HaroldasKogstas/Harness/issues/21) points 13 to 16 and 34, and its Facts found, [GLOSSARY.md](../../../GLOSSARY.md) (Sound set).

## Later seams

- **Trained voice** (item 20, the map's Out of scope): a voice says the Project and what the Session needs. v1 keeps one Alert path in the UI, and each Alert there has its kind, Session, Project, and row text. So a voice line can play in place of a file of the sound set.
- **Phone push** (item 16): v1 keeps every Inbox event in the side store with its kind, its Session, and its open or closed state, and one place decides when an Alert plays. So a Later push sender uses the same events and the same rules.

Sources: [#21](https://github.com/HaroldasKogstas/Harness/issues/21) Later, [`docs/v1-cut.md`](../../v1-cut.md) (Notifications, Costly forms).

## Check before coding

- **Timer and `/loop` turns:** the marker `turnOrigin: "scheduled"` came only from 2 older transcripts, because the sample had no new one. Check it on the current Claude Code version. Fallback: a turn whose start the Harness cannot tell alerts.
- **Waits of CLI and app Sessions:** check that the last tool call is in the transcript while the registry shows `permission prompt`. Also check which registry wait a CLI and the Claude app write for a question and for a plan. Fallback: a `permission prompt` wait is a Permission, an `input needed` wait is a Question, and the row names only the kind of the wait.
- **Main turn end with background tasks** in a CLI or app Session: check that the `end_turn` or `stop_sequence` reply comes while a background task still runs. Fallback: the `turn_duration` line for a CLI Session, and `lastTurnEdgeAt` for an app Session while that optional signal works. This is also a check of [Session states](sessions.md#session-states).
- **Plan text:** the `ExitPlanMode` input is usually empty. Check where the plan text is (the plan file). The Plan row uses the same text as the plan card ([Docked cards](session-view.md#docked-cards)). Fallback: the card shows the text of the last reply before `ExitPlanMode`, and the Plan row shows its first line.
- **Sound after a long hide:** a hidden window played sounds on Electron 44.7.0. Throttling after the window has been hidden for hours is not tested. Test a hide of several hours on the Electron of the build before the Inbox is built. Fallback: if Chromium throttles the hidden page, the window shell plays the sounds in a small hidden window of its own, with `backgroundThrottling: false`. The UI still decides each Alert, so the Harness keeps one alert path.
- **Windows notifications with no installer:** they need the Start menu shortcut with its AppUserModelID and ToastActivatorCLSID. This is not tested ([Startup and tray](architecture.md#startup-and-tray)). If they fail, the sounds still play.

Sources: [#21](https://github.com/HaroldasKogstas/Harness/issues/21) Check before coding, [#21 Facts for the checks](https://github.com/HaroldasKogstas/Harness/issues/21#issuecomment-6511543143), [ADR 0008](../../adr/0008-tray-and-lifecycle.md) Not tested.
