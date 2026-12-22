# Remote window

A remote window shows the UI of one Device on another Device (items 2 and 7). On a PC, it is a frame in a remote Tab. On the phone, it fills the screen. This file specifies the remote window, the remote Tab, the messages between the frame and its host, and the frame rules of the window shell. The Devices, the trust, the ticket, and the device listener are in [Devices](devices.md).

## Views

A remote window shows one of three views. The address of the UI gives the view:

`/?remote=1&window=<id>&view=<window|session|page>&session=<id>&page=<name>`

| View | What it shows | Window ID |
|---|---|---|
| `window` | The full UI of the Device: Tab strip, Sidebar, status line. This is "Open device". | `remote:<deviceId>:main` |
| `session` | Only the Session view of one Session. No Tab strip, no Sidebar, no status line. | `remote:<deviceId>:s-<sessionId>` |
| `page` | Only one page, such as the Git page. No Tab strip, no Sidebar, no status line. | `remote:<deviceId>:p-<page>`, and `p-new-session-<form>` for a form |

- A page name is the short name, such as `git` or `settings`. The UI makes the page ID from it.
- A parameter that is not valid gives the `window` view.
- The New Session page also takes `folder`, `place` (a worktree of that folder), `fresh=1` (a new worktree and branch), and `form` (the ID of a form that carries a Draft). A PC with an old version ignores the ones that it does not know.
- The UI checks each parameter with the schemas of the device contract.

## The UI as a remote window

- The socket follows the page: `wss://` on an `https:` page, else `ws://`, on the host of the page. A remote window opens the socket on the path `/ws/<name>`, with the last part of its window ID as the name. The server makes the window ID `remote:<Device of the session>:<name>` from the remote session and the path, and it ignores `?window=`.
- All addresses are relative to the page.
- The files below `/assets/` have a new name in each build. So a remote window gets them packed with brotli and keeps them for a year (`private, immutable`): the first load moves a quarter of the bytes, and a later load moves almost nothing. The page itself and each other answer stay `no-store`. The socket of a remote window packs each message above 2 kB.
- When the home Device runs a new build, the remote window loads its page again after it connects, so the page and the engine server are of one build. It saves the Drafts first.
- A remote window has no preload bridge. A copy goes through `navigator.clipboard`. A file pick goes through `<input type="file">`. The actions that need the bridge do not show.
- A program opens only on the home Device. So a click that opens a file there opens the menu of the file here, with "Attach as context", Copy, and one line "Opens only on desk-pc". Copy copies the path. Copy image and Save image work through the browser. A file card of a tool shows Save in place of Open and "Show in Explorer".
- A remote window is never the main window. It plays no Alert sound.
- The UI hides each action that the access table refuses for the shares of the remote window (`snapshot.remote`). When the server refuses a message, the UI shows the short text of `remote-refused`, such as "desk-pc does not share Git with this Device.", one time for each text. A refused call or watch of an Extension shows the text as one plain line in the place of its page or part, with no notice and no error.

## Own view of each Device

The view belongs to the Device that you sit at. A change of a panel, a look, or a sort on one Device never changes the view of another Device. Everything about the work stays shared: Sessions, Projects, Drafts, Prompts, marks, and the settings that change how the work runs.

The own view has six groups. `protocol/src/own-view.ts` holds the table of the items, the check, the overlay, and the split of a change.

| Group | What it holds |
|---|---|
| `panels` | The settings of the status line and the rail, the look of their Modules, the widths and the folds of the rail and the Sidebar, the height of the bottom panel, the side pane and the open bottom panel of each Session, and the folds of the Projects and the Project groups |
| `look` | The Tab design, the colors, the scroll bars (the choice of a rail column is in `panels`, with the rail), the videos, the animations, the model colors, and the screen facts |
| `zoom` | The zoom and the panel zooms |
| `sidebar` | The grouping, the sorts, and the filters of the Sidebar and the lists, and the last filters of the Search, Stats, Storage, Inbox, and Fork tree pages |
| `chat` | The Transcript view of each Session, the prose width, the picture previews, the picture zoom speed, the wrap and the line numbers, and the spell check |
| `git` | The panel sizes, the list modes, the sorts, and the diff view of the Git page, and the last view, commit, details tab, and sidebar folds of each Repo |

- **On a PC:** a remote Tab uses the own view of the PC that shows it. A change in the remote Tab changes the settings, the rail, or the bottom panel of that PC. So its own windows and all its remote Tabs look the same.
- **On the phone:** the phone keeps its own view (`localStorage`, key `harness-own-view`). At its first start it copies the values of the PC. The view belongs to the address of the PC: a phone with two PCs has one own view for each PC.
- **For each Session, Project, and Repo:** each remote window keeps the side pane, the open bottom panel, the folds, the Transcript view, and the last filters in `localStorage` (key `harness-own-places`). They start as a copy of the values of the home Device. The Transcript view of a Session is copied when you open the Session there for the first time. A Session that you did not switch follows the default Transcript view. The storage keeps 300 entries, and the oldest entries of Sessions go first, so the fold of a Project stays.
- **The switches:** `devices.ownView` holds the groups that are off. A missing group is own. A group that is off uses the view of the home Device, and a change goes there ([Settings Devices](devices-ui.md#settings-devices)). The phone keeps its own switches.
- **Stay shared:** the default Transcript view, because the engine server makes the chats with it. The commit order, the log options, and the hidden and solo refs of a Repo, because the engine server makes one log for each Repo. The reading place of a chat, so that you continue on another Device where you stopped. A Terminal has one size for all windows.
- **The hidden flags** of the panels belong to each window, as before.
- **Jumps:** a click on a search hit in a remote window moves only the chat of that window. A jump on the home Device does not move a remote window.
- **How it works:** the remote window puts the own view over each server message, and it takes each view change out of its own messages. A change of the extension settings can hold both kinds: the own keys leave the message, and the home Device gets the rest. `terminal-new` and `dialog-run` of a remote window do not open the bottom panel of the home Device.
- **Drags:** a change shows at once in the frame. An older answer of the PC does not undo it. A change that the PC refuses goes back after 3 seconds.
- **Safety:** the PC checks each change of a frame. It takes only the keys of the table whose group is on, and only values that fit their schema. A frame cannot change another setting. The frame drops each key that it does not know, so two versions can work together. When an older PC sends no own view, the frame uses the view of the home Device.

## Tabs of a remote window

- Each remote window has its own Tabs in the Tab store. A local window never lists a `remote:` window, never moves a Tab into it, and never gets its closed Tabs. A preset never holds a `remote:` window.
- A message of a remote window that names a Tab of another window does nothing.
- The engine server stamps the time of each new client of a `remote:` window. It removes a remote window with no client for 30 days, at start and at the next new client. The window of a form that started its Session goes after an hour.

## Remote Tab

A remote Tab is a Tab that shows a remote window of another Device in a frame. Its state is `{device, view, sessionId?, page?, folder?, place?, fresh?, form?, title?}`. It survives a restart.

- `open-remote {device, view, session?, page?}` opens a remote Tab. When a remote Tab for the same Device and the same view target is open in the window, the Harness activates it.
- With `here` (the ID of a New Session Tab of the same window), `open-remote` turns that Tab into the remote Tab, and Back shows the New Session page again. A locked Tab stays: a new Tab opens and takes its Draft.
- The remote Tab asks the engine server for a ticket (`device-ticket`). It shows a wait while it asks.
- When the ticket fails, or when the Device does not answer, the Tab shows the error and a Retry button.
- The frames of the last 5 remote Tabs of a window stay loaded when you switch to another Tab. So the way back is at once: the scroll place, the open menus, and a running reply stay. An older frame loads again when you go back to it.
- The frame has no panel zoom of its own, because the UI in it applies the panel zooms. So the text in a remote Tab has the same size as in a local Tab.
- The Tab connects again by itself when the Device comes back online. While the Device still starts, it can answer with an empty page: then the Tab keeps the wait and tries again each second.
- After 20 seconds with no answer from the frame, the Tab shows "does not answer" with a Retry button.
- The Tab shows the icon of the Device in its color ([Icons and colors](devices-ui.md#icons-and-colors)). The icon dims when the Device is offline. The Tab shows the title of the frame. The state dot of a Session comes from the device link, as in the Sidebar row of the Session, so the Tab and the row always agree. The state of the frame counts only for what the link does not know: a page, the whole window, or a new Session. While the Device is offline, the Tab has no state dot.
- When the remote session ends (the socket closes with 4403), the frame sends `harness-remote-ended`. The Tab then shows a plain text and a Retry button, which asks for a new ticket. When the shares change (4409), the frame connects again at once.

## Frame messages

The frame and its host talk with `postMessage`. Each side checks the source window and the origin of each message, and it checks each message with a schema.

| Message | From | What it does |
|---|---|---|
| `harness-remote-ready {draft?}` | Frame | The frame is ready. The host answers with the host keys. `draft: true` says that the frame can take a Draft. |
| `harness-remote-ended` | Frame | The remote session ended (close code 4403). The host shows a plain text and Retry in place of the frame. |
| `harness-remote-title {title, state}` | Frame | The title and the Session state of the frame, for the Tab. |
| `harness-host-keys {combos, inTerminal}` | Host | The keys that the host handles. |
| `harness-remote-key {code, ctrlKey, altKey, shiftKey, metaKey}` | Frame | A host key that the frame took. The host checks it again and runs it. |
| `harness-remote-open {view, session?, page?}` | Frame | In the `session` and `page` views, a Session or a page that the frame opens goes to the host as a new remote Tab. |
| `harness-host-view {groups, values}` | Host | The own view of the PC. The host sends it after `harness-remote-ready` and after each change ([Own view](#own-view-of-each-device)). |
| `harness-remote-view {values}` | Frame | A change of the own view. The host checks it and writes it to its own Harness. |
| `harness-remote-focus` | Host | The remote Tab became active. The frame puts the focus into its Prompt box or its page. |
| `harness-host-draft {draft}` | Host | The Draft of the form: its text, and the key, the name, the type, and the size of each file. |
| `harness-host-file {key, data}` | Host | The bytes of one file, or null when the file cannot go. |
| `harness-remote-draft {at, draft, left}` | Frame | The Draft of the frame after each change, with a number, and the files that could not be copied, with the reason. |
| `harness-remote-file {key, name, mime, data}` | Frame | The bytes of a file that you added in the frame. |
| `harness-host-kept {at}` | Host | The host saved the Draft with this number. |
| `harness-host-typed {text}` | Host | The text that you typed on this PC while the page loaded. The frame puts it at the caret. |
| `harness-host-back` | Host | "Back to this PC": the frame sends its last change, and then `harness-remote-back`. |
| `harness-remote-back` | Frame | Back in the `session` and `page` views (the Back key, mouse button 4, or Esc on the Search page), or the answer to `harness-host-back`. The host goes back in the history of the remote Tab. |

- The frame learns the origin of the host from `location.ancestorOrigins`, or from the first message of its parent window.
- The host keys are the core Tab, window, Sidebar, status line, zoom, Mute, palette, and Settings keys. In a Terminal, only the keys that the Terminal routing keeps go to the host. The keys of an Extension stay in the frame.

## The Draft of a form

A form is a remote New Session page that took the place of a New Session page of this PC ([New Session on another PC](window.md#new-session-on-another-pc)). Your text and your files are never only in one place that can go away:

1. The Draft stays in the Tab on this PC, and each change of the frame goes into it. The host sends the Draft only to the exact origin of the frame.
2. The text shows at once in the frame. The files follow one by one, and Send is off until they are there. A report of the frame counts a file that is still on its way.
3. A file larger than 20 MB, a file after the first 100 MB, a folder, and a file that the other PC cannot save stay on this PC. A line above the page names each one with the reason. They are still in the form when you go back, also after Send.
4. A file that you add in the frame comes back to this PC too. When it cannot, a notice names it.
5. After Send, the Draft of this PC stays until the Tab follows to the new Session. When the other PC goes away in that moment, Back shows the text.
6. A frame that loads again compares three texts: the Draft of this PC, its own Draft, and the last Draft that this PC confirmed. The side that changed since then wins.
7. While the page loads, this PC takes what you type, also Backspace and a paste, and hands it to the frame with its first report. Enter does not send in that time. Back puts the text into the form of this PC.
8. A PC with an old version does not say `draft: true`. With an empty Draft, nothing changes. Else this Tab goes back to the form of this PC with its Draft, the page of the other PC opens in a new Tab, and one line in each Tab says why.

## Window shell

- The top page loads only from the Harness origin, as before.
- A frame loads only from the Harness origin or from an origin in the `frame-src` list of the CSP of the engine server. The engine server puts the origins of the trusted PCs into that list. The window shell reads the list from the response headers of the UI page. It asks the page for nothing.
- A frame of a trusted PC gets only the clipboard permissions. A test window gives a frame no clipboard permission. Each other frame gets no permission.
- The frame has `sandbox` with no top navigation, and `allow="clipboard-read; clipboard-write"`.
