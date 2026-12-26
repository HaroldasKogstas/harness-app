# Changelog

The changes of each release of the Harness, newest first. Settings > Updates shows the release that runs.

## 0.13.0 - 2026-12-27

Your mouse can become a whip, a button hides the Tabs with nothing to see, and you pick whose numbers each panel shows. Update each PC to this version.

### New

- The whip: a button at the top of a chat turns your mouse into a whip. Flick the mouse or click, and the crack sends Claude a message such as WORK FASTER. Esc puts the whip away. Settings > Whip holds your own list of messages. On the phone, "Whip" is in the menu of the chat.
- The Tab filter: the funnel button at the top right shows only the Tabs that work, need you, or are unread, and the Tab that is open. The ▾ list keeps all Tabs.
- Pick whose numbers the status line and the right panel show: all your PCs, the PC of the Session in the active Tab, or the PCs that you choose. Right-click a Module > Devices sets one Module, and Settings > Status line and rail sets them all.
- The right panel of a Tab of another PC also shows the numbers of the PC where you sit.

### Changed

- The status line shows the numbers of the PC of the Session in the active Tab, with its icon when it is another PC. The right panel shows all your PCs.

### Fixed

- The System monitor keeps its graphs when you change the Tab.

## 0.12.1 - 2026-12-26

The phone has the look of the window on the PC, and files of another PC open on the PC where you sit. Update each PC to this version. The phone app has a new version too, and it offers it at its next start.

### Changed

- The phone follows the look of the PC on each screen. The corners are nearly square, and the thing that is chosen or active has the bright outline with its glow in place of a dark orange fill. The Projects, the cards, the tiles, and the Prompt box have their frames, and your Prompts and the replies have their bars at the side. The Session list has the folder icons, the labels, and the numbers of the Sidebar.
- The Session list on the phone shows more Sessions at one time. A Session takes one line, and a second line shows only when it says something, such as "Needs you" or the worktree.
- A file of another PC opens on the PC where you sit. A click on a link shows the text of the file. Open, "Open in", and "Show in Explorer" go through the shared folder of that PC, so your program works on the real file. When that PC does not share the folder, you get a read-only copy, and a notice says so. Before, the menu said only "Opens only on" that PC.
- With the share Control, a window of another PC shows each file that a reply names, also outside your Projects, such as a note in the Claude folder. A place where keys can be stays closed, and the window says why.
- "Show in Explorer" works for a Project and a folder of another PC.

### Fixed

- A picture or a file at a network path of another PC opens at once when this PC has a drive for that folder. Before, the first sign-in by name could take longer than the limit, and then nothing opened for a minute.
- "Remove worktree" also takes away a folder with a file path of more than 260 characters.
- The two buttons of the Project filter are off when nothing matches.

## 0.12.0 - 2026-12-25

A long pass through each page and each control: on a large screen, on a laptop, and most of all on the phone. Each scenario was run, and several hundred faults are fixed. Update each PC to this version. The phone app has a new version too, and it offers it at its next start. This list names what you notice.

### New

- The phone has a layout of its own, not a small desktop. The Session list has large rows, the bar at the bottom opens the pages, each page is a screen with Back, and menus open as sheets. A question, a plan, and a permission show as cards with their answers in view above the keyboard. On an open fold phone, the list stays next to the chat.
- The phone loses nothing without a connection. A Prompt, a Draft, a tap, and the letters that you type into a Terminal wait, and they go out one time when the PC is back, also when Android ended the app in the meantime. The phone finds its PC again within 2 seconds, and the bar of the page says when it is offline.
- The whole Git page works on the phone: changes, stage, commit, history, branches, diffs, and conflicts.
- Incognito Session: a toggle in the New Session form, or Ctrl+Shift+N. When you close its Tab, nothing of the Session stays on the PC: no transcript, no row in a list, no search hit, and no memory. It needs one full restart after this update, and it works only for a Session on the PC that you sit at.
- Devices in the statistics: the Stats page, the summary on the New Session form, the Pulse, and each system Module show one PC, some, or all. Each PC has its line, its value, and its color, and the chart has "By Device". A PC that is off keeps its last numbers, with their time.
- New Session: "Runs on" names the PC, the folder, and the full path where the Session starts. The form stays in its Tab, the buttons of the PCs always show, and each row of the Folder list has the icon of its PC. When you pick another PC, the file paths in your Prompt change to paths that work there, and their links and previews stay. A click back to the first PC gives you the folder, the worktree, and the extra folders that you picked before.
- You can hide each scroll bar: Settings > Visuals > Scroll bars has one choice for all, and one for each part of the window. A right-click on a scroll bar opens the same choice.
- Each list of Projects and of Repos has a search field, also a short one. When the Projects of two PCs are in the list, each row shows the icon of its PC.
- A Session that an agent started has a robot mark on its Tab, its row, and its header, with the name of the Session that started it. Each Session has "Mute notifications" in its menu, and a setting mutes each Session of an agent from its start.
- Admin mode for a Session on another PC: its shield button is in the Prompt row. Windows asks on that PC.
- A shield with a count in the top row shows each Session that has administrator rights now, on all your PCs, with the command that runs. One click takes the rights away. The same list is the Module "Admin rights" and a section of the Settings. The rights stay when the Harness restarts, so an update does not wait for them any more. Only the update to this version ends them one time.
- "Arrange" moves the parts of the status line and of the Session panel in one list with large handles, also with a finger.
- The name, the icon, and the color of a Device are the same on all your PCs. A click on the name or the icon changes it, also for another Device.
- A file that Claude sent in a Session of another PC has a Save button. A link to a line, such as `src/main.ts#L12`, opens the file at that line.
- Sidebar: select more than one Session with Ctrl or Shift, delete with the Delete key, take an Archive back with Undo, drag a Session onto the Tabs or into a split, and fold all Projects at once.
- Git page: "Pull first" and "Stash and Pull" when a push or a pull cannot run, "Force push" after an amend, a guided way through a conflict, and an undone commit gives its message back.
- Git page: "Undo" after the delete of a branch, a tag, or a stash.
- Terminal: Find counts its hits, a program that failed can start again, a file that you drop types its path, and a paste of more than one line shows the lines and asks first.
- `/branch`, `/fork`, and `/add-dir` work. `/fork` with a text starts the Fork with that Prompt.
- The chat says what you could not see before: the words of a hook, an MCP server that did not connect, why Claude Code sends a request again and which try it is, and a Turn that ended with no answer. A question card shows the previews of its options.

### Changed

- The Harness stays fast while agents work. The window, its pages, and the engine server run before the programs of the agents, so a page no longer stands still for seconds on a busy PC. With ten agents at work, the engine server needs a sixth of the processor time and a third of the memory of before. A long chat shows its first rows at once.
- Each tap on the phone answers at once. Back, Sessions, and each page show in about a tenth of a second, also with a thousand Sessions. Before, some taps took two seconds.
- An update and a restart no longer cut your work: they wait until you do not type, the window keeps its page, its place, and your text, and the Session dots do not go away. A click or a key while the Harness starts again shows its result at once.
- No action of the Git page loses work with no word. A reset, a checkout that discards, Abort, Skip, a force push, and the removal of a worktree name each file and each commit that goes, and they leave the work of other programs alone.
- The first search for a new word answers in less than half a second, and Back to the results shows them at once. A click on a result opens the Session at the found text, also in a Session of another PC.
- Settings: a change shows at once, each Reset has Undo, and the filter finds a switch by the word that you type.
- Ctrl+Z in the Prompt box takes back some words or a line, not the whole text.
- The Prompt box of a Session holds the same text in each window. When you finish and send a Prompt on the phone, the box on the PC empties too.
- Shift+Tab leaves out the mode "bypass permissions". Only a pick in the mode menu sets it.
- One look for all pages: the same headers, rows, buttons, menus, and text sizes. Settings has more sections with shorter texts.
- The Prompt row stays on one line at each width. When the room ends, one button holds the rest.
- The chat is calm: it stands still while you read, select, or click, also while the answer grows and when older messages come. Home and End go to the real start and end. A right-click on a message has its actions.
- The keyboard focus stays where you type. A click on an empty place, a drag, a menu, or a page that opens in the other Tab group no longer takes your next letters.
- The Sidebar has one row of page buttons, and the menus are short and have groups.
- The status line keeps its parts in place while the numbers change, and takes one low line in a low window.
- Stats has axes with numbers and says what each number means.
- A Session of another PC opens in a moment, and no Prompt is lost when the connection breaks. A break of a few seconds does not show, and a PC that is off shows as offline soon.
- The key for the next Session that needs you goes through all Sessions that wait, the longest wait first.
- The Timeline has a row for the time that Claude waited for you.

### Fixed

- "Discard All Changes…" on the Git page leaves a worktree or a clone in the folder of the Repo alone. Before, it moved the whole folder with its unsaved work to the Recycle Bin.
- The Git page never empties a folder behind a link. Before, the removal of a worktree also deleted the files of a folder that a junction in it pointed to, such as a shared `node_modules`.
- The Git page never writes over a file that git ignores, such as `.env`: it stops and names the file. Before, a checkout of a commit that holds the file replaced your text with no word.
- A fast double-click acts one time. Before, the second click could run an entry of the menu that just opened, and on the Git page it could undo the last commit.
- A Prompt that you send in the last moment before an update goes out after it, one time. Before, it was lost with no word.
- At a usage limit with Subagents at work, the Session goes on by itself at the reset. Before, it stood still.
- On the phone, a long press on a link or a file no longer makes the app deaf, and a file that you save keeps its name.
- A text that you type on the phone with no connection stays whole when the connection returns.
- A click on the middle of a short Tab opens it. Before, it closed the Tab.
- The Session row under your pointer stays in its place while Sessions come and go. Before, a click could open the wrong Session.
- The edge of a panel follows the finger on the phone. Before, the drag stopped after a few pixels.
- Back on the phone goes to the place where you came from, also in a page or a Session of another PC.
- A Prompt that you are writing when Claude asks a question stays a Prompt. Before, Enter sent the half Prompt as your answer, and a click on an answer deleted it.
- A Fork shows your Prompts as your Prompts and says at the right place where it starts. "Restore code" says which files went back.
- Remove takes a waiting message away for good. Before, it could come back as "Sending…".
- A question in the Inbox stays under "Waiting for you" until you answer it, and a Turn that was cut off gives one Alert, not one at each start.
- A Fork makes no Inbox rows and no Alerts for the Turns that it copies.
- A Turn that was cut off in a command, as when the PC goes off at night, no longer counts the hours until you go on.
- A Session of another PC shows the right Device icon when you switch the PC in the New Session form.
- A folder on a network drive of another PC, such as `Q:`, is a folder of that PC: the New Session form shows the icon and the path of that PC, and the Session runs there. Before, it ran on the PC where you sat. Browse now works for the other PC too.
- Staging a file shows at once.
- The Git page follows a Repo that was deleted and made again at the same path, such as a worktree that an agent removes and adds. Before, it showed the old state until Refresh.
- A commit on the Git page goes on top of a commit that an agent made a moment before. Before, it failed with "HEAD moved".
- A second click on Remove, or a second tap on "Allow once", no longer takes the next message or the next command.
- Two PCs, or a phone and a PC, work together also when the clock of one is wrong, and the Devices page says by how much it is off.
- Find and Search no longer count a word that only the hidden notes of a Prompt hold.
- A Session with a far wrong time in one step, as after a wrong clock of the PC, opens as each other one. Before, it froze the window at each start.
- A Device that you remove and pair again on one PC waits for your yes on your other PCs again. Before, they never showed it any more.
- An open phone app loads little data while nothing happens. Before, it loaded some 27 MB an hour.
- A notification on the phone says in its second line what the Session needs, also when the name of the Session is long.
- The Git page shows a new commit at once, also while a build writes into the folder. Before, it could take a minute.
- A text that you select in a reply stays selected while Claude goes on writing.
- The output of a tool shows with no color codes, such as `[31m`, between its words.
- A question, a form, or a plan that you answered in part keeps your picks when an update loads the page again.
- Letters that you type right after you open a Terminal go into that Terminal, not into the Prompt box.
- You can switch a Session to bypass permissions also after its start. Before, the button said so, but the questions came all the same.
- A model or an effort that you pick while Claude writes stays picked.
- A damaged file of the Harness, as after a power cut, no longer locks you out: it starts with its newest copy and says so. A drive that is almost full gives a warning before a Session can lose text.
- The helper programs of the Harness have a name, a version, and an icon, so that the question of Windows and the Task Manager say what they are. Windows Security can still take a small program that your PC builds itself for a threat. Then "Allow on device" brings it back.

## 0.11.0 - 2026-12-23

Update each PC to this version to get it.

### New

- An agent can do an administrator step on another PC of yours. Turn Admin mode on in its Session and in a Session on the other PC. The agent then runs the command there and gets the output back, also when a VPN breaks the connection for a moment. Stop, or Admin mode off in one of the two Sessions, ends the command. The log of the other PC names each command and who asked. It needs the shares Agents and Terminal, which are on by default.

## 0.10.0 - 2026-12-23

### New

- The New Session form has the mode buttons of an open Session: the Auto-compact window, Keep going, Admin mode, and Keep warm. The Session starts with what you pick there. The commands `/keep-going`, `/admin-mode`, `/keep-warm`, `/autocompact`, and `/remote-control` work there too. Admin mode holds only for the Session that this form starts, and Windows asks you as before.
- An agent with Admin mode can send a Prompt to another Session with Admin mode, also on another PC. Before, the Harness refused each Prompt to such a Session. An agent with no Admin mode is still refused.

### Fixed

- Admin mode: the agent gets the whole output of a PowerShell command. Before, a command that prints a table could give no output.
- Letters that you type in a new Tab right before you go to another Tab stay in the new Tab. Before, on a busy PC, they could go into the Prompt box of the other Session.

## 0.9.0 - 2026-12-22

Your PCs work as one PC. Update each PC and the phone app to this version to get all of it. This release also has the fixes of 0.8.1.

### New

- A Session of another PC has the full menu of a local one: rename, pin, mark, archive, stop, Fork, move to a Project, Keep going, Keep warm, export, Copy ID, Info, and Delete. F2, drag, Ctrl+click, and the right-click on its Tab work too. The command runs on the PC that holds the Session, and you do not have to open it first. Only Show in Explorer, the Claude app, and Admin mode stay on that PC.
- A Project of another PC has the menu of a local one: its settings, its Start command, its Git page, and a Terminal there.
- Agents work across your PCs. Ask Claude to give a task to a Session on another PC, in plain words: "Tell the Session on the laptop that fixes the build to also run the tests." It finds the Session, reads it, and sends it a Prompt, or it starts a new Session there. The answer comes back by itself. It works the same for two Sessions on one PC.
- The Inbox, Stats, Prompts, and Agents pages and the Continue list show all your PCs as one. Fork tree and Storage have a PC filter, and Git lists the Repos of your other PCs. Stats adds the tokens and the cost of all PCs.
- Same on all PCs: a change of a Prompt template, an Activity phrase, the default model and effort, Keep going, Keep warm, or the model colors goes to your other PCs by itself. The look, the layout, and the permission mode stay with each Device. Settings > Devices has a switch for each group.
- The phone shows the Sessions and the pages of each PC that shares with it, not only of the PC that it is connected to.
- One status line for all Sessions: for a Session of another PC, it shows the context, the Git state, the cost, and the Pulse of that Session. The button for the rail works for it too.
- The Windows notification of an Alert on another PC shows the text of the Alert, and it closes when you look at the Session or answer there.
- A link to a Session opens it, on whichever of your PCs it is.

### Changed

- The line about an open question shows the question itself, in the look of the Prompt box. Show glides to the question, and its mark pulses two times and fades away. Before, the mark stayed.
- The background animation and the videos start without a stop of the window, also while a game or an AI model uses the graphics card.

### Fixed

- The window could stand still for minutes when the graphics card stopped answering, for example while an AI model filled its memory. Now the window goes on. If a page still stops, the Harness offers a reload, and Quit in the tray works without the page.
- The letters of a marked picture path in a sent Prompt were blurred.
- Letters that you type while a Session of another PC opens go into its Prompt box.
- A question on one PC could stay silent on the other PC for 5 minutes after you left the first one. Now it is 1 minute.
- The number on the Inbox button also counts a question on another PC.
- The block Waiting for you on the Inbox page was a thin strip when the list was long.
- A jump to a tool call could stop at the top of its Turn while the PC was busy.
- After an update, a Session that already runs gets the new Harness tools at once. Before, it got them only at the next start of its Claude Code.

## 0.8.1 - 2026-12-22

### Fixed

- A change of the model, the effort, or the permission mode shows at once in each window and on each Device that shows the Session. Before, another window showed the old model until the Turn ended.
- A model name that Claude Code refuses, for example with a typing error, no longer stays in the Prompt row. The Session keeps its model, and a notice says why.
- New Session: the icon of a Device that is off is gray. Before, it could have the color of another Device.
- The restart that an update needs waits while Admin mode is on, so the agent keeps its administrator rights.
- The allow rules in `.claude/settings.json` of a Project work when you trusted the Project in the Harness. The notice of 0.8.0 about "Always allow" is gone, because it was wrong in most Projects: those rules work in the next Session.

## 0.8.0 - 2026-12-22

A long hunt for bugs and rough edges through the whole app, with some hundred fixes. This list names the ones that you notice.

### New

- One Project for the same git repo on each of your PCs, also when the folder differs. The menu of a Project merges it with another one or splits it by Device, and starts a Session on each PC that has it.
- New Session on another PC from the New Session form: the Folder list shows the Projects of all your PCs with the icons of their Devices, and the Worktree list has a section for each Device. Your text, pictures, and files go along, and they come back when you change your mind. The Device icons next to New and Continue show or hide the Projects of a Device.
- Admin mode: a shield button in the Prompt row gives the agent of one Session administrator rights. Windows asks you one time, and the agent then runs its administrator steps by itself. It can also read and press a dialog that its work opened. It never touches a sign-in, a password, or a payment. Settings > Admin mode shows a log of each command.
- Scroll bars: pick Shown, On hover, or Hidden for each section of the window and for each column of the rail (Settings > Visuals > Scroll bars, or the menu of a column).
- New models show in the model menu on each PC as soon as Claude Code announces them, before a new Harness knows them.
- Subagents and new Sessions that you ask for by a family name, such as `/sub-min opus max`, start on the newest model of the family.
- Each list with more than 10 options has a search field, for example the Folder list with your Projects. It shows the path of each Project.
- The line "Claude asked you a question in an earlier Turn" has a close button, and Show goes to the question and marks it.
- Undo for "Mark all as read" in the Inbox and for each Reset in Settings.

### Changed

- The Engine is Claude Code 2.1.355 (Agent SDK 0.3.355). Opus 5.6 and Sonnet 5.6 are the models behind `opus` and `sonnet`, and they have their prices.
- Pictures: one bar at the bottom holds all buttons. The wheel moves the picture, Shift+wheel moves it sideways, and Ctrl+wheel zooms, about two times faster than before. Settings > Chat > Picture zoom speed changes the step. Previous and Next go through all pictures of a Prompt or a Turn.
- A switch to a Tab shows its chat at once, at the place where you left it. Before, the chat was empty for about a quarter of a second.
- A sent Prompt shows in the chat at once, with "Sending…" until Claude has it.
- All live graphs of the window draw together, 30 times each second. With five subagents on a 120 Hz screen, the window takes less than half of the processor time.
- The Session menu and the Tab menu are short: Fork, Open in, Copy, and Split and move are submenus.
- Settings: sections in groups, one grid, a mark and a Reset for each changed row, a search that finds each section and each key, and real names for the Extensions.
- Times and dates have one form in the whole app: 24 hours, and the day before the month.
- Stats: Activity shows this month, this year, and the total next to today and this week. The page opens at once with its last numbers, the long lists show their top rows, and the activity map has months, days, and a key.
- Search: each hit has the full width with the match in view, and a click opens the chat at that message.
- Inbox: no Markdown marks in the rows, wide names, and one forecast for each Limit window.
- Chat: one row for each agent that ends, with its name and its report. Each tool row says what the call did.
- Git page: larger arrows on the toolbar, folders fold when a Project has more than five worktrees, and times in the form of the app.
- Remote Tabs: the last 5 stay loaded, so you come back to the same place at once. They connect again by themselves when the other PC comes back, and they load the new page after an update of the other PC. The text has the same size as in a local Tab.
- The rail, the Sidebar, and the panels start with their last sizes, and Modules no longer push each other while they load.

### Fixed

- The preview of a picture in a Prompt could switch between two slightly different pictures.
- The list of argument values moved along with the cursor. Now each list belongs to its word and closes when you leave the word.
- A Prompt that you sent while Claude worked went to Claude two times when the engine server restarted, for example at an update.
- A Prompt got lost when its Engine ended or did not start. It stays in the Queue or comes back into the Draft. A double Enter starts only one Session.
- Letters that you typed right after a click on a Tab or on a Session went nowhere, or into the Draft of the old Session.
- After an update with a hidden window, the maximized window opened by itself.
- One bad start of the Harness marked a good build as failed and went back to the build before.
- Each Full restart waited 10 seconds for the link to another PC.
- A page that cannot load shows what is wrong and what you can do, also when another program uses the port or the disk is full.
- A Terminal: the last columns were under the scroll bar, a resize dropped lines, and a click on its Tab did not give it the keys. No hidden console program stays after its end.
- Git page: "Stash and reapply" could apply or delete an older stash. "Stage all" staged files with conflict marks, and "Unstage all" ended a merge. The page now asks before it drops work of a merge or a commit.
- Git page: an open diff follows its file, text that is not UTF-8 shows right, and the Details pane no longer goes blank between two commits.
- "Always allow" had no effect in the next Session when Claude Code did not trust the folder. The Session now says so, with the way out.
- The icon of a remote Tab still showed a running Session after the Session ended on the other PC. It now follows the other PC at once, as the row in the Sidebar does.
- A click on a file in a remote window did nothing. It now opens the menu of the file, and Copy image and Save image work.
- Phone: the rows of Search show their names and hits, the names in the Inbox are whole, the chat stays readable with the open keyboard and on its side, and the buttons are large enough for a thumb.
- With two open permissions, an answer closed the wrong row in the Inbox.
- An audio file showed no length and could not seek.
- An SVG, BMP, AVIF, or HEIC picture made the Turn fail. It now goes as a file.
- Many smaller faults in the Sidebar, the Tab groups, the dialogs, the Modules, the Devices page, and the phone layout.

## 0.7.1 - 2026-12-22

### Fixed

- An Alert of a Session on another PC now also shows its Windows notification. Before, only its sound played.

## 0.7.0 - 2026-12-22

### New

- Own view of each Device: a remote Tab and the phone no longer change the view of another Device. The sizes and the contents of the left, right, and bottom panels, the status line, the look, the zoom, the sorts and filters of the lists, the chat view, and the view of the Git page now belong to the Device that you sit at. A remote Tab follows the PC that shows it. The phone starts with a copy of the view of its PC and keeps its own from then on. Six switches in Settings > Devices share a group again. Sessions, Projects, Drafts, Prompts, unread marks, and the defaults of new Sessions stay shared.
- Files of your phone: the card of a phone on the Devices page has a Files button. It opens the storage of the phone: copy files and folders to this PC, send files (also with drag and drop), make a folder, rename, and delete. Each transfer shows its progress and has Cancel. The phone opens no port, and it decides which PC can do it: menu > Files for my PCs in the app.
- Phone app: it asks one time if your PCs can open the files of the phone. It also offers to add the other PCs that your PC knows, so you need no second QR code. It looks for its update on each paired PC.

### Changed

- Remote Tabs and the phone load faster: the first load moves about a quarter of the data, and a later load almost none.
- Copy settings from another PC: the groups of the view, such as Zoom and Sidebar and lists, start switched off, because each Device has its own view.

### Fixed

- Git page: a lost connection, for example at an update of the Harness, could freeze the window until it ran out of memory. The commit list now waits before it asks again.
- A phone shows as online on the Devices page while its app talks to the PC. Before, it always showed Never seen.
- New Session from another Device in a folder that is not a Project yet: the form no longer waits forever.
- A click on a search result on one Device no longer moves the open chat of the same Session on another Device.

## 0.6.0 - 2026-12-21

### New

- More than one Device: pair your PCs and your phone over your own Tailscale network, so they work as one. Each Device has a name, an icon, and a color. The Device link is off by default: turn it on in Settings > Devices.
- Devices page: the control panel of your Devices. It shows this Device, each paired Device with its online state and its count of Sessions, and the other machines of your tailnet. When Tailscale is not ready, it names the fault and the step that fixes it. Open it with the button next to the Settings gear, Ctrl+Alt+D, or `/devices`.
- Pairing: a one-time code pairs two Devices. For a phone, the page also shows the code as a QR code.
- Remote Tabs: open a Session, a page, or the whole Harness of another PC in a Tab. The Session runs on its own PC, and you see and control it live. The Tab shows the icon of that Device.
- New Session on another PC: the + of a Project of another PC, and the entry New Session on that PC in the menu of one of its Sessions, open the New Session page of that PC in a remote Tab, with the folder of the Project. After you send the first Prompt, the Tab shows the new Session. That PC must share Control.
- Sidebar: the Sessions of your other PCs show next to your own Sessions, with the icon of their Device, in the Project with the same folder. Group or sort the Sessions by Device, or show only the Sessions of this Device. While a Device is offline, its Sessions stay in the list, dim.
- Shares: a switch for each kind of data that another Device gets from this PC: Sessions, Control, Terminal, Git, Files, Search, Stats, Settings, Prompts, Plugins, and Devices. All are on by default, except Devices for a phone. Set the defaults in Settings > Devices, and change them for one Device. Control gives full access to this PC.
- Arrow Up in the Prompt box also shows the Prompts and the Drafts that you wrote on your other PCs, with the name of that Device. A switch in Settings > Devices turns it off.
- Alerts from your other PCs: when a Session on another PC needs you or finishes, the PC where you sit plays the Alert. A click on the notification opens that Session in a remote Tab. A switch in Settings > Devices turns it off.
- Search across Devices: the Search page also shows the results of each paired PC that shares Search, in one list, with the icon of the Device. The Devices filter shows all Devices, this Device, or one PC.
- Copy settings from another PC: pick the groups, such as Look and animations or Sidebar and lists, see each change first, and copy them. Undo puts your old settings back. A setting that names a program or a path, or that changes your security, never copies.
- Phone layout: under 600 px, the window shows one pane: the Session list or the open view. On the inner screen of a fold phone, it shows the list and the chat side by side. The layout changes at once when you fold, unfold, or turn the phone, and your Draft and your place stay. On a touch screen, the targets are larger, a long press opens the menus, Enter adds a new line, and Back closes the top menu or view.
- Android app: a small app that shows the Harness of your PC on your phone. `npm run android` builds it on the PC. The phone opens the address of the QR code, installs the app, and pairs. The app updates itself from the PC, locks with your fingerprint or screen lock, and can show Alerts while it is closed (a switch in its menu). After the first `npm run android`, each build and each update of the Harness also builds the app when its source changed, so the phone needs only its first APK.
- Search: Best match is the new default order, with no AI. It looks at where the words stand, how rare they are, and how close they stand together. Weak matches, such as a word that is only in a tool output, come after a line with their count, in each sort. A word also finds its other forms, such as "fixed" for `fixing`. When no Session holds all the words, near matches show the Sessions that hold some of them. Fix typos finds a word that you typed wrong, and the count line names the word that it found. A click on a result opens the Session at a marked hit. The column headers sort by Best match, Last activity, and Hits.
- Prompts page: one list of all your sent Prompts and all your Drafts of all Projects. Filter by kind, Project, or text, and sort by date, Project, Session, or length. Copy a text, use it as a Draft, or open its Session at that Prompt. The button next to the search box of the Sidebar and Ctrl+Alt+P open it.
- Up on a New Session page shows the unsent New Session Drafts of every folder. A New Session Draft goes to the unsent Drafts as soon as its Tab leaves the page.

### Changed

- Search page: Ask an agent asks at once with the text of the search box. Its model and effort chips are next to the button.
- Search page: a saved sort by date becomes Best match one time. One click on Last activity brings it back.
- Git page: a branch, tag, or remote name that starts with a dash is refused, and a file cannot be saved into a `.git` folder. The page does not open a bare Repo.
- Git page: a new branch or tag starts at HEAD, the merges and the squash message work as in the Fork app, and a Repo tab keeps its selected commit only while the app runs. A long LFS push shows its progress.
- Your settings: each setting that you picked stays, also when it equals the default, so a new default of a release does not change it. A stored value that a new build refuses resets only its own setting.
- Updates: the update names its source. It puts back a `package-lock.json` that npm wrote again, and it no longer stops on files that only another git process touched.
- A New Session Tab keeps its folder and its options, also when other Sessions change.
- Prompt box: a mention pill shows only for an @ word that names a file, a folder, or a full path, so a value such as `@40` gets none. A `!` at the start shows shell mode, also after a paste. Tab does nothing when no menu is open.
- The fire look throws embers while the mouse button is down.
- The Prompt template `/micro-manage` has new budget lines: `/weekly @80/@90` and `/weekly-fable @70/@80`, with absolute marks. If you changed the template, your text stays.

### Fixed

- An update right before a Windows shutdown is no longer rolled back at the next start.
- Prompt box: the edits of a recalled Prompt stay, the caret stays in view after a paste, and undo puts the caret at the edit. A paste chip copies, cuts, drags, and selects with its full text. Send waits while a file still attaches. The edits of a queued Prompt no longer get lost.
- Tabs: the Tab strip no longer changes its form under the pointer, a middle-click closes a Tab while the strip scrolls, and a double-click on a Tab button no longer starts a rename. The active Tab stays in view when the strip gets narrower. The keys that you type right after a Tab opens go to the new Tab.
- Sidebar: a Session name no longer shows a system reminder text. A row shows a lock while another program has the Session open. Rename works from each menu. Page Up and Page Down move one screen of rows.
- Chat view: a scroll up during a streamed reply stays, and a Session opens at its last place after a quick switch. Find in one chat view of a split no longer moves or clears the other chat view.
- Git page: a Repo tab whose folder is gone no longer takes down the page, and the commit message draft stays after a switch of the view.
- Terminal Tabs: a Terminal Tab in a Tab group out of focus starts its shell, and Ctrl+` keeps the focus in its own Tab group.
- The Slash menu no longer scrolls sideways. A new Session whose worktree folder is gone starts in the main folder.

## 0.5.0 - 2026-12-14

### New

- Directive lines: lines of a Prompt that give Claude a role, limits, and a usage budget. Each one starts with its name, such as `/weekly 20/30`, before or after the task. `/overseer` makes Claude the overseer of the task. `/weekly` and `/weekly-fable` give an aim and a cap for the weekly limits, and `/by` gives a time to aim for. `/sub-min`, `/sub-max`, `/min-agents`, and `/max-agents` limit the subagents, and `/overseer-min` and `/overseer-max` limit a new overseer in a handoff. The Slash menu lists them, with their argument hints.
- Usage budget: the Harness follows the weekly limits of the budget, and tells Claude at each step of the spend. The `budget` tool shows the state, and the `budget` skill of the Harness plugin gives the rules.
- Prompt templates: Settings > Prompt templates holds names and texts. Type `/<name>` in the Prompt box, and the Harness puts the text in its place. Nothing is sent. The default template `/micro-manage` holds a sketch of the directive lines.

### Changed

- `/harness:overseer` is a short skill for the overseer of one task. The full batch overseer is now `/harness:harness-overseer`.
- The Agents running video shows the shapes of the clip more clearly.

## 0.4.0 - 2026-12-13

### New

- Remote Control: `/remote-control [name]` or `/rc` connects a Session to claude.ai and the Claude app, so you can read it and go on from your phone. A Remote chip in the Prompt row shows the state and the link.
- Auto-compact window: a chip in the Prompt row and a row in the Context Module show where the Session compacts by itself. Both change the value for this Session or for all Sessions, and `/autocompact [auto|size|default]` does the same. A new value holds from the next Turn. The default is Auto, as in Claude Code.
- Question box: each question that Claude asks you stays in the chat with your answers, in each view.
- A line above the Prompt box names a question that Claude asked in an earlier Turn, until your next Prompt.
- The Slash menu shows the definition of a skill or command, with its file: use the button of its row, or a right-click. A right-click on a command name or on a Skill call in the chat does the same.
- Subagent limit: a setting for the count of subagents that a Session runs at once. The Agents page says when Agent calls did not start at that limit.
- Agents running video: while a Session has running subagents, a second clip plays in code characters in place of the Thinking video. Its setting follows the Thinking video until you change it.
- A Keep going toggle in the Prompt row, next to the flame toggle, with the countdown to the next keep-going Prompt.
- Search page: "Ask an agent" finds a Session and its message from your description.
- A What's new dialog after an update.
- Ctrl+wheel zooms a picture in the Large view. A drag moves it, and a double-click fits it.
- The taskbar button shows a red badge while a Session needs you, and a count badge for unread replies.
- Sidebar: Project groups that you make, name, fold, and order. Pinned Projects have their own part.
- Side chat: chips for its model and effort. Each side question is a folded box of the chat.
- The Work line shows the tokens of the Turn and a list of its subagents.
- The arguments of a command show in their own color, with a list of their values.
- Harness plugin: the `crew` skill. Claude does a task as the lead of a crew of subagents.

### Changed

- The Engine is Claude Code 2.1.346 (Agent SDK 0.3.346). With it, the Claude app shows the earlier messages of a Remote Control Session.
- When auto mode cannot check a call, the Harness asks you with a permission card, and the Turn goes on.
- The Slash menu shows the commands and skills of the Project of the Tab.
- Git page: with a detached HEAD, the menus hide the branch actions of a commit. A jump to a branch in another worktree asks first.
- The weekly Limit cards come first, with a red "Limit reached".
- A model Limit ends when the Session goes on with another model. Its notice names the day of the reset and has a close button.
- The Prompt box keeps room for the chat: the pictures are one row that scrolls.
- The Find bar of the chat counts and steps through each place that it marks, and brings each place into view.
- A picture chip under the pointer glows. The value list marks the row under the pointer.
- The default status line has GPU before Disk. The default rail has RAM and Network at the end of its left column, and no Usage part.
- `/harness:overseer`: the default least effort is high, and the overseer puts its questions into the last message of a turn.

### Fixed

- A text that Claude writes for you between tool calls no longer hides in the folded Work line.
- The Keep warm, lock, and close buttons of a Tab stand side by side with one gap. No button covers another, and a click moves no other button.
- A Tab keeps its Unread dot through a restart of the Harness.
- The words count of the user covers the whole Session.
- Only the argument words on the line of a command show in the argument color, and Tab keeps the caret on that line.
- The Draft of a closed Tab that left its New Session page stays in the unsent drafts.

## 0.3.0 - 2026-12-08

### New

- Side chat: ask the agent of a Session a question while it works, with `/btw` or Ctrl+Shift+/. The answer comes from the Session, and the Turn does not stop.
- A preview of the picture at a file path, in the Prompt box and in a sent Prompt. The path of a picture with a preview is orange, and a hover on the path marks its picture.
- Keep warm toggles: a flame in the Prompt box and on each Tab, and a dialog for all warm Sessions.
- The Verbose view shows where Keep warm went on and where it went off, next to the ping rows.
- The slash commands of Claude Code show in the Prompt box before the first Session starts.
- Notices of the Harness show as rows of the chat.
- Git page: a label at the commit of each worktree.
- A bottom panel with 1 to 8 rows.
- A color for each system monitor Module.
- A Usage part for the Session rail. It is on in the default layout.
- A second Settings button in the top row.
- A custom color scheme.
- Each release has a number, a section in this changelog, and release notes. Settings > Updates and the update dialog show the number, with a What's new link.

### Changed

- In the Normal view, the text that Claude writes for you between tool calls stays in view under the folded Work line.
- The flame toggle flashes at a click, has an accent border while it is on, grows to the right with its countdowns, and shows the cache countdown while it is off.
- Find in the chat starts at the match nearest to the view.
- The menus of the Prompt box fit in the space above it.
- Git page: the commit graph has no empty columns, the warning of a branch name follows each key, and stash rows look as in the Fork app.
- The Usage chart and the Words chart show the same dates.

### Fixed

- A Session that enters or leaves a worktree keeps its Tab, its place, and the focus.
- The working animation of the logo shows one dot, not a second dot behind it.

## 0.2.1 - 2026-12-01

### Fixed

- The note "Harness is up to date" shows a little below the logo, where it covers no control.

## 0.2.0 - 2026-12-01

### New

- Harness commands and tools for Claude: `/harness:new-session`, `/harness:find-session`, `/harness:overseer`, and `/move`.
- Keep warm, with a countdown before the prompt cache of a Session ends.
- Automatic update checks, with an Update button on the logo.
- Drag a Session to another Project.
- The Tab list tells open Tabs from closed Tabs, and each Tab shows its worktree name.
- Smaller additions: a search of branch and tag names on the Git page, spikes on the Pulse line, numbered Activity phrases, Copy File, Words under Usage and Cost, a desktop shortcut, and a Mute button with no end.

### Fixed

- `/harness:find-session` finds a message that you sent while a Turn ran.

## 0.1.0 - 2026-12-01

The first release.

- A Windows desktop app that runs and manages Claude Code Sessions in one place.
- One Sidebar with all Sessions of your PC: from the Claude Code app, from the CLI, and from the Harness.
- Sessions in Tabs, split views, and more than one window, on your own Claude login.
- A chat view, the Session rail, Search, Forks, the Inbox, Stats, a Git page, and Terminal Tabs.
- The [README](README.md) shows each part.
