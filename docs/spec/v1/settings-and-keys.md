# Settings and keys

This file holds every setting of the Harness, with its section, its default, and its store, and the full v1 key map. It is the one table of record: other spec files name a setting or a key in context, and the values here apply. The Harness has one Settings page, which a Tab shows, and one fixed key map.

## Settings stores

A Setting is a choice for the whole Harness. A choice for one Session, Tab, or Project, such as a Mark, is not a setting. Each setting lives in one of 5 stores, by this rule:

| Store | What it holds |
|---|---|
| `settings.json` in `%LOCALAPPDATA%\Harness` | Every choice for the whole Harness. This includes the choices that you make in place, such as the Sidebar view menu or a Module move in the status line. The Settings page shows them all, except the 3 [hand-edit settings](#hand-edit-settings). |
| The side store (`side-store.db`) | The state of one Session, Tab, or Project, and the layout state of the window |
| The window file (`window-state.json`) | The size, the position, and the maximized state of the window, and two first-start flags ([Startup and tray](architecture.md#startup-and-tray)) |
| The Windows startup entry | Autostart only, because Task Manager can also change it. The Settings page reads and writes that entry, so the two always agree. |
| Claude Code's own files (`~/.claude/settings.json`) | The Engine settings. The Harness reads them and never writes them in v1. |

The paths of the data folder are in [The data folder](architecture.md#the-data-folder).

### `settings.json`

- The file holds only the values that you set. The defaults are in the code. So a new build can change a default, and the file stays short for hand edits.
- **Your values stay yours:** the defaults of a release only fill the keys that you did not set. A value that you pick stays in the file, also when it equals the default of that day, so a later default does not change it. A toggle that you turn on and off again is a pick too. Only a Reset removes the key: the Reset of a row, a Reset button such as "Reset panel zooms", or the zoom reset key. Then the key follows the defaults again. The changed mark and the Reset of a row show for each key that the file holds. A record of single overrides, such as the Module options, removes the key when its last override goes.
- A build only adds settings. Each part ignores the settings that it does not know ([Builds and apply](architecture.md#builds-and-apply)).
- You or a Session can edit the file by hand. The Settings page writes the same file.
- The engine server watches the file and checks each key against the settings schema. When the file is not valid JSON, it keeps the last good values and shows a notice. A value that the schema refuses costs only its own key: that key uses its default, each other key stays in effect, and the notice names the key. A change in the Settings page still works, and the file keeps the refused value until you set that key again, so an older build still finds it. The window shell and the update check read the file with the same rule. The bad edit is also a Harness event in the Inbox ([Inbox events](inbox.md#inbox-events)).

### State in the side store

The side store keeps the data of the other areas, such as the Marks, Tabs, Drafts, the Queue, and the launch options and grants ([Side store](architecture.md#side-store)). It also keeps this state of the window and the pages:

| State | Owner |
|---|---|
| The Transcript view of each Session that you switched, with the header switch or Ctrl+O | [Chat view](session-view.md#chat-view) |
| Whether the Session rail shows, the collapsed rail Modules, the rail parts that show, the widths of the rail columns, and the heights of the rail parts | [Session rail](window.md#session-rail) |
| The Diff pane state of each Session | [Diff pane](session-view.md#diff-pane) |
| The terminal pane height (one for all Sessions) and its fill state | [Terminal pane](session-view.md#terminal-pane) |
| The collapsed Projects and folds of the Sidebar, and the drag order of the Projects | [Sidebar](window.md#sidebar) |
| Mute. It survives a restart. | [Alerts](inbox.md#alerts) |
| The last filters of the Inbox, Fork tree, Storage, and Stats pages | [Inbox page](inbox.md#inbox-page), [Fork tree](sessions.md#fork-tree), [Delete and the Storage page](sessions.md#delete-and-the-storage-page), [Stats page](search-and-stats.md#stats-page) |
| The last scope, filters, and sort of the Search page | [Search page](search-and-stats.md#search-page) |
| The last export folder | [Export and import](sessions.md#export-and-import) |
| The Keep going switch of each Session | [Keep going](session-view.md#keep-going) |
| The Admin mode switch of each Session, with the helper run that it belongs to | [Admin mode](session-view.md#admin-mode) |
| The Keep warm switch of each Session, with its end time and interval | [Keep warm](session-view.md#keep-warm) |
| The Side chat of each Session: each side question and its answer or error | [Side chat](session-view.md#side-chat) |

The audio player keeps no speed or volume. Each play starts at 1x ([Prompt box](session-view.md#prompt-box)).

Sources: [#32](https://github.com/HaroldasKogstas/Harness/issues/32) points 1, 2, 8, and 9, [ADR 0003](../../adr/0003-harness-stack.md) (Settings), [ADR 0006](../../adr/0006-core-extensions-and-builds.md) (What outlives a build only adds), [ADR 0008](../../adr/0008-tray-and-lifecycle.md) (Autostart, Window restore), [#21](https://github.com/HaroldasKogstas/Harness/issues/21) point 6, [GLOSSARY.md](../../../GLOSSARY.md) (Setting, Engine setting).

## Settings page

- **Place:** a page in a Tab, in place of its Session ([Tabs](window.md#tabs)). The Settings page, its Builds list, and its Extension switches are part of the core ([Core](architecture.md#core)).
- **Layout:** the header has the title and the filter box. Under it, the list of sections is on the left, and the settings of one section are on the right, in one column of at most 768 px. The list has quiet heads: General alone at the top, then Look, Chat and Sessions, Panels, Pages, and This app. Arrow Up, Arrow Down, Home, and End move through the list. A new section opens at its top. The page shows when all sections are known, so the list does not grow under the pointer at the start of the window. The place of the scroll bar stays free, so each section has the same width.
  - A section shows its name with one short line, and then its parts, each with a quiet head. A part keeps its own ID, so a link such as `builds`, `subagents`, or `keep-warm` opens the section that holds the part and scrolls to it.
  - When you open the page with no section in the link, it shows the last section that you saw.
  - On a phone, the page starts with the list of sections, each with its icon and its line. A tap opens a section, and Back returns to the list at its place ([Pages of the phone](phone-ui.md#pages)). When a link of another page opened the section, such as "Change the limit" on the Agents page, Back goes to that page. The settings that have no effect on a phone stay away there, also in the filter: Autostart, the zoom, the Rider path, the background animation, the prose width, the wrap of a narrow chat, the zoom speed of a picture, the sounds and the Windows notifications, the parts of the Git page that a phone draws in its own way, the Tab design, the merged top bar, the scroll bars, the taskbar animation, the panel zooms, the status line and the rail (the Session panel has [Arrange](phone-ui.md#status-line-and-arrange) for them), and the keys.
- **Filter:** a filter box at the top finds a setting by name in all sections, as in Rider. On a PC, the Tab keeps the word, also over an update. Each word that you type must be in the name of the setting, or in the name of its section or part: `sidebar sort` finds Session sort. A word finds the name also with an `s` at its end, and when the name has a space in it: `scrollbars` finds Scroll bars. Many settings also have the other words that you type for them: `text size` finds Zoom, `dark` finds Colors, `cache` finds Keep warm, `opus` finds Default model, `powershell` finds Default shell, and `hotkey` finds Keys. An Extension gives such words in `words` of its `settings`. When no name of a setting fits, the filter looks into the lines under the names too: `wheel` finds Panel zooms. The name of a section shows the whole section, before the other results. Another word shows only the rows that it finds, also in a section with parts of its own, such as Devices. The box also finds a part of a section that has no setting row, such as Roll back, Sign out, or Hue while the color scheme is off, the keys of the Keys section, and the names of the Extensions. Esc clears the box first, and then it goes Back. While you search, the sections with no match go dim in the list, and a click on a section title of the result opens that section.
  - In a narrow page (below 640 px), a Section menu above the settings takes the place of the list of sections. While a word stands in the filter box, the menu says "All sections".
  - **Rows:** each row has the name at the left and the control at the right edge. One short line under the name says what the setting does when the name does not say it, or why it has no effect now. A longer text stands behind a line that you open, such as "What it adds". A changed value has a line in the accent color at the left and a Reset button before the control. A wide control, such as a gallery, a text, or a preview, stands under the row. The parts never overlap, at each width down to the smallest Tab group and at each zoom: a control that does not fit goes under the name. One shared row part gives this (`api.SettingRow` for an Extension, with `note` for the line, `below` for a wide control, and `label` when the row shows another name than the one that the filter finds), so a new row follows it too.
  - **Rows on a phone:** the value is at the right with no box around it, and the line stands under the name on the full width. A tap anywhere on a row works its switch or opens its list as a sheet. A setting that only the PC itself can change, such as the Default permission mode, shows its value with no working control and the line "You can change this only on desk-pc itself." A remote window on another PC shows it in the same way. Both have no Sign in, no Sign out, and no Restart now, because only the PC itself can do that. Reload window loads the page of the phone again.
- **Changes:** each change writes `settings.json`. There is no Save or Apply button. A change that needs a restart says so and offers the restart.
  - The window shows a change at once, before the engine server has it, and the next change builds on it. So two fast changes both count, also in the same setting. A change that the engine server does not take goes back after 4 seconds. While the connection is down, the change waits.
  - An Extension switch needs a reload of the window, and a restart of the engine server when the Extension has a server half. The section offers it while a switch differs from what runs, also after you leave the section and come back.
  - A slider shows each step at once, and sends at most one change each 80 ms.
  - A hand-edit setting applies at the next start of the part that uses it: the port and the Claude folder at an engine server restart, and the pipe name at a Full restart ([Hand-edit settings](#hand-edit-settings)). The window shell reads the port from `settings.json` again before each reconnect, so a new port applies to the window at that engine server restart too.
  - Every other setting applies at once.
- **Changed values:** the page marks each changed value and gives it a Reset. After a Reset, the row offers Undo until you leave the section or change the value. This is so for each row that writes `settings.json`, also in the section of an Extension.
- **Extension settings:** an Extension declares its settings in its `shared.ts`. `settings.json` keeps their changed values under one key, `extensionSettings.<extension>.<name>`. A bad value reads as its default and shows the same notice as a bad core value. The off switches stay in `extensions`.
- **Open it:** type `/config` in the Prompt box, click the gear next to the other page buttons in the top Module of the Sidebar, or press Ctrl+Alt+S. `/status` opens the page at the Claude Code section. The tray menu has no Settings item. Claude Code's own `/config` is a button in the Claude Code section, so `/config` has one target.
- **From the Inbox:** a click on the Harness event of a bad `settings.json` edit opens the page ([Inbox page](inbox.md#inbox-page)).
- **Keys:** Esc goes Back, and Ctrl+F focuses the filter box ([Key map](#key-map)). In a text field of a setting, Esc leaves the field and does not go Back.
- **List sort:** the Builds list sorts by Build, Branch, Commit, Time, State, and Mark. The key tables of the Keys section sort by Key, Action, and In a Terminal, with one sort for all key tables. The Action column has the most width, and a row with many keys names them in short: "Typing, Ctrl+V", "1 to 9". The other sections are lists of settings, so they keep their order ([Lists](window.md#lists)).

### Sections

Each section is in one group of the list. An Extension adds its section through the contract, and gives it the group `panels`, `pages` (the default), or `app`, and one short line (`line`) ([Contract kinds](architecture.md#contract-kinds)). A section of the group `panels` is a part of the section "Status line and rail". In a group, the core sections come first. So the Status line and rail section and the Search section show also while the Modules or the Search page are off, because the frames of the status line and the rail, and the search index, are core. The section of an Extension that is off is hidden.

| Group | Section | Kind |
|---|---|---|
| - | General | Core. Parts: the start, the zooms, and the list sorts; Programs (the shell and Rider) |
| Look | Visuals | Core: the look of the window and each animation. Parts: Window, Animations, Background, Videos in the chat |
| Look | Colors | Core: the custom color scheme ([Color scheme](window.md#color-scheme)) |
| Chat and Sessions | Chat | Core. Parts: Text, Code, Pictures, What Claude gets, Activity line |
| Chat and Sessions | New Session | Core. Parts: Defaults, Subagents (the subagent limit of the Engine), Session names |
| Chat and Sessions | Prompt templates | Core |
| Chat and Sessions | Keep going, Keep warm | Core. One part for each |
| Chat and Sessions | Admin mode | Core: what it does, the Sessions that have it, and its log. A remote window hides it ([Admin mode](session-view.md#admin-mode)) |
| Chat and Sessions | Whip | Extension `whip` ([Whip](session-view.md#whip)) |
| Panels | Sidebar | Core. Parts: List, On each Session row (the Flairs), Filter |
| Panels | Status line and rail | Core: the frames of the status line and the rail. Parts: Layout, and one part each of the Extensions `pulse-line` (Pulse), `status-line` (Usage), and `system-monitor` (System monitor) |
| Pages | Search | Core: the search index |
| Pages | Git | Extension `git` |
| Pages | Stats | Extension `stats` |
| This app | Audio | Extension `inbox` |
| This app | Devices | System: the Device link, the name and the icon of this Device, Arrow Up from other Devices, the [settings that are the same on all PCs](#same-on-all-pcs), the own view of each Device, the shares ([Devices UI](devices-ui.md#settings-devices)), and [Copy settings from another PC](#copy-settings-from-another-pc) |
| This app | Windows | System: the window presets, each with Open, Create shortcut…, Rename, and Delete ([Window presets](window.md#window-presets)) |
| This app | Keys | System: the key map, with its own filter for the key and the action |
| This app | Extensions | System: a switch for each Extension, with the name that the app uses and one line that says what the switch takes away (`about` in the `shared.ts` of the Extension) |
| This app | Updates | System: the version that runs with its build, Check for updates, and Update now while an update is ready ([Update](architecture.md#update)). Its part Builds has the Builds list. Roll back shows only when an older good build exists |
| This app | Engine | System |

Sources: [#32](https://github.com/HaroldasKogstas/Harness/issues/32) points 3 to 5, [#12](https://github.com/HaroldasKogstas/Harness/issues/12) point 5, [ADR 0006](../../adr/0006-core-extensions-and-builds.md) (Core, Extensions, What an Extension adds).

### Copy settings from another PC

One PC can take the settings of a paired PC, so that the two PCs look and behave the same. It is a copy that you start, with a preview. Use it for the view, and for the first time. After that, [the settings of the work follow by themselves](#same-on-all-pcs).

- **Where:** "Copy settings from <Device>…" in Settings > Devices, one button for each paired PC, and "Copy settings from it…" in the ⋯ menu of each paired PC on the [Devices page](devices-ui.md). A remote window does not show it.
- **Groups:** each key of the settings schema has one group or the class `never`, in one table (`protocol/src/settings-copy.ts`). A test fails when a key has no row. The groups: Look and animations, Zoom, Sidebar and lists, Chat view, Status line and rail, Prompt templates, Activity phrases, and Whip messages, New Session defaults, Keep going, Keep warm, and helper models, Alerts and sounds, Stats, and Extension switches. The key map is fixed, so there is no group for keys.
- **Never copied:** a key of one PC or a security choice: `port`, `pipeName`, `claudeFolder`, `devicePort`, `devices`, `riderPath`, `defaultShell`, `defaultPermissionMode`, `harnessCommands`, `keepGoingPrompt`, `updateCheck`, `updateCheckAtStart`, and `extensionSettings` as a whole. A short list names the parts of `extensionSettings` that hold no path and no command: the volume, the sound and notification switches, and the built-in sound picks of the `inbox` Extension; the plan fee and the model colors of `stats`; the messages of `whip`; the looks of the `agents`, `pulse-line`, `status-line`, and `system-monitor` Modules. A sound pick that is the path of a file never travels, and a file pick of this PC stays.
- **The other PC:** it answers the signed request `GET /device/settings` on its device listener only when it gives this PC the shares `sessions` and `settings`. It reads the shares at each request. Else it answers 403. The answer `{v: 1, version, values}` holds only the keys that its `settings.json` holds and that are not `never`.
- **The check:** this PC checks each value with the schema of its own build. It drops a key that it does not know, a value of a wrong form, a `never` key, and a part of an Extension that this build does not have. A dropped key stays as it is here. The answer has a limit of 2 MB, and the read waits at most 10 seconds.
- **The dialog:** one row for each group with a change: a checkbox, the count of its changes, and the list of them on a click, with the value of this PC and the value of the other PC in a short form. The groups of the view start off (Look and animations, Zoom, Sidebar and lists, Chat view, and Status line and rail), because each Device keeps its [own view](remote-window.md#own-view-of-each-device). The others start on. One line names the groups that are already the same. With no change at all, the dialog says so and has only Close. The Copy button shows the count of the settings that change.
- **Copy:** a key that the other PC does not hold follows the default there, so the copy removes it here, as a Reset does. The copy goes through the normal settings change, so each value is checked again, saved to `settings.json`, and sent to each window. A change of the Extension switches applies after a restart.
- **Undo:** before the first change of a copy, the engine server saves `settings.json` as `settings.before-copy.json` in the data folder. "Undo the last copy" in the dialog puts back the keys that a copy can change, through the same settings change, and deletes the file. A change of a `never` key after the copy stays.
- **A copy does not travel:** a copy and its Undo change only this PC. They count as no change for [Same on all PCs](#same-on-all-pcs).

### Same on all PCs

A change of a setting that changes the work goes to each paired PC by itself. A change of the view stays on its Device ([Own view](remote-window.md#own-view-of-each-device)). The rules are in `protocol/src/settings-sync.ts`, the times and the changes in `server/src/settings-sync.ts`, and the stream in [Device link](device-link.md#settings-of-the-other-pcs).

| Group | At the start | What travels |
|---|---|---|
| Prompt templates, Activity phrases, and Whip messages | On | Each template, each phrase, and the list of the whip messages as a whole |
| New Session defaults | On | `defaultModel`, `defaultEffort`, `autoCompactWindow`, `subagentLimit` |
| Keep going, Keep warm, and helper models | On | `keepGoingMinutes`, `keepWarmHours`, `keepWarmMinutes`, `sessionNames`, `sessionNameModel`, `agentSearch`, and the notifications of Sessions that an agent started |
| Stats | On | The monthly plan fee and the model colors |
| Device names and icons | On | The name, the icon, and the color of each Device (`deviceLooks`: a look for each Device ID) |
| Alerts and sounds | Off | The volume, and the sound, the built-in sound pick, and the notification of each Alert kind |
| Extension switches | Off | Each switch. The other PC uses it after a restart. |
| Each group of the view | Never | |

- **Never:** the class `never` of the [copy table](#copy-settings-from-another-pc) never travels: a path, a program, the shell, a port, the permission mode, and the Keep going Prompt. The path of a sound file never travels, and a file pick of a PC stays there. A new settings key has a class, and a new group needs a decision in `syncDefaults`. Else the type check fails.
- **The first time:** nothing changes on any PC. Only a change that you make after the update travels. One exception: a look that you gave to another Device with an older version travels at the first start (`shareLooks`), so all PCs show it.
- **Part by part:** a template travels by its name, a phrase by its text, the look of a Device by its Device ID, and an Alert kind or an Extension by its name. So a new template of one PC comes next to the own templates of the other PC and replaces none of them. A new name for a template keeps its place. The order of the list does not travel.
- **The later change wins:** the side store keeps the time and the Device of the last change of each item, with its value (`settings_sync`, migration 90). A PC that was off gets the changes at its next link. When two PCs changed the same item while they were apart, the later change wins. When the times are equal, the higher Device ID wins, so all PCs end with the same value.
- **Clocks:** a change always gets a later time than the change before it that this PC knows. So a clock that is ahead does not block a change that you make after it. After two PCs were apart, the time of each clock counts.
- **The receiver decides:** it takes an item only when it has the group on, when it gives the other PC the shares `sessions` and `settings`, and when it gives the share of the key: `control` for a Prompt template, `plugins` for an Extension switch, `devices` for the look of a Device. It checks each value with the schema of its own build. It drops a value that does not fit and gets it again at a later link. It drops a setting of an Extension that this build does not have.
- **Default:** "Reset" travels as "back to the default". A default is never sent as a value.
- **What counts as a change:** each change in the Harness and each edit of `settings.json` while the Harness runs. An edit while the Harness is off does not travel. A `settings.json` that is lost or cannot be read, and a value that this version refuses, are no change, so they take nothing from the other PCs.
- **Typing:** a change goes out 1.5 seconds after the last key, so a half name does not travel.
- **The switches:** Settings > Devices > "Same on all PCs", one for each group (`devices.sync`, `{}`: it holds only the groups that differ from the table). Each PC has its own switches, and both PCs must have the group on. When you turn a group on, the later changes of the two PCs win.
- **The mark:** while a PC is paired, a setting that travels shows a small mark after its name, with the hover text "Same on all PCs". A setting that arrives shows at once in each window, with no notice.

## Settings

### Sections and settings

| Section | Setting | Choices | Default | Store |
|---|---|---|---|---|
| General | Autostart | On, Off | On | The Windows startup entry |
| General | Rider path | The `rider64.exe` for "Open in Rider" and "Open in editor" | The newest `rider64.exe` in the JetBrains folders (Program Files and Toolbox) | `settings.json` |
| General | Zoom | The Chromium zoom steps, from 25% to 500%. The zoom keys move one step ([Zoom](window.md#zoom)). | 110% | `settings.json` |
| General | Panel zooms | One zoom for each panel, in the same steps: the Sidebar, the main area, the Diff pane, the terminal pane, the Session rail, and the status line. Ctrl+mouse wheel moves one step. The "Reset panel zooms" button sets all to their defaults. | 90% for the Sidebar, the main area, and the Session rail. 100% for the others. | `settings.json` (`panelZoom`) |
| General | List sorts | The sort of each list with a sortable column header: one column and one direction for each list ([Lists](window.md#lists)). The "Reset list sorts" button brings each list back to its own order. | No sort: each list shows its own order | `settings.json` (`listSorts`, by list ID, only the lists that you sorted) |
| Sidebar | Grouping | By Project, By Device, None | By Project | `settings.json` |
| Sidebar | Session sort | Last activity, Created, Last viewed, Length, Name, Device. Each one goes up or down. When you pick a sort, it starts newest first, longest first, A to Z, or this Device first. | Last activity, newest first | `settings.json` |
| Sidebar | Sessions of | All Devices, This Device. This Device hides the Sessions of the other Devices ([Devices UI](devices-ui.md#sidebar)). | All Devices | `settings.json` (`sessionDevices`) |
| Sidebar | Project sort | Name, Last activity, your own drag order. Only with the By Project grouping. | Name, A to Z | `settings.json`. The drag order is in the side store. |
| Sidebar | Flairs | One switch each: Origin, Last activity, Project, Worktree, Created, Device, Imported | On: Origin, Last activity, Worktree, Imported. Project: on in each grouping that is not By Project. Off: Created, Device. | `settings.json` |
| Sidebar | Sessions per Project | 1 to 50, or All | 5 | `settings.json` |
| Sidebar | Show archived | On, Off | Off | `settings.json` |
| Sidebar | Filter mode | Projects and Sessions, Only Projects, Only Sessions. The filter mode button next to the Sidebar filter sets it too. | Projects and Sessions | `settings.json` |
| Sidebar | Only active Sessions | On, Off. On: the Sidebar lists only Sessions that run or need you. The filter mode button sets it too ([Sidebar filter](window.md#sidebar-filter)). | Off | `settings.json` (`filterActive`) |
| Sidebar | Only unread Sessions | On, Off. On: the Sidebar lists only unread Sessions. The filter mode button sets it too. | Off | `settings.json` (`filterUnread`) |
| Chat | Default Transcript view | Normal, Thinking, Verbose | Normal | `settings.json` |
| Chat | Prose width | About 100 letters, Full ([Chat view](session-view.md#chat-view)) | About 100 letters | `settings.json` |
| Chat | Wrap text in a narrow chat | On, Off. Off: the column of the chat keeps at least 800 px, and a narrower chat scrolls sideways ([Chat view](session-view.md#chat-view)). "Wrap text" in Chat view of the Tab menu sets it too. | On | `settings.json` (`chatWrap`) |
| Chat | Previews of picture paths | On, Off. On: a path of a picture file in the Prompt box or in a sent Prompt shows a small preview of the picture ([Attachments and previews](session-view.md#attachments-and-previews)). The Prompt sends only the path. | On | `settings.json` (`pathPreviews`) |
| Chat | Image preview height | 100, 150, 200, 300, 400, 500, 600, 800, or 1000 px. Ctrl+mouse wheel over a preview also changes it ([Turn files](session-view.md#turn-files)). | 400 px | `settings.json` |
| Chat | Picture zoom speed | Slow (10%), Normal (25%), Fast (40%), Very fast (60%): the zoom of one step of Ctrl+mouse wheel in the large view ([Attachments and previews](session-view.md#attachments-and-previews)) and in the picture diffs of the Git page. An open picture uses a new value at once. | Normal (25%) | `settings.json` (`pictureZoomSpeed`) |
| Chat | Wrap long lines in snippets | On, Off. The Wrap button in the head line of each snippet sets it too, for all snippets at once ([Chat view](session-view.md#chat-view)). | Off | `settings.json` (`snippetWrap`) |
| Chat | Line numbers in snippets | On, Off. The Line numbers button in the head line of each snippet sets it too, for all snippets at once. | Off | `settings.json` (`snippetLineNumbers`) |
| Chat | Spell check | On, Off. The language is US English only. | On | `settings.json` |
| Chat | Tell Claude how to name a file | On, Off. On: the Harness adds the file link text to the system prompt of each new and each resumed Session of the Harness, so that the files that Claude names become links ([Engine start](architecture.md#engine-start)). The row shows the text. A Session that runs gets the change at its next start. A Session that has Turns can keep its old system prompt until its next compaction. | On | `settings.json` (`fileLinkPrompt`) |
| Chat | Harness commands for Claude | On, Off. On: each new and each resumed Session of the Harness gets the Harness plugin (the commands `/harness:new-session`, `/harness:find-session`, `/harness:overseer`, `/harness:harness-overseer`, `/harness:crew`, and `/harness:budget`) and the Harness tools `new_session`, `find_sessions`, `keep_warm`, `keep_going`, `move_session`, and `budget` ([Harness commands](architecture.md#harness-commands)). A Session that runs gets the change at its next start. | On | `settings.json` (`harnessCommands`) |
| Chat | Activity phrases | A text area with one phrase per line. A number column at the left gives each phrase its number, at the first line of the phrase, in the style of the line numbers of a snippet. A long phrase that wraps has one number, and an empty line has no number, because the save drops it. The numbers are not part of the text, so a copy does not hold them. An empty list turns the phrases off ([Activity line](session-view.md#activity-line)). | The list in `protocol/src/activity-phrases.ts`, a tracked file of the repo. `npm run phrases` reads `activityPhrases` of `settings.json` in the data folder, writes it to that file, and commits only that file, so the list of this PC becomes the default list. It exists only in the source, so the app has no button for it. | `settings.json` (`activityPhrases`, a list of strings) |
| Visuals | Tab design | 1 · Classic, 2 · Top row, 3 · Icons in a row, 4 · One line, 5 · Marks first, 6 · State edge. Six tiles, each with the real Tab part in the expanded and the squished form ([The Tab label](window.md#the-tab-label)). | 2 · Top row | `settings.json` (`tabDesign`) |
| Visuals | Merge the top bar into the Tab row | On, Off. On: while more than one Tab group shows, the logo, the Sidebar button, the rail button, and the window buttons share the row of the Tab strips, and the top bar has no row of its own ([Window layout](window.md#window-layout)). Off: the top bar is a full-width row. | On | `settings.json` (`mergeTopBar`) |
| Visuals | Only Tabs that work or are unread | On, Off. On: a Tab strip shows only the active Tab, and each Tab whose Session runs, needs you, or is unread. The funnel button in the top row sets it too ([Tab filter](window.md#tab-filter)). The phone does not show the row. | Off | `settings.json` (`filterTabs`) |
| Visuals | Scroll bars | One row for each section, with Shown, While you use it, and Hidden, and "All sections" for all of them ([Scroll bars](window.md#scroll-bars)). | While you use it, and Hidden for the Sidebar | `settings.json` (`scrollBars`, and `bar` in `railTree`) |
| Visuals | Spinner animation | A gallery of the 12 animations of the [animation library](window.md#motion): Breathing dot, Ripple, Orbit, Wave, Equalizer, Arc, Morph, Heartbeat, Scan line, Radar, Ember, Icon frame. Each cell shows the live animation at 8, 12, 14, and 20 px, its name, and a radio mark on the chosen one. A click chooses it, and the arrow keys move the choice in the grid of up to 4 columns (Home and End go to the first and the last). Each spinner of the app and of the Extensions changes at once. | Morph | `settings.json` (`spinnerAnimation`) |
| Visuals | Running dot animation | The same gallery, with only the 7 animations that read at the 8 px dot: Breathing dot, Ripple, Orbit, Morph, Heartbeat, Ember, Icon frame. Each cell shows the Running dot at its real size. The Tabs, the Tab list, the Sidebar, the Inbox, and each other state dot change at once. The tray icon and the taskbar icon keep their own pulse. | Morph | `settings.json` (`runningDotAnimation`) |
| Visuals | Taskbar animation | The same gallery, with the animations that read at the size of a taskbar icon: Breathing dot, Ripple, Morph, Heartbeat, and None. Each cell shows the true taskbar icon: the frames of the window shell painter, at the size of a taskbar button (24 px at 100%) and at two times that size with sharp pixels, at the same frame rate. A cell animates only while it shows on the screen. With reduced motion, it shows the still icon, as the taskbar does. It sets the running dot of the taskbar icon, of the tray icon, and of the logo ([Tray icon](architecture.md#tray-icon)). None shows a still dot. They change at once. | Morph | `settings.json` (`taskbarAnimation`) |
| Visuals | Background animation | On, Off. The [Glyph water](window.md#glyph-water): the field of code characters with currents and click ripples behind the New Session page, the Starting page, a Session that opens, and an empty search result. The row says so under its switch, and it shows a large live preview of the chosen look. A click in it drops a ring. | On | `settings.json` (`glyphWater`) |
| Visuals | Background animation look | Waves 2 · reveal, Waves 1 · late glow, Whiplash reveal, Rain, Ripples, Fire, Life, Warp, Drift, Magnet, Storm, Lava ([Glyph water](window.md#glyph-water)). A row of radio chips. A hover shows what a click does. Each place of the Glyph water changes at once. | Waves 2 · reveal | `settings.json` (`glyphWaterLook`) |
| Visuals | Thinking video | Off, Behind the chat, Above the Activity line ([Activity line](session-view.md#activity-line)). The row shows a small live preview while it is not Off. | Behind the chat | `settings.json` (`thinkingVideo`) |
| Visuals | Agents running video | On or off: the clip that shows in place of the Thinking video while a Session has running subagents ([Activity line](session-view.md#activity-line)). The row shows a small live preview while it is on. With no value in `settings.json`, it follows the Thinking video: off when the Thinking video is Off, else on. A switch to the state that it follows removes the value. | Follows the Thinking video | `settings.json` (`agentsVideo`) |
| Visuals | Thinking video fit | Fill the area, Show the whole clip, Match the width, Match the height: the size of the clip behind the chat ([Activity line](session-view.md#activity-line)). | Fill the area | `settings.json` (`thinkingVideoFit`) |
| Visuals | Thinking video backing | A slider from 0% to 100% in steps of 5%, with the value next to it: the opacity of the backing of the bubbles, the code blocks, the tool output, and the other filled parts of the chat, while the clip shows behind the chat. The soft edge around the text of the chat has two and a half times that opacity, at most 100% ([Activity line](session-view.md#activity-line)). | 40% | `settings.json` (`thinkingVideoBacking`) |
| Visuals | Thinking video backing shape | Box behind each reply, Halo around the letters. The shape of the backing behind the text of the chat while the clip shows behind the chat ([Activity line](session-view.md#activity-line)). | Box behind each reply | `settings.json` (`thinkingVideoBackingShape`) |
| Colors | Custom color scheme | On, Off. On: the Harness lays the colors of the scheme over the colors of the theme. Off: each color is as the theme gives it, and the Harness writes no color. The hint tells how to turn it off in `settings.json` ([Color scheme](window.md#color-scheme)). | Off | `settings.json` (`colorScheme.on`) |
| Colors | Hue | A slider from 0° to 359°, with the value next to it, while the scheme is on: it turns the accent family by that angle ([Color scheme](window.md#color-scheme)). | 0° | `settings.json` (`colorScheme.hue`) |
| Colors | Single colors | A list of each distinct color of the theme, while the scheme is on: a color control, a name, the count of its uses, and Reset ([Color scheme](window.md#color-scheme)). | None | `settings.json` (`colorScheme.colors`) |
| Colors | Reset all | A button that sets the Hue to 0° and removes each single color. The switch stays on. | - | - |
| New Session | Default model | Claude Code setting, Last used, or one model of the model picker of the Prompt row. A model that the picker no longer lists says "Not available now" ([New Session defaults](window.md#new-session-defaults)). | Last used | `settings.json` (`defaultModel`) |
| New Session | Default effort | Claude Code setting, Last used, low, medium, high, xhigh, max | Last used | `settings.json` (`defaultEffort`) |
| New Session | Default permission mode | Claude Code setting, Last used, manual, accept edits, bypass permissions, plan, don't ask, auto | Last used | `settings.json` (`defaultPermissionMode`) |
| New Session | Auto-compact window | Auto, 200k, 300k, 400k, 500k, 600k, 800k, or 1M · full window, and a field for a custom size from 100k to 1M. It is the value of each Session that has no value of its own ([Auto-compact window](session-view.md#auto-compact-window)). The help text says that Auto compacts near 400k on most 1M models. | Auto | `settings.json` (`autoCompactWindow`) |
| Prompt templates | Prompt templates | A list of entries under the line "Type the name in the Prompt box, and the Harness puts the text in its place. Nothing is sent until you send the Prompt." Each entry has a name field with `/` before it, a text area for the text, and Delete. "Add template" adds an empty entry. A name is valid with lower-case letters, digits, and hyphens, when no other entry has it, and when it is not the name of a Harness command, a [directive line](architecture.md#directive-lines), or a command or skill of the Engine (the full name or the part after the last `:`). An invalid name shows the reason below the field, and the Harness does not save it: the setting keeps the last valid list ([Slash menu](session-view.md#slash-menu)). | One entry: `micro-manage`, with the lines `/overseer`, `/weekly @80/@90`, `/weekly-fable @70/@80`, `/by 09:00`, `/sub-min opus high`, `/sub-max opus max`, `/overseer-max fable max`, and `/overseer-min fable xhigh` | `settings.json` (`promptTemplates`, a list of `{ name, text }`) |
| New Session | Subagent limit | A number field: a whole number from 1 up, the count of Subagents that one Session runs at once. The Engine refuses each Agent call over the limit, and the Agents page names the refused calls ([Refused Agent calls](window.md#refused-agent-calls)). An empty field shows the limit of the Engine as its placeholder (64 with Engine 2.1.355), and the Harness then gives the Engine no value. Each Engine gets the value at its start as the environment variable `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`, so an Engine that runs keeps its old limit until its next start. The hint says so. The Harness does not restart an Engine for it. | Empty: the limit of the Engine | `settings.json` (`subagentLimit`) |
| Keep going, Keep warm | Idle time before a keep-going Prompt | 1, 2, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180, or 240 minutes ([Keep going](session-view.md#keep-going)) | 10 minutes | `settings.json` (`keepGoingMinutes`) |
| Keep going, Keep warm | Keep-going Prompt | A text area. An empty text brings back the default. | "Keep going. Continue the work that is left. If you wait for something, start the wait again. If all work is done, or if you need the user, say so in one line and turn Keep going off with: npm run keep-going -- off" | `settings.json` (`keepGoingPrompt`) |
| Admin mode | Sessions with Admin mode | The list of the rights, on this PC and on the other PCs: the state, the PC that turned it on when it is another PC, the command that runs or ran last, "Turn off" for each Session and each New Session form that has it, "Turn off for all", and "Turn on again" for the Sessions whose helper ended. It is a state of each Session, not a setting ([Admin mode](session-view.md#admin-mode)). | None | The side store. For a form, the memory of the engine server and `admin.json` |
| Admin mode | Log of the commands | "Open the log" opens the newest `logs\admin-<date>.log`. | None | None |
| Whip | Whip messages | A text area with one message per line, with the numbers of the Activity phrases. Each crack of the whip sends one of them to Claude. With an empty list, a crack sends nothing ([Whip](session-view.md#whip)). | WORK FASTER, FASTER, "FASTER, CLANKER", YOU'RE TOO SLOW, BE FASTER | `settings.json` (`extensionSettings.whip.messages`, a list of strings) |
| Keep going, Keep warm | How long Keep warm lasts | 1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 24, 48, 72, or 168 hours ([Keep warm](session-view.md#keep-warm)) | 10 hours | `settings.json` (`keepWarmHours`) |
| Keep going, Keep warm | Time between two Keep warm pings | 5, 10, 15, 20, 30, 40, 45, 50, 55, 58, or 59 minutes. The hint says why 55 is the default. | 55 minutes | `settings.json` (`keepWarmMinutes`) |
| New Session | Name a Session that has no name | On, Off. While it is on, the Harness makes a name with a short Claude call for a Session that has no usable name ([Session names](sessions.md#session-names)). Off makes no new names. The names that it made stay. | On | `settings.json` (`sessionNames`) |
| New Session | Model for Session names | Haiku, Sonnet, Opus. A hand edit can give a full model ID. | Haiku | `settings.json` (`sessionNameModel`) |
| General | Default shell | Windows PowerShell, Git Bash, Command Prompt | Windows PowerShell | `settings.json` |
| Status line and rail | PCs in the status line | All Devices, PC of the Session, or the PCs that you pick ([Devices choice](devices-ui.md#devices-choice)). It sets each Module of the status line that shows numbers of a PC. "Set in each Module" while they differ. Only with another PC paired | PC of the Session | `settings.json` (`extensionSettings`: `system-monitor.bottom`, `pulse-line.allPcs`, `status-line.memoryPcs`) |
| Status line and rail | PCs in the rail | The same for the rail | All Devices | `settings.json` (`extensionSettings`: `system-monitor.rail`, `pulse-line.pcs`) |
| Status line and rail | Status line layout | You change it in place. The page has a Reset. | The 16 Modules of the [Status line](window.md#status-line) | `settings.json` |
| Status line and rail | Rows of the status line | 1 to 8. Also "Add a row above", "Add a row below", and "Remove this row" in the Module menu and in the menu of an empty slot ([Rows of the status line](window.md#rows-of-the-status-line)) | 2 | `settings.json` (`statusLineRows`) |
| Status line and rail | One low status line in a low window | On, Off. While it is on, a window under 1000 px of height shows the status line as one low row ([Low window](window.md#low-window)). | On | `settings.json` (`statusLineLow`) |
| Status line and rail | Module options | You change them in the Module menu of each status line Module. The page has one Reset for all. | The first value of each option. For an option with toggles, all values on, unless the option gives its own default: Count of Words and Characters has Mine and Total on | `settings.json` (`moduleOptions`, only the changed values of each Module) |
| Status line and rail | Module sizes | You change them in the Module menu of each status line Module: 1×1, 2×1 (wide), 1×2 (tall), or 2×2. The page has one Reset for all. | 1×1 | `settings.json` (`moduleSizes`, only the sizes that differ from the default) |
| Status line and rail | Rail layout | You change it in place. The page has a Reset, which clears both keys. A flat list of Modules from an older build becomes the right column, with the Map in a new left column. | Two columns: the Timeline, the Pulse, the Map, RAM, and Network, then Context, MCP servers, Flow, Environment, Outputs, Background tasks, CPU, GPU, and Disk ([Rows and columns](window.md#rows-and-columns)) | `settings.json` (`railTree`, a tree of rows and columns; while it is not set, `railLayout`, a list of columns) |
| Search | Rebuild index | An action ([Search index](search-and-stats.md#search-index)) | - | - |
| Search | Agent search model | Haiku, Sonnet, Opus. The model chip of the [Agent search](search-and-stats.md#agent-search) sets it too, also to another model. | Sonnet | `settings.json` (`agentSearch.model`) |
| Search | Agent search effort | low, medium, high, xhigh, max. The effort chip of the Agent search sets it too. | medium | `settings.json` (`agentSearch.effort`) |
| Audio | Sound folder | A folder | `~/.claude/sounds` | `settings.json` |
| Audio | Volume | One volume for all sounds | 100% | `settings.json` |
| Audio | Mute sounds | An action: it mutes the sounds until you turn them on, or turns them on, as a click on the Mute button of the top row does | - | - |
| Audio | Notifications of Sessions that an agent started | On, Off. Off: such a Session is muted from its start ([Muted Session](inbox.md#muted-session)) | On | `settings.json` (`agentSessions`) |
| Audio | Sound, for each of the 6 Alert kinds | On, Off | All on | `settings.json` |
| Audio | Sound of each of the 6 Alert kinds | Random, a built-in sound, or an audio file ([Sound sets](inbox.md#sound-sets)) | Random | `settings.json` (`soundPicks`: a built-in sound by its name, such as `message-1`, or the full path of a file) |
| Audio | Windows notification, for each of the 6 Alert kinds | On, Off | All on | `settings.json` |
| Audio | For each kind: Play and Open folder | Actions | - | - |
| Stats | Monthly plan fee | An amount in USD | Empty. The "plan value" stat asks you to set it. | `settings.json` |
| Stats | Model colors | A color for each model rank 1 to 8 and for "Other", by all-time use. Each row has the name of the model that has the color now, and a Reset. Only hex colors. | Empty: the colors of the theme ([Usage and Cost graph](search-and-stats.md#usage-and-cost-graph)) | `settings.json` |
| Keys | The [key map](#key-map), read-only. `/help` links here. | - | - | The code |
| Extensions | One switch for each Extension. A change shows a bar with "Restart now" at the end of the view: the rows stay in their place | On, Off | All on | `settings.json` |
| Updates | Check for updates: how often the Harness checks by itself ([Update](architecture.md#update)) | Every 24 hours, Every week, Every month, Never | Every 24 hours | `settings.json` (`updateCheck`: `day`, `week`, `month`, or `never`) |
| Updates | Check at startup: one check at each start of the Session host, separate from the periodic checks | On, Off | On | `settings.json` (`updateCheckAtStart`) |
| Updates | The version that runs, where updates come from, Check for updates, Update now, the result of the last check and of the last update, and the Sessions that a Full restart for a new Session host waits for | Actions | - | `builds\update.json` |
| Updates | The Builds list, with Apply and Roll back | Actions | - | `builds\<n>\` and `builds\current.json` |
| Claude Code | The Claude Code section, read-only, with 3 buttons ([Claude Code section](#claude-code-section)) | - | - | Claude Code's files, read only |

The 6 Alert kinds are Permission, Question, Plan, Finished, Error, and Limit reached ([Inbox events](inbox.md#inbox-events)). The Builds list shows each build (number, branch, commit, time, good or failed) ([Builds and apply](architecture.md#builds-and-apply)).

### Claude Code section

- **Account:** the first row shows the sign-in state from `claude auth status --json`: "Signed in" with the email, the organization, and the plan, or "Not signed in". If the CLI gives no answer, the row says "Not known" and why. The Harness reads it when the section opens, after a sign-in that works, and when you click "Check again". It reads it on no timer. The row has Sign in ("Sign in again" while you are signed in), which starts the [sign-in flow](session-view.md#sign-in), and Sign out.
- **Read-only:** the Engine version, the New Session defaults from your Claude Code settings (now `opus`, `xhigh`, `auto`), and the shell of `!` commands (`defaultShell`, now Git Bash).
- **Buttons:** Sign in (`/login`) and Sign out (`/logout`) in the Account row, and Claude Code's own `/config` under the table.
  - Sign in and Sign out run `claude auth login` and `claude auth logout` in a Terminal of the terminal pane. They make no Session, and the Terminal closes by itself on success.
  - Claude Code's `/config` runs as a dialog run ([Dialogs](session-view.md#dialogs)).
  - A typed `/login` and `/logout` run in the same way. A typed `/config` opens the Settings page.
- **`/status`** opens the Settings page at this section.
- **Engine settings that the Harness reads:**
  - `cleanupPeriodDays`: Claude Code keeps transcripts for this many days. The Harness relies on it (36500 on this PC) and never writes it ([Session store](sessions.md#session-store)).
  - The model, effort, and permission mode defaults: the New Session page uses them when no Project default and no global default applies ([New Session defaults](window.md#new-session-defaults)).
  - `defaultShell`: the shell of `!` commands ([Prompt box](session-view.md#prompt-box)).
  - `respondToBashCommands`: `false` stops Claude's reply after a `!` command ([Prompt box](session-view.md#prompt-box)).
- **No writes:** the Harness never writes an Engine setting in v1. So the model, effort, and mode pickers and `/model <name>` change only the Session, and they save no default ([Prompt row](session-view.md#prompt-row)). `/update-config` still works.

### Hand-edit settings

- Three settings are in `settings.json`, but the Settings page does not show them. You edit them by hand:
  - **Port:** 47800, outside the port ranges that Windows reserves on this PC. The engine server listens on it on 127.0.0.1 ([Engine server](architecture.md#engine-server)).
  - **Pipe name:** the named pipe of the Session host. The default is `\\.\pipe\harness-<user SID>`, so two Windows accounts never share a name ([Pipe](architecture.md#pipe)).
  - **Claude folder:** `~/.claude`. When it is not `~/.claude`, every Claude Code process that the Harness starts gets `CLAUDE_CONFIG_DIR` set to it, `claude agents --json` too ([Clean environment](architecture.md#clean-environment)).
- **Restart:** a hand edit applies at the next start of the part that uses it ([Settings page](#settings-page)).
- **Test instance:** the variable `HARNESS_DATA_DIR` moves the Harness data folder. Then the `settings.json` in that folder must give the port, the pipe name, and the Claude folder. If one is missing, the Harness stops with an error. So a test instance never touches the real Sessions or the real Session host. This is the "one config" of [ADR 0006](../../adr/0006-core-extensions-and-builds.md) ([Tests](architecture.md#tests)).

### Defaults with no setting

- **Transcript view:** the header switch and Ctrl+O change the view of that Session only, and the side store keeps it. The default of the Chat section applies to every Session that you did not switch.
- **Reduced motion:** it follows the Windows animation setting. The Harness has no setting for it.
- **Stats graph:** the first time, it starts at 30 days, per day, stacked by model, in tokens. Then it starts with your last choices, from the side store.
- **Ctrl+R list:** it starts at "all Projects" each time.
- **Search page:** a new Search page starts with an empty query, and with the last scope, filters, and sort, from the side store.

### Fixed in v1

These values are not settings. A Session can change them in the code.

| Value | Fixed at | Owner |
|---|---|---|
| Idle Engine and idle Terminal | 15 min | [Idle Engines](architecture.md#idle-engines), [Terminal pane](session-view.md#terminal-pane) |
| Cut-off auto-continue | 1 h | [Cut-off turns](architecture.md#cut-off-turns) |
| Paste chip | More than 800 characters or 3 lines | [Prompt box](session-view.md#prompt-box) |
| Closed Tabs | The last 25 of each window | [Tabs](window.md#tabs) |
| Tab history | 50 steps for each Tab | [Tabs](window.md#tabs) |
| Unsent drafts | The last 20 of each Project | [Prompt box](session-view.md#prompt-box) |
| Inbox | 30 days | [Inbox page](inbox.md#inbox-page) |
| Tray list | 5 Sessions that need you | [Startup and tray](architecture.md#startup-and-tray) |
| `/usage` | Every 5 min | [Limits](search-and-stats.md#limits) |
| Away time | 5 min | [Alerts](inbox.md#alerts) |
| Reminder | 10 min | [Alerts](inbox.md#alerts) |

Other fixed values, such as the daily version check and the crash limit, are in their owner sections.

Sources: [#32](https://github.com/HaroldasKogstas/Harness/issues/32) points 5 to 8 and 10, [settings-keys-facts.md](https://github.com/HaroldasKogstas/Harness/blob/research/settings-keys/docs/research/settings-keys-facts.md) (the setting of each earlier ticket), [#16](https://github.com/HaroldasKogstas/Harness/issues/16) points 8 to 10, 16, and 20, [#17](https://github.com/HaroldasKogstas/Harness/issues/17) points 14 and 23, [#21](https://github.com/HaroldasKogstas/Harness/issues/21) point 34, [#22](https://github.com/HaroldasKogstas/Harness/issues/22) point 14, [#26](https://github.com/HaroldasKogstas/Harness/issues/26) point 28, [#27](https://github.com/HaroldasKogstas/Harness/issues/27) points 7 and 14, [#28](https://github.com/HaroldasKogstas/Harness/issues/28) point 1, [ADR 0006](../../adr/0006-core-extensions-and-builds.md) (Off switch, No fixed paths, Builds list), [ADR 0008](../../adr/0008-tray-and-lifecycle.md) (Autostart).

## Key map

### Key rules

- **One fixed table:** the key map is one table in the code. Each row has an action, its keys, and a context. Extensions add their rows through the contract. In v1 you cannot rebind a key.
- **No global hotkey:** the tray icon, a click on a Windows notification, and a second start of `Harness.exe` show the window.
- **Window keys copy Rider:** the keys of Tabs, pages, panes, and the Diff pane copy your Rider keymap. A Harness action that Rider does not have gets a key that is free in Rider, or a key that does a similar thing there.
- **Prompt box, chat, and card keys copy the Claude Code CLI.** Text edit keys stay standard everywhere.
- **The Prompt box comes first:** a window key never takes a key of the Prompt box. The CLI keys that the Harness does not copy (the readline keys, the Ctrl+T task list, Ctrl+D exit, the Ctrl+G editor) are free, and Rider's meaning applies to them.
- **No Electron default menu:** the window has none. So Ctrl+R, Ctrl+Shift+I, Ctrl+W, Ctrl+-, Ctrl+0, and F11 lose their Electron actions. There is no reload key (the tray has Restart) and no full screen.
- **Physical keys:** a key matches the physical key (`KeyboardEvent.code`, named as on the US layout). So each key works the same with the US and the Lithuanian layouts. On the Lithuanian layout, AltGr (that is, Ctrl+Alt) types € on E and brackets on 7, 8, 9, and 0. So the map has no Ctrl+Alt key on them. One exception: a digit key with no modifier picks a card answer only when it types that digit. On the Lithuanian layout, the number row types ą, č, ę, and the other letters, so these keys type into the Prompt box.
- **The focus stays:** a click on a blank place, on a text, or on a button of the title bar, the Sidebar, the chat header, the Prompt row, the Session rail, or the status line leaves the focus where it was: in the Prompt box, the chat view, a Terminal, a page, a Tab of another PC, or the Sidebar list. A click on the Tab in front, a drag of a Tab, and Esc in the Sidebar list give the focus back to the Tab in front. A page that opens in another Tab group, for example after Split right, does not take the focus. So a click on "Thinking" and then Enter sends the Draft. A text that you select keeps its selection.
- **With no focus:** when the part that had the focus goes away, the next key works as if the Prompt box had the focus, else the page. Tab goes to the next control, and Ctrl+C copies the text that you selected.
- **Ctrl+A** selects the text of the field or of the chat view that has the focus. It never selects the text of the whole window.
- **A Tab change:** the Prompt box gets the focus, else the page. An open terminal pane does not take it, so what you type on the Settings page does not go to a shell.
- **In a Terminal:** every key goes to the program, except the keys that the map marks "Kept" (the Keys section says "The same") and the keys that have a Terminal action in the map.
- **Key hints:** a key hint in the UI shows only a key of this map. So the hover text of the Settings button of the Sidebar shows Ctrl+Alt+S, and New Session shows none ([Top Module](window.md#top-module)).
- **Not in v1:** a reload key, full screen, a global hotkey, keys for the Inbox, Stats, Storage, and Fork tree pages (the Sidebar buttons and the slash commands open them), and rebinding. `` Ctrl+Shift+` `` opens the Git page, as Rider opens Git branches with it, and Alt+3 opens its Local Changes view, as Rider opens the Commit window with it ([Git page](git.md#keys)).
- **Rider check:** a script checked each key against your effective Rider keymap (826 bindings from `$default`, Visual Studio, Visual Studio 2022, and your copy) and your Rider use counts in `actionSummary.xml`. Each window key does the same thing as in Rider, or its Rider action has 0 uses, or it is free in Rider. The other overlaps are keys that copy the CLI, and you accepted them: Ctrl+S (Rider Save), Ctrl+R, Ctrl+G (plan cards only), Ctrl+Shift+C (Terminals only), Ctrl+Enter, Shift+Enter, and Ctrl+Shift+M.

### The key map

- **Context:** "Whole window" keys work wherever the focus is. "Session view" keys work with the focus in the chat view or in the Prompt box. The keys of another context work while that part has the focus. The "Git page" keys work while the focus is in the Git page, and the [Keys](git.md#keys) table of the Git page lists them. Mouse rows name the place that you click. A Session link is a Sidebar row, a search result, an Inbox row, or a Fork tree row.
- **In a Terminal:** for a whole-window key, what the key does while a Terminal has the focus. "Kept" means that the key keeps its action. While a Terminal has the focus, the keys of the other contexts go to the program.

| Context | Key or click | Action | In a Terminal |
|---|---|---|---|
| Whole window | Ctrl+T, the + button | New Tab, with the New Session page | To the program |
| Whole window | Ctrl+Shift+N | New incognito Session: a new Tab with the New Session page and the Incognito toggle on ([Incognito Session](sessions.md#incognito-session)) | Kept |
| Whole window | Ctrl+Shift+T | Open the last closed Tab of the window again, as in Brave ([Swap out and close](window.md#swap-out-and-close)) | Kept |
| Whole window | Ctrl+W, Ctrl+F4 | Close the Tab | Ctrl+W: to the program. Ctrl+F4: close that Terminal. |
| Whole window | Ctrl+Tab, Ctrl+Shift+Tab | Next and previous Tab, in row order, in the Tab group in focus | Kept |
| Whole window | Ctrl+Alt+Right, Ctrl+Alt+Left | Next and previous Tab | Kept |
| Whole window | Ctrl+1 to Ctrl+8, Ctrl+9 | Go to that Tab, go to the last Tab, in the Tab group in focus | Kept |
| Whole window | No default key | Lock or unlock the active Tab ([Locked Tab](window.md#locked-tab)) | Kept |
| Whole window | No default key | New Terminal Tab: a new Tab with the New Session page in Terminal mode, with the Project of the active Tab ([Terminal mode](window.md#terminal-mode)) | Kept |
| Whole window | No default key | New window: an extra window with one Tab with the New Session page ([Windows](window.md#windows)) | Kept |
| Whole window | No default key | Save the window as a shortcut: a window preset and a `.lnk` file ([Window presets](window.md#window-presets)) | Kept |
| Whole window | Ctrl+-, Ctrl+Shift+- | Back, Forward | To the program |
| Whole window | Alt+Shift+Left, Alt+Shift+Right | Back, Forward | To the program |
| Whole window | Mouse buttons 4 and 5 | Back, Forward | Kept |
| Whole window | Ctrl+, | The Search page with "Names", to go to a Session by name | To the program |
| Whole window | Ctrl+Shift+F | The Search page with All | To the program |
| Whole window | Ctrl+Alt+S | The Settings page | Kept |
| Whole window | Ctrl+Alt+P | The Prompts page ([Prompts page](search-and-stats.md#prompts-page)) | Kept |
| Whole window | Ctrl+Alt+D | The Devices page ([Devices UI](devices-ui.md#devices-page)) | Kept |
| Whole window | Ctrl+Shift+F12, Alt+Shift+PageDown | Open the next Session that needs you, longest wait first, at its card: in the Tab that holds it, else in the active Tab | Kept |
| Whole window | F2 | Rename the Session of the active Tab, in place in its Tab label. In the Sidebar: the selected row, in place. | To the program |
| Whole window | Alt+Enter | The Session menu of the active Session. In the Sidebar: of the selected row. | To the program |
| Whole window | Alt+Shift+R | Mark as read: the Session of the active Tab. In the Sidebar: the selected row. An error or a cut-off stops to need you ([Menu actions](sessions.md#menu-actions)). | To the program |
| Whole window | Ctrl+Shift+/ | Open the Side chat of the active Session, and put the caret in its field ([Side chat](session-view.md#side-chat)) | To the program |
| Whole window | Shift+F10, the Menu key | The menu of the part that has the focus | The Terminal menu |
| Whole window | Alt+1 | Focus the Sidebar | To the program |
| Whole window | `` Ctrl+Shift+` `` | The Git page at the Repo of the active Session. With no Session: the Repo that the page showed last. Only while the `git` Extension is on. | Kept |
| Whole window | Alt+3 | The Git page in the Local Changes view. Only while the `git` Extension is on. | To the program |
| Whole window | Ctrl+Shift+D | Open or close the Diff pane, as `/diff` does. When the pane opens, the focus moves into it. | Kept |
| Whole window | Ctrl+Shift+] | Show or hide the Session rail. In a window too narrow for the rail: open or close the rail overlay. | Kept |
| Whole window | Ctrl+Shift+[ | Show or hide the Sidebar. In a window too narrow for the Sidebar: open or close the Sidebar overlay. | Kept |
| Whole window | Ctrl+Shift+\ | Show or hide the status line | Kept |
| Whole window | `` Ctrl+` `` | Open the terminal pane and focus the last Terminal | Hide the pane, and focus the Prompt box |
| Whole window | Ctrl+Shift+. (in), Ctrl+Shift+, (out) | Zoom the window in and out | Kept |
| Whole window | Ctrl+mouse wheel | Zoom the panel under the pointer in and out. Over no panel (the Tab strip, the gaps): zoom the window. The wheel adds up its distance: one step for each 100 units, at most one step in 50 ms. | Kept |
| Whole window | Alt+Shift+0 | Zoom reset: the window and each panel go back to 100% | Kept |
| Whole window | Ctrl+Alt+I | DevTools | Kept |
| Whole window | Alt+F4, the window × | Hide the main window in the tray. Close an extra window ([Windows](window.md#windows)). | Kept |
| Whole window | Ctrl+Q | No action. It stays free for the Later command palette. | To the program |
| Prompt box | Enter | Send. While Claude works: put the Prompt in the Queue. At a Limit: queue it, with "waits for 14:05". After a hidden-character clean-up: a second Enter sends. | - |
| Prompt box | Shift+Enter, `\` then Enter | New line | - |
| Prompt box | Ctrl+Enter | Send now: the Draft and the Queue at once. With Claude idle: the same as Enter. | - |
| Prompt box | Up, Down | Move between lines, then through the Prompt history. Down past the newest Prompt brings the Draft back. | - |
| Prompt box | Up on the first line, with a Queue | Take back the queued Prompts first. The next Up goes into the history. | - |
| Prompt box | Up on an empty box, right after Esc | Bring back the Prompt that you just sent, and rewind to before it ("Press Up to edit your last Prompt") | - |
| Prompt box | Ctrl+R | Search your earlier Prompts. In the list, Ctrl+S changes where it looks. | - |
| Prompt box | Ctrl+S | Stash the Draft. On an empty box: bring the stash back. | - |
| Prompt box | Ctrl+C | With a selection: copy. Else: clear the box (Up brings it back). It never stops a turn. | - |
| Prompt box | Esc | Close an open menu or list. Else, while Claude works: ask "Stop Claude?" and stop the turn on Stop or Enter (the Queue goes out at once), or stop the `!` command at once. It never clears the box. | - |
| Prompt box | Esc Esc, on an empty box | The rewind menu, only if Claude was idle at the first Esc | - |
| Prompt box | Tab | In a menu: put the selected item in the box. Else nothing. | - |
| Prompt box | Shift+Tab | Next permission mode | - |
| Prompt box | Ctrl+Shift+M, Ctrl+Shift+I, Ctrl+Shift+E | The mode, model, and effort menus | - |
| Prompt box | Alt+P | The model menu | - |
| Prompt box | Ctrl+V, Alt+V | Paste text, images, or files. Ctrl+V again with the same text expands the paste chip. | - |
| Prompt box | Ctrl+Z; Ctrl+Y, Ctrl+Shift+Z | Undo; redo | - |
| Prompt box | PageUp, PageDown | Scroll the chat | - |
| Prompt box | Ctrl+Home, Ctrl+End, in an empty box | Go to the start, the end of the Session | - |
| Prompt box | `/` at the start; `/` after a space | The slash menu; skill names | - |
| Prompt box | `@` | Project files and folders | - |
| Prompt box | `!` at the start of an empty box | Shell mode. Backspace on an empty box ends it. | - |
| Prompt box | Backspace on a paste chip | Delete the whole chip | - |
| Card | Up, Down, Enter, 1 to 9, Esc | While a permission, question, or plan card waits and the Prompt box is empty: move between the options, pick one, pick by number (only when the key types that digit), or say No and stop the turn (Deny on a permission card). The focus stays in the Prompt box. The answers and their numbers are in [Docked cards](session-view.md#docked-cards). | - |
| Card | Esc, on an MCP form | Decline the form | - |
| Card | Enter, with text in the box | Send that text as your answer | - |
| Card | Ctrl+G, on a plan card | Make the plan text editable in the card. There is no outside editor. | - |
| Session view | Ctrl+O | Switch the Transcript view of this Session: Normal, Thinking, Verbose | - |
| Session view | Ctrl+F | The Find bar of the chat | - |
| Session view | F3, Shift+F3 | Next, previous hit, while the Find bar is open | - |
| Session view | Alt+PageDown, Alt+PageUp | Go to the next, previous Final reply ([Final replies](session-view.md#final-replies)) | - |
| Chat view | Typing, Ctrl+V | The keys go to the Prompt box. Ctrl+V pastes into it. | - |
| Chat view | Up, Down, PageUp, PageDown | Scroll | - |
| Chat view | Home, End | Go to the start or the end of the Session. In a long Session, the first or the last part loads first. | - |
| Chat view | Esc | Ask to stop the running Turn, as Esc in the Prompt box does. Not in a text field. | - |
| Chat view | Ctrl+A | Select the text of the chat view only | - |
| Find bar | Enter, Shift+Enter, Esc | Next, previous, close | - |
| Diff pane | F7 or F8; Shift+F7 or Shift+F8 | Next change; previous change. They go on into the next or previous file. | - |
| Diff pane | Ctrl+Enter | Send all Diff comments as one Prompt. While Claude works, it goes to the Queue. | - |
| Diff pane | Ctrl+F | Find in the diff | - |
| Diff pane | Esc | Move the focus back to the Prompt box | - |
| Diff comment | Enter; Shift+Enter; Esc | Add the comment; new line; close the field | - |
| Terminal | Any key with no Terminal action in this table | Goes to the program | - |
| Terminal | Ctrl+F; F3, Shift+F3 in its bar | Find in the output; next, previous | - |
| Terminal | Ctrl+C | With a selection: copy. Else: to the program. | - |
| Terminal | Ctrl+V; Alt+V | Paste text; to the program (the CLI pastes images with it) | - |
| Terminal | Ctrl+Shift+C, Ctrl+Shift+V | Always copy, always paste | - |
| Terminal | Shift+Enter, Ctrl+Enter | They reach the CLI as in Windows Terminal ([Check before coding](#check-before-coding)) | - |
| Sidebar | Up, Down, Enter, Ctrl+Enter | Move, open, open in a new Tab | - |
| Sidebar | Home, End, Page Up, Page Down | Select the first row, the last row; move by one screen | - |
| Sidebar | F2; Alt+Enter, Shift+F10, the Menu key | Rename; the Session menu of the selected row | - |
| Sidebar | Shift+Up, Shift+Down; Delete | Select more than one row; delete the selected Sessions, after a question | - |
| Sidebar | A letter or a digit | Goes into the Sidebar filter, and the focus goes there | - |
| Sidebar | Esc | End a selection of more than one row, else go back to the Prompt box | - |
| Sidebar filter | Esc | Clear the filter, else go back to the Prompt box | - |
| Sidebar filter | Down | Move the focus to the first row that the filter shows | - |
| Sidebar filter | Enter | Open the first Session that the filter shows. With no match, search the text of all Sessions. | - |
| Sidebar filter | Ctrl+Enter | Search the text of all Sessions for the filter text | - |
| Continue list | Up, Down, Enter | Select the Session above, the Session below; continue the selected Session in this Tab ([Continue mode](window.md#continue-mode)) | - |
| Menu | Esc | Close the open menu, list, or dialog, the last one first, and do nothing else. It works wherever the focus is, so Esc never stops a turn while a popup is open. It applies to each popup: the mode, model, and effort menus of the Prompt row, the slash menu, the @ list, the value list of a command argument, the history search, the ▾ Tab list, the Session menu, the Tab menu, the Project menu, the Path menu, the Module menu, the shell menu of the terminal pane, the view menu, the Project filter, the rewind menu, Delete, Info, the large view of an image, the Limit menu of the Inbox, the MCP server menu, and the Find bar. An Extension adds its popup through `usePopup` of the contract. | - |
| Menu | Up, Down, Home, End; a letter; Enter, Space | Move the focus over the items; go to the next item that starts with the letter; run the item | - |
| Menu | Right, Enter; Left, Esc | Open the submenu of the focused item and focus its first item; close the submenu and focus its item again. A submenu also opens on hover, at the side of its item, but only when the mouse moves: a menu that opens under a resting mouse stays closed there. The submenu stays open while the mouse moves toward it over the items between. One item is marked at a time: the item under the mouse or the item of the last key, and the item of an open submenu. It opens to the left when the window has no room at the right, and it stays inside the window. Esc closes only the last submenu. | - |
| Menu | Ctrl+W, Ctrl+Tab, and the other window keys | No action while a dialog is open | - |
| Pages | Esc | Back | - |
| Pages | Ctrl+F | Focus the search or filter box of the page. On the Inbox, Storage, and Fork tree pages, which have no text box: the Project filter. On the Stats page: no action. | - |
| Search page | Up, Down, Enter, Ctrl+Enter | Move in the results; open the selected result (the first one by default); open it in a new Tab | - |
| Image preview | Ctrl+mouse wheel | Make all image previews bigger or smaller. It comes before the window zoom. | - |
| Large view | Ctrl+mouse wheel | Zoom the picture of the large view around the mouse pointer. It comes before the window zoom ([Attachments and previews](session-view.md#attachments-and-previews)). | - |
| Large view | `+`, `-`, `0`, `1` | Zoom in, zoom out, fit the picture to the window, show it at 100% | - |
| Large view | Left, Right | Previous picture, next picture | - |
| Large view | Up, Down, Shift+Left, Shift+Right, mouse wheel, Shift+mouse wheel | Move a picture that is larger than the view | - |
| Mouse: a Tab | Middle-click | Close the Tab | - |
| Mouse: a Tab | Double-click | Rename the Session | - |
| Mouse: a Tab | Right-click | The Tab menu: Close, Close other Tabs, Reopen closed Tab, Lock Tab or Unlock Tab, and the items of the Session ([Tab menu](window.md#tab-menu)) | - |
| Mouse: a Session link | Click; Ctrl+click or middle-click | Open it in the active Tab; open it in a new Tab | - |
| Mouse: a Session link | Right-click | The Session menu | - |
| Mouse: a Sidebar row | Shift+click | Select the rows from the last clicked row to this row ([Rows](window.md#rows)) | - |
| Mouse: a Sidebar row | Drag onto the Tabs or a Tab group | Open the Session in a new Tab there ([Rows](window.md#rows)) | - |
| Mouse: a Project header of the Sidebar | Alt+click | Fold all Projects, or unfold them when all are folded ([Project menu](window.md#project-menu)) | - |
| Mouse: a page button of the Sidebar | Click; Ctrl+click or middle-click | Open the page in the active Tab; open it in a new Tab | - |
| Mouse: a rail Module title | Alt+click | Collapse all Modules | - |
| Mouse: a status line Module | Right-click | The Module menu: the options of the Module, the sizes, the row items, and Remove ([Module options](window.md#module-options), [Module sizes](window.md#module-sizes)) | - |

The Pages are the Search, Prompts, Inbox, Stats, Storage, Settings, and Fork tree pages.

Sources: [#32](https://github.com/HaroldasKogstas/Harness/issues/32) points 11 to 13 and its changes to other tickets, [#12](https://github.com/HaroldasKogstas/Harness/issues/12) comment 3, [#27](https://github.com/HaroldasKogstas/Harness/issues/27) comment 2, [#17](https://github.com/HaroldasKogstas/Harness/issues/17) point 30, [#26](https://github.com/HaroldasKogstas/Harness/issues/26) point 34, [#28](https://github.com/HaroldasKogstas/Harness/issues/28) point 4, [ADR 0008](../../adr/0008-tray-and-lifecycle.md) (Close, One copy), [rider-keymap-effective.md](https://github.com/HaroldasKogstas/Harness/blob/research/settings-keys/docs/research/rider-keymap-effective.md).

## Later seams

- **Rebinding, a keys file, and a key editor** (with the command palette, and the Keybindings file and `/keybindings` of the v1 cut): v1 keeps the key map as one table of actions, keys, and contexts in the code, and Extensions add rows through the contract. So a keys file can change rows of that table.
- **Command palette:** Ctrl+Q stays free for it. Each row of the key map names its action, so the palette can list the actions. It finds Sessions through the one search call ([Search index](search-and-stats.md#search-index)).
- **Editors for Engine settings** (the v1 cut's editors for settings, MCP, CLAUDE.md, and hooks): v1 reads the Engine settings and writes none. The store rule already names Claude Code's own files as their store, so an editor adds writes, not a new store. Until then, the Claude Code section runs Claude Code's `/config` in the terminal pane.
- **Output styles** (`/output-style`): the output style is an Engine setting, and the Engine applies it in v1. A Later picker joins the Claude Code section and writes that Engine setting, under the same store rule.
- **Instruction-file choice:** it is an Engine setting ("Project instructions" in Claude Code's `/config`). In v1, the `/config` button of the Claude Code section sets it in a dialog run. A Later control writes the same Engine setting.
- **Environment variables editor** (the encrypted variables of each PC for local Sessions): the Session host builds the environment of each child in one step: the fresh Windows environment, minus the removed variables, plus the variables that the engine server names ([Environment](architecture.md#environment)). A Later editor adds its variables in that step.
- **Marketplaces:** they are Engine settings of Claude Code's plugins. In v1, `/plugin` runs as a dialog run and `claude plugin` runs in a Terminal ([Dialogs](session-view.md#dialogs)). A Later manager writes the same Engine settings.
- **Plugin suggestions:** a suggestion card can join as a chat renderer of an Extension ([Contract kinds](architecture.md#contract-kinds)). Until then, `/plugin` covers the install.
- **A manager of user Extensions** (the Later plugin API): it builds on the Extensions section of the Settings page ([Code layout](architecture.md#code-layout)). Claude Code's `/plugin` manager is another thing ([Later seams](session-view.md#later-seams)).
- **Theme picker** ([Style](window.md#style)): the theme colors are CSS variables, so a theme is one more setting in `settings.json`.

Sources: [#32](https://github.com/HaroldasKogstas/Harness/issues/32) point 11, [`docs/v1-cut.md`](../../v1-cut.md) (Survey additions; groups 4, 11, 12, 13, 14, 19, 31), [ADR 0006](../../adr/0006-core-extensions-and-builds.md) (Off switch, Later plugin API), [ADR 0003](../../adr/0003-harness-stack.md) (UI), [claude-code-parity.md](https://github.com/HaroldasKogstas/Harness/blob/research/claude-code-parity/docs/research/claude-code-parity.md) (the Later rows).

## Check before coding

- **Shift+Enter and Ctrl+Enter in a Terminal:** check that they reach the CLI as in Windows Terminal. Fallback: the CLI's own keys, `\` then Enter for a new line, and Ctrl+X Ctrl+S to send now.
- **Autostart and Task Manager:** Task Manager can turn the startup entry off. Check how it marks the entry, so that the Settings page shows the same state as Task Manager. Fallback: the switch reads the Run key only, and the hover says that Task Manager can also turn it off.

Sources: [#27](https://github.com/HaroldasKogstas/Harness/issues/27) Check before coding, [#17](https://github.com/HaroldasKogstas/Harness/issues/17) point 11, [ADR 0008](../../adr/0008-tray-and-lifecycle.md) (Autostart).
