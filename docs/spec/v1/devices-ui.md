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
- **Open:** a click opens the Session from its Device (`open-remote` with the view `session`). The menu of the row has "Open from <Device>" and "Open the whole Harness of <Device>". Both are off while the Device is offline. "New Session on <Device>" is off with the reason while the Device is offline or does not share Control.
- **Limits:** a row of another Device has no drag, no Move to Project, no rename, no Mark read, and no New Session here.
- **Grouping By Device:** one Module for each Device: this Device first, then the other Devices by name. A Device with no Sessions in the list gets no Module. The header shows the icon of the Device, "this Device" for your own Device, and "offline" for a Device that does not answer.
- **Sort by Device:** the Sessions of this Device first, then each other Device by name. Inside one Device, the newest Session comes first.
- **Sessions of:** All Devices (the default) or This Device. This Device hides the rows of the other Devices.
- **Device Flair:** the name of the Device of the row. It is off by default, and the By Device grouping never shows it.

The rules of the Flairs and the other groupings are in [Grouping and sort](window.md#grouping-and-sort).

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
- **The menu of a Project that only other Devices have** has "New Session on <Device>", "Merge with…" (a dialog with the Projects of this PC), and "Merge with <name>" when the rule would join them but you split them.
- **Your choice** wins over the rule and stays after a restart. It belongs to this PC: the other Device does not change. The side store keeps it in `project_joins` (migration 86): the Device, the folder there, and the folder here (null: it stays alone). When you remove a Device, its rows go.

## Settings Devices

The Devices section of the Settings page holds:

1. The Device link switch.
2. The name of this Device. With no name, the Device uses the name of the PC.
3. The icon and the color of this Device.
4. "Arrow Up shows the Prompts of my other Devices" (`devices.promptsFromDevices`, on by default).
5. "Alerts from the other Devices" (`devices.alertsFromDevices`, on by default).
6. [Own view of each Device](#own-view-of-each-device): one switch for each group.
7. The default shares: one switch for each share class, for each new Device.
8. Each paired Device, with the shares that differ from the defaults and a Change button that opens its share switches.

"Open the Devices page" goes to the Devices page.

### Own view of each Device

When this PC shows another Device, the panels, the look, the zoom, the lists, the chat view, and the Git page view follow this PC ([Own view](remote-window.md#own-view-of-each-device)). Each group has a row in the style of the share rows, with a switch and one line. All switches are on by default. A switch that is off follows the other Device, and its row shows the changed mark. The key is `devices.ownView` (`{}`): it holds only the groups that are off. The last line names what is always shared.

On the phone, the section works on the switches of the phone, and it follows the PC when a switch is off. A remote Tab on a PC does not show the section: the switches of the PC that shows it apply.

### Shares

A share switch row has the name of the share class and one line that says what it gives the other Device. The line always shows in full, because you decide your security with it. The line of Control says that an agent that gets a Prompt can run commands on this PC, so Terminal off does not stop all commands while Control is on. A switch that differs from the default shows a changed mark. "Use the defaults" removes the own shares of the Device. A Device keeps only the shares that differ from the defaults (`custom`), and the card shows the shares in effect (`shares`).

## In a remote window

A remote window (`snapshot.remote` is set) shows the Harness of another PC. The engine server of that PC refuses `device-approve` unless the viewer has every share, and it refuses a change of the `devices` setting. So a remote window disables or hides the Device link switch, Approve, the pairing parts, the share switches, and "Arrow Up shows the Prompts of my other Devices". Each of these places shows one line instead: "Do this on <Device> itself." The local window keeps all of them.

## Arrow Up

When Arrow Up in the Prompt box recalls a Prompt that you sent on another Device, the line under the Prompt box shows the icon of that Device and "from <name>". A Prompt of this Device shows no mark.

## Safety of the UI

- The UI shows the text of another Device only as plain React text, never as HTML.
- An icon name that is not in the icon list shows the default icon. A color that is not a hex color shows the Auto color.
- The QR code holds only the address for the phone that the engine server puts in the open offer.
- The UI never stores a key, a token, or a pairing code. The pairing code is only in the page while the offer is open.
