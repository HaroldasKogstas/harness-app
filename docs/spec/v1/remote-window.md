# Remote window

A remote window shows the UI of one Device on another Device (items 2 and 7). On a PC, it is a frame in a remote Tab. On the phone, it fills the screen. This file specifies the remote window, the remote Tab, the messages between the frame and its host, and the frame rules of the window shell. The Devices, the trust, the ticket, and the device listener are in [Devices](devices.md).

## Views

A remote window shows one of three views. The address of the UI gives the view:

`/?remote=1&window=<id>&view=<window|session|page>&session=<id>&page=<name>`

| View | What it shows | Window ID |
|---|---|---|
| `window` | The full UI of the Device: Tab strip, Sidebar, status line. This is "Open device". | `remote:<deviceId>:main` |
| `session` | Only the Session view of one Session. No Tab strip, no Sidebar, no status line. | `remote:<deviceId>:f-<frame>` in a remote Tab, else `remote:<deviceId>:s-<sessionId>` |
| `page` | Only one page, such as the Git page. No Tab strip, no Sidebar, no status line. | `remote:<deviceId>:p-<page>`, and `p-new-session-<form>` for a form |

- A page name is the short name, such as `git` or `settings`. The UI makes the page ID from it.
- The frame of a remote Tab shows one Session after the other ([One frame for the next Session](#one-frame-for-the-next-session)). So its window has the ID of the frame, not of a Session. The socket address names the Session (`?session=`), and the first answer of the engine server already shows it.
- A parameter that is not valid gives the `window` view.
- The `window` view also takes `session` or `page=inbox`: it opens that Session or the Inbox once, and then it takes the parameter out of the address. The phone app uses it for a tap on a notification.
- The New Session page also takes `folder`, `place` (a worktree of that folder), `fresh=1` (a new worktree and branch), and `form` (the ID of a form that carries a Draft). A PC with an old version ignores the ones that it does not know.
- The UI checks each parameter with the schemas of the device contract.

## The UI as a remote window

- The socket follows the page: `wss://` on an `https:` page, else `ws://`, on the host of the page. A remote window opens the socket on the path `/ws/<name>`, with the last part of its window ID as the name. The server makes the window ID `remote:<Device of the session>:<name>` from the remote session and the path, and it ignores `?window=`.
- All addresses are relative to the page.
- The files below `/assets/` have a new name in each build. So a remote window gets them packed with brotli and keeps them for a year (`private, immutable`): the first load moves a quarter of the bytes, and a later load moves almost nothing. The page itself and each other answer stay `no-store`. The socket of a remote window packs each message above 2 kB.
- **A long Turn:** a remote window gets only the new and the changed steps of a Turn (`newSteps` of `chat-open`, `stays` of a chat update). With the whole Turn, each new step of a Turn with 150 steps loads 47 KB again, and more with each step. The window of the PC itself gets whole Turns.
- When the home Device runs a new build, the remote window loads its page again, so the page and the engine server are of one build. An update of only the UI closes the connection with 4409, so the page connects again and sees it. The page saves the Drafts first.
- The times in a remote window are times of the home Device, so the page reads the clock of the home Device. The snapshot and each `pong` give its time in `now`. When it differs from the clock of this Device by 5 seconds or more, with the travel time of the answer taken out, `Date` in the page gives the time of the home Device. So "5 min ago", the time of a running Turn, and the cache countdown are right while one of the two clocks is wrong, also on a phone.
- A remote window has no preload bridge. A copy goes through `navigator.clipboard`. A file pick goes through `<input type="file">`. The actions that need the bridge do not show.
- **A file** opens on the PC where you sit (user feedback, 2026-12-25: the menu of a link said only "Opens only on desk-pc"). A click on a text file shows its text in a dialog with Open, "Save file", "Copy path", and "Attach as context" ([phone UI](phone-ui.md)). A click on a picture shows the picture. A click on another file or on a folder opens it in its program or in Explorer. The menu of the file has "Open in" and "Show in Explorer" as for a file of this PC. The frame asks its host for each of them (`harness-remote-path`), and the host opens the file through a shared folder of the home Device, else as a read-only copy ([Network paths](devices.md#network-paths)). When that takes more than 0.6 seconds, a notice says "Opening plan.md…".
  - **On a phone, and in a window of an older Harness,** no program opens a file. A click shows the text of a text file. For another file and for a folder it opens the menu, with "Save file", "Attach as context", Copy, and one line "Opens only on desk-pc". A file card of a tool, and the card of a file that Claude sent, show Save in place of Open and "Show in Explorer".
  - Copy copies the path. Copy image and Save image work through the browser. The Diff pane and the Git page have no "Rider" button in a remote window.
- The frame of a Session shows no status line of its own, because the window that shows it has one ([One status line](devices-ui.md#one-status-line)). A window with an older Harness does not say so: then the frame shows its own status line, and it hides it below 600 px.
- A remote window is never the main window. It plays no Alert sound.
- The UI hides each action that the access table refuses for the shares of the remote window (`snapshot.remote`). When the server refuses a message, the UI shows the short text of `remote-refused`, such as "desk-pc does not share Git with this Device.", one time for each text. A refused call or watch of an Extension shows the text as one plain line in the place of its page or part, with no notice and no error. The question if a path is a folder, which the New Session form asks by itself, makes no notice.

## A broken connection

A remote window can lose its connection at each moment: the laptop moves to another network, or a PC goes to sleep. No Prompt gets lost then, and none goes out two times.

- **Sign of life:** the page asks the home Device for an answer (`ping`, `pong`) after 5 seconds with no message, after each command, when the network comes back, and when the window shows again. When no answer comes in 0.9 seconds, it also sends a small request (`HEAD /`). When the PC answers the small request and the connection stays silent, the page opens a new connection at once; on a slow line it waits longer. With no answer at all, it opens a new connection after 5 seconds. Each lost connection doubles that time, up to 40 seconds, so a slow line can still bring a large chat.
- **The search for the PC:** a connection that does not open in 4 seconds starts again (from the third one on: 8 seconds). In between, the page sends a small request each second, and the first answer starts a new connection. So few connections fail: after many failures, Chromium holds each new connection back for some seconds.
- **In the background:** the page of a phone closes its connection 30 seconds after it went out of sight, when no command waits, and does nothing until it shows again. When Android froze the app for a time, the page takes a new connection at once.
- **Commands stay:** each command gets a mark, except the ones that the page asks again itself after a new connection (a chat, its older messages, a watch, a Draft). The page keeps it until the home Device answers `got` with the mark, or until the answer of the command is there. After a new connection, the page sends each open command again with the same mark, in the same order. The engine server does each mark one time, and it keeps the answer for the second ask. A Prompt that did not go out is back in the Draft, and it can go again.
- **A restart of the home Device:** the engine server forgets the marks then. So it also looks for the ID of the Prompt in the sent Prompts and in the queue.
- **Age:** a Prompt goes out after each break. A click that only changes the screen (a Session, a Tab, a page) goes out in the first 10 seconds. On a phone, the frame of the view that you tapped waits for the connection and says "Opens when the connection is back". While it waits, its click goes out after each break, however long. Back ends the wait (`phoneViewWaits` in `ui/src/compact/nav.ts`). Stop, Continue, a run of a command, and the letters for a Terminal go out in the first 60 seconds: an old Stop would stop a later Turn. Each other change (a name, a setting, an answer) goes out in the first 5 minutes. A command that is too old and that waits for an answer gets one: its place says that there was no connection. When the first letters for a Terminal are too old, its later letters stay back too, because half a command must not run.
- **The end of the app:** the window of a phone keeps each Prompt that waits, and each Draft that the home Device did not confirm, in the storage of the phone. After the next start they go to the home Device, and the Prompt goes out one time. When the Tab of the Prompt shows another Session now, the Prompt goes to the unsent drafts, and a line says so. The Draft is also saved at once when the app goes to the background. A text of an incognito Session is never in that storage.
- **What you see:** a sent Prompt keeps its row with "Sending…", in the chat, or in the Queue while a Turn runs. The words "No connection to desk-pc" come after 2.5 seconds with no answer, and "This phone is offline" within 1 second when the phone has no network. They stay until fresh data is there. On a phone they stand in the bar of the page, in the place of its second line or its title, so they cover nothing. A desktop window shows one line: "No connection to desk-pc. Trying again…", or "Your Prompt goes out when it is back." You can write on and send in that time. A mark (Pin, Archive, Mute, Unimportant), "Mark as read", Keep going, Keep warm, the model, and the effort show at once, and they stay while their command waits. A question or permission card that you answered stays in place and says "Sending your answer…" until the home Device has the answer.
- **Chats:** after a new connection, an open chat asks again for the older messages that are in view, and a jump that waits goes on.
- **Pages:** a list that a page reads comes by itself when the connection is back, so a break leaves no error there. An action on a page, such as "Mark as read", is a command as each other one: it waits for the connection, and the home Device does it one time.
- **A new build:** the page loads again when it is in the background, or when you did not touch it for 3 seconds, no menu, dialog, Find bar, name field, keyboard, or selected text is open, and each command is through. After 10 minutes it loads again in each case. Until then, the engine server gives it the files of its own build (the files have the hash of their content in the name). In the Android app, a still picture of the page stands over it while it loads, so you see no flash. On a PC, the field that had the caret gets it back at the same place, for example the description of a commit, when you press nothing before that. The text in "Filter Sessions" stays too.

## Own view of each Device

The view belongs to the Device that you sit at. A change of a panel, a look, or a sort on one Device never changes the view of another Device. Everything about the work stays shared: Sessions, Projects, Drafts, Prompts, marks, and the settings that change how the work runs.

The own view has six groups. `protocol/src/own-view.ts` holds the table of the items, the check, the overlay, and the split of a change.

| Group | What it holds |
|---|---|
| `panels` | The settings of the status line and the rail, the look of their Modules, the widths and the folds of the rail and the Sidebar, if the rail and the status line show, the height of the bottom panel, the side pane and the open bottom panel of each Session, the folds of the Projects and the Project groups, and the picked Devices of the system Modules, of the Pulse, and of Memory ([Devices choice](devices-ui.md#devices-choice)) |
| `look` | The Tab design, the colors, the scroll bars (the choice of a rail column is in `panels`, with the rail), the videos, the animations, the model colors, and the screen facts |
| `zoom` | The zoom and the panel zooms |
| `sidebar` | The grouping, the sorts, and the filters of the Sidebar and the lists, the [Tab filter](window.md#tab-filter), the last filters of the Search, Stats, Storage, Inbox, and Fork tree pages, and the picked Devices of the Stats page and the Stats summary |
| `chat` | The Transcript view of each Session, the prose width, the picture previews, the picture zoom speed, the wrap and the line numbers, and the spell check |
| `git` | The panel sizes, the list modes, the sorts, and the diff view of the Git page, and the last view, commit, details tab, and sidebar folds of each Repo |

- **On a PC:** a remote Tab uses the own view of the PC that shows it. A change in the remote Tab changes the settings, the rail, or the bottom panel of that PC. So its own windows and all its remote Tabs look the same.
- **On the phone:** the phone keeps its own view (`localStorage`, key `harness-own-view`). At its first start it copies the values of the PC. The view belongs to the address of the PC: a phone with two PCs has one own view for each PC.
- **For each Session, Project, and Repo:** each remote window keeps the side pane, the open bottom panel, the folds, the Transcript view, and the last filters in `localStorage` (key `harness-own-places`). They start as a copy of the values of the home Device. The Transcript view of a Session is copied when you open the Session there for the first time. A Session that you did not switch follows the default Transcript view. The storage keeps 300 entries, and the oldest entries of Sessions go first, so the fold of a Project stays.
- **The switches:** `devices.ownView` holds the groups that are off. A missing group is own. A group that is off uses the view of the home Device, and a change goes there ([Settings Devices](devices-ui.md#settings-devices)). The phone keeps its own switches.
- **Stay shared:** the default Transcript view, because the engine server makes the chats with it. The commit order, the log options, and the hidden and solo refs of a Repo, because the engine server makes one log for each Repo. The reading place of a chat, so that you continue on another Device where you stopped. A Terminal has one size for all windows.
- **The show state** of the rail and of the status line is a part of `panels`: a remote Tab shows and hides them with its window. The show state of the Sidebar belongs to each window.
- **Jumps:** a click on a search hit in a remote window moves only the chat of that window. A jump on the home Device does not move a remote window.
- **How it works:** the remote window puts the own view over each server message, and it takes each view change out of its own messages. A change of the extension settings can hold both kinds: the own keys leave the message, and the home Device gets the rest. `terminal-new` and `dialog-run` of a remote window do not open the bottom panel of the home Device.
- **Drags:** a change shows at once in the frame. An older answer of the PC does not undo it. A change that the PC refuses goes back after 3 seconds.
- **Safety:** the PC checks each change of a frame. It takes only the keys of the table whose group is on, and only values that fit their schema. A frame cannot change another setting. The frame drops each key that it does not know, so two versions can work together. When an older PC sends no own view, the frame uses the view of the home Device.

## Tabs of a remote window

- Each remote window has its own Tabs in the Tab store. A local window never lists a `remote:` window, never moves a Tab into it, and never gets its closed Tabs. A preset never holds a `remote:` window.
- A message of a remote window that names a Tab of another window does nothing.
- The engine server stamps the time of each new client of a `remote:` window. It removes a remote window with no client for 30 days, at start and at the next new client. The window of a frame (`f-`) and the window of a form that started its Session go after an hour.

## Remote Tab

A remote Tab is a Tab that shows a remote window of another Device in a frame. Its state is `{device, view, sessionId?, at?, page?, folder?, place?, fresh?, form?, terminal?, round?, title?, project?}`. It survives a restart.

- `open-remote {device, view, session?, page?}` opens a remote Tab. When a remote Tab for the same Device and the same view target is open in the window, the Harness activates it. With `newTab: false`, the active Tab becomes the remote Tab when it is not locked, and Back shows what it held. A page of the rail, a click on a Session, and a Repo of another PC open so, as a page and a Session of this PC do. Ctrl+click opens a new Tab.
- **A place:** `at` is the ID of a message for the view `session`. The page `git` takes a `session` or a `folder`, and with a `session` also `at: changes` for the Local Changes view. The page `fork-tree` takes a `session`. The frame opens at that place. An open remote Tab goes to a new place (`round`) with no new load. The place goes out of the state when the frame shows it, so a restart does not jump back to it. An older Harness ignores the place.
- **A Terminal:** `terminal` is an ID that this PC makes. With it, the page `new-session` opens in Terminal mode, in its own remote window `p-terminal-<ID>`. `terminal-end {id, terminal, force}` over the channel closes that window and ends its Terminal. With `force: false`, it closes nothing while a program runs, and `terminal-busy` says so. A Device can end only its own Terminals.
- With `here` (the ID of a New Session Tab of the same window), `open-remote` turns that Tab into the remote Tab, and Back shows the New Session page again. A locked Tab stays: a new Tab opens and takes its Draft.
- The remote Tab asks the engine server for a ticket (`device-ticket`).
- **The wait of a Session:** in a desktop window, the Tab shows the parts of the Session view at once, at their places: the chat header with the name, the Prompt box with the text that you type, and the titles of the rail. The wait stands in the chat area. So the chat comes with no jump. A Tab that starts a Session on another PC keeps the name of its form (the Project and "New Session") until that PC names the Session, and the Tab of a Fork there has its name at once. The phone shows its own wait.
- **No answer:** after 4 seconds, the wait says "travel-laptop does not answer yet. Trying again…". The Tab asks again by itself after 10, 20, 40, and then each 60 seconds.
- When the ticket fails, the Tab shows the error and a Retry button at the place of the wait. While you look at it, the Tab asks again each 10 seconds, so it goes on by itself.
- The frames of the last 5 remote Tabs of a window stay loaded when you switch to another Tab. So the way back is at once: the scroll place, the open menus, and a running reply stay.
- The frame has no panel zoom of its own, because the UI in it applies the panel zooms. So the text in a remote Tab has the same size as in a local Tab.
- The Tab connects again by itself when the Device comes back online. While the Device still starts, it can answer with an empty page: then the Tab keeps the wait and tries again each second.
- The frame says itself that it has no connection ([A broken connection](#a-broken-connection)). For a Device with an older Harness, a line above the frame says so when the Device is offline for 3 seconds.
- **Focus:** while the frame loads, a field of this window keeps the keyboard, such as a name that you type or the Filter field. The frame takes it when no field has it, and always when you go back to its Tab. After a rename or a menu, the frame gets it back, and the same place in the frame has it. A frame never takes the keyboard by itself while this window has it.
- **Typed text:** the text that you type while the frame loads or goes to another Session, and no other field has the keyboard, goes to the Prompt box of that Session when the box is there. This PC keeps the keyboard until the box has the text, so no letter gets lost, the order stays, and no letter goes into the Draft of the Session before. An Enter in that time sends nothing. The text goes into the Draft of the Session, so it is safe when the box comes late. On a touch screen, nothing takes the focus, so no keyboard opens.
- **Paths of this PC:** a paste or a drop of text into the Prompt box of the frame changes the paths of files on this PC, so that the Session can open them ([Paths in the Prompt](window.md#paths-in-the-prompt)).
- **Layout:** in a desktop window, the frame keeps the desktop layout at each width, also in half a screen or in a small Tab group. So a remote Session looks as the local Session next to it. The phone layout comes only on a touch screen, or when the host has the phone bar (`harness-host-phone`).
- **Label:** the Tab of a Session shows its Project and its name, as a local Tab. A New Session form and a Terminal show the Project of their folder. Another page, a form with no folder, and a Session that the list does not know show the name of the Device in the place of the Project.
- The Tab shows the icon of the Device in its color ([Icons and colors](devices-ui.md#icons-and-colors)). The icon dims when the Device is offline. The Tab shows the title of the frame. While a page opens, the Tab keeps the name of the page, and the frame shows only when the page is there, at the place that you asked for. The state dot of a Session comes from the device link, as in the Sidebar row of the Session, so the Tab and the row always agree. The state of the frame counts only for what the link does not know: a page, the whole window, or a new Session. While the Device is offline, the Tab has no state dot.
- **Follow:** when a Fork starts in the frame, or a plan goes on with a cleared context, the remote Tab goes to the new Session, and Back shows the old one. A Fork in a new Tab opens a new remote Tab.
- **What the frame opens:** a link to another Session opens in the same Tab, and with Ctrl in a new Tab, as in a local Session. A page that shows all PCs (Inbox, Agents, Search, Prompts, Stats, Devices) opens as the page of this window. A Session of this PC opens as a local Session. New Session opens the form of this window, with the PC and the Project of the Session.
- **Menus:** the frame has no Session menu of its own. It asks this window for its menu, so a remote Session has the same menu in the Sidebar, in the Tab, and in the chat. A click in the frame closes an open menu of this window.
- When the remote session ends (the socket closes with 4403), the frame sends `harness-remote-ended`. The Tab then shows a plain text and a Retry button, which asks for a new ticket. When the shares change (4409), the frame connects again at once.

### One frame for the next Session

A page load over the link takes about a second. So a loaded frame of a PC takes the next Session of that PC with no new load, in about 100 ms.

- The window keeps a list of frames for each PC and kind (`slots.ts`). A remote Tab first takes the frame that shows its target, then the frame that it has now, then a frame that waits with no Tab. Only when there is none, a new frame loads.
- After the first remote Tab of a PC, one spare frame loads in the back after 1.5 seconds. So the next new Tab is there at once.
- The host sends `harness-host-place` with a number. The frame goes to the Session, and it answers `harness-remote-shown` with the number when the chat is on the screen.
- **No blank:** when the main area goes from one view to another, the old view stays until the frame shows its Session, for 400 ms at most. A frame that is loaded and does not say that it shows its page shows after 1.2 seconds. A Session in a desktop window has its parts in the place of the frame, so there the frame waits up to 6 seconds: on a slow line, nothing blank comes between the parts and the chat.
- When the pointer rests on a row or a Tab of a Session of another PC, the frame gets the chat ahead (`harness-host-ahead`). When no frame of that PC is loaded, a frame loads in the back with that Session. The same frame loads 1 second after a window shows its Tabs, for a remote Tab in it, and for a New Session form that runs on another PC. A touch screen loads nothing ahead.
- The same way goes for the Git page and the Fork tree: a loaded page goes to the next Session or folder. The other pages have one place, and a Terminal keeps its frame.
- A frame moves between its place and a hidden parking place in the page with `moveBefore`, so it never loads again for a move.
- A PC with an older Harness does not say `places: true`. Then each Session loads a new page, as before.

## Frame messages

The frame and its host talk with `postMessage`. Each side checks the source window and the origin of each message, and it checks each message with a schema.

| Message | From | What it does |
|---|---|---|
| `harness-remote-ready {draft?, rail?, status?, typed?, line?, places?}` | Frame | The frame is ready. The host answers with the host keys. `draft: true` says that the frame can take a Draft, and `rail: true` that it takes `harness-host-rail`. `line: true` says that the frame shows a lost connection itself. `places: true` says that it takes `harness-host-place`. The frame of a Session also says `status: true` (it takes `harness-host-status`) and `typed: true` (it takes `harness-host-typed` and `harness-host-rail-part`). |
| `harness-remote-box {session?}` | Frame | The Prompt box of the Session is there with its Draft. The host now gives it the typed text and the keyboard. When it does not come in 5 seconds, the host goes on. |
| `harness-remote-typed {session}` | Frame | The typed text is in the Draft of the Session. The host now gives the keyboard to the frame. With no answer, it does so after 1 second. |
| `harness-remote-letters {text}` | Frame | The letters that you typed in the frame right after a key or a click that took you out of it. They go to the view that opens. |
| `harness-host-place {n, session?, at?, folder?, find?}` | Host | The frame goes to this Session or place. The host sends it after `harness-remote-ready`, when the Tab goes to another place, when the Tab jumps to a message (`at`), also of the Session that the frame holds already, and when the frame comes back to the front. `find: {query, at?}` is a found text of the Search page: the chat shows and marks it. The host sends each found text one time. |
| `harness-remote-shown {n}` | Frame | The place with this number is on the screen. |
| `harness-host-ahead {session}` | Host | The pointer rests on this Session: the frame loads its chat ahead. |
| `harness-remote-pressed` | Frame | You pressed a mouse button in the frame. The host closes its open menus. In a split view, it makes the Tab group of the frame the active one. |
| `harness-remote-menu {session, x, y}` | Frame | The frame asks for the menu of this Session at this point. The host shows its own menu. |
| `harness-remote-follow {session}` | Frame | The frame shows another Session now, such as a Fork that you started in it. The Tab goes along. |
| `harness-remote-closed` | Frame | The shell of a Terminal ended, and its Tab closed on the home PC. The host closes the remote Tab. |
| `harness-remote-ended` | Frame | The remote session ended (close code 4403). The host shows a plain text and Retry in place of the frame. |
| `harness-remote-title {title, state, project?}` | Frame | The title, the Session state, and the Project of the frame, for the Tab. |
| `harness-host-keys {combos, inTerminal, menus?, back?, opens?}` | Host | The keys that the host handles. `menus: true` says that it takes `harness-remote-menu`. `back: true` says that the host takes Back for the frame: the frame then keeps no history entry of its own. `opens: true` says that it takes `harness-remote-path`. |
| `harness-remote-depth {depth}` | Frame | On the phone, how many steps Back has in the frame: its open sheets, menus, and screens. The host counts them for the frame that shows. |
| `harness-host-pop` | Host | Back: the frame closes its top step. |
| `harness-remote-key {code, ctrlKey, altKey, shiftKey, metaKey}` | Frame | A host key that the frame took. The host checks it again and runs it. |
| `harness-remote-paths {id, text}` | Frame | A text with paths that you pasted into the frame. The host changes the paths of its own files only for the frame that has the keyboard in the active Tab, one text at a time ([Network paths](devices.md#network-paths)). |
| `harness-host-moves {id, moves}` | Host | The answer: the place of each path in the text, the path, and its new path. With `id` 0 and no moves, it says to a new frame that the host knows these messages. |
| `harness-remote-path {id, action, path, line, session?}` | Frame | A file or a folder of the home Device that you open or show in Explorer. The host opens it on this PC, only for the frame that shows and has the keyboard ([Network paths](devices.md#network-paths)). `session` names the Session of the file, but never an incognito Session. |
| `harness-host-path {id, error, note?}` | Host | The answer: the error or null, and a note such as "this is a read-only copy". |
| `harness-remote-open {view, session?, at?, page?, folder?, text?, terminal?, newTab?}` | Frame | In the `session` and `page` views, a Session or a page that the frame opens goes to the host. It opens in the same Tab, or in a new Tab with `newTab`. `text` is the text for a new form, such as "Review with Claude", and `terminal: true` asks for a Terminal in `folder`. |
| `harness-host-view {groups, values}` | Host | The own view of the PC. The host sends it after `harness-remote-ready` and after each change ([Own view](#own-view-of-each-device)). |
| `harness-remote-view {values}` | Frame | A change of the own view. The host checks it and writes it to its own Harness. |
| `harness-host-pc {pc}` | Host | The PC of the host: its ID, name, icon, color, and kind, or null when it gives no numbers. The host sends it after `harness-remote-ready` and after each change ([Numbers of this PC](#numbers-of-this-pc)). |
| `harness-remote-numbers {ask}` | Frame | The frame starts or ends a watch of the numbers of the host PC, or asks for their history. |
| `harness-host-numbers {answer}` | Host | A value of such a watch, or the answer to such an ask. |
| `harness-remote-phone {do}` | Frame | On the phone, the frame of a Session draws its own phone bar. `ready` says that it can, and `shown` that its bar shows, so the host hides its own bar. `lead` is a tap on Back or on the list button, and `tabs` a tap on the Tabs button: the host does them. |
| `harness-host-phone {tabs, lead}` | Host | What the phone bar of the frame shows: the number of Tabs of the host, and Back, the list button, or none at its start. |
| `harness-host-rail` | Host | A click on the rail button of the host in a narrow window, such as on the phone. The frame opens or closes its rail over the chat. |
| `harness-host-rail-part {part}` | Host | A click in the status line of the host on a Module that opens a part of the rail, such as Context. The frame shows that part. |
| `harness-host-network {there}` | Host | The network of this PC or phone went away or came back. The frame looks at its connection at once. |
| `harness-host-status` | Host | The host draws the status line, so the frame hides its own. |
| `harness-remote-focus` | Host | The remote Tab became active, or its typed text is there. The frame takes the keyboard from the host and puts it into its Prompt box or its page. |
| `harness-host-draft {draft}` | Host, 0.11.0 and older | The Draft of the form: its text, and the key, the name, the type, and the size of each file ([The Draft of a form](#the-draft-of-a-form)). |
| `harness-host-file {key, data}` | Host, 0.11.0 and older | The bytes of one file, or null when the file cannot go. |
| `harness-remote-draft {at, draft, left}` | Frame | The Draft of the frame after each change, with a number, and the files that could not be copied, with the reason. |
| `harness-remote-file {key, name, mime, data}` | Frame | The bytes of a file that you added in the frame. |
| `harness-host-kept {at}` | Host, 0.11.0 and older | The host saved the Draft with this number. |
| `harness-host-typed {text, rest?, session?}` | Host | The text that you typed on this PC while the form or the Session loaded. The frame puts it at the caret of the Draft of this Session. `rest: true` is the text that you typed until the Prompt box took the keyboard: it goes behind the text before it, also when you already typed in the box. |
| `harness-host-back` | Host, 0.11.0 and older | "Back to this PC": the frame sends its last change, and then `harness-remote-back`. |
| `harness-remote-back` | Frame | Back in the `session` and `page` views (the Back key, mouse button 4, or Esc on the Search page), or the answer to `harness-host-back`. The host goes back in the history of the remote Tab. |
| `harness-remote-forward` | Frame | The same for Forward. |

- The frame learns the origin of the host from `location.ancestorOrigins`, or from the first message of its parent window.
- The host keys are the core Tab, window, Sidebar, status line, zoom, Mute, palette, Devices, and Settings keys. The frame of a Session also gives F2 (rename) and Alt+Enter (the Session menu) to the host. In a Terminal, only the keys that the Terminal routing keeps go to the host. The keys of an Extension stay in the frame.

### Numbers of this PC

The rail of a remote Tab is a part of the frame, and the home PC of the frame does not know the numbers of the PC where you sit. So the host gives them (`ui/src/remote/hostNumbers.ts`), and the [Devices choice](devices-ui.md#devices-choice) is the same in each Tab.

- The host gives them only while this PC shares its Stats with the home PC of the frame. When the share goes off, the watches end at once.
- One table (`hostNumbers` in `protocol/src/remote-frame.ts`) names what a frame can ask for: the live state and the history of the System monitor, the Pulse of all Sessions, and Memory. The host refuses each other ask, also one that names a Session or another PC.
- The numbers of a third PC come through the home PC of the frame. Both of these PCs check their shares for the PC where you sit.
- With an older Harness on one of the two sides, the frame gets no `harness-host-pc`. Then its Modules show only the home PC, and they have no choice.

## The Draft of a form

A New Session form that runs on another PC is a page of this PC, so its Draft never goes into a frame ([New Session on another PC](window.md#new-session-on-another-pc)). A PC with Harness 0.11.0 or older still shows the form of the other PC in a frame. This version keeps the frame side of that form (`ui/src/remote/formDraft.ts` and `useFormFrame.ts`), so no text gets lost with such a PC:

1. The host sends the Draft when the frame says `draft: true`. The text shows at once in the frame. The files follow one by one, and Send is off until they are there.
2. Each change of the frame goes back to the host, with the files that you add in the frame. A file that cannot go stays, and the frame gives its name and the reason.
3. A frame that loads again compares three texts: the Draft of the host, its own Draft, and the last Draft that the host confirmed (`harness-host-kept`). The side that changed since then wins.
4. The Name, the model, the effort, the permission mode, and the choices of the mode buttons ([Modes of the new Session](window.md#modes-of-the-new-session)) come along one time, when the page opens. Admin mode never comes along.

## Window shell

- The top page loads only from the Harness origin, as before.
- A frame loads only from the Harness origin or from an origin in the `frame-src` list of the CSP of the engine server. The engine server puts the origins of the trusted PCs into that list. The window shell reads the list from the response headers of the UI page. It asks the page for nothing.
- A frame of a trusted PC gets only the clipboard permissions. A test window gives a frame no clipboard permission. Each other frame gets no permission.
- The frame has `sandbox` with no top navigation, and `allow="clipboard-read; clipboard-write"`.
