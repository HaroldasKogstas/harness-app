# Devices UI

This file holds the PC side of the Devices UI: the Devices page, the icons and the colors of the Devices, the Sessions of the other Devices in the Sidebar, the Devices section of the Settings page, and the Device mark of Arrow Up. The device link itself, pairing, and the shares rules are in the device contract (`protocol/src/devices.ts`). The UI only sends the device messages of the contract and shows the `devices` and `peer-sessions` messages of the engine server.

## Devices page

The Devices page is the control panel of the network of your Devices. It is a core page in a Tab, as the Settings page is.

- **Open it:** click the Devices button left of the Settings gear in the top row, press Ctrl+Alt+D, or type `/devices` in the Prompt box.
- **Header:** the title, and at its right two icon buttons with hover text: "Device settings" (the Devices section of the Settings page) and Refresh. The page also asks for a fresh state when it opens (`devices-refresh`). One line below the header says what the page is for.
- **Faults:** when Tailscale is not installed, does not run, is logged out, has no HTTPS, or gives an error, one box above the cards names the fault and the step that fixes it.
- **Cards:** one card for this Device and one for each paired Device, in a grid. All cards have one height, so the buttons stand in line. A card holds the icon, the name, one line of facts, the state, one line of help when something needs it, and its buttons.
- **This Device:** the name is a field: it saves on Enter or when it loses the focus, and Esc puts the old name back. A click on the icon opens the icon picker. The switch "Device link" is at the right (`devices-enable`, off by default), and the line below says what it does now: off and what it is for, starting, on with the address, or the fault. The Device ID is in the hover text of the facts.
- **A paired Device:** a click on the name makes it a field, with the same keys as the name of this Device. A click on the icon opens the icon picker. The facts are the kind, the count of the Sessions of a PC, and "seen 5 min ago" while it is offline. The version, the date of the pairing, and the Device ID are in their hover text. The state is Online, Offline, or "Waits for you". A phone is online while its app talks to this PC: its Alert requests, or the ping of its open window each 30 seconds. It goes offline 75 seconds after its last answer.
  - A Device that waits for your yes comes first, with an orange edge and Approve (`device-approve`), the only filled button of the page. When another Device of yours paired it, the card names that Device.
  - An offline Device shows a hint. For a PC: it is off, or a VPN program on it blocks Tailscale. For a phone: its app is closed, or its Tailscale app is not connected.
  - A PC with a clock that is more than two minutes off shows by how much, also while it is online: "The clock of travel-laptop is 2 h ahead of the clock of this PC. Turn on "Set time automatically" in the Windows settings of both."
  - Open (PCs only, while online) opens the whole Harness of that PC (`open-remote` with the view `window`).
  - Files (phones only) opens the storage of the phone ([Files of a phone](#files-of-a-phone)).
  - Sharing opens the share switches of that Device in a dialog ([Shares](#shares)). The button names the count of the switches that differ, such as "Sharing, 2 changed".
  - The ⋯ menu of a PC holds "Copy settings from it…" ([Copy settings](settings-and-keys.md#copy-settings-from-another-pc)) and "Remove…". Another Device shows Remove… itself in place of a menu with one entry. Remove asks in a dialog first (`device-remove`).
- **Add a Device:** three numbered steps: install Tailscale on both Devices, make a code here, and type it on the other PC or scan the picture with the phone. "Code for a PC" and "Code for a phone" make a one-time code (`device-pair-offer`). While the Device link is off, the buttons are off and a line says so. The code takes the place of the steps, with its countdown, the next step in words, and "Cancel the code" (`device-pair-cancel`). A code that expired goes away, and "Make a new code" takes its place. For a phone, it also shows the QR code and the address for the phone as text.
- **Join another PC:** one row for each machine of the tailnet that runs a Harness and is not paired, with its system, an online mark, a code field, and Join (`device-pair-join`, also with Enter). The other machines are in a fold. "Join by address" joins a Harness that the list does not show. While the Device link is off, this PC does not look for other PCs, so the part has only a line that says so.
- **Busy and errors:** a button that waits for an answer (`device-result`) shows a spinner. An error shows under the button. A request with no answer in 20 seconds fails.
- **On the phone:** the cards stand under each other, each with its frame and with buttons of 44 px. The two buttons of the header are in the phone bar, and each dialog and menu is a sheet. A phone with no share `devices` shows only the list of the Devices with their states, and one line that says where you give it more.

## Files of a phone

The Files button on the card of a phone opens a page with the storage of the phone. The page is a core page in a Tab, with the name of the phone and "Files". The rules and the limits are in [Files of a phone](devices.md#files-of-a-phone).

- **Path:** the phone, the storage, and each folder, as buttons. A phone with one storage opens it at once. A phone with more than one storage, such as an SD card, shows the list of its storages with the free space of each one. Back goes to the folder before.
- **Table:** Name, Size, and Modified, each with a sort. The folders come first in each sort. A click on the name of a folder opens it. A click on a row picks it, Ctrl+click adds a row, and Shift+click picks a range. A box at the start of each row does the same with no key. A long folder draws more rows when you scroll.
- **Copy to this PC…** asks for a folder with the folder picker of Windows. Then the engine server copies the picked files and folders into it.
- **Send files…** asks for files with the file picker. You can also drop files and folders on the page. They go into the open folder.
- **New folder** and **Rename** ask for a name in a dialog. A name that exists is refused there.
- **Delete** asks in a dialog that names the count of files and folders. For a folder, it says that all its contents go. The phone has no Recycle Bin for this.
- **Transfers:** a list at the bottom of the page, with one row for each transfer: what goes where, the files and the size that are done, the total, the speed, a bar, and Cancel. A row that ended shows its result and Clear. A row with a fault names each file that was not copied.
- **Free names:** a copy never replaces a file: it gets `name (2).ext`.
- **When it does not work,** the page says why and what to do on the phone, with Try again. It opens the folder by itself as soon as the phone answers or its switch changes.
- **Only here:** a remote window has no Files button and no such page, because the engine server refuses its messages.

## Icons and colors

- **Icons:** 36 line icons in two groups. Devices: tower, desktop, all-in-one, laptop, gaming laptop, mini PC, workstation, server, terminal, phone, closed and open foldable, tablet, handheld, gamepad, and TV. Signs: home, office, bag, rocket, bolt, flame, star, moon, planet, gem, crown, robot, ghost, cat, dog, skull, heart, coffee, leaf, and mountain. The default icon is `desktop`. A phone with no known icon shows `phone`.
- **Colors:** the 8 colors of the contract palette, and Auto. Auto gives each Device a fixed color from its Device ID, so two Devices seldom share a color.
- **Picker:** a click on an icon opens a small picker with the colors on top and the icons below. A pick sends `device-update` at once: with `self` for this Device, or with the ID of a paired Device. The picker closes on Esc or a click outside.
- **The same on all PCs:** a Device has one look: its name, its icon, and its color. You can change it on each PC, and all PCs show the last change, also the Device itself. A PC that was off gets it at its next link. The looks are the group "Device names and icons" of [Same on all PCs](settings-and-keys.md#same-on-all-pcs). With that group off, a change stays on its PC.
- A phone and a remote window show the name and the icon of their PC with no edit, because only the PC itself can change them.
- An offline Device shows its icon dim.

## Sidebar

The Sidebar shows the Sessions of each paired PC that shares its Sessions with you, next to your own Sessions.

- **Merge:** a Project of another Device joins a Project of this Device ([One Project on more than one Device](#one-project-on-more-than-one-device)). A Project that only other Devices have gets its own Project Module, with the icons of its Devices in the header. The hover text of the header names the folder on each Device.
- **Rows:** a row of another Device shows the icon of its Device before the name. Its state dot shows only while the Device is online. While the Device is offline, the row is dim, and its hint says "offline".
- **Open:** a click opens the Session from its Device in the active Tab, as a local one (`open-remote` with the view `session` and `newTab: false`). Ctrl+click, the middle button, and Ctrl+Enter open a new Tab. When a Tab shows the Session, that Tab comes to the front.
- **As a local Session:** the row has the same menu, keys, drags, Marks, and switches as a row of this PC ([A Session of another PC](#a-session-of-another-pc)).
- **Grouping By Device:** one Module for each Device: this Device first, then the other Devices by name. A Device with no Sessions in the list gets no Module. The header shows the icon of the Device, "this Device" for your own Device, and "offline" for a Device that does not answer.
- **Sort by Device:** the Sessions of this Device first, then each other Device by name. Inside one Device, the newest Session comes first.
- **Sessions of:** All Devices (the default) or This Device. This Device hides the rows of the other Devices.
- **Device Flair:** the name of the Device of the row. It is off by default, and the By Device grouping never shows it.

The rules of the Flairs and the other groupings are in [Grouping and sort](window.md#grouping-and-sort).

### A Session of another PC

User feedback, 2026-12-22: a Session of the laptop had a menu with three entries. He wants to work as if all his Devices are one Device.

- **The same menu, built by the same code:** the menu of a Session of another PC has the entries of a local Session, in the same order. Its "Open in" submenu also has "New Session on <Device>" and "The whole Harness of <Device>". The commands go to the home PC over the [channel](device-link.md). A right click on its remote Tab gives the same menu, with the Tab entries, as for a local Tab.
- **What differs:**

| Entry | For a Session of another PC |
|---|---|
| Fork, Fork into a new worktree | The home PC makes the Fork, and the Fork opens in a remote Tab. The question before a worktree of a Unity Project comes as a dialog here. |
| Move to Project… | The dialog shows the Projects of the home PC. It has no Browse button. |
| Git, Fork tree | The page of the home PC opens in a remote Tab, at that Session. |
| Terminal pane | The Session runs in the terminal pane on the home PC, and its remote Tab shows it. |
| Info | The dialog names the Device. The words and the size come from the home PC. |
| Delete | The dialog shows the plan of the home PC, and it names the Recycle Bin of the home PC. |
| Export | The home PC makes the Markdown file or the bundle and sends its content. This PC asks where to save it, and writes the file here. An export of more than 20 MB works only on the home PC. |
| Admin mode | It works when the home PC shares Terminal with this PC. When Windows asks there, a notice says on which screen to approve it ([Admin mode](session-view.md#admin-mode)). |
| Explorer, Claude app | Off, with "Only on <Device> itself". |

- **A Device that is off:** the Copy entries work, because this PC has their text. Each other entry is off, with "<Device> is offline".
- **An older Harness on the other PC** sends no Marks and no switches. The commands still go out, but the check mark shows only in this window. Fork, Move to Project, Terminal pane, Export, Admin mode, and Copy file path are off, with "<Device> runs an older Harness. Update it there.", because that version gives no answer to them.
- **At once:** a new name, a Mark, a read mark, a switch, and a Delete show at once. When the home PC refuses, or gives no answer in 30 seconds, the row goes back and a notice says why. When the connection breaks before the answer, this PC sends the name, the Mark, the read mark, or the switch again, until the home PC has it or the 30 seconds end. A move, a Delete, a Fork, and the Start command have 3 minutes.
- **Notices:** a notice of the home PC shows in the active Tab of the window that gave the command, with the name of the Session. When the active Tab has no place for a notice, such as a remote Tab, it shows as a bar at the top for 12 seconds. A notice about the Session that the active remote Tab shows stands only in the chat of that Tab.
- **Keys:** F2, Alt+Enter, and Alt+Shift+R work on the row and on the remote Tab. Inside the frame of a Session, F2 and Alt+Enter go to this window.
- **The page buttons:** over a Session of another PC, the Session button is the marked one, and it goes back to that Session from a page. The Git button and the Fork tree button open the page of its home PC, at that Session. New Session, "+", and Ctrl+T open the form of this window with that PC and its Project, when a list knows the folder. Each other page button opens the page of this window, because it shows all PCs.
- **Drag:** a drop on a Project opens the Move dialog when the Project has a folder on the home PC. The order of the pins belongs to this PC.
- **"Open the next Session that needs you"**, the taskbar icon, the tray icon, and the tray menu count the Sessions of all PCs that the Sidebar shows.
- **Links:** `harness://session/<ID>` opens a Session of any PC, at the message of `?at=`. An ID that no PC has in its list gives a notice.
- **How it works:** in the UI, a Session of another PC has the key `peer:<Device ID>:<Session ID>`, and a folder there has the key `peer:<Device ID>:<path>`. A message with such a key goes to the home PC with no key (`ui/src/devices/peerCommands.ts`). Its answer gets the key back and takes the way of a local answer. The rule of each menu entry is in `ui/src/devices/peerMenu.ts`. An entry with no rule is off.

### One status line

A verifier who worked on two PCs as on one, 2026-12-22: the frame of the other PC brought its own status line, and the window moved by 100 px with each change of the focus.

- The window has one status line. It stays in its place for each active Tab: a local Session, a Session or a page of another PC, in a single view and in a split view. Only a Tab with the whole Harness of another PC hides it, because that Harness shows its own.
- For a Session of another PC, the Modules with values of a Session show that Session: Session, Git, Context, Tokens, Words, Characters, Cost, Session clock, Model, and the Pulse. The Limits count for the account. RAM, CPU, GPU, Network, Disk, Memory, and the Pulse of all Sessions show the PCs of their [Devices choice](#devices-choice): the PC of the Session by default, with its icon in front of the value.
- The values come from the home PC over the channel, at most once per second (`ui/src/devices/peerLink.ts`). A window that nobody can see asks for nothing. Stats must be shared for them, and Git for the Git Module.
- **No value:** a Module shows its last value while the other PC is off. With no last value, it shows a dash after 0.9 seconds, never an error. When the other PC does not share the data any more, the last value goes away at once.
- **Clicks:** the pen renames the Session. Git opens the Git page of the home PC in the Local Changes view. Context shows the Context part in the rail of the Session. The menu of the folder has Copy path, Attach as context, and "Show in Explorer". The last one opens the folder on this PC through a shared folder of the other PC ([Network paths](devices.md#network-paths)). When no shared folder holds it, the entry is off with "<Device> does not share this folder with this PC".
- **An older Harness on the other PC:** its frame shows its own status line, and the window hides its line while that Session is active.
- **Another clock:** when the Devices page says that the clock of the other PC is off, the time of a value (`at`) comes in the time of this PC. So the Session clock of a running Turn counts from its real time.

### Continue on the New Session page

User feedback, 2026-12-22: no place shows that there are two PCs.

- The Continue list ([Continue mode](window.md#continue-mode)) shows the Sessions of the picked Project on the PC of "Runs on" ([New Session on another PC](window.md#new-session-on-another-pc)), newest activity first. A click on another PC shows the Sessions there.
- A pick of a Session of another PC opens it in a remote Tab, in place of the form. The text that you typed goes to the end of the Draft of that Session on its home PC (`draft-add`). The files stay in the form, and Back shows them. When the text cannot go, it also stays in the form, and a notice says why.

### A Terminal of another PC

- "New Terminal Tab" in the menu of a Project of another PC opens a remote Tab with the New Session page of that PC, in Terminal mode, at that folder. On the New Session page of this PC, pick the PC in "Runs on" and "Terminal" in "Start": Run opens the Terminal of that PC in the same Tab.
- It needs the shares Control and Terminal of the other PC. When one of them is off, the entry is off with that reason.
- **Close:** the Terminal ends when its Tab closes, as a local one. When a program runs in it, the Harness asks first. When the other PC does not answer, the Tab closes, and a notice says that the Terminal can still run there. When the shell ends by itself, the Tab closes.

### One Project on more than one Device

User feedback, 2026-12-22: the same git repo in different folders of the two PCs showed as two Projects.

- **The rule:** a Project of another Device joins a Project of this Device in this order:
  1. You said so in the menu, or you said that it stays alone.
  2. It has the same folder path. Upper case, lower case, and the kind of slash do not count.
  3. It is the same git repo. When more than one Project of this Device has the repo, a clone on this PC wins over a folder on a drive of another PC, then the one with the same folder name, then the newest. The pick stays while the window is open, so a Module does not jump.
  4. A Project here is that same folder on a drive of the other Device: `Q:\code\demo` here is `D:\code\demo` there ([Network paths](devices.md#network-paths)).
- A split or a merge by hand moves only that Project. Another clone of the same PC neither moves in nor moves out.
- Two Projects of one Device never join by themselves: two clones on one PC stay two Projects. Two other Devices with the same folder or the same repo, and no Project here, share one Module.
- **The repo of a Project** is the key `host/owner/repo` in lower case, with no `.git`, no user name, no token, and no port. The https form and the ssh form of a remote give the same key. It comes from the remote `origin`, else from the only remote. A Project in a folder inside a repo gets that folder in its key. A remote on a disk gives no key. The engine server reads the config file of the repo itself, with no git process. It keeps the answer until the file changes, and it looks again every 5 minutes. A slow drive holds back only its own Projects, and the Session list never waits. The side store keeps the key with each Session, so the next start knows it at once. New keys go to the UI in one message for all Sessions (`project-repos`).
- **One function decides** (`joinProjects` in `protocol/src/project-join.ts`): for the Sidebar, the Folder list of the New Session page, the Project filter and the Project name of the Search page, and the Project name of an Alert from another PC.
- **An old version** on the other Device sends no repo. Then only the folder path joins.
- **The menu of a joined Project** also has "New Session on <Device>" for each other Device that has it, and "Split by Device". The "+" starts a Session here.
- **The menu of a Project that only other Devices have** has the entries of a local Project. "New Session on <Device>" takes the place of "New Session here". The Start command, "Open in Git", and "Project settings…" work on the home PC, and "Copy path" gives the path there. "New Terminal Tab" opens a [Terminal of that PC](#a-terminal-of-another-pc). "Show in Explorer" opens the folder on this PC through a shared folder of the other PC ([Network paths](devices.md#network-paths)). When no shared folder holds it, the entry is off with "<Device> does not share this folder with this PC". Its pin, its mark, its group, and its order belong to the Sidebar of this PC, and you can drag it as a local Project. It also has "Merge with…" (a dialog with the Projects of this PC), and "Merge with <name>" when the rule would join them but you split them.
- **Your choice** wins over the rule and stays after a restart. It belongs to this PC: the other Device does not change. The side store keeps it in `project_joins` (migration 86): the Device, the folder there, and the folder here (null: it stays alone). When you remove a Device, its rows go.

## Settings Devices

The Devices section of the Settings page has these parts, in the [row form of the page](settings-and-keys.md#settings-page):

1. The Device link switch with its state, the name, and the icon of this Device. With no name, the Device uses the name of the PC.
2. With my other Devices: "Arrow Up shows the Prompts of my other Devices" (`devices.promptsFromDevices`), "Alerts from the other Devices" (`devices.alertsFromDevices`), and "Agents on this PC can use my other PCs". All are on by default.
3. What my other Devices can do on this PC: one switch for each share class, for each Device with no own switches.
4. For one Device only: each paired Device, with the shares that differ, and Change…, which opens its [share switches](#shares). Reset takes its own switches away.
5. [Same on all PCs](#same-on-all-pcs): one switch for each group.
6. [Own view of each Device](#own-view-of-each-device): one switch for each group.
7. [Copy settings from another PC](settings-and-keys.md#copy-settings-from-another-pc): one button for each paired PC.

"Open the Devices page" goes to the Devices page.

### Same on all PCs

The intro line says "A change here also changes your other PCs." Each group of the [settings that travel](settings-and-keys.md#same-on-all-pcs) has a row in the style of the share rows, with a switch and one line. Alerts and sounds, and Extension switches start off. The others start on. A switch that differs from its start shows the changed mark. A remote window shows the switches, and it cannot change them.

### Own view of each Device

When this PC shows another Device, the panels, the look, the zoom, the lists, the chat view, and the Git page view follow this PC ([Own view](remote-window.md#own-view-of-each-device)). Each group has a row in the style of the share rows, with a switch and one line. All switches are on by default. A switch that is off follows the other Device, and its row shows the changed mark. The key is `devices.ownView` (`{}`): it holds only the groups that are off. The last line names what is always shared.

On the phone, the section works on the switches of the phone, and it follows the PC when a switch is off. A remote Tab on a PC does not show the section: the switches of the PC that shows it apply.

### Shares

The switches of one Device are in the dialog "Sharing with <Device>", from its card or from the Settings. A row has the name of the share class and one line that says what it gives the other Device. The line always shows in full, because you decide your security with it. The line of Control says that an agent that gets a Prompt can run commands on this PC, so Terminal off does not stop all commands while Control is on. A switch acts at once. A switch that differs from the default shows a changed mark and a Reset. "Use the defaults" removes the own shares of the Device. A Device keeps only the shares that differ from the defaults (`custom`).

## Pages of all PCs

The Agents page, the Inbox, the Stats page, and the Prompts page show all your PCs as if they were one. The Fork tree and the Storage page show one PC at a time, and you pick the PC.

| Page | What it shows with another PC paired |
|---|---|
| Agents, and the Flow and Radar rail parts | The live Sessions of all PCs in one picture. A Session that runs on two PCs shows one time. In the rail of a remote window, the parts show the live Sessions of its home PC, and the switch of the Flow part says so: "All live on desk-pc". |
| Inbox, and its preview | The events of all PCs in one list, by time or by the sort that you pick. "Mark as read" acts on the home PC of the row, and "Mark all as read" and its Undo act on each PC. A Limit counts for the account, so the same Limit row of two PCs shows one time, it is read when one PC read it, and a mark goes to both. |
| Prompts | The sent Prompts and the Drafts of all PCs in one list, in each sort. Use again makes the Draft on this PC, in the Project of this PC when the row has one here. |
| Stats | The numbers of all PCs together (the default), or of the PCs that you pick in the [Devices choice](#devices-choice). [Stats of all PCs](search-and-stats.md#stats-of-all-pcs) has the rules of the sums. |
| Fork tree, Storage | A PC filter: This PC (the default) or one other PC. A Delete on the Storage page names the PC whose Recycle Bin gets the files. |
| Git, the open page | A group for each other PC with its Repos. A click opens the Git page of that PC in this Tab, and Ctrl+click in a new Tab. |

- **Icon:** each row, box, and dot of another PC shows the icon of that Device, as the Sidebar does. A row of this PC shows none.
- **Open:** a click on a Session of another PC opens it in a remote Tab ([Remote window](remote-window.md)). A right-click opens the menu of the Session.
- **Projects:** a joined Project ([One Project on more than one Device](#one-project-on-more-than-one-device)) is one Project on these pages: one entry in the Project filter, one group, and one row in the sums.
- **Inbox count:** the number on the Inbox button also counts the Sessions of the other online PCs that are Unread or that wait for a permission, a question, or a plan. A wait that you looked at on any PC does not count, as for a local Session (`waitRead`). An Unread Session whose last turn ended more than 30 days ago does not count, because the Inbox no longer holds its events ([Keep](inbox.md#keep)). It comes from the states that the device link streams, so it needs no channel.
- **In one step:** the Inbox, the Prompts page, and the Search page show the rows of all PCs in one step, so the rows of another PC do not push the list down after it shows. They wait at most 0.4 s for the PCs that are online (`peerWaitMs`). A PC that needs more time gets no wait for the next list, and its rows come in when it answers. The other pages show the rows of this PC at once. The Prompts page keeps the row that you read in its place.
- **Channel:** the pages read through the channel ([Device link](device-link.md)). A page or a rail part watches another PC only while you can see it: not while the window is minimized or in the tray, and not while the part is folded or scrolled out of the rail. When you see it again, it asks for the newest picture at once.
- **Load:** the other PC sends each watch at most one update per second, only the changed part of the value, and nothing while nothing changes. Measured on 2026-12-22 with a Turn of 5 Subagents: 2.2 kB per second for the Flow part (before: 67 kB), and 0 for an Inbox page with no new event (before: 163 kB).
- **A PC that gives no rows:** one quiet line at the top of the page says why: "travel-laptop is offline, so its events are missing.", the share that it does not give, or "travel-laptop runs an older Harness. Update it there." The page checks each value with the schema of this PC, and a value that does not fit counts as an older Harness. The Flow and Radar rail parts show no such line. The Stats page also keeps the last known numbers of a PC that is off ([Stats of all PCs](search-and-stats.md#stats-of-all-pcs)).
- **A short break:** a page keeps what it shows, the last values or the reason, for the first two retries, 2 s and 6 s later. So a restart of the engine server of the other PC does not show, and a PC that goes off shows as offline before that. Then the page shows the new reason, and it asks again after 8 s, 16 s, and so on, at most each 60 s. When the PC comes back, the old reason goes away at once. When a PC says that it does not share the data, its values go away at once.
- **On the phone:** the pages and the Inbox count of the phone show all PCs that share their Sessions with the phone, as a window of a PC does (`seenPcs` in `ui/src/devices/state.ts`). The home PC of the phone asks the other PCs for the phone, and both PCs check their shares for the phone. While the Session list covers a page on a small screen, the page watches no other PC.
- **One hop:** a page of another PC in a remote Tab shows only its home PC. So does a page that the phone opens on another PC. The system Modules and the Pulse there also show the other PCs ([Devices choice](#devices-choice)). With no other PC paired, nothing on the pages changes.
- **The name of the home PC:** a window of another Device says the name of its home PC in place of "This PC", such as in the PC filter. When it knows no other PC, its rail Modules CPU, RAM, GPU, Network, and Disk show the icon of the home PC after their title, with its name on hover. A local window shows no such icon.

### Devices choice

Each place with statistics of the PCs lets you pick the PCs that it shows: one, some, or all of them. The user asked for it on 2026-12-25. On 2026-12-26 he asked for the same in the status line and in a remote Tab: the rail there showed the PC of the Session, the status line showed this PC, and nothing could change that. He wanted one choice for each Module and these defaults: all PCs in the rail, and the PC of the Session in the status line.

The Stats page and the [Stats summary](search-and-stats.md#stats-summary) share one choice. In the status line and in the rail, each system Module ([System monitor](window.md#system-monitor)), the Pulse of all Sessions ([Pulse line](window.md#pulse-line)), and the Memory Module have their own. With no other PC paired, there is no choice and nothing changes. A phone has no statistics of its own, so it is not in the list.

| Choice | What shows | Default of |
|---|---|---|
| All Devices | Each PC. A PC that you pair later is in by itself. | The Stats page and the rail |
| PC of the Session | The home PC of the active Tab: of its Session or its page, or the PC that a New Session form runs on. It changes with the Tab. Only the status line and the rail have it. | The status line |
| The PCs that you pick | Only these PCs | - |

- **The menu:** "All Devices" at the top. In the status line and the rail, "PC of the Session" comes next, with the name of that PC now. Then comes one check row for each PC: this PC first, then the others by name. A row has the icon and the name, and "this PC" or "offline". A click turns the PC on or off, and the menu stays open. While "PC of the Session" is on, a click on a PC picks only that PC. "Only" at the right of a row picks just this PC, and the keyboard focus goes to that row. It shows on hover and on the keyboard focus, and always on a phone. The last PC that is on stays on. When you pick each PC by hand, the choice is All Devices again. The keys are those of each menu: the arrow keys, Home, End, Enter, Space, and Tab for "Only". Esc closes it, and the focus goes back to its button.
- **The button:** the Stats page has it next to the title, and the Stats summary has it in its head. It says "All Devices", the icon and the name of the one PC, or the icons and "2 Devices", with the names on hover.
- **In the status line and the rail:** "Devices" is the first entry of the Module menu, with the same rows as a submenu. Its last row is "Use for the whole status line" or "Use for the whole rail": each Module there then gets this choice. The head of a rail Module shows the icons of the picked PCs when not all are on.
- **In Settings > Status line and rail**, "PCs in the status line" and "PCs in the rail" set all Modules of the place at once. A row says "Set in each Module" while the Modules differ. Both rows show only with another PC paired.
- **The values of the status line:** the icon of a PC stands in front of its value. So you see whose number it is. It is not there while the Module shows only this PC and the Session in view is also of this PC. With more than one PC, the Module has one value for each PC, all in the longest form that fits, and the label hides when it has no room. The graph has one line for each PC in its color, and RAM is in percent. The hover has one line for each PC. A PC that gives no number is left out, and the hover says why. When no picked PC gives a number, the Module shows the icon and a dash. When the PC of the Session changes with the Tab, the Module changes in one step with the values of the new Session ([Motion](window.md#motion)). It shows the last number of that PC until the next one comes.
- **In a remote Tab:** the frame of the other PC draws the rail. The list there is the same as in a local Tab: this PC first, then the others. This window gives the frame the numbers of this PC ([Numbers of this PC](remote-window.md#numbers-of-this-pc)). A choice that you make there is a choice of this PC, so it holds in each Tab. A Tab with the whole Harness of another PC follows the same rules, and "this PC" is the PC where you sit there too.
- **On a phone:** the menu is a sheet with rows of 44 px and more. In the menu of a Module, it is a second page of the sheet, and Back goes back to the first one.
- **Colors:** a PC has the color of its Device card in each chart, legend, and icon of these places. When two PCs have the same color, the second one gets the next free Device color there.
- **Store:** `stats.pcs`, `pulse-line.pcs` (rail), `pulse-line.allPcs` (status line), `status-line.memoryPcs`, and `pcs` of each part in `system-monitor.rail` and `system-monitor.bottom`. The value is the list of the picked Device IDs, `["session"]`, or `["all"]`. The default of the place is an empty setting. An ID that is not paired now does not count. When no ID is left, the default holds. The choice belongs to the [own view](remote-window.md#own-view-of-each-device) of the Device that shows it, and it does not travel to another PC with the settings.
- **Only in view:** a place asks another PC only while you can see it. So a PC reads its CPU and its GPU only while one of its own windows or a Module on another Device shows them.

## In a remote window

A remote window (`snapshot.remote` is set) shows the Harness of another PC. The engine server of that PC refuses `device-approve` unless the viewer has every share, and it refuses a change of the `devices` setting. So a remote window disables or hides the Device link switch, Approve, the pairing parts, the share switches, and "Arrow Up shows the Prompts of my other Devices". Each of these places says in one line where you do it, such as "Approve it on <Device> itself." The local window keeps all of them. In Settings > Devices, a remote window shows the own view of the Device first, because it is the one part that you can change there. The card of the PC that the window shows says "open in this window", and the card of the Device in your hands says "This phone" or "This PC".

## Arrow Up

When Arrow Up in the Prompt box recalls a Prompt that you sent on another Device, the line under the Prompt box shows the icon of that Device and "from <name>". A Prompt of this Device shows no mark.

## Safety of the UI

- The UI shows the text of another Device only as plain React text, never as HTML.
- An icon name that is not in the icon list shows the default icon. A color that is not a hex color shows the Auto color.
- The QR code holds only the address for the phone that the engine server puts in the open offer.
- The UI never stores a key, a token, or a pairing code. The pairing code is only in the page while the offer is open.
