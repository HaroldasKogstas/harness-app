# Devices UI

This file holds the PC side of the Devices UI: the Devices page, the icons and the colors of the Devices, the Sessions of the other Devices in the Sidebar, the Devices section of the Settings page, and the Device mark of Arrow Up. The device link itself, pairing, and the shares rules are in the device contract (`protocol/src/devices.ts`). The UI only sends the device messages of the contract and shows the `devices` and `peer-sessions` messages of the engine server.

## Devices page

The Devices page is the control panel of the network of your Devices. It is a core page in a Tab, as the Settings page is.

- **Open it:** click the Devices button left of the Settings gear in the top row, press Ctrl+Alt+D, or type `/devices` in the Prompt box.
- **Refresh:** the page asks for a fresh state when it opens (`devices-refresh`). The Refresh button in the header asks again. The Shares button opens the Devices section of the Settings page.
- **This Device:** a card with the icon, the name, the kind, the start of the Device ID, and the Device link switch (`devices-enable`). The link is off by default. A click on the icon opens the icon picker. The name field saves on Enter or when it loses the focus, and Esc puts the old name back.
- **Faults:** when Tailscale is not installed, does not run, is logged out, has no HTTPS, or gives an error, the page shows one line for each fault with the step that fixes it.
- **Paired Devices:** one card for each Device, with its icon, its name, an online mark or the time it was last seen, its version, the count of its Sessions, and the date of the pairing. A phone is online while its app talks to this PC: its Alert requests, or the ping of its open window each 30 seconds. It goes offline 75 seconds after its last answer.
  - A Device that waits for your yes shows Approve (`device-approve`). When another Device of yours paired it, the card names that Device.
  - An offline Device shows a hint. For a PC: the PC can be off, or a VPN program can block Tailscale. For a phone: the phone can be off, or its Tailscale app is not connected.
  - Open (PCs only, while online) opens the whole Harness of that PC (`open-remote` with the view `window`).
  - Files (phones only) opens the storage of the phone ([Files of a phone](#files-of-a-phone)).
  - Shares opens the share switches of that Device ([Shares](#shares)).
  - Remove asks in a dialog first (`device-remove`).
- **Pair:** "Code for a PC" and "Code for a phone" make a one-time code (`device-pair-offer`). The buttons are off while the Device link is off. The page shows the code, a countdown, and Cancel (`device-pair-cancel`). A code that expired goes away, and "Make a new code" takes its place. For a phone, it also shows the address for the phone as text and as a QR code.
- **Tailnet:** a list of the other machines of the tailnet, with their system and an online mark. A machine with a Harness shows a code field and Join (`device-pair-join`). A paired machine shows "Paired". "Join by address" joins a Harness that the list does not show.
- **Busy and errors:** a button that waits for an answer (`device-result`) shows a spinner. An error shows under the button. A request with no answer in 20 seconds fails.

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

- **The same menu, built by the same code:** the menu of a Session of another PC has the entries of a local Session, in the same order. Below them are "New Session on <Device>" and "Open the whole Harness of <Device>". The commands go to the home PC over the [channel](device-link.md). A right click on its remote Tab gives the same menu, with the Tab entries, as for a local Tab.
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
| Explorer, Claude app, Admin mode | Off, with "Only on <Device> itself". |

- **A Device that is off:** the Copy entries work, because this PC has their text. Each other entry is off, with "<Device> is offline".
- **An older Harness on the other PC** sends no Marks and no switches. The commands still go out, but the check mark shows only in this window. Fork, Move to Project, Terminal pane, Export, and Copy file path are off, with "<Device> runs an older Harness. Update it there.", because that version gives no answer to them.
- **At once:** a new name, a Mark, a switch, and a Delete show at once. When the home PC refuses, or gives no answer in 30 seconds, the row goes back and a notice says why. A move, a Delete, a Fork, and the Start command have 3 minutes.
- **Notices:** a notice of the home PC shows in the active Tab of the window that gave the command, with the name of the Session. When the active Tab has no place for a notice, such as a remote Tab, it shows as a bar at the top for 12 seconds.
- **Keys:** F2, Alt+Enter, and Alt+Shift+R work on the row and on the remote Tab. Inside the frame of a Session, F2 and Alt+Enter go to this window.
- **Drag:** a drop on a Project opens the Move dialog when the Project has a folder on the home PC. The order of the pins belongs to this PC.
- **"Open the next Session that needs you"**, the taskbar icon, the tray icon, and the tray menu count the Sessions of all PCs that the Sidebar shows.
- **Links:** `harness://session/<ID>` opens a Session of any PC, at the message of `?at=`. An ID that no PC has in its list gives a notice.
- **How it works:** in the UI, a Session of another PC has the key `peer:<Device ID>:<Session ID>`, and a folder there has the key `peer:<Device ID>:<path>`. A message with such a key goes to the home PC with no key (`ui/src/devices/peerCommands.ts`). Its answer gets the key back and takes the way of a local answer. The rule of each menu entry is in `ui/src/devices/peerMenu.ts`. An entry with no rule is off.

### One status line

A verifier who worked on two PCs as on one, 2026-12-22: the frame of the other PC brought its own status line, and the window moved by 100 px with each change of the focus.

- The window has one status line. It stays in its place for each active Tab: a local Session, a Session or a page of another PC, in a single view and in a split view. Only a Tab with the whole Harness of another PC hides it, because that Harness shows its own.
- For a Session of another PC, the Modules with values of a Session show that Session: Session, Git, Context, Tokens, Words, Characters, Cost, Session clock, Model, and the Pulse. The Modules with no Session show this PC, as for a local Session: RAM, CPU, GPU, network, disk, the Limits, and the Pulse of all Sessions.
- The values come from the home PC over the channel, at most once per second (`ui/src/devices/peerLink.ts`). A window that nobody can see asks for nothing. Stats must be shared for them, and Git for the Git Module.
- **No value:** a Module shows its last value while the other PC is off. With no last value, it shows a dash after 0.9 seconds, never an error.
- **Clicks:** the pen renames the Session. Git opens the Git page of the home PC in the Local Changes view. Context shows the Context part in the rail of the Session. The menu of the folder has Copy path and Attach as context, and "Show in Explorer" is off with "Only on <Device> itself".
- **An older Harness on the other PC:** its frame shows its own status line, and the window hides its line while that Session is active.

### Continue on the New Session page

User feedback, 2026-12-22: no place shows that there are two PCs.

- The Continue list ([Continue mode](window.md#continue-mode)) shows the Sessions of all PCs for the picked Project, newest activity first. A Session of another PC has the icon of its Device. The Device filter of the page also filters this list. A Session of a Device that is off is dim, and a click on it does nothing.
- A pick of a Session of another PC opens it in a remote Tab, in place of the form. The text that you typed goes to the end of the Draft of that Session on its home PC (`draft-add`). The files stay in the form, and Back shows them. When the text cannot go, it also stays in the form, and a notice says why.

### A Terminal of another PC

- "New Terminal Tab" in the menu of a Project of another PC opens a remote Tab with the New Session page of that PC, in Terminal mode, at that folder. In Terminal mode, the Folder list of the New Session page of this PC also has the Projects of the other PCs. A pick of one turns the Tab into the remote Tab, and Back shows the form again.
- It needs the shares Control and Terminal of the other PC. When one of them is off, the entry is off with that reason.
- **Close:** the Terminal ends when its Tab closes, as a local one. When a program runs in it, the Harness asks first. When the other PC does not answer, the Tab closes, and a notice says that the Terminal can still run there. When the shell ends by itself, the Tab closes.

### One Project on more than one Device

User feedback, 2026-12-22: the same git repo in different folders of the two PCs showed as two Projects.

- **The rule:** a Project of another Device joins a Project of this Device in this order:
  1. You said so in the menu, or you said that it stays alone.
  2. It has the same folder path. Upper case, lower case, and the kind of slash do not count.
  3. It is the same git repo. When more than one Project of this Device has the repo, the one with the same folder name wins, then the newest. The pick stays while the window is open, so a Module does not jump.
- A split or a merge by hand moves only that Project. Another clone of the same PC neither moves in nor moves out.
- Two Projects of one Device never join by themselves: two clones on one PC stay two Projects. Two other Devices with the same folder or the same repo, and no Project here, share one Module.
- **The repo of a Project** is the key `host/owner/repo` in lower case, with no `.git`, no user name, no token, and no port. The https form and the ssh form of a remote give the same key. It comes from the remote `origin`, else from the only remote. A Project in a folder inside a repo gets that folder in its key. A remote on a disk gives no key. The engine server reads the config file of the repo itself, with no git process. It keeps the answer until the file changes, and it looks again every 5 minutes. A slow drive holds back only its own Projects, and the Session list never waits. The side store keeps the key with each Session, so the next start knows it at once. New keys go to the UI in one message for all Sessions (`project-repos`).
- **One function decides** (`joinProjects` in `protocol/src/project-join.ts`): for the Sidebar, the Folder list of the New Session page, the Project filter and the Project name of the Search page, and the Project name of an Alert from another PC.
- **An old version** on the other Device sends no repo. Then only the folder path joins.
- **The menu of a joined Project** also has "New Session on <Device>" for each other Device that has it, and "Split by Device". The "+" starts a Session here.
- **The menu of a Project that only other Devices have** has the entries of a local Project. "New Session on <Device>" takes the place of "New Session here". The Start command, "Open in Git", and "Project settings..." work on the home PC, and "Copy path" gives the path there. "New Terminal Tab" opens a [Terminal of that PC](#a-terminal-of-another-pc). "Show in Explorer" is off, with "Only on <Device> itself". Its pin, its mark, its group, and its order belong to the Sidebar of this PC, and you can drag it as a local Project. It also has "Merge with…" (a dialog with the Projects of this PC), and "Merge with <name>" when the rule would join them but you split them.
- **Your choice** wins over the rule and stays after a restart. It belongs to this PC: the other Device does not change. The side store keeps it in `project_joins` (migration 86): the Device, the folder there, and the folder here (null: it stays alone). When you remove a Device, its rows go.

## Settings Devices

The Devices section of the Settings page holds:

1. The Device link switch.
2. The name of this Device. With no name, the Device uses the name of the PC.
3. The icon and the color of this Device.
4. "Arrow Up shows the Prompts of my other Devices" (`devices.promptsFromDevices`, on by default).
5. "Alerts from the other Devices" (`devices.alertsFromDevices`, on by default).
6. [Same on all PCs](#same-on-all-pcs): one switch for each group.
7. [Own view of each Device](#own-view-of-each-device): one switch for each group.
8. The default shares: one switch for each share class, for each new Device.
9. Each paired Device, with the shares that differ from the defaults and a Change button that opens its share switches.

"Open the Devices page" goes to the Devices page.

### Same on all PCs

The intro line says "A change here also changes your other PCs." Each group of the [settings that travel](settings-and-keys.md#same-on-all-pcs) has a row in the style of the share rows, with a switch and one line. Alerts and sounds, and Extension switches start off. The others start on. A switch that differs from its start shows the changed mark. A remote window shows the switches, and it cannot change them.

### Own view of each Device

When this PC shows another Device, the panels, the look, the zoom, the lists, the chat view, and the Git page view follow this PC ([Own view](remote-window.md#own-view-of-each-device)). Each group has a row in the style of the share rows, with a switch and one line. All switches are on by default. A switch that is off follows the other Device, and its row shows the changed mark. The key is `devices.ownView` (`{}`): it holds only the groups that are off. The last line names what is always shared.

On the phone, the section works on the switches of the phone, and it follows the PC when a switch is off. A remote Tab on a PC does not show the section: the switches of the PC that shows it apply.

### Shares

A share switch row has the name of the share class and one line that says what it gives the other Device. The line always shows in full, because you decide your security with it. The line of Control says that an agent that gets a Prompt can run commands on this PC, so Terminal off does not stop all commands while Control is on. A switch that differs from the default shows a changed mark. "Use the defaults" removes the own shares of the Device. A Device keeps only the shares that differ from the defaults (`custom`), and the card shows the shares in effect (`shares`).

## Pages of all PCs

The Agents page, the Inbox, the Stats page, and the Prompts page show all your PCs as if they were one. The Fork tree and the Storage page show one PC at a time, and you pick the PC.

| Page | What it shows with another PC paired |
|---|---|
| Agents, and the Flow and Radar rail parts | The live Sessions of all PCs in one picture. A Session that runs on two PCs shows one time. |
| Inbox, and its preview | The events of all PCs in one list, by time or by the sort that you pick. "Mark as read" acts on the home PC of the row, and "Mark all as read" and its Undo act on each PC. A Limit counts for the account, so the same Limit row of two PCs shows one time, it is read when one PC read it, and a mark goes to both. |
| Prompts | The sent Prompts and the Drafts of all PCs in one list, in each sort. Use makes the Draft on this PC, in the Project of this PC when the row has one here. |
| Stats | A PC filter: All PCs (the default), This PC, or one other PC. [Stats of all PCs](search-and-stats.md#stats-of-all-pcs) has the rules of the sums. |
| Fork tree, Storage | A PC filter: This PC (the default) or one other PC. A Delete on the Storage page names the PC whose Recycle Bin gets the files. |
| Git, the open page | A group for each other PC with its Repos. A click opens the Git page of that PC in a remote Tab. |

- **Icon:** each row, box, and dot of another PC shows the icon of that Device, as the Sidebar does. A row of this PC shows none.
- **Open:** a click on a Session of another PC opens it in a remote Tab ([Remote window](remote-window.md)). A right-click opens the menu of the Session.
- **Projects:** a joined Project ([One Project on more than one Device](#one-project-on-more-than-one-device)) is one Project on these pages: one entry in the Project filter, one group, and one row in the sums.
- **Inbox count:** the number on the Inbox button also counts the Sessions of the other online PCs that are Unread or that wait for a permission, a question, or a plan. A wait that you looked at on any PC does not count, as for a local Session (`waitRead`). It comes from the states that the device link streams, so it needs no channel.
- **Own rows first:** a page shows the rows of this PC at once. The rows of another PC come in when it answers. The Prompts page keeps the row that you read in its place.
- **Channel:** the pages read through the channel ([Device link](device-link.md)). A page or a rail part watches another PC only while you can see it: not while the window is minimized or in the tray, and not while the part is folded or scrolled out of the rail. When you see it again, it asks for the newest picture at once.
- **Load:** the other PC sends each watch at most one update per second, only the changed part of the value, and nothing while nothing changes. Measured on 2026-12-22 with a Turn of 5 Subagents: 2.2 kB per second for the Flow part (before: 67 kB), and 0 for an Inbox page with no new event (before: 163 kB).
- **A PC that gives no rows:** one quiet line at the top of the page says why: "travel-laptop is offline, so its events are missing.", the share that it does not give, or "travel-laptop runs an older Harness. Update it there." The page checks each value with the schema of this PC, and a value that does not fit counts as an older Harness. The rail parts show no such line.
- **A short break:** a page keeps the last values for the first retry, 2 s later. Then it shows the reason, and it asks again after 4 s, 8 s, and so on, at most each 60 s.
- **On the phone:** the pages and the Inbox count of the phone show all PCs that share their Sessions with the phone, as a window of a PC does (`seenPcs` in `ui/src/devices/state.ts`). The home PC of the phone asks the other PCs for the phone, and both PCs check their shares for the phone. While the Session list covers a page on a small screen, the page watches no other PC.
- **One hop:** the window of another PC in a remote Tab shows only its home PC. So does a Tab that the phone opens on another PC. With no other PC paired, nothing on the pages changes.
- **The name of the home PC:** a window of another Device says the name of its home PC in place of "This PC", such as in the PC filter. The rail Modules CPU, RAM, GPU, Network, and Disk show the icon of the home PC after their title, with its name on hover. A local window shows no such icon.

## In a remote window

A remote window (`snapshot.remote` is set) shows the Harness of another PC. The engine server of that PC refuses `device-approve` unless the viewer has every share, and it refuses a change of the `devices` setting. So a remote window disables or hides the Device link switch, Approve, the pairing parts, the share switches, and "Arrow Up shows the Prompts of my other Devices". Each of these places shows one line instead: "Do this on <Device> itself." The local window keeps all of them.

## Arrow Up

When Arrow Up in the Prompt box recalls a Prompt that you sent on another Device, the line under the Prompt box shows the icon of that Device and "from <name>". A Prompt of this Device shows no mark.

## Safety of the UI

- The UI shows the text of another Device only as plain React text, never as HTML.
- An icon name that is not in the icon list shows the default icon. A color that is not a hex color shows the Auto color.
- The QR code holds only the address for the phone that the engine server puts in the open offer.
- The UI never stores a key, a token, or a pairing code. The pairing code is only in the page while the offer is open.
