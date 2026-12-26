# Phone layout

The phone app shows the UI of a PC in a WebView, and a browser on a phone shows the same UI. There the UI has the form of a phone app: one screen at a time, a bar on top, a navigation at the lower edge, and sheets in place of menus. This file gives the rules. A window on a PC that is 1024 CSS px or wider does not change.

## Layout modes

The size of the window and its pointer set the layout mode. The kind of Device never sets it. The mode is on `<html data-layout>`, and `useLayoutMode()` in `ui/src/compact/mode.ts` gives it to the code.

| Mode | When (CSS px) | Layout |
|---|---|---|
| `one` | The width is less than 600, or a touch screen is lower than 480. | One screen at a time. |
| `pair` | A touch screen has a width of 600 to 1099. | The Session list at the left and one screen at the right, both with the parts of the phone. |
| `two` | A window with a mouse has a width of 600 to 1023. | The normal structure: the Sidebar next to the view when it fits. |
| `wide` | The rest. | The normal layout. |

- `one` and `pair` are the phone layout: `<html data-phone>` is set, and `usePhone()` is true. A window on a PC that you make narrower than 600 px gets the mode `one` too, and there each part works with a mouse and with the keys.
- Measured on a fold phone: closed 360 x 800 (`one`), open 720 x 790 (`pair`), and on its side 800 x 340 (`one`).
- An open phone keyboard never changes the mode. While a field has the focus and the width is the same, the height without the keyboard counts. After a fold with the keyboard open, the height of the screen gives that height.
- The smallest width that the UI must fit is 320 CSS px.
- `(pointer: coarse)` turns on the touch sizes. `(hover: hover)` turns on the hover styles.
- The viewport tag has `width=device-width`, `viewport-fit=cover`, and `interactive-widget=resizes-content`. The window uses `100dvh` and keeps out of the safe areas (`env(safe-area-inset-*)`) on each edge.

## Look

The phone layout has the [style](window.md#style) of the window on the PC: the same colors, corners, lines, and marks. Only the sizes are for a finger.

- **Corners** are 3 px on each frame, row, chip, field, and button, and 2 px on Flairs and the Send button. Only dots, rings, radio buttons, switches, and the counts on the Map are round.
- **What is chosen or active** has the edge in the accent gradient with its soft glow, as on the PC: the Session and the Tab that show, the button of the open screen in the navigation, a choice of "Runs on" or "Start", a chip that is on, the picked answer of a question, and the Prompt box while you type. Nothing of these has an orange fill. The accent tint stands only behind the icon of a Project folder, behind the icon of a tile, and behind a search hit.
- **Frames:** a Project, a Module, a tile, a card, and the Prompt box have a line of 1 px around them. They stand 8 px from the edge of the screen (`--phone-gap`).
- **Grounds:** the dotted ground of the window is behind the Session list, the Session panel, and the phone bar. A page, a chat, the navigation, and the area of the Prompt box have the color of a pane.
- **Mono font:** numbers, times, counts, branch names, paths, and small headings, as on the PC.

## Screens

A screen goes from edge to edge, with no frame around it. Its text starts 12 px from the edge (`--phone-pad`). A screen has one scroll area with no visible scroll bar. The phone layout has no Tab strip, no panel buttons, and no glyph water, and its status line is one slim row in the chat ([Status line and Arrange](#status-line-and-arrange)).

### Phone bar

The bar on top of a screen is 48 px high (`--phone-bar`). From left to right it holds:

1. Back (‹), or the logo on a screen of the first level: the Session list, the Inbox, and the Git page.
2. The title in one line, and under it a second line in gray, such as "demo-game · desk-pc". The name of the PC shows only when you have more than one. The bar is the only place for the title: a page does not repeat it. The state dot of a Session stands behind the title, so the title keeps its place when the dot comes or goes.
3. At most two icon buttons of the screen.
4. The Tabs button: a square with the number of open Tabs.
5. ⋯, the menu of the screen.

### Navigation

The navigation at the lower edge is 52 px high (`--phone-nav`): Sessions, Inbox with its count, New, Git, and More. It shows on the Session list and on the pages. It hides in a chat, on the New Session page, on a screen with its own bar at the lower edge (the class `phone-docked`), and while the phone keyboard is open. On a phone on its side, the navigation is a column at the left edge, and it stays beside a docked bar.

All five buttons stand there from the first picture after a start. A second tap on the button of the screen that shows takes that screen to its top. A page keeps its scroll place and the text of its fields while you are on another screen. Git opens the Git page of the PC of the window, also when the Session that shows runs on another PC.

**More** is a sheet. It holds the PC with its state, the other pages as a grid of icons with names, the Limits (the Usage part of the rail, with bars, reset times, and forecasts), "Admin rights" with the list of the Sessions while a Session has administrator rights ([Admin mode](session-view.md#admin-mode)), and Mute sounds.

### Session list

One row holds the filter field and the view button. The Sessions stand under it. The field and the button have the same look and the same place on each page.

- **A Project** is a card with a frame, as a Project Module of the Sidebar. Its head is a row of 44 px: the folder icon, the name, the icons of your other PCs that have it, the count, the chevron, and ＋ for a new Session.
- **A Session** is a row of 44 px: the state dot, the icon of its Device when you have more than one PC, the robot mark of a Session that an agent started, the name, the crossed bell of a muted Session, the Flair of its Origin, such as "App", and the time of the last activity.
- **A second line** shows only when it has something to say, and then the row is 58 px high. It says what the Session does now, such as "Needs you" or "Working", and it has the other Flairs of the row, such as the worktree.
- **A tap** opens the Session. A long press opens its menu. A Session with nested Sessions has a button with their count in its row.
- **The filter** shows its first match at the top. When the field is empty again, the list stands at its place from before. When archived Sessions match too, the last row counts them, such as "3 in the Archive", and a tap shows them.
- **A fold of a Project** keeps the head that you tapped in view.
- **The view button** opens the sheet "Session list": first what the list shows, then "Order", then "On each Session row" with one switch for each Flair. The Settings of the phone call the same section "Session list", because the phone has no Sidebar.
- **New group** in a menu asks for the name first, in a sheet. Cancel makes no group.
- **After Archive and Unimportant,** a bar at the lower edge of the list says "Archived “Fix the build”" with Undo for 8 seconds. The result of a Delete shows there too.
- **After "Attach as context"** in the menu of a file or a folder of the Changes view or of the Session panel, the same bar says "“lexer.ts” is in the Prompt box now" over that screen, because the Prompt box is behind it.
- **The delete of the Session that shows** goes to the Session list, and Back never goes to a deleted Session.
- **The order holds** for 3 seconds after a touch, so no row moves away under your finger.
- The filter, the sorts, the groups, and the folds are the same as in the [Sidebar](window.md#sidebar). When nothing matches, the list offers "Search in all text" and "Show all Sessions". With no Session yet, one line and the button "New Session" stand in the list.

### Tabs

The Tabs button opens a sheet with one row for each Tab: its name and its Project. The Tab that shows has the gradient edge, and the sheet opens with that row in view. × closes a Tab, and a locked Tab shows a lock. When you close the Tab that shows, the sheet stays open and the screen stays the same: the list stays the list. A long press on a row opens the Tab menu. The buttons "Reopen closed Tab" and New Tab stand at the lower edge of the sheet. A split view shows only its active Tab group.

### Screens over a chat

Three screens cover the chat under the phone bar. Each has its own title, its own ⋯ rows, and Back (`PhoneLayer` in `ui/src/compact/screen.tsx`).

- **Session panel:** first the parts of the status line as tiles in two columns (a tile takes the full width when its name or its value needs it), then the Session rail as one column over the full width. "Session panel" in the ⋯ menu of a chat opens it, and a tap on a part of the slim status line opens it at the tile of that part. Each Module has its default height, and one button at the end adds a Module. A long press on a tile and the menu of a Module have "Devices" when the phone knows another PC ([Devices choice](devices-ui.md#devices-choice)). It closes when you go to another Tab or Session, and a tap in it that goes to a place in the chat, such as a call of the Map, closes it too.
- **Changes:** the [Diff pane](session-view.md#diff-pane). The files are in a sheet, and a pick opens a folded file. Each path starts in the folder of the Session. A file with more than 500 changed lines shows "Show 842 changed lines" in place of the lines. One column shows the line numbers, and a long press on a line writes a comment. The field of a comment has the buttons "Cancel" and "Add comment", because Enter starts a new line on a phone. After "Send 2 comments" the chat shows, with the Prompt. The list of diffs shows the Prompt of each Turn, with its counts below. Find has buttons for the previous and the next hit.
- **Terminal:** the Terminals of the Session ([Terminal](#terminal)).

Each phone opens and closes these screens for itself. A pane that is open on the PC does not cover the chat on the phone.

### Status line and Arrange

- **Slim row:** the parts of the [status line](window.md#status-line) stand in one row of 30 px with a frame over the Prompt box, in the short form of the [low window](window.md#low-window) and with whole values. A finger scrolls the row to the side, and an edge with more parts behind it fades. A long press on a part opens its menu. The row hides while the phone keyboard is open. When the PC does not share the values with the phone, the row and the tiles say it one time, not for each value. "Show the status line in the chat" in the ⋯ menu of the Session panel hides the row or shows it again. A live value (the Pulse and the numbers of the PC) loads only while its part is in view. Five seconds after the part went behind the edge or behind another screen, it stops and keeps its last value, so an open phone uses little mobile data.
- **Arrange** moves, hides, and shows the parts. Its button is in the bar of the Session panel. "Arrange…" is also in the menu of each part of the status line and of each Module, and it opens the list at that part.
- **The list** has two groups, "Status line" and "Session panel". Each row has the name, a switch, and a handle at the right edge. The drag starts with the first touch of the handle, with no long press. The row follows the finger, the other rows move aside, and the list scrolls near its top and its bottom edge. A drop saves at once. A second finger, a call, and Esc put the row back. Arrow Up and Arrow Down on a handle move the row too. On the phone, "Reset" at the top takes the order of the first start of the phone again, and then the button says "Undo reset" until the next change. A chat of another PC does not show the button, because the page of the first PC keeps that order.
- **The order of the phone** belongs to the phone (the group `panels` of its [own view](remote-window.md#own-view-of-each-device)), so the PC keeps its layout. At its first start, the phone puts the Modules of the Session before the Modules of the PC. In the status line it puts Context, Weekly, Fable, and Git first, so the context and the limits show in a chat with no scroll, and it leaves the Session name out, because the phone bar shows it. A narrow window or remote Tab on a PC keeps the order of that PC, because it uses its view. Only its slim row leaves the Session name out.
- **On a PC with a touch screen,** the same menus have "Arrange…". There it opens a dialog, with the groups "Status line" and "Session rail".

### Two panes

In the mode `pair`, the Session list is a pane at the left, with its own bar and the navigation in it. It is 280 px wide by default, at least 220 px, and at most 45% of the window. The screen at the right has its own bar. On the first level, that bar has a button in place of Back that hides and shows the list. The edge between the two has a short pill. A finger can hold it in an area of 24 px, and the width follows the finger at once. The phone keeps this width and the hidden list for itself: they are not the Sidebar width and the hidden Sidebar of the PC.

## Sheets

On the phone, each menu, each list of a select, each popup for a date, a color, or a filter, and each small dialog opens as a sheet from the lower edge (`Sheet` and `SheetRow` in `ui/src/compact/Sheet.tsx`). The shared parts do this by themselves: `openMenu`, `Select`, `Dialog`, `SessionMenu`, `DateField`, `ColorPicker`, and `ProjectFilter`.

- A sheet has a handle, a title when its content needs one, and rows of 48 px. It takes at most 85% of the height, and it scrolls inside.
- A tap outside, a drag down, Back, and Esc close it. While the phone keyboard is open, the first tap outside only closes the keyboard, so typed text stays. A drag closes it after 35% of its height, at most 160 px, or as a fast pull. A shorter drag puts it back.
- A submenu opens in the same sheet, with a back arrow in the title. A pick there goes back to the page before it. The title has the name only, and the row that opens the submenu shows the value at its right end.
- A row that is on or off shows a switch, and a row with a choice shows its value with an arrow and no box. The whole row takes the tap. The list of a choice has the name of its field as its title.
- A check box and a radio button are 18 px, in each sheet, dialog, and page.
- Each row of a menu has an icon, or no row has one (`ui/src/compact/menuIcons.tsx`).
- A question is a small sheet with two buttons over the full width. A large dialog is a full screen: ×, the title, and its buttons docked at the lower edge. A drag down does not close it.

## Back

‹ in the bar, the Back button, and the Back gesture of the phone do the first of these steps that applies:

1. Close the top sheet, menu, or dialog.
2. Close the top screen over a chat or a page.
3. Go back to the screen from which you came. A Session that you opened from the Search page goes back to the Search page, and a page that you opened in a chat goes back to the chat. A Repo that you opened with "Open in Git" in the menu of a Project goes back to the Session list. Each screen comes back at its scroll place. After a tap in the Session panel that led away from it, such as a call of the Map or the Git tile, Back opens the panel again at its place (`ui/src/compact/panelBack.ts`).
4. Go to the Session list.
5. On the Session list, clear the filter.
6. On the Session list, leave the page. The phone app goes to the background.

Back that closes the Find bar does not open the keyboard. In the mode `pair`, a pick in the list is no step for Back, but a page and the New Session form are: Back shows the Session from before again. In a browser or a WebView, the UI keeps one history entry while a step is left. The steps in the frame of another PC count too, and the entry is always the one of the window, never one of the frame. So Back closes the top step of the frame that shows, also when the frame was loaded before, and a hidden frame takes no Back ([Frame messages](remote-window.md#frame-messages)). The window shell of the PC has no Back history. The phone app calls `goBack()` when the WebView can go back.

## Opening a screen

A tap shows the new screen in the next frame. Its title stands in the bar at once, also when its content is not there yet, and the content of the screen before never shows under the new title. After 300 ms with no content, a wait mark shows. When the content does not come in 8 seconds, the screen of the tap comes back: the Session list, or the page or the chat that you tapped in. This holds for each way to a Session, to a page of another PC, and to the New Session form: a row of the list or of a page, an entry of a menu, and a link in a chat. A new Session that starts after you went back to the Session list, such as after a slow Start command, does not take the screen: it shows as a row in the list.

In the mode `pair`, the list and the navigation mark the tapped row at once. After 150 ms with no answer from the PC, the right side shows the new title with the wait mark. Back or a tap on the list ends the wait: the screen that you had stays, and a late answer does not take it away.

The phone starts with the Session list. The chat behind the list is drawn a second later, in small steps, so the list answers a tap at once. On a touch screen, a button that you tap does not keep the focus (`ui/src/keptFocus.ts`): while it has the focus, the WebView of Android goes through each row of the page after the tap, to find the next and the previous text field, and 900 rows took up to 2 seconds. A tap on a notification starts with its Session, and Back goes to the list from there. When the page loads again, such as after an update of the PC, it shows the screen that it showed before.

## Fold, turn, and size changes

A fold, an unfold, and a turn keep all state: the open Session and its scroll place, the scroll place of the list, the Draft, and an open sheet or dialog.

- On a touch screen, a size change never closes a menu.
- A fold can lock the phone, so the page can go hidden and then visible. The page does not load again. When the socket closes, the UI connects again, and it reads the state again.
- A notice stands on top of the screens, and the phone bar says when there is no connection ([A broken connection](remote-window.md#a-broken-connection)). The text of a notice with buttons, such as a Full restart that waits, takes the full width, and the buttons stand in a row under it. More than 8 lines scroll inside it. A window with room for both has them in one row.
- The notices of a page stand above the navigation, so they never cover the search field of the page. A page shows only the notices that came while it is open: a notice of the chat before it stays in that chat.

## Touch

- A long press (500 ms, at most 10 px of movement) opens the menu of a right click. It does not open a menu in a text field. After a long press that opens a menu, the UI stops the text selection, the mouse events, and the click that follow it, so the release does not close the menu. A long press on text with no menu keeps the text selection of the phone.
- A long press on a web link opens a sheet with the whole address, "Open the link", and "Copy the link".
- A selection in a chat takes the messages only: the small lines (time, model, "Worked 4s"), the buttons, and the Prompt box stay out of it, also with "Select all" of the phone.
- Buttons, rows, and controls take a finger in an area that is at least 44 px high, also when their picture is smaller. A pressed row shows it at once.
- A tap on a button or a row counts also while a list or a chat still glides after a fling. The browser alone would only stop the glide. A tap counts also right after a fast swipe that the UI moves itself, such as the swipe to the next picture: the browser counts it as a glide of some seconds, and would drop the tap.
- Two fast taps do one thing. The second tap does nothing when it comes less than 300 ms after the first one, at the same place, and the first one brought another control under the finger. When the first one opened or closed a sheet, this holds for 500 ms, and for 300 ms after the sheet came, so two taps on "Delete" never answer its question. Two fast taps on a control that stays, such as a switch, both count.
- An action that shows only on hover shows at all times on a screen with no hover.
- The edges of the panels, the dividers, and the height handles take a finger in an area of 24 px, with a pill that shows where to hold. The browser does not scroll there, so a drag never stops half-way.
- A finger never starts the drag of a Module, a Project, or a Tab: it scrolls. The menus have the same moves, and the handles in [Arrange](#status-line-and-arrange) move the Modules. A long press on a link or on a file path also starts no drag of the browser: after such a drag, the web view of the phone app takes no input any more.
- One finger moves the board of the Agents page, and two fingers zoom it. In the Session panel, one finger on the board scrolls the panel.

## Phone keyboard

- The window gets shorter when the phone keyboard opens. The Prompt box stays above the keyboard, the chat keeps its end in view, and the navigation hides (`<html data-keyboard>`). In split screen the window is low with no keyboard: one second after no field has the focus any more, the navigation shows again, and a tap outside a sheet closes it.
- The Prompt box moves with the keyboard: Android gives the page its new height in one step, so the box, the card over it, and the end of the chat slide from their old place to the new one in 200 ms, with the curve of the keyboard. A chat that you scrolled up keeps its rows at their place. The area that the keyboard leaves has the color of the dock. The commit box of the Git page and the box of the Side chat move in the same way: a box at the lower edge that has a field gets the class `keyboard-dock`. With reduced motion nothing slides. The code is `ui/src/compact/keyboardSlide.ts`.
- The box sets its caret in one step (`selectRange` in `PromptBox.tsx`). An empty selection in between, as with `removeAllRanges`, makes Android close the keyboard, for example after Paste.
- In a window that is at most 260 px high with the keyboard open, such as on a phone on its side, the phone bar and the title of a sheet hide too.
- After Back closes the keyboard, the next tap beside the field takes the focus from it (`ui/src/compact/keyboardClosed.ts`). Else each tap on an answer, on +, or on the model opens the keyboard again, because these parts leave the focus in the box.
- On a touch screen, Enter adds a new line. Send sends the Prompt.
- On a touch screen, a Tab change does not put the focus in the Prompt box, so the keyboard opens only when you tap the box.
- The Enter key of a field with one line, such as a filter or a search field, closes the keyboard. The text stays, and the list shows on the full height.

## Terminal

A Terminal is a screen of its own, with the name of its program in the phone bar. With more than one Terminal, a row of chips stands under the bar, and a second PowerShell is "powershell 2". ＋ starts a Terminal, and ⋯ has the other shells and "Close this Terminal".

- **Keys:** a row at the lower edge has Esc, Tab, Ctrl, ^C, and the four arrows. Ctrl holds for the next key. An arrow repeats while you hold it.
- **Touch:** one finger scrolls the output.
- **Letters:** each letter of the soft keyboard goes to the program at once, one time. The Terminal reads the change of its hidden text field from the event of that change (`typeByTouch` in `ui/src/compact/terminalTouch.ts`): the way of xterm lost and doubled letters on Android.
- **A long press** opens a menu: "Paste", "Select text", "Copy the output", and "Find in the output". "Select text" shows the last 1,000 lines as text for the selection of Android. When the app cannot read the clipboard, "Paste" shows a text field first.
- A Session that [runs in the terminal](session-view.md#terminal-fallback) shows its Terminal in the place of the chat.

## A Session of another PC

A Session of another PC shows in a frame ([Remote window](remote-window.md)). The frame draws its own phone bar, and the window around it hides its bar. Until the frame shows, the bar of the window has the title of that Session. So a Session of each PC looks and works the same. A page of another PC is an inner screen: it has Back and no navigation, and the name of its PC stands under its title.

Such a chat also opens in two steps: the empty frame of a chat stays until the other PC says that the chat is on the screen. After 1 second, the words "Connecting to travel-laptop…" stand over it, and they stay until the chat comes. The same goes for a chat that the Session list covered: the frame of the other PC draws nothing under the list, so the window asks it again and shows the empty frame until its answer.

"Open" on the Devices page shows the whole Harness of a PC in a Tab. It draws its own phone bar and its own navigation, and the window around it hides its bar. The name of the PC stands under each title. ‹ in its Session list goes back to the Devices page.

## Chat

On the phone, the chat of a Session shows the text and the Prompt box, and little else. The rules are in `ui/src/compact/chat.css`, and the parts are in `ui/src/compact/ChatParts.tsx` and `AddButton.tsx`. A desktop window that is narrower than 600 px has the same chat, with a mouse.

### Text

- **A chat opens in two steps.** The tap shows the frame at once: the title, the Project, the state dot, the ⋯ button, and the empty Prompt box, each at its final place. When the chat needs more than 120 ms, gray bars stand in the place of its rows. Then the whole chat takes the place of the frame at one time, with its status row and its Prompt box, so nothing moves and no value comes later one by one (`PhoneWait` in `ui/src/compact/PhoneFrame.tsx`, `ScreenWait` in `screen.tsx`). The frame also waits for the facts of the Session (the model, the cache line, the context), at most 0.5 seconds. A tap on the Prompt box works before the chat is there. The phone asks for the chat together with the Tab: it does not wait for the answer of the PC about its Tabs (`goAhead` in `ui/src/App.tsx`). It does the same for a page of the bar, such as the Inbox or Git: the page and its data come with one way to the PC less. When the connection is lost in that moment, it asks for the Session or the page again. The bar of a chat has a dot while the Session works or needs you, and none for Unread: you read the chat now.
- **No header row:** the ⋯ sheet of the phone bar has what the chat header has on the PC: Find in the chat, the view (Normal, Thinking, Verbose), the branch, the changes ("Changes: +114 −7"), the [Whip](session-view.md#whip), and the terminals. A Mark that this sheet sets or takes away (Pin, Mute notifications, Unimportant, Archive) says so above the Prompt box for 8 seconds, with Undo, when the Session list is out of view. "Open in new Tab" is not in this sheet, because the Session shows already.
- **A Prompt** is a box with a frame at the right, at most 90% wide, with its bar at the right side. **A reply** is text over the full width, with its bar at the left side. The bars are those of the chat on the PC.
- **Foot:** under each Prompt and each reply stands one faint line with a ⋯ button at its end: the time of the Prompt, or the model and the end time of the reply. The button opens a sheet with all actions of the message: Copy, Fork from here, Rewind to here, and the changed files. The sheet of a reply also gives the model, the effort, and the output tokens, and it has "Go to your Prompt".
- **The Work line** and each row in it are 40 px high, and the lane of a subagent with its two lines is 44 px high. The head of an open Work line stays at the top of the chat.
- **Files of a reply:** each file is one row with its name and its size. A tap opens the file, or its file menu when the phone cannot open it.
- **A file link** opens the text of the file on a screen of its own (`FileView` in `ui/src/FileView.tsx`), at the line that the link names, with "Save file", "Copy path", and "Attach as context". The path starts in the folder of the Session. A Markdown file shows as Markdown. A long file shows its first 1,500 lines, and a button shows more. A file of more than 512 KB shows its first part, and a file that is not text, such as a PDF, opens its file menu. "Save file" in this menu, and on the screen of the file, saves the whole file, up to 50 MB, on the phone or the PC of the remote window. An empty file says "The file is empty." A link to a file that is gone is faint, and a tap on it says "The file is not there any more." A file in a place that the PC keeps closed says why ([Path rule](devices.md#path-rule)). A link to a folder opens the menu of the folder.
- **Wide content:** a table, a code block, and a diff scroll to the side inside themselves, with no scroll bar.
- **Latest** is a square button at the lower right, over the chat.
- **Find:** the Find bar takes the full width under the phone bar: ×, the field, the count, and the arrows, and under them the scope. The chat starts under the bar, so the bar covers no message. In a window that is less than 560 px high, the Prompt box hides while the Find bar is open.
- **A picture** opens on the full screen, with ×, its name, and its place, such as "2 of 5". Two fingers and a double tap zoom, and one finger moves a zoomed picture. A picture that two fingers made smaller than the screen goes back to the size of the screen when they let go. At the size of the screen, a swipe to the left or the right shows the next picture under the finger, and a swipe down closes the view (`swipeStep` in `ui/src/chat/pictureZoom.ts`).

### Prompt box

- **Docked:** the box has the frame and the glow of the box on the PC, and it stands 8 px from the edges of the screen. The field starts with one line, grows to about six lines, and then it scrolls. In a window that is less than 480 px high, the field and the row are one line.
- **Typing:** many soft keyboards compose a word before they give it. The box never redraws its text in that time, so no letter comes two times or goes away. The pill of a mention and the shell mark come when the word is done. A long text that the keyboard gives at once, such as from its clipboard, becomes a chip, as a paste does. The Undo of the keyboard is the undo of the box. A selection that holds a chip goes away as a whole when the keyboard deletes it, and the keyboard never takes the label of a chip for typed text.
- **Row:** `+`, one chip such as "Opus 5.6 · max", the Side chat button, and the Send button in the accent gradient, always at the same place ([Prompt row](session-view.md#prompt-row)).
- **`+`** opens a sheet: Camera, Photos, Files, File of the Project, Command or skill, Earlier Prompts, and Put the text aside.
- **Files:** a picture stands as a square of 72 px in the box. A tap on it opens it, and only the × in its corner takes it out.
- **The chip** opens the sheet "Options" with the mode, the model, the effort, and each switch. A choice opens in the same sheet, with a back arrow. A pick shows at once, before the PC answers. When the PC takes another value, or does not take the pick in 4 s, the value of the PC shows.
- **Lists:** the commands, the files, the values of a command, and the earlier Prompts open over the box, over the full width, with rows of 44 px. A command has two lines: its name with its values, and what it does.
- **Stop** is a gray button at the place of Send.
- **No Control:** when the other PC does not share Control, the box says why Send is off: "Send is off: desk-pc does not share Control with this Device."
- **Cache note:** one faint line over the box, with short words that fit: "Cache ends in 9:59 · then 336k tokens to read". It hides while a card shows. In a window that is less than 480 px high, only the countdown shows.
- **Queue:** each Prompt of the Queue is one line with a ⋯ button. Its sheet has Send now, Edit, Move up, Move down, and Remove.
- **Panel zoom:** a touch screen in the phone layout ignores the panel zoom, because a phone copies the zoom of the PC at its first start and has no control for it. So 44 px are 44 px.
- **Page zoom:** two fingers never zoom the page. They zoom only a picture and a board. The page itself refuses the zoom (`touch-action` in `ui/src/compact/phone.css`), because the WebView zooms also with its zoom switch off.

### Cards, tasks, and the Side chat

- **A card** (a permission prompt, a question, a plan, a form, a goal, or a notice with buttons) stands over the Prompt box, with the same frame and the same width. It scrolls inside itself: its title stays at the top, and its answers stay at the bottom, so the answers are always in view, also with the keyboard open. Each answer is a button of 44 px with a frame and no key hint. The first answer of a permission and of a plan has the gradient edge, and so has the picked answer of a question. A card that is 560 px wide or wider puts them in two columns. In a window that is at least 560 px high, the chat over the card keeps 88 px. In a window that is at most 480 px high, the Task list hides while a card waits, and "Card 1 of 3" stands in the title row of the card, so that you see the command or the field that the card asks about. Each question starts at its top. The picked answer stays in view when the keyboard opens. Only "Other" opens the keyboard: a choice and a step to another question do not. The button of the card sends your own words, and then the keyboard closes. While you type in a field of the card, the Prompt box hides and gives its room to the card. In a window under 260 px high (a phone on its side with the keyboard open), the title and the answers scroll with the text of the card, so the field stays in view. In such a window, the list of the earlier Prompts also takes the room of the Prompt box, with its field and its scopes in one row, so that you see a hit while you type.
- **A second tap:** the next card stands at the same place as the card before it, and it looks the same. So the answers of a new card or of a new question take no tap in their first 0.7 seconds, and they become bright in this time. The Stop button does the same when it takes the place of Send. So a second tap never allows a command that you did not read, and it never stops the Turn that you just started (`useTooSoon` in `ui/src/compact/mode.ts`).
- **A plan** has the button "Edit the plan" in its title line. It opens the text on a screen of its own.
- **Activity line:** one line: what Claude does now, the time, and "+2 tasks". A tap opens the background tasks in a sheet. The Task list is one line too, and a tap opens it.
- **The Side chat** is a screen of its own, with its model and effort at the top and its field at the bottom. A new answer shows from its question on, so a long answer starts at its start. It opens with no keyboard when it has answers, and the last answer stays in view when the keyboard opens. Its field, its chips, and its send button with an arrow have the look of the Prompt box. "As the Session:" stands before the model and the effort while they follow the Session.
- **A phone on its side** has little height. The Task list stands beside the Activity line there, and the Find bar with its scope takes one row.

## New Session form

The form has the rows of the form on the PC ([New Session page](window.md#new-session-page)), made for a finger. The rules are in `ui/src/compact/form.css`.

- **Rows:** each label stands over its field, and the field has the full width. Each field and each button is 44 px high. The choices of "Runs on" and "Start" share the full width in equal parts. A list opens as a sheet. In a form that is 560 px wide or wider, such as on a phone on its side, the rows stand in two columns.
- **Phone bar:** it says "New Session", and under it the Project and the PC that runs the Session.
- **The Prompt box** stays at the bottom, over the keyboard, with the look of the chat ([Prompt box](#prompt-box)). Only the rows over it scroll. A question, such as Folder trust, and a notice stand between the rows and the box.
- **Terminal:** the command box takes the place of the Prompt box. Its first line names the shell. The recent commands are one row over it, which scrolls sideways.
- **Continue:** a tap on a Session opens it. The list has no selected row, and no field takes the focus, so no keyboard opens.
- **Not here:** the Stats summary (the pages Stats and More show the same numbers) and the Glyph water.
- **After Send:** the Prompt shows at once as in a chat, with "Sending…", in place of the form, until the new Session is there. The same row stands over the Tab of a Session on another PC until the chat of that PC is there. So a slow or lost connection never looks like a lost text. When the Prompt does not go out, the form comes back with all that you set, and the text is in the box again.
- **Another PC:** "Runs on" works in the phone app too, with no change in the app: the page of the paired PC starts the Session on the other PC ([New Session on another PC](window.md#new-session-on-another-pc)).

## Pages

The pages show the data of all PCs, as on a PC ([Pages of all PCs](devices-ui.md#pages-of-all-pcs)).

| Page | On the phone |
|---|---|
| Search | One field with the "Filters" button at its right, which opens a sheet: the Name box, the Projects, the date, the PC, and the check rows, with a count on the button. The Search scope is one row of chips that scrolls sideways. The count line ends with the Sort list, and the ⋯ menu reverses the order. A result shows the whole name in at most two lines, then the Project, with the Origin when it is not the Harness, then its snippets. "Ask an agent" is in the phone bar, and it opens as its own view with ‹ back to the results. No result has the selected look, and the search key of the keyboard closes the keyboard. |
| Inbox | Each event is a row of two lines over the full width, with one mark at most. One row holds the filters, and "Mark all as read" stands in the phone bar ([Inbox page](inbox.md#inbox-page)). |
| Prompts | One field with the "Filters" button at its right (the Projects, First Prompts only, Bare commands), then the chips All, Sent, and Drafts. The counts stand under the title in the phone bar, and the Sort is in the ⋯ menu. A tap on a row opens a sheet with the whole text and the buttons Copy, Open, and Use again. |
| Fork tree | The chips Forks and All Sessions, with the "Filters" button at the right (the Projects and the last activity). The Sort is in the ⋯ menu. Each family has a frame, with the link of each Session on a second line. |
| Agents | Two chips change between Flow and Radar. Flow is a list, with each child under its parent. A tap on a dot of the Radar shows its Session in a row under it ([Agents page](window.md#agents-page)). |
| Settings | A list of the sections with an icon and one line each, and the filter box on top. A tap opens the section as its own view, and ‹ back brings the list with its scroll place. A row has its name and its value or switch in one line, and the note under them over the full width. A tap anywhere on the row works its switch or its list. Rows with no effect on a phone stay away ([Settings page](settings-and-keys.md#settings-page)). |
| Stats | One column: the chip of the Devices, which opens a sheet ([Devices choice](devices-ui.md#devices-choice)), the Limits, the Activity as a list with aligned numbers, then each chart at the full width with its value axis. A tap on a bar shows its numbers. A row of filters scrolls sideways in itself. A table has its name and its sort in one line over it, such as "Tokens" with an arrow: a tap opens the list of the sorts, and the small arrow reverses the order. The heatmap shows only the weeks that fit ([Stats page](search-and-stats.md#stats-page)). |
| Storage | No table and no sideways scroll. A Session is a row of two lines: the name with the size at the right, then the Project, the Origin, and the date. The sections are chips in one row. Under it are the chips of the PC and the Activity, with the "Filters" button at the right (the Project, the Origins, and more). The Sort is in the ⋯ menu. A tap on the left part of a row selects it, and the line with the selection and the Delete button stays in view under the phone bar. Back ends the selection first. The result of a Delete shows at the lower edge for 8 seconds. When a Session was kept, it stays until OK ([Delete and the Storage page](sessions.md#delete-and-the-storage-page)). |
| Devices | One card with a frame for each Device, with buttons of 44 px ([Devices page](devices-ui.md#devices-page)). |
| Import Session | Not on the phone: it needs a file of the PC. |
| Git | The page has its own layout: a list of the Repos, then one Repo with the parts Changes, History, and Branches, and each diff and each commit as its own screen ([On the phone](git.md#on-the-phone)). |

## Screen facts

The setting `screenFacts` (off by default) shows the window size, the device pixel ratio, the visual viewport, the layout mode, the pointer, the build number, and the user agent on top of the window. Five taps on the version text in Settings > Updates switch it on or off.
